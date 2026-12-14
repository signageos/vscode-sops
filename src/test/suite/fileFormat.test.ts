import * as assert from 'assert';
import { detectFileFormat } from '../../fileFormat';

suite('SOPS file format detection', () => {
	for (const [fileName, languageId, expected] of [
		['secrets.json', 'jsonc', 'json'],
		['secrets.json', 'yaml', 'json'],
		['secrets.jsonc', 'plaintext', 'json'],
		['secrets.json5', 'plaintext', 'json'],
		['secrets.yml', 'dockercompose', 'yaml'],
		['secrets.yaml', 'jsonc', 'yaml'],
		['SECRETS.YML', 'plaintext', 'yaml'],
		['.env', 'plaintext', 'dotenv'],
		['.env.local', 'plaintext', 'dotenv'],
		['secrets.env', 'plaintext', 'dotenv'],
		['/project/.decrypted~.env', 'plaintext', 'dotenv'],
		['C:\\project\\.env', 'plaintext', 'dotenv'],
		['secrets.ini', 'plaintext', 'ini'],
		['secrets.properties', 'plaintext', 'ini'],
		['secrets.unknown', 'jsonc', 'json'],
		['secrets.unknown', 'json5', 'json'],
		['secrets.unknown', 'yaml', 'yaml'],
		['secrets.unknown', 'dockercompose', 'yaml'],
		['secrets.unknown', 'github-actions-workflow', 'yaml'],
		['secrets.unknown', 'ansible', 'yaml'],
		['secrets.unknown', 'dotenv', 'dotenv'],
		['secrets.unknown', 'properties', 'ini'],
		['secrets.unknown', 'ini', 'ini'],
		['secrets.unknown', 'unknown', 'binary'],
		['secrets', 'unknown', 'binary'],
		['secrets.txt', 'json', 'json'],
		['secrets.bin', 'json', 'json'],
		['.env.production.json', 'dotenv', 'json'],
		['secrets.unknown', 'plaintext', 'binary'],
	]) {
		test(`${fileName} with ${languageId} uses ${expected}`, () => {
			assert.strictEqual(detectFileFormat({ fileName, languageId }), expected);
		});
	}

	for (const configuredFormat of ['json', 'yaml', 'dotenv', 'ini', 'binary']) {
		test(`explicit ${configuredFormat} overrides filename and language`, () => {
			assert.strictEqual(detectFileFormat({
				fileName: 'secrets.json',
				languageId: 'yaml',
				configuredFormat,
			}), configuredFormat);
		});
	}

	for (const configuredFormat of ['auto', undefined, 'unknown', null, 42]) {
		test(`configuration ${configuredFormat} leaves automatic detection enabled`, () => {
			assert.strictEqual(detectFileFormat({
				fileName: 'secrets.json',
				languageId: 'yaml',
				configuredFormat,
			}), 'json');
		});
	}
});
