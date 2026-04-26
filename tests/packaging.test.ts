import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('packaging configuration', () => {
	const rootDir = resolve(__dirname, '..');
	const packageJsonPath = resolve(rootDir, 'package.json');
	const vscodeIgnorePath = resolve(rootDir, '.vscodeignore');

	function getIgnoreRules(): string[] {
		return readFileSync(vscodeIgnorePath, 'utf8')
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => Boolean(line) && !line.startsWith('#'));
	}

	it('keeps extension main entrypoint in out/extension.js', () => {
		const packageJson = JSON.parse(
			readFileSync(packageJsonPath, 'utf8')
		) as {
			main: string;
		};

		expect(packageJson.main).toBe('./out/extension.js');
	});

	it('does not ignore the out directory needed by the entrypoint', () => {
		const rules = getIgnoreRules();

		expect(rules).not.toContain('out');
		expect(rules).not.toContain('out/');
		expect(rules).not.toContain('out/**');
	});

	it('has compiled entrypoint present before packaging', () => {
		const packageJson = JSON.parse(
			readFileSync(packageJsonPath, 'utf8')
		) as {
			main: string;
		};
		const compiledEntrypoint = resolve(
			rootDir,
			packageJson.main.replace(/^\.\//, '')
		);

		expect(existsSync(compiledEntrypoint)).toBe(true);
	});
});
