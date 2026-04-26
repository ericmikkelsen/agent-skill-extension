import * as vscode from 'vscode';

type SkillHandler = (
	request: vscode.ChatRequest,
	context: vscode.ChatContext,
	stream: vscode.ChatResponseStream,
	token: vscode.CancellationToken
) => Promise<vscode.ChatResult>;

const CONTEXT_FILE_PATHS = [
	'tasks/todo.md',
	'tasks/plan.md',
	'SPEC.md',
	'STORY.md',
];
const MAX_CONTEXT_FILE_CHARS = 4000;

/**
 * Sends a request to the best available Copilot language model, streaming the
 * response back to the chat participant response stream.
 *
 * @param systemPrompt - The skill instructions to inject as the system message.
 * @param userMessage  - The user's message / prompt from the chat request.
 * @param stream       - The chat response stream to write output to.
 * @param token        - Cancellation token.
 */
export async function sendSkillRequest(
	systemPrompt: string,
	userMessage: string,
	stream: vscode.ChatResponseStream,
	token: vscode.CancellationToken
): Promise<vscode.ChatResult> {
	const models = await vscode.lm.selectChatModels({
		vendor: 'copilot',
		family: 'gpt-4o',
	});

	// Fall back to any available Copilot model if gpt-4o is not available.
	const model =
		models[0] ??
		(await vscode.lm.selectChatModels({ vendor: 'copilot' }))[0];

	if (!model) {
		stream.markdown(
			'**Error:** No Copilot language model available. Make sure GitHub Copilot is installed and signed in.'
		);
		return {};
	}

	// Send the skill instructions as a separate User message so that user input
	// is isolated in its own message object and cannot interfere with the
	// injected instructions (prompt-injection mitigation).
	const messages: vscode.LanguageModelChatMessage[] = [
		vscode.LanguageModelChatMessage.User(systemPrompt),
		vscode.LanguageModelChatMessage.User(userMessage),
	];

	try {
		const response = await model.sendRequest(messages, {}, token);

		for await (const fragment of response.text) {
			if (token.isCancellationRequested) {
				break;
			}
			stream.markdown(fragment);
		}
	} catch (err) {
		if (err instanceof vscode.LanguageModelError) {
			stream.markdown(`**Error:** ${err.message} (${err.code})`);
		} else {
			throw err;
		}
	}

	return {};
}

function normalizeWhitespace(value: string): string {
	return value.replace(/\s+/g, ' ').trim();
}

function stringValue(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function extractText(value: unknown, depth = 0): string {
	if (depth > 3 || value == null) {
		return '';
	}

	if (typeof value === 'string') {
		return value.trim();
	}

	if (Array.isArray(value)) {
		return value
			.map((item) => extractText(item, depth + 1))
			.filter((item) => Boolean(item))
			.join(' ')
			.trim();
	}

	if (typeof value !== 'object') {
		return '';
	}

	const record = value as Record<string, unknown>;
	const preferred = [
		'prompt',
		'text',
		'value',
		'content',
		'message',
		'parts',
	];

	const prioritized = preferred
		.map((key) => extractText(record[key], depth + 1))
		.filter((item) => Boolean(item));

	if (prioritized.length > 0) {
		return prioritized.join(' ').trim();
	}

	const fallback = Object.values(record)
		.map((item) => extractText(item, depth + 1))
		.filter((item) => Boolean(item));

	return fallback.join(' ').trim();
}

function extractPrompt(record: Record<string, unknown>): string {
	const candidates = [
		record.prompt,
		(record.request as Record<string, unknown> | undefined)?.prompt,
		(record.userPrompt as Record<string, unknown> | undefined)?.value,
		(record.message as Record<string, unknown> | undefined)?.text,
		record.text,
		record.value,
		record.content,
		record.parts,
	];

	for (const candidate of candidates) {
		const text = extractText(candidate);
		if (text) {
			return text;
		}
	}

	return '';
}

function isMissingFileError(err: unknown): boolean {
	const message = err instanceof Error ? err.message.toLowerCase() : '';
	if (!message) {
		return false;
	}

	return (
		message.includes('file not found') ||
		message.includes('no such file') ||
		message.includes('enoent')
	);
}

function formatTurn(turn: unknown, index: number): string {
	if (!turn || typeof turn !== 'object') {
		return '';
	}

	const record = turn as Record<string, unknown>;
	const command = stringValue(record.command);
	const prompt = extractPrompt(record);

	if (!prompt) {
		return '';
	}

	const label = command ? `${index + 1}. /${command}` : `${index + 1}.`;
	return `${label} ${normalizeWhitespace(prompt)}`;
}

function formatHistory(context: vscode.ChatContext): string {
	const history = (context as unknown as { history?: unknown[] }).history;
	if (!Array.isArray(history) || history.length === 0) {
		return '';
	}

	const formatted = history
		.slice(-8)
		.map((turn, index) => formatTurn(turn, index))
		.filter((entry) => Boolean(entry));

	if (formatted.length === 0) {
		return '';
	}

	return ['## Recent Conversation Context', ...formatted].join('\n');
}

async function readWorkspaceContextFiles(): Promise<string> {
	const workspaceFolders = vscode.workspace.workspaceFolders;
	if (!workspaceFolders || workspaceFolders.length === 0) {
		return '';
	}

	const sections: string[] = [];
	const warnings: string[] = [];
	for (const relativePath of CONTEXT_FILE_PATHS) {
		let found = false;
		for (const root of workspaceFolders) {
			const fileUri = vscode.Uri.joinPath(root.uri, relativePath);
			try {
				const bytes = await vscode.workspace.fs.readFile(fileUri);
				const content = new TextDecoder().decode(bytes).trim();
				if (!content) {
					continue;
				}

				const truncated =
					content.length > MAX_CONTEXT_FILE_CHARS
						? `${content.slice(0, MAX_CONTEXT_FILE_CHARS)}\n...(truncated)`
						: content;
				sections.push(`### ${relativePath}\n${truncated}`);
				found = true;
				break;
			} catch (err) {
				if (!isMissingFileError(err)) {
					warnings.push(
						`${relativePath}: ${err instanceof Error ? err.message : 'unknown error'}`
					);
				}
			}
		}

		if (found) {
			continue;
		}
	}

	if (warnings.length > 0) {
		console.warn(
			`agent-skills: failed to read some planning context files: ${warnings.join(' | ')}`
		);
	}

	if (sections.length === 0) {
		return '';
	}

	return ['## Workspace Planning Context', ...sections].join('\n\n');
}

/**
 * Builds the user message from the current prompt plus available conversation
 * and workspace planning context so slash commands stay stateful.
 */
export async function buildUserMessage(
	request: vscode.ChatRequest,
	context: vscode.ChatContext
): Promise<string> {
	const parts: string[] = [];

	if (request.prompt.trim()) {
		parts.push(request.prompt.trim());
	}

	const historyContext = formatHistory(context);
	if (historyContext) {
		parts.push(historyContext);
	}

	const fileContext = await readWorkspaceContextFiles();
	if (fileContext) {
		parts.push(fileContext);
	}

	return parts.join('\n\n') || '(no additional context provided)';
}

/**
 * Creates a standard slash-command handler that forwards the user prompt
 * with a fixed system prompt through the shared LM request pipeline.
 */
export function createSkillHandler(systemPrompt: string): SkillHandler {
	return async (
		request: vscode.ChatRequest,
		context: vscode.ChatContext,
		stream: vscode.ChatResponseStream,
		token: vscode.CancellationToken
	): Promise<vscode.ChatResult> => {
		const userMessage = await buildUserMessage(request, context);
		return sendSkillRequest(systemPrompt, userMessage, stream, token);
	};
}
