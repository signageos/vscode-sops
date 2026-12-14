import * as assert from 'assert';
import * as fs from 'fs-extra';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

const toggleCommand = 'sops.toggle_original_file';
const closeAll = 'workbench.action.closeAllEditors';
const supportsTabCloseEvents = 'tabGroups' in vscode.window;

async function waitFor(condition: () => boolean | Promise<boolean>, message: string) {
	const deadline = Date.now() + (process.env.CI ? 30000 : 5000);
	while (!await condition()) {
		assert.ok(Date.now() < deadline, message);
		await new Promise(resolve => setTimeout(resolve, 20));
	}
}

async function open(file: string) {
	await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
	assert.strictEqual(vscode.window.activeTextEditor?.document.uri.fsPath, file);
}

suite('Decrypted temporary file cleanup', function () {
	this.timeout(process.env.CI ? 120000 : 15000);
	let directory: string;

	suiteSetup(async () => {
		const extension = vscode.extensions.getExtension('signageos.signageos-vscode-sops');
		assert.ok(extension);
		await extension?.activate();
		await waitFor(async () => (await vscode.commands.getCommands()).includes(toggleCommand), 'SOPS toggle was not registered');
	});

	setup(async () => {
		await vscode.commands.executeCommand(closeAll);
		directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-sops-cleanup-'));
	});

	teardown(async () => {
		await vscode.commands.executeCommand(closeAll);
		await fs.remove(directory);
	});

	async function fixture(name: string, contents = 'synthetic fixture') {
		const file = path.join(directory, name);
		await fs.outputFile(file, contents);
		return file;
	}

	test('deletes the decrypted file when the last editor closes, not the original', async function () {
		if (!supportsTabCloseEvents) {
			this.skip(); // The legacy host does not report tab closure until the document is disposed.
		}
		const original = await fixture('original.md', 'dummy encrypted original');
		const decrypted = await fixture('.decrypted~original.md');
		await open(decrypted);
		await vscode.commands.executeCommand(closeAll);
		await waitFor(() => !vscode.window.activeTextEditor, 'Expected no active editor');
		await waitFor(async () => !await fs.pathExists(decrypted), 'Closed decrypted file was not deleted');
		assert.strictEqual(await fs.readFile(original, 'utf8'), 'dummy encrypted original');
	});

	test('retains a failed deletion for retry and forgets successful and absent paths', async function () {
		if (process.platform === 'win32' || process.getuid?.() === 0) {
			this.skip(); // This test uses Unix directory permissions to force a real delete failure.
		}
		const unrelated = await fixture('unrelated.md');
		const finishCleanup = () => supportsTabCloseEvents ? vscode.commands.executeCommand(closeAll) : open(unrelated);
		const blocked = await fixture('blocked/.decrypted~blocked.md');
		const absent = await fixture('.decrypted~absent.md');
		const removed = await fixture('.decrypted~removed.md');
		await open(blocked);
		await open(absent);
		await open(removed);
		await fs.unlink(absent);
		await fs.chmod(path.dirname(blocked), 0o555);
		try {
			await finishCleanup();
			await waitFor(async () => !await fs.pathExists(removed), 'Cleanup stopped after a failure');
			assert.ok(await fs.pathExists(blocked), 'Expected deletion to be denied');
		} finally {
			await fs.chmod(path.dirname(blocked), 0o755);
		}

		await fs.writeFile(absent, 'new, untracked fixture');
		await fs.writeFile(removed, 'new, untracked fixture');
		const marker = await fixture('.decrypted~marker.md');
		await open(marker);
		await finishCleanup();
		await waitFor(async () => !await fs.pathExists(marker), 'Retry pass did not finish');
		assert.ok(!await fs.pathExists(blocked), 'Failed deletion was not retried');
		assert.strictEqual(await fs.readFile(absent, 'utf8'), 'new, untracked fixture');
		assert.strictEqual(await fs.readFile(removed, 'utf8'), 'new, untracked fixture');
	});

	test('retains the pair when toggling and cleans up on an unrelated switch', async () => {
		const original = await fixture('original.md', 'dummy encrypted original');
		const decrypted = await fixture('.decrypted~original.md');
		const unrelated = await fixture('unrelated.md');
		await open(decrypted);
		await vscode.commands.executeCommand(toggleCommand);
		await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === original, 'Toggle did not open original');
		assert.ok(await fs.pathExists(decrypted));
		await vscode.commands.executeCommand(toggleCommand);
		await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === decrypted, 'Toggle did not open decrypted file');
		await open(unrelated);
		await waitFor(async () => !await fs.pathExists(decrypted), 'Switch did not delete decrypted file');
		assert.strictEqual(await fs.readFile(original, 'utf8'), 'dummy encrypted original');
	});

	test('deletes the decrypted file when its background tab closes', async function () {
		if (!supportsTabCloseEvents) {
			this.skip();
		}
		const original = await fixture('original.md', 'dummy encrypted original');
		const decrypted = await fixture('.decrypted~original.md');
		await open(decrypted);
		await open(original);
		// tabGroups is missing from the 1.50 typings.
		const { tabGroups } = vscode.window as any;
		const tab = tabGroups.all[0].tabs.find((t: any) => t.input.uri.fsPath === decrypted);
		await tabGroups.close(tab);
		assert.strictEqual(vscode.window.activeTextEditor?.document.uri.fsPath, original);
		await waitFor(async () => !await fs.pathExists(decrypted), 'Closed decrypted tab was not deleted');
		assert.strictEqual(await fs.readFile(original, 'utf8'), 'dummy encrypted original');
	});

	test('keeps a preview decrypted file when toggling', async () => {
		const original = await fixture('original.md', 'dummy encrypted original');
		const decrypted = await fixture('.decrypted~original.md');
		await vscode.window.showTextDocument(vscode.Uri.file(decrypted), { preview: true });
		await vscode.commands.executeCommand(toggleCommand);
		await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === original, 'Toggle did not open original');
		await new Promise(resolve => setTimeout(resolve, 250));
		assert.ok(await fs.pathExists(decrypted), 'Toggle deleted the decrypted file');
		await vscode.commands.executeCommand(toggleCommand);
		await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === decrypted, 'Toggle did not return to decrypted file');
	});

	test('keeps the decrypted file on webview focus and cleans up on a confirmed close or unrelated switch', async () => {
		const decrypted = await fixture('.decrypted~webview.md');
		await open(decrypted);
		const panel = vscode.window.createWebviewPanel('sopsTest', 'Synthetic non-text tab', vscode.ViewColumn.One);
		try {
			await waitFor(() => panel.active && !vscode.window.activeTextEditor, 'Webview did not take focus');
			await new Promise(resolve => setTimeout(resolve, 250));
			assert.ok(vscode.workspace.textDocuments.some(document => document.uri.fsPath === decrypted && !document.isClosed));
			assert.ok(await fs.pathExists(decrypted), 'Webview focus deleted the backing file');
			await vscode.commands.executeCommand(closeAll);
			if (!supportsTabCloseEvents) {
				assert.ok(await fs.pathExists(decrypted), 'Legacy host deleted a still-loaded document without knowing its tab closed');
				await open(await fixture('unrelated.md'));
			}
			await waitFor(async () => !await fs.pathExists(decrypted), 'Confirmed close or unrelated switch did not clean up');
		} finally {
			panel.dispose();
		}
	});

	test('keeps only the possible pair when its provider stat fails', async () => {
		const provider = syntheticFileSystem(directory);
		try {
			const unrelated = await fixture('.decrypted~other.md');
			const candidate = await fixture('.decrypted~focused.md');
			await fixture('focused.md');
			await open(unrelated);
			await vscode.window.showTextDocument(provider.uri('.decrypted~focused.md'), { preview: false });
			provider.blockStat(provider.uri('.decrypted~focused.md'));
			await vscode.window.showTextDocument(provider.uri('focused.md'), { preview: false });
			await waitFor(async () => !await fs.pathExists(unrelated), 'Stat failure blocked independent cleanup');
			assert.ok(await fs.pathExists(candidate), 'Stat failure was treated as absence for the possible pair');
		} finally {
			await vscode.commands.executeCommand(closeAll);
			provider.dispose();
		}
	});

	test('does not dispatch a queued deletion after the decrypted URI reopens', async () => {
		const provider = syntheticFileSystem(directory);
		const started = deferred();
		const release = deferred();
		const first = '.decrypted~first.md';
		const name = '.decrypted~queued.md';
		await fixture(first);
		const decrypted = await fixture(name);
		await fixture('queued.md');
		const unrelated = await fixture('unrelated.md');
		let queuedDeletes = 0;
		try {
			provider.watchDelete(async resource => {
				if (resource.path === `/${first}`) {
					started.resolve();
					await release.promise;
				}
				if (resource.path === `/${name}`) {
					queuedDeletes++;
				}
			});
			await vscode.window.showTextDocument(provider.uri(first), { preview: false });
			await vscode.window.showTextDocument(provider.uri(name), { preview: false });
			await open(unrelated);
			await started.promise;
			await vscode.window.showTextDocument(provider.uri('queued.md'), { preview: false });
			await vscode.commands.executeCommand(toggleCommand);
			assert.strictEqual(vscode.window.activeTextEditor?.document.uri.toString(), provider.uri(name).toString());
			release.resolve();
			// Drain the queued pass, then verify a subsequent unrelated switch still cleans up.
			await waitFor(async () => !await fs.pathExists(path.join(directory, first)), 'First deletion did not complete');
			await new Promise(resolve => setTimeout(resolve, 250));
			assert.strictEqual(queuedDeletes, 0);
			assert.ok(await fs.pathExists(decrypted));
			await open(unrelated);
			await waitFor(async () => !await fs.pathExists(decrypted), 'Reopened URI was no longer tracked');
			assert.strictEqual(queuedDeletes, 1);
		} finally {
			release.resolve();
			await vscode.commands.executeCommand(closeAll);
			provider.dispose();
		}
	});

	test('retries deferred cleanup when the open guard releases without another editor event', async () => {
		const provider = syntheticFileSystem(directory);
		const started = deferred();
		const release = deferred();
		const name = '.decrypted~deferred.md';
		const decrypted = await fixture(name);
		const marker = await fixture('.decrypted~marker.md');
		const unrelated = await fixture('unrelated.md');
		await fixture('deferred.md');
		let toggle: Promise<void> | undefined;
		try {
			await vscode.window.showTextDocument(provider.uri(name), { preview: false });
			await open(marker);
			const statusChecked = deferred();
			let pairChecks = 0;
			provider.watchStat(async resource => {
				if (resource.path === `/${name}` && ++pairChecks === 2) {
					statusChecked.resolve();
				}
			});
			await vscode.window.showTextDocument(provider.uri('deferred.md'), { preview: false });
			// The editor change probes the pair for cleanup, then again for the status bar.
			await statusChecked.promise;
			provider.watchStat(async resource => {
				if (resource.path === `/${name}`) {
					provider.watchStat(undefined);
					started.resolve();
					await release.promise;
					throw vscode.FileSystemError.Unavailable(resource);
				}
			});
			toggle = assert.rejects(async () => vscode.commands.executeCommand(toggleCommand));
			await started.promise;
			await open(unrelated);
			await waitFor(async () => !await fs.pathExists(marker), 'Cleanup did not pass the guarded URI');
			assert.ok(await fs.pathExists(decrypted), 'Cleanup deleted the file while the guard was held');
			release.resolve();
			await toggle;
			await waitFor(async () => !await fs.pathExists(decrypted), 'Guard release did not resume cleanup');
			assert.strictEqual(vscode.window.activeTextEditor?.document.uri.fsPath, unrelated);
		} finally {
			release.resolve();
			await toggle?.catch(() => {});
			await vscode.commands.executeCommand(closeAll);
			provider.dispose();
		}
	});

	test('waits for an in-flight delete before toggling to the decrypted URI', async () => {
		const provider = syntheticFileSystem(directory);
		const started = deferred();
		const release = deferred();
		const name = '.decrypted~reopen.md';
		const decrypted = await fixture(name);
		const unrelated = await fixture('unrelated.md');
		await fixture('reopen.md');
		try {
			provider.watchDelete(async resource => {
				if (resource.path === `/${name}`) {
					started.resolve();
					await release.promise;
				}
			});
			await vscode.window.showTextDocument(provider.uri(name), { preview: false });
			await open(unrelated);
			await started.promise;
			const original = provider.uri('reopen.md');
			await vscode.window.showTextDocument(original, { preview: false });
			const toggle = vscode.commands.executeCommand(toggleCommand);
			await new Promise(resolve => setTimeout(resolve, 250));
			assert.strictEqual(vscode.window.activeTextEditor?.document.uri.toString(), original.toString(), 'Toggle opened the file while delete was pending');
			release.resolve();
			await toggle;
			await waitFor(async () => !await fs.pathExists(decrypted), 'Delayed delete did not complete');
			assert.strictEqual(vscode.window.activeTextEditor?.document.uri.toString(), original.toString(), 'Toggle reopened a missing backing file');
			await fs.writeFile(decrypted, 'fresh synthetic fixture');
			await vscode.commands.executeCommand(toggleCommand);
			await waitFor(() => vscode.window.activeTextEditor?.document.uri.toString() === provider.uri(name).toString(), 'Toggle did not reopen a present backing file');
			assert.strictEqual(await fs.readFile(decrypted, 'utf8'), 'fresh synthetic fixture');
		} finally {
			release.resolve();
			await vscode.commands.executeCommand(closeAll);
			provider.dispose();
		}
	});
});

function deferred() {
	let resolve = () => {};
	const promise = new Promise<void>(done => { resolve = done; });
	return { promise, resolve };
}

// No real providers or secrets: all I/O stays under the test's temporary directory.
function syntheticFileSystem(directory: string) {
	const scheme = 'sops-cleanup-test';
	const uri = (name: string) => vscode.Uri.parse(`${scheme}:/${name}`);
	const toPath = (resource: vscode.Uri) => path.join(directory, resource.path);
	const changes = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
	let blockedStat: string | undefined;
	let watchStat: ((resource: vscode.Uri) => Promise<void>) | undefined;
	let watchDelete: ((resource: vscode.Uri) => Promise<void>) | undefined;
	const registration = vscode.workspace.registerFileSystemProvider(scheme, {
		onDidChangeFile: changes.event,
		watch: () => new vscode.Disposable(() => {}),
		stat: async resource => {
			await watchStat?.(resource);
			if (resource.path === blockedStat) {
				throw vscode.FileSystemError.Unavailable(resource);
			}
			const file = toPath(resource);
			if (!await fs.pathExists(file)) {
				throw vscode.FileSystemError.FileNotFound(resource);
			}
			const stat = await fs.stat(file);
			return { type: stat.isDirectory() ? vscode.FileType.Directory : vscode.FileType.File, ctime: stat.ctimeMs, mtime: stat.mtimeMs, size: stat.size };
		},
		readFile: resource => fs.readFile(toPath(resource)),
		delete: async resource => {
			await watchDelete?.(resource);
			if (!await fs.pathExists(toPath(resource))) {
				throw vscode.FileSystemError.FileNotFound(resource);
			}
			await fs.unlink(toPath(resource));
		},
		readDirectory: () => [],
		createDirectory: () => { throw vscode.FileSystemError.NoPermissions(); },
		writeFile: () => { throw vscode.FileSystemError.NoPermissions(); },
		rename: () => { throw vscode.FileSystemError.NoPermissions(); },
	});
	return {
		uri,
		blockStat: (resource: vscode.Uri) => { blockedStat = resource.path; },
		watchStat: (watch: typeof watchStat) => { watchStat = watch; },
		watchDelete: (watch: (resource: vscode.Uri) => Promise<void>) => { watchDelete = watch; },
		dispose: () => { registration.dispose(); changes.dispose(); },
	};
}
