import * as fs from 'fs-extra';
import * as path from 'path';

import { runTests } from 'vscode-test';

async function main() {
	try {
		// The folder containing the Extension Manifest package.json
		// Passed to `--extensionDevelopmentPath`
		const extensionDevelopmentPath = path.resolve(__dirname, '../../');

		// The path to test runner
		// Passed to --extensionTestsPath
		const extensionTestsPath = path.resolve(__dirname, './suite/index');

		const userDataDir = path.join(extensionDevelopmentPath, '.vscode-test/user-data');
		if (process.env.CI) {
			await fs.outputJson(path.join(userDataDir, 'User/settings.json'), { 'update.mode': 'none' });
		}

		// Download VS Code, unzip it and run the integration test
		await runTests({
			extensionDevelopmentPath,
			extensionTestsPath,
			...(process.env.CI ? {
				version: '1.85.2',
				launchArgs: [
					'--disable-dev-shm-usage',
					'--disable-extensions',
					'--disable-gpu',
					'--skip-welcome',
					'--skip-release-notes',
					'--user-data-dir', userDataDir,
					'--extensions-dir', path.join(extensionDevelopmentPath, '.vscode-test/extensions'),
				],
			} : {}),
		});
	} catch (err) {
		console.error('Failed to run tests');
		process.exit(1);
	}
}

main();
