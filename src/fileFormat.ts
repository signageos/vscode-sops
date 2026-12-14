import * as path from 'path';

export type IFileFormat = 'yaml' | 'json' | 'ini' | 'dotenv' | 'binary';

function normalizeFormat(value: unknown): IFileFormat | undefined {
	switch (value) {
		case 'json':
		case 'jsonc':
		case 'json5':
			return 'json';
		case 'yaml':
		case 'yml':
		case 'dockercompose':
		case 'github-actions-workflow':
		case 'ansible':
			return 'yaml';
		case 'dotenv':
			return 'dotenv';
		case 'ini':
		case 'properties':
			return 'ini';
		case 'plaintext':
		case 'binary':
			return 'binary';
		default:
			return undefined;
	}
}

function isBinaryEnvelope(content: string): boolean {
	try {
		const envelope: { data?: unknown; sops?: { version?: unknown } } | null = JSON.parse(content);
		return typeof envelope?.data === 'string' && envelope.data.startsWith('ENC[')
			&& typeof envelope.sops?.version === 'string';
	} catch {
		return false;
	}
}

export function detectFileFormat({ fileName, languageId, configuredFormat, encryptedContent }: {
	fileName: string;
	languageId: string;
	configuredFormat?: unknown;
	encryptedContent?: string;
}): IFileFormat {
	const explicitFormat = normalizeFormat(configuredFormat);
	if (explicitFormat) {
		return explicitFormat;
	}

	const baseName = path.basename(fileName.replace(/\\/g, '/')).replace(/^\.decrypted~/, '').toLowerCase();
	const extension = path.extname(baseName);
	switch (extension) {
		case '.json':
		case '.jsonc':
		case '.json5':
			return 'json';
		case '.yaml':
		case '.yml':
			return 'yaml';
		case '.env':
			return 'dotenv';
		case '.ini':
		case '.properties':
			return 'ini';
		default:
			if (baseName === '.env' || baseName.startsWith('.env.')) {
				return encryptedContent && isBinaryEnvelope(encryptedContent) ? 'binary' : 'dotenv';
			}
			return normalizeFormat(languageId) || 'binary';
	}
}
