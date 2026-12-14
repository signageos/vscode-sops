import * as assert from 'assert';
import * as childProcess from 'child_process';
import * as fs from 'fs-extra';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

const json = '{"value":"fixture","sops":{"version":"0-synthetic"}}';
const yaml = 'value: fixture\nsops:\n  version: 0-synthetic\n';
const flat = 'value=fixture\nsops_version=0-synthetic\n';
const ini = 'value=fixture\n\n[sops]\nversion=0-synthetic\n';
const clear = 'synthetic cleartext';
const updated = 'synthetic encrypted update';
const closeAll = 'workbench.action.closeAllEditors';

async function waitFor(condition: () => boolean | Promise<boolean>, message: string) {
	const deadline = Date.now() + (process.env.CI ? 30000 : 5000);
	while (!await condition()) {
		assert.ok(Date.now() < deadline, message);
		await new Promise(resolve => setTimeout(resolve, 20));
	}
}

suite('SOPS format through editor open and save', function () {
	this.timeout(process.env.CI ? 120000 : 15000);

	suiteSetup(async () => {
		const extension = vscode.extensions.getExtension('signageos.signageos-vscode-sops');
		assert.ok(extension);
		await extension?.activate();
		await waitFor(async () => (await vscode.commands.getCommands()).includes('sops.toggle_original_file'), 'SOPS did not activate');
	});

	for (const { name, language, format, fixture, override, retry } of [
		{ name: 'retry.json', language: 'jsonc', format: 'json', fixture: json, retry: true },
		{ name: 'sample.json', language: 'jsonc', format: 'json', fixture: json },
		{ name: 'sample.yml', language: 'plaintext', format: 'yaml', fixture: yaml },
		{ name: '.env.synthetic', language: 'plaintext', format: 'dotenv', fixture: flat },
		{ name: 'sample.properties', language: 'plaintext', format: 'ini', fixture: ini },
		{ name: 'alias.sopsfixture', language: 'jsonc', format: 'json', fixture: json },
		{ name: 'fallback.sopsfixture', language: 'plaintext', format: 'binary', fixture: json },
		{ name: 'override.json', language: 'jsonc', format: 'yaml', fixture: yaml, override: 'yaml' },
	]) {
		test(`${name} (${language}${override ? `, override ${override}` : ''}) uses ${format} for open and save`, async () => {
			await vscode.commands.executeCommand(closeAll);
			const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-sops-format-'));
			const encryptedPath = path.join(directory, name);
			const decryptedPath = path.join(directory, `.decrypted~${name}`);
			const configuration = vscode.workspace.getConfiguration('sops', vscode.Uri.file(encryptedPath));
			const previous = configuration.inspect<string>('format')?.globalValue;
			const calls: string[][] = [];
			const originalSpawn = Object.getOwnPropertyDescriptor(childProcess, 'spawnSync');
			assert.ok(originalSpawn);
			Object.defineProperty(childProcess, 'spawnSync', {
				...originalSpawn,
				value: (_command: string, args: string[]): childProcess.SpawnSyncReturns<Buffer> => {
					calls.push(args);
					const decrypt = args.includes('--decrypt');
					if (!decrypt && retry && calls.filter(call => !call.includes('--decrypt')).length === 1) {
						return { pid: 1, status: 1, signal: null, stdout: Buffer.alloc(0), stderr: Buffer.from('synthetic failure'), output: [] };
					}
					if (!decrypt) {
						fs.writeFileSync(args[args.length - 1], updated);
					}
					return { pid: 1, status: 0, signal: null, stdout: Buffer.from(decrypt ? clear : ''), stderr: Buffer.alloc(0), output: [] };
				},
			});

			try {
				if (override) {
					await configuration.update('format', override, vscode.ConfigurationTarget.Global);
				}
				await fs.writeFile(encryptedPath, fixture);
				const document = await vscode.workspace.openTextDocument(encryptedPath);
				const associated = await vscode.languages.setTextDocumentLanguage(document, language);
				await vscode.window.showTextDocument(associated, { preview: false });
				await waitFor(() => vscode.window.activeTextEditor?.document.fileName === decryptedPath, 'Decrypted editor did not open');
				const decrypted = vscode.window.activeTextEditor;
				assert.ok(decrypted);
				if (!decrypted) {
					throw new Error('Expected decrypted editor');
				}
				assert.strictEqual(decrypted.document.getText(), clear);
				assert.strictEqual(await fs.readFile(encryptedPath, 'utf8'), fixture);
				assert.ok(calls.length > 0 && calls.every(args => args.includes('--decrypt')));
				assert.ok(await decrypted.edit(edit => edit.insert(new vscode.Position(0, 0), 'edited ')));
				assert.ok(await decrypted.document.save());
				if (retry) {
					await waitFor(() => calls.some(args => !args.includes('--decrypt')), 'Encryption did not run');
					const sentinel = path.join(directory, '.decrypted~sentinel');
					await fs.writeFile(sentinel, clear);
					await vscode.window.showTextDocument(vscode.Uri.file(sentinel), { preview: false });
					await vscode.commands.executeCommand(closeAll);
					await waitFor(() => !fs.existsSync(sentinel), 'Cleanup did not run');
					assert.strictEqual(await fs.readFile(encryptedPath, 'utf8'), fixture);
					assert.strictEqual(await fs.readFile(decryptedPath, 'utf8'), `edited ${clear}`);
					const reopened = await vscode.window.showTextDocument(vscode.Uri.file(decryptedPath));
					assert.ok(await reopened.edit(edit => edit.insert(new vscode.Position(0, 0), 'retry ')));
					assert.ok(await reopened.document.save());
				}
				await waitFor(async () => await fs.readFile(encryptedPath, 'utf8') === updated, 'Encrypted original did not update');
				assert.strictEqual(calls.filter(args => !args.includes('--decrypt')).length, retry ? 2 : 1);
				if (retry) {
					await vscode.commands.executeCommand(closeAll);
					await waitFor(() => !fs.existsSync(decryptedPath), 'Retry did not restore cleanup');
				}
				for (const args of calls) {
					assert.strictEqual(args[args.indexOf('--input-type') + 1], format);
					assert.strictEqual(args[args.indexOf('--output-type') + 1], format);
				}
			} finally {
				await vscode.commands.executeCommand(closeAll);
				if (originalSpawn) {
					Object.defineProperty(childProcess, 'spawnSync', originalSpawn);
				}
				if (override) {
					await configuration.update('format', previous, vscode.ConfigurationTarget.Global);
				}
				await fs.remove(directory);
			}
		});
	}
});

suite('SOPS CLI round trips in the Extension Host', function () {
	this.timeout(process.env.CI ? 120000 : 15000);

	for (const { name, format, encryptTypes, metadata, direct } of [
		{ name: '.env.local', format: 'binary', encryptTypes: [], metadata: /^\s*"data": "ENC\[/m, direct: true },
		{ name: '.env.local', format: 'binary', encryptTypes: [], metadata: /^\s*"data": "ENC\[/m },
		{ name: '.env.local', format: 'dotenv', encryptTypes: ['--input-type', 'dotenv', '--output-type', 'dotenv'], metadata: /^sops_version=/m },
		{ name: 'fixture.ini', format: 'ini', encryptTypes: [], metadata: /^\[sops\]\r?$/m },
	]) {
		test(`${name} (${format}) ${direct ? 'opens directly' : 'auto-opens'} and saves with real SOPS`, async function () {
			const sops = process.env.VSCODE_SOPS_TEST_BIN;
			if (!sops && !process.env.CI) {
				this.skip();
				return;
			}
			if (!sops) {
				throw new Error('VSCODE_SOPS_TEST_BIN is required in CI');
			}
			const extension = vscode.extensions.getExtension('signageos.signageos-vscode-sops');
			assert.ok(extension);
			await extension?.activate();
			await vscode.commands.executeCommand(closeAll);
			const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-sops-cli-'));
			const encryptedPath = path.join(directory, name);
			const decryptedPath = path.join(directory, `.decrypted~${name}`);
			const keyFile = path.join(directory, 'fixture.agekey');
			const configuration = vscode.workspace.getConfiguration('sops');
			const previousBin = configuration.inspect<string>('binPath')?.globalValue;
			const previousKey = configuration.inspect<string>('defaults.ageKeyFile')?.globalValue;
			const env = { PATH: process.env.PATH, HOME: directory, XDG_CONFIG_HOME: directory, SOPS_AGE_KEY_FILE: keyFile };
			const run = (command: string, args: string[]) => childProcess.execFileSync(command, args, {
				cwd: directory, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
			});

			try {
				run('age-keygen', ['-o', keyFile]);
				const recipient = run('age-keygen', ['-y', keyFile]).trim();
				await configuration.update('binPath', sops, vscode.ConfigurationTarget.Global);
				await configuration.update('defaults.ageKeyFile', keyFile, vscode.ConfigurationTarget.Global);
				await fs.writeFile(encryptedPath, 'FIXTURE=synthetic-before\n');
				const fixture = run(sops, ['--encrypt', '--age', recipient, ...encryptTypes, name]);
				assert.ok(metadata.test(fixture), `Expected ${format} metadata before opening`);
				await fs.writeFile(encryptedPath, fixture);
				if (direct) {
					await fs.writeFile(decryptedPath, run(sops, ['--decrypt', name]), { mode: 0o600 });
				}
				const document = await vscode.workspace.openTextDocument(direct ? decryptedPath : encryptedPath);
				const associated = await vscode.languages.setTextDocumentLanguage(document, 'plaintext');
				await vscode.window.showTextDocument(associated, { preview: false });
				await waitFor(() => vscode.window.activeTextEditor?.document.fileName === decryptedPath, 'Decrypted editor did not auto-open');
				const decrypted = vscode.window.activeTextEditor;
				if (!decrypted) {
					throw new Error('Expected decrypted editor');
				}
				const before = decrypted.document.getText();
				assert.ok(/^FIXTURE\s*=\s*synthetic-before/m.test(before));
				assert.strictEqual(await fs.readFile(encryptedPath, 'utf8'), fixture);
				const offset = before.indexOf('synthetic-before');
				const range = new vscode.Range(decrypted.document.positionAt(offset), decrypted.document.positionAt(offset + 'synthetic-before'.length));
				assert.ok(await decrypted.edit(edit => edit.replace(range, 'synthetic-after')));
				assert.ok(await decrypted.document.save());
				await waitFor(async () => await fs.readFile(encryptedPath, 'utf8') !== fixture, 'Encrypted original did not update');
				const saved = await fs.readFile(encryptedPath, 'utf8');
				assert.ok(metadata.test(saved), `Expected ${format} metadata after saving`);
				assert.ok(!saved.includes('synthetic-after'));
				const plaintext = run(sops, ['--decrypt', '--input-type', format, '--output-type', format, name]);
				assert.ok(/^FIXTURE\s*=\s*synthetic-after\s*$/.test(plaintext));
				await vscode.commands.executeCommand(closeAll);
				await waitFor(() => !fs.existsSync(decryptedPath), 'Saved temporary file was not cleaned up');
			} finally {
				await vscode.commands.executeCommand(closeAll);
				await configuration.update('defaults.ageKeyFile', previousKey, vscode.ConfigurationTarget.Global);
				await configuration.update('binPath', previousBin, vscode.ConfigurationTarget.Global);
				await fs.remove(directory);
			}
		});
	}
});
