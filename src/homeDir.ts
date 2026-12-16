import * as os from 'os';
import * as path from 'path';

/**
 * Expands a leading `~` to the user's home directory.
 *
 * Configured paths are passed to `sops` via environment variables (e.g. `SOPS_AGE_KEY_FILE`)
 * or to `child_process.spawnSync` without a shell, so nothing else expands `~` for us.
 */
export function expandHomeDir(filePath: string, homeDir: string = os.homedir()): string {
	if (filePath === '~' || filePath.startsWith('~/') || filePath.startsWith(`~${path.sep}`)) {
		return path.join(homeDir, filePath.slice(1));
	}
	return filePath;
}
