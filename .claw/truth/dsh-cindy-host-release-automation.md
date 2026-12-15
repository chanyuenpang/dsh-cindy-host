# DSH Cindy Host release automation

<!-- state: current -->
## Current behavior

Publishing is tag-driven. Pushing a `v<package.json version>` tag runs `.github/workflows/publish.yml`
on a GitHub-hosted `windows-latest` runner with Node `24.22.3`. The workflow verifies the tag against
`package.json`, runs `npm ci`, the full `npm test`, and
`node tools/verify-dsh-release.mjs`. That gate packs the current tree, installs the newest DSH peer
declared in `package.json` into a throwaway npm project, runs `tools/dsh-compat-smoke.mjs`, then
installs the packed tarball into a fresh isolated DSH home/profile, composes it, and verifies loopback
Web activation, plugin status, provider and project reads. It owns and stops its own Web process.
Publication uses npm OIDC trusted publishing (`id-token: write`, no `NODE_AUTH_TOKEN`, `--provenance`)
and skips a version that already exists on npm. Manual `workflow_dispatch` runs verification by default
and publishes only with an explicit `publish=true` input.

`npm run audit:channels` is not part of the GitHub-hosted workflow because it requires a local Cindy
source checkout; it remains a local pre-tag release gate. The CI gate covers the test suite and the
isolated DSH compatibility verification.

The runner installs `pnpm@10.33.2` because DSH's native `plugin add` step uses pnpm.

The npm trust relationship was created on 2026-12-15: provider GitHub, repository
`chanyuenpang/dsh-cindy-host`, workflow `publish.yml`, permissions `publish, stage publish`, trust id
`9b57c4ee-ebc0-4499-9c76-dedddcbb8100`. No npm publish token or bypass-2FA token is stored locally.
Changing the trust relationship still requires the npm account's 2FA; the old interactive web-OTP
`npm publish` flow remains only as a fallback.

The release gate never uses a production DSH profile, relay account, or device. The workflow and gate
were added after the public 0.1.55 release; they will publish future tagged releases.

On 2026-12-15 a manual `workflow_dispatch` verification run on `main` passed `npm ci`, the full
`npm test`, and `tools/verify-dsh-release.mjs` on `windows-latest`; its publish step was skipped by
design. That validation required three CI portability fixes: deterministic `navigator.language` in
`test/client-card.test.js`, `pnpm@10.33.2` on the runner for DSH's native plugin install, and canonical
project-path comparison in the gate. The first tag-triggered OIDC publish has not been exercised as of
this record; it will run on the next `v*` tag release.

## Verification rules

- A tag that does not match `v<package.json version>` must fail before publishing.
- Keep the release gate isolated from production profiles, accounts, devices, and relay identities.
- Do not store npm tokens in the repository; publishing must use OIDC trusted publishing.
- Post-publication registry identity and an isolated install are still separate evidence from the
  workflow's pre-publication gate.
