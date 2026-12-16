import * as assert from 'assert';
import * as path from 'path';
import { expandHomeDir } from '../../homeDir';

suite('Home directory expansion', () => {
	const home = path.join(path.sep, 'home', 'user');

	for (const [input, expected] of [
		['~', home],
		['~/.config/sops/age/keys.txt', path.join(home, '.config', 'sops', 'age', 'keys.txt')],
		// `\` is only a path separator on Windows; elsewhere it is a valid file name character.
		['~\\.config\\keys.txt', path.sep === '\\' ? path.join(home, '.config', 'keys.txt') : '~\\.config\\keys.txt'],
		['/etc/sops/keys.txt', '/etc/sops/keys.txt'],
		['./keys.txt', './keys.txt'],
		['keys.txt', 'keys.txt'],
		['~user/keys.txt', '~user/keys.txt'],
		['dir/~/keys.txt', 'dir/~/keys.txt'],
		['', ''],
	]) {
		test(`${JSON.stringify(input)} expands to ${JSON.stringify(expected)}`, () => {
			assert.strictEqual(expandHomeDir(input, home), expected);
		});
	}
});
