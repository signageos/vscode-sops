const manifest = require('../package.json');
const lock = require('../package-lock.json');

async function release() {
	const { CI_COMMIT_SHA: sha, CI_REPOSITORY_PUSH_TOKEN: token } = process.env;
	if (!token || !/^[0-9a-f]{40}$/.test(sha)) {
		throw new Error('An exact pipeline commit and a protected CI_REPOSITORY_PUSH_TOKEN are required');
	}

	const { version } = manifest;
	if (!/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(version)
		|| lock.version !== version || lock.packages[''].version !== version) {
		throw new Error('Package manifest and lockfile must agree on a stable version');
	}
	const [major, minor, patch] = version.split('.').map(BigInt);
	if (major === 0n && (minor < 9n || (minor === 9n && patch <= 4n))) {
		throw new Error('Use a new release version: releases through 0.9.4 are already reserved');
	}

	const tag = `v${version}`;
	const api = 'https://gitlab.com/api/v4/projects/17051281';
	const get = (path, options = {}) => fetch(`${api}/${path}`, {
		...options,
		headers: { 'PRIVATE-TOKEN': token, 'Content-Type': 'application/json' },
		redirect: 'error',
		signal: AbortSignal.timeout(30000),
	});

	const branch = await get('repository/branches/master');
	if (!branch.ok) {
		throw new Error(`Cannot verify protected master (HTTP ${branch.status})`);
	}
	const master = await branch.json();
	if (!master.default || !master.protected || master.commit.id !== sha) {
		throw new Error('Run the release job on the current protected master commit');
	}

	const exact = await get(`protected_tags/${tag}`);
	const protection = exact.status === 404 ? await get('protected_tags/v%2A') : exact;
	if (!protection.ok) {
		throw new Error(`Cannot verify protection for ${tag} (HTTP ${protection.status}); no tag was created`);
	}

	// A non-job API token uses GitLab's normal tag push events and protection checks.
	const created = await get('repository/tags', {
		method: 'POST',
		body: JSON.stringify({ tag_name: tag, ref: sha }),
	});
	if (created.status !== 201) {
		throw new Error(`GitLab did not confirm creation of ${tag} (HTTP ${created.status}); check the tag before retrying`);
	}
	const result = await created.json();
	if (result.name !== tag || result.commit.id !== sha || !result.protected) {
		throw new Error(`GitLab returned unexpected metadata for ${tag}; inspect the tag before retrying`);
	}
	console.log(`Created protected tag ${tag} at ${sha}; check its pipeline for both registry jobs`);
}

release().catch(error => {
	console.error(error.message);
	process.exitCode = 1;
});
