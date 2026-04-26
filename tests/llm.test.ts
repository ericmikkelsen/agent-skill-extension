import * as vscode from 'vscode';
import {
	buildUserMessage,
	createSkillHandler,
	sendSkillRequest,
} from '../src/llm';

function asyncTextStream(fragments: string[]): AsyncIterable<string> {
	return {
		async *[Symbol.asyncIterator]() {
			for (const fragment of fragments) {
				yield fragment;
			}
		},
	};
}

describe('buildUserMessage', () => {
	beforeEach(() => {
		(vscode.workspace.fs.readFile as jest.Mock).mockReset();
		(vscode.Uri.joinPath as jest.Mock).mockClear();
		(
			vscode.workspace as unknown as { workspaceFolders: unknown[] }
		).workspaceFolders = [];
		jest.restoreAllMocks();
	});

	it('includes the current user prompt', async () => {
		const message = await buildUserMessage(
			{
				prompt: 'continue implementation',
			} as unknown as vscode.ChatRequest,
			{} as vscode.ChatContext
		);

		expect(message).toContain('continue implementation');
	});

	it('includes recent chat history prompts when available', async () => {
		const message = await buildUserMessage(
			{ prompt: 'what next?' } as unknown as vscode.ChatRequest,
			{
				history: [
					{ command: 'plan', prompt: 'generate a task list' },
					{ request: { prompt: 'focus on task 2' } },
				],
			} as unknown as vscode.ChatContext
		);

		expect(message).toContain('## Recent Conversation Context');
		expect(message).toContain('/plan generate a task list');
		expect(message).toContain('focus on task 2');
	});

	it('extracts history from structured prompt parts', async () => {
		const message = await buildUserMessage(
			{ prompt: 'continue' } as unknown as vscode.ChatRequest,
			{
				history: [
					{
						command: 'build',
						request: {
							prompt: { parts: [{ text: 'implement task 3' }] },
						},
					},
				],
			} as unknown as vscode.ChatContext
		);

		expect(message).toContain('## Recent Conversation Context');
		expect(message).toContain('/build implement task 3');
	});

	it('includes task folder context when files exist in workspace', async () => {
		(
			vscode.workspace as unknown as { workspaceFolders: unknown[] }
		).workspaceFolders = [{ uri: { path: '/repo' } }];

		(vscode.workspace.fs.readFile as jest.Mock).mockImplementation(
			async (uri: { path: string }) => {
				if (uri.path.endsWith('/tasks/todo.md')) {
					return Buffer.from('- [ ] Task 1: Add auth checks', 'utf8');
				}
				if (uri.path.endsWith('/tasks/plan.md')) {
					return Buffer.from(
						'# Plan\nImplement auth middleware first',
						'utf8'
					);
				}
				throw new Error('file not found');
			}
		);

		const message = await buildUserMessage(
			{ prompt: 'implement next task' } as unknown as vscode.ChatRequest,
			{} as vscode.ChatContext
		);

		expect(message).toContain('## Workspace Planning Context');
		expect(message).toContain('### tasks/todo.md');
		expect(message).toContain('Task 1: Add auth checks');
		expect(message).toContain('### tasks/plan.md');
		expect(message).toContain('Implement auth middleware first');
	});

	it('finds planning files in non-primary workspace folders', async () => {
		(
			vscode.workspace as unknown as { workspaceFolders: unknown[] }
		).workspaceFolders = [
			{ uri: { path: '/repo-a' } },
			{ uri: { path: '/repo-b' } },
		];

		(vscode.workspace.fs.readFile as jest.Mock).mockImplementation(
			async (uri: { path: string }) => {
				if (
					uri.path.startsWith('/repo-b') &&
					uri.path.endsWith('/tasks/todo.md')
				) {
					return Buffer.from('- [ ] Task B1', 'utf8');
				}
				throw new Error('ENOENT');
			}
		);

		const message = await buildUserMessage(
			{
				prompt: 'use correct workspace',
			} as unknown as vscode.ChatRequest,
			{} as vscode.ChatContext
		);

		expect(message).toContain('### tasks/todo.md');
		expect(message).toContain('Task B1');
	});

	it('warns on unexpected read errors instead of silently swallowing them', async () => {
		(
			vscode.workspace as unknown as { workspaceFolders: unknown[] }
		).workspaceFolders = [{ uri: { path: '/repo' } }];

		(vscode.workspace.fs.readFile as jest.Mock).mockRejectedValue(
			new Error('EACCES permission denied')
		);

		const warnSpy = jest
			.spyOn(console, 'warn')
			.mockImplementation(() => {});

		await buildUserMessage(
			{ prompt: 'check diagnostics' } as unknown as vscode.ChatRequest,
			{} as vscode.ChatContext
		);

		expect(warnSpy).toHaveBeenCalled();
		expect(warnSpy.mock.calls[0][0]).toContain(
			'failed to read some planning context files'
		);
	});
});

describe('sendSkillRequest', () => {
	beforeEach(() => {
		(vscode.lm.selectChatModels as jest.Mock).mockReset();
	});

	it('streams model response fragments to the chat stream', async () => {
		const sendRequest = jest
			.fn()
			.mockResolvedValue({ text: asyncTextStream(['hello ', 'world']) });
		(vscode.lm.selectChatModels as jest.Mock).mockResolvedValue([
			{ sendRequest },
		]);

		const markdown = jest.fn();
		const stream = { markdown } as unknown as vscode.ChatResponseStream;
		const token = {
			isCancellationRequested: false,
		} as vscode.CancellationToken;

		await sendSkillRequest('system', 'user', stream, token);

		expect(sendRequest).toHaveBeenCalledTimes(1);
		expect(markdown).toHaveBeenCalledWith('hello ');
		expect(markdown).toHaveBeenCalledWith('world');
	});

	it('falls back to generic copilot model when family lookup is empty', async () => {
		const sendRequest = jest
			.fn()
			.mockResolvedValue({ text: asyncTextStream(['ok']) });
		(vscode.lm.selectChatModels as jest.Mock)
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([{ sendRequest }]);

		const stream = {
			markdown: jest.fn(),
		} as unknown as vscode.ChatResponseStream;
		const token = {
			isCancellationRequested: false,
		} as vscode.CancellationToken;

		await sendSkillRequest('system', 'user', stream, token);

		expect(vscode.lm.selectChatModels).toHaveBeenNthCalledWith(1, {
			vendor: 'copilot',
			family: 'gpt-4o',
		});
		expect(vscode.lm.selectChatModels).toHaveBeenNthCalledWith(2, {
			vendor: 'copilot',
		});
	});

	it('renders user-facing error if no model is available', async () => {
		(vscode.lm.selectChatModels as jest.Mock)
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([]);

		const markdown = jest.fn();
		const stream = { markdown } as unknown as vscode.ChatResponseStream;
		const token = {
			isCancellationRequested: false,
		} as vscode.CancellationToken;

		await sendSkillRequest('system', 'user', stream, token);

		expect(markdown).toHaveBeenCalledWith(
			'**Error:** No Copilot language model available. Make sure GitHub Copilot is installed and signed in.'
		);
	});

	it('handles vscode language model errors gracefully', async () => {
		const lmError = new vscode.LanguageModelError('rate limited');
		Object.defineProperty(lmError, 'code', { value: '429' });
		const sendRequest = jest.fn().mockRejectedValue(lmError);
		(vscode.lm.selectChatModels as jest.Mock).mockResolvedValue([
			{ sendRequest },
		]);

		const markdown = jest.fn();
		const stream = { markdown } as unknown as vscode.ChatResponseStream;
		const token = {
			isCancellationRequested: false,
		} as vscode.CancellationToken;

		await sendSkillRequest('system', 'user', stream, token);

		expect(markdown).toHaveBeenCalledWith('**Error:** rate limited (429)');
	});
});

describe('createSkillHandler', () => {
	it('builds context-aware user message before sending request', async () => {
		(
			vscode.workspace as unknown as { workspaceFolders: unknown[] }
		).workspaceFolders = [{ uri: { path: '/repo' } }];
		(vscode.workspace.fs.readFile as jest.Mock).mockImplementation(
			async (uri: { path: string }) => {
				if (uri.path.endsWith('/tasks/todo.md')) {
					return Buffer.from('- [ ] Task X', 'utf8');
				}
				throw new Error('ENOENT');
			}
		);

		const sendRequest = jest
			.fn()
			.mockResolvedValue({ text: asyncTextStream(['done']) });
		(vscode.lm.selectChatModels as jest.Mock).mockResolvedValue([
			{ sendRequest },
		]);

		const handler = createSkillHandler('SYSTEM PROMPT');
		const stream = {
			markdown: jest.fn(),
		} as unknown as vscode.ChatResponseStream;
		const token = {
			isCancellationRequested: false,
		} as vscode.CancellationToken;

		await handler(
			{ prompt: 'implement now' } as unknown as vscode.ChatRequest,
			{
				history: [{ command: 'plan', prompt: 'break into tasks' }],
			} as unknown as vscode.ChatContext,
			stream,
			token
		);

		expect(sendRequest).toHaveBeenCalledTimes(1);
		const messages = sendRequest.mock.calls[0][0] as Array<{
			content: string;
		}>;
		expect(messages[0].content).toContain('SYSTEM PROMPT');
		expect(messages[1].content).toContain('implement now');
		expect(messages[1].content).toContain('## Recent Conversation Context');
		expect(messages[1].content).toContain('break into tasks');
		expect(messages[1].content).toContain('## Workspace Planning Context');
		expect(messages[1].content).toContain('Task X');
	});
});
