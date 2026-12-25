# DSH host compatibility boundary

<!-- state: current -->
## Current behavior

The published `dsh-cindy-host@0.1.55` is the current compatibility owner. It adds the exact DSH `0.3.0-rc.2` Agent, Session, and Settings peers to `package.json`; its exact supported peer versions are listed in `package.json` and the lockfile root. This explicit allowlist does not imply compatibility with other prereleases or future stable releases. The `0.3.0-rc.2` support adds exact peer entries only; the Agent, Session, and Settings packages differ from `0.3.0-rc.1` only in package metadata and README files, and the `dsh-app-boot` changes concern the Computer use bundle migration. Release evidence records no production-code change for the compatibility addition. Cindy handshake identity `0.1.82` and DeviceLink protocol 1 remain unchanged.

The official public `0.1.54` artifact (SHA-256 `1610a91a056a67082b3c73199cb557ff62d2c83d642e7274ef6bcce7a3607451`) matched all 102 files from Git release commit `cbce64545873e506c03b611c446666964543dd7a` (`v0.1.54`). A distinct unpublished candidate artifact was superseded and its results were not substituted for the public package. On 2026-12-14, the exact public registry package was freshly installed, composed and Web-activated in isolated Windows x64 / Node 24.22.3 environments for DSH `0.3.0-rc.1`, `0.3.0-alpha.1`, `0.2.2-rc.5`, and `0.2.3-alpha.4`. Each passed 7/7 real SDK smoke checks and 230/230 focused regressions; each isolated install matched all 102 package files. The clean release tree passed `npm ci`, `npm test` (1,394 passed, 9 skipped, 0 failed), and channel audit (0 unclassified). npm `latest` already pointed to 0.1.54; no registry write or tag change was required. These checks establish the stated install/startup and interface scope only, not real-account, device, or production-profile acceptance. No production profile, account, or device was used. See [0.1.54 release record](../../doc/releases/0.1.54.md).

The official public `0.1.55` artifact (102 files, SHA-256 `5fa1f9ebafe4e35a5db59a4d0363f3dae89c0d2e47024d4348abd63f622a7c05`, SRI `sha512-C7F7cMJ52AZVLMe8hPn/+2eYH7xjy09WVYMdAgwi9dCmHV2VsK3EsV+xx/DGF2oyZ6gyCGquBjBzH1FFwOur/Q==`) matched Git release commit `e961fde74bca77cde1ab224ff3508f526f3d29c3` (`v0.1.55`) and was published at `2026-12-15T11:04:29.470Z`, moving `latest` to it. It passed the isolation shape on DSH `0.3.0-rc.2` (Windows x64; plugin suite on Node 24.12.0, DSH runtime on Node 24.22.3): 7/7 real SDK smoke checks, fresh tarball and fresh registry installs with 102/102 matching files and no profile-local DSH SDK, compose plus Web activation with the card boot entry, `status` at plugin `0.1.55` and no handler errors, 1,393 passed / 14 skipped / 0 failed in the full project suite, 44/44 focused regressions, and channel audit with 0 unclassified. The release also carries the session-list budget changes that were already in the working tree. Publication, the release commit, and the tag are done; no production profile, account, device, real-account, relay, handset, macOS/Linux, or cross-platform test was performed, and production deployment was not performed. See [0.1.55 release record](../../doc/releases/0.1.55.md).

Compatibility also depends on **where the plugin is installed from**, not only on the DSH version (issue #5, fixed in `0.1.57`). Since DSH `0.2.3-alpha.4`, `foldSurface` is in `@deepseek-ai/dsh-session-store`; a plugin installed into a profile resolves that package by name, while a plugin mounted from outside the profile (a `link:` to a source directory) can resolve `@deepseek-ai/dsh-session` but not the store. `src/dsh-session-surface-resolver.js` therefore loads the store by name first and otherwise from the `dsh-session-store` package beside the resolved session package; see ADR 0013. The package entry is `src/dsh-plugin-entry.js`, which records a module-evaluation failure in `<DSH_HOME>/logs/dsh-cindy-host/dsh-cindy-host-load-error.log` and rethrows it, because before `apply` there is no logger, route or diagnostics to report through. The Desktop `0.3.0-rc.4` packages in `resources/app.asar/dsh/node_modules/@deepseek-ai` were byte-identical to the npm `0.3.0-rc.4` packages for Session, Session Store, Agent and Settings (entry files and manifests, checked 2026-12-25); when a report says "the host differs from npm", read the asar before changing code. See the [0.1.57 release record](../../doc/releases/0.1.57.md) for the candidate evidence and its limits.

The live session projection uses the host services present in current DSH Web:

- `src/dsh-plugin.js` resolves the source through `SOURCE_SERVICES = ['sessionController', 'apiProxy']`: `ctx.inject([name], …)` waits for the service and re-runs on removal, so a service that activates after this plugin still wires up. `sessionController` is what current DSH Web mounts and is preferred.
- `src/dsh-session-source.js` adapts `sessionController.list()` and Cordis `api-session/*` events to the projection interface. It excludes delegated/subagent sessions and any session carrying a `parentSessionId`, and — when a title reader is available — hides rows that have never produced a real title, because an unknown title is not evidence of a task. Exact `getSession` stays available for a fresh draft.
- `src/dsh-plugin.js` retains an optional `apiProxy` adapter for environments that expose it; it is not the current DSH Web session source (0.2.1-rc.5 does not install `@deepseek-ai/dsh-host-apiproxy` at all). That adapter is `createRequire`d lazily and a failure degrades to "this seam serves nothing", because a static import made the whole profile fail to boot on a package the current DSH never uses. An optional capability must never be able to break mounting — see ADR 0010.

## Code anchors

- `package.json` (`version`, exact `peerDependencies`)
- `src/dsh-plugin.js` (optional service discovery and source selection; `withAgentScope` uses `acquireScope()`/async disposal for draft skills and keeps the legacy fallback)
- `src/dsh-plugin-entry.js`, `src/plugin-load-diagnostic.js` (package entry; records and rethrows a module-evaluation failure)
- `src/dsh-session-surface-resolver.js`, `src/dsh-session-surface.js` (where `foldSurface` and the event helpers are loaded from, by DSH version and installation shape)
- `test/dsh-session-surface.test.js`, `test/plugin-entry.test.js` (resolution order, linked layout, entry exports, load-error log)
- `src/dsh-session-source.js` (`createSessionControllerSource`, session visibility filtering)
- `test/dsh-plugin.test.js`, `test/dsh-session-source.test.js` (plugin/source contracts)
- `test/dsh-alpha-compat.test.js`, `test/release-identity.test.js`, and `tools/dsh-compat-smoke.mjs` (explicit supported/rejected peer matrix, release identity, isolated core-contract smoke)
- `doc/releases/0.1.54.md` (public artifact identity and post-publication compatibility verification)
- `doc/releases/0.1.55.md` (public artifact identity and isolated verification)

## Verification rules

- Peer compatibility claims must match `package.json`; do not infer support for other DSH versions from one successful runtime.
- Unit tests establish adapter contracts; a clean-host runtime smoke establishes startup/status only. Keep those scopes distinct.
- A published artifact's results must be tied to its exact integrity and source revision; never substitute a different candidate's results.
- The retained `apiProxy` adapter is optional legacy compatibility, not evidence that current DSH Web provides that service.
- One DSH version verified through one installation shape proves that shape only. A profile install (tarball or registry) and a plugin mounted from outside the profile resolve host packages differently; a change to how this plugin resolves a DSH package needs both.
- A plugin listed as "not running" with nothing in the host logs is a module that threw while evaluating. Read `<DSH_HOME>/logs/dsh-cindy-host/dsh-cindy-host-load-error.log` first.

<!-- state: history -->
## Evolution history

<!-- dated: 2026-12-14 -->
### Public 0.1.54 verification

Public 0.1.54 and its 2026-12-14 isolated verification are now the current compatibility evidence. The formerly current 0.1.45 publication details and its narrower two-version matrix are superseded; retain the release-specific records for historical traceability.

<!-- dated: 2026-12-15 -->
### Public 0.1.55 for DSH 0.3.0-rc.2

The release advanced the package to 0.1.55 and added the exact DSH `0.3.0-rc.2` peers. The only 0.3.0-rc.2 SDK content changes outside manifests concern the Computer use bundle migration in `dsh-app-boot`; the plugin's surfaces were unchanged, so the compatibility fix is an allowlist and test/tool matrix update. The public package passed isolated native install from both the tarball and the registry, compose, Web activation, real SDK smoke, the full project suite, focused regressions, and the channel audit on Windows x64. It was published, committed as `e961fde`, and tagged `v0.1.55`; production installation and restart remain pending.

<!-- dated: 2026-12-25 -->
### 0.1.57: installation shape joins DSH version as a compatibility axis

Issue #5 showed `0.1.56` staying "not running" on Desktop `0.3.0-rc.4` when installed through `link:`, while every release gate (profile installs) passed. The store package was requested by name only; `0.1.57` adds the fallback to the store package beside the resolved session package, wraps the package entry so a module-evaluation failure is logged under the DSH home before it is rethrown, and leaves the peer allowlist, handshake identity and protocol unchanged. The release gates had verified one installation shape per DSH version; that blind spot, and the rule that replaced it, are in ADR 0013.
