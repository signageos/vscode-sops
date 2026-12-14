# VSCode SOPS extension

## Info
The homepage of VSCode extension is located on https://github.com/signageos/vscode-sops

Extension for VSCode is available on market place https://marketplace.visualstudio.com/items?itemName=signageos.signageos-vscode-sops
Additionally, it's available on Open VSX market place https://open-vsx.org/extension/signageos/signageos-vscode-sops

## Features

VSCode extension with underlying [SOPS](https://github.com/mozilla/sops) supports:
- Realtime editing of encrypted `yaml`, `json`, `dotenv`, `plaintext`, `binary` and `ini` files in-place in your project.
- Create new encrypted yaml/json file using `.sops.yaml` config creation_rules if available.

This extension works with binaries `sops / age / ...` installed via [aquaproj/aqua](https://aquaproj.github.io/).

## Requirements

- Download and install SOPS from here: https://github.com/mozilla/sops/releases

*Make sure that `sops` is available in $PATH environment variable*

- Tutorial to SOPS: https://www.youtube.com/watch?v=V2PRhxphH2w
- *(optional)* For dotenv support install https://marketplace.visualstudio.com/items?itemName=mikestead.dotenv extension first

## Extension Settings
* `sops.enable`: enable/disable this extension (default: true)
* `sops.beta`: enable/disable beta release without reloading VSCode or enabling/disabling extensions (default: false)
* `sops.format`: Override input/output format with `json`, `yaml`, `dotenv`, `ini`, or `binary` (default: `auto`). Auto prefers known filenames, then language IDs, then binary. Existing `.env.*` files encrypted by SOPS as binary stay binary; dotenv-encrypted files stay dotenv. JSONC/JSON5 language modes use SOPS JSON, not comment/JSON5 syntax; YAML language variants use YAML, properties use INI, and plain text uses binary.
* `sops.binPath`: Path to SOPS binary (default: executables from `$PATH`)
* `sops.configPath`: Path (absolute or relative) to the configuration for this extension (empty: defaults to `.sopsrc` in root of project) See [Config file](#config-file) section.
* `sops.defaults.awsProfile`: Default AWS profile name which will be used for sops command `--aws-profile` (empty: defaults to environment variable `$AWS_PROFILE`)
* `sops.defaults.gcpCredentialsPath`: Default path used to find GCP credentials. Overrides the `$GOOGLE_APPLICATION_CREDENTIALS` environment variable (empty: defaults to environment variable `$GOOGLE_APPLICATION_CREDENTIALS`)
* `sops.defaults.ageKeyFile`: Default path used to find AGE key file. Overwrites the `$SOPS_AGE_KEY_FILE` environment variable (default: uses from environment variable `$SOPS_AGE_KEY_FILE`)
* `sops.creationEnabled`: enable/disable this extension to try encrypt files included in .sops.yaml path_regex when is not encrypted yet (default: false)
* `sops.ignoreMac`: enable/disable MAC verification
* `sops.macOnlyEncrypted`: compute MAC only over values which end up encrypted

## Config file
> Named `.sopsrc` in project root by default and is in YAML format.
```yaml
awsProfile: my-profile-1
gcpCredentialsPath: /home/user/Downloads/my-key.json
ageKeyFile: /home/user/age.txt
```

## Beta releases
The new features are published immediately into different extension package https://marketplace.visualstudio.com/items?itemName=signageos.signageos-vscode-sops-beta

The beta extension package is installed automatically and is disabled by default.

If you'd like to try new features, just enable configuration `"sops.beta": true` in global (or workspace) config file and changes are applied immediately.

You can switch beta configuration globally easily using commands `sops.enable_beta`/`sops.disable_beta`.

I recommend to have enabled beta release to test everything as soon as possible. If something went wrong in beta release, just easily rollback to `"sops.beta" false` and report an issue here: https://github.com/signageos/vscode-sops/issues

> The reason is that vscode doesn't support beta releases built-in. See and vote for https://github.com/microsoft/vscode/issues/15756

## SOPS differ
Optionally, you can add following file `.gitattributes` into your project
```
encrypted/*.{yaml,json,ini,env} diff=sopsdiffer
```
and run following command for global git settings
```sh
git config --global diff.sopsdiffer.textconv "sops -d --config /dev/null"
```
to see the git diff in decrypted format.

## Known Issues
See https://github.com/signageos/vscode-sops/issues

## GitLab releases

GitLab CI compiles, lints, runs VS Code Extension Host tests, and packages a VSIX in `build:package`. To try an MR build, download its artifact and use **Extensions: Install from VSIX**.

For a stable release, independently confirm the version is unused in GitLab, the Marketplace, and Open VSX. Merge the version bump in `package.json` and both version fields in `package-lock.json`, with the changelog. Then run `release:tag-new-version` from the successful protected `master` push pipeline. The job tags that exact commit without changing `master`. It refuses versions through `0.9.4`, which was already published despite the missing GitLab tag.

The job needs a masked, protected `CI_REPOSITORY_PUSH_TOKEN` with GitLab API access, permission to read tag protection and create the protected tag, and a protected tag rule named `v*` or matching the exact tag. The resulting protected stable tag pipeline checks the version and ancestry, rebuilds and tests the VSIX, and gives that same artifact to both registry jobs. They require masked, protected `VSCE_PAT` and `OVSX_PAT`. Check both jobs: one registry can succeed while the other fails.

## Release Notes

See https://github.com/signageos/vscode-sops/blob/master/CHANGELOG.md file.

-----------------------------------------------------------------------------------------------------------

**Enjoy!**
