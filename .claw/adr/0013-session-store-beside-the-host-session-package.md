# ADR: Take DSH's Session Store from beside the host's Session package, and never let a load failure vanish

## Context

Issue #5: `dsh-cindy-host@0.1.56` installs into DSH Desktop `0.3.0-rc.4`, appears in the plugin
list, and stays **"not running"** with `fiberPhase: null`. The host prints nothing — neither to
its console file nor to `.dsh/logs`. The reporter only found the error by wrapping the entry in
their own `try/catch`:

```
TypeError: DSH session surface is missing foldSurface
```

Their installation is `link:` to a source directory. Ours, and the one every release gate uses,
is a tarball installed by the DSH CLI into a profile. Same plugin, same host version, different
result.

What the host actually provides, read from the installed `app.asar` of Desktop `0.3.0-rc.4`
(`resources/app.asar/dsh/node_modules/@deepseek-ai/`):

| Package | Version | Exports we use |
|---|---|---|
| `dsh-session` (root) | `0.3.0-rc.4` | `deriveEventMessage`, `isAppendSurfaceEvent`, `interruptedTurnClosers` |
| `dsh-session-store` | `0.3.0-rc.4` | `foldSurface`, `Session`, … |
| `dsh-session` `./fork`, `./store`, `./surface` | — | not exported (`ERR_PACKAGE_PATH_NOT_EXPORTED`) |

Since `0.2.3-alpha.4`, `foldSurface` is not on the session root by design; it lives in the store
package that sits **next to** the session package. `src/dsh-session-surface.js` asked for it one
way only: `import('@deepseek-ai/dsh-session-store')`. Whether that bare specifier resolves
depends on where the plugin's own directory sits, not on the host version:

- a profile install (CLI tarball, registry, the release gate): both names resolve, and the
  plugin loads;
- mounted from elsewhere (`link:`), the session package is still handed to the plugin, the store
  is not (`ERR_MODULE_NOT_FOUND`), and the plugin dies while its modules evaluate.

So the reporter's diagnosis was right about the mechanism and slightly off about the cause: the
host's session package is not an older generation — it is `0.3.0-rc.4`, which simply keeps
`foldSurface` elsewhere. The two event helpers the issue proposed to vendor are present on the
root.

Two things were wrong on our side, and the second is why the first cost the reporter an afternoon:

1. **A resolution assumption with one witness.** Every release gate installs the plugin through
   the DSH CLI into a profile — the shape registry and tarball users get. A plugin mounted from
   outside that chain was never exercised, so "the store resolves by name" was verified once per
   DSH version and never per *installation shape*.
2. **A load failure was invisible by construction.** Static imports evaluate before any code of
   ours runs, so nothing in this plugin can observe the throw: there is no `apply`, no
   `ctx.logger`, no status route. ADR 0010 recorded what the CLI and Web hosts do when an entry
   throws: the profile does not come up and the error is on the console. According to the
   report, Desktop keeps running, lists the entry as not running and logs nothing.

## Decision

1. **Resolve the store in a fixed order, most-authoritative first.**
   1. `@deepseek-ai/dsh-session/surface`, when the host still exports it (DSH ≤ `0.2.3-alpha.3`).
   2. `@deepseek-ai/dsh-session` for the event helpers, then
      `@deepseek-ai/dsh-session-store` **by name** — the host's own module instance.
   3. Only when that name cannot be resolved: the `dsh-session-store` package **beside the
      resolved `dsh-session` package**, found through its manifest, imported by file URL.
   4. Otherwise fail with the session package URL and every path that was tried.
2. **A "not resolvable" error is narrow.** Only a resolution failure (`ERR_MODULE_NOT_FOUND`,
   `ERR_PACKAGE_PATH_NOT_EXPORTED`, …) counts, and for a module import the missing package named
   in the message must be the store itself. A store that was located and threw, a broken
   `exports` map, or a store missing one of *its* peers is a real failure and propagates.
3. **No vendored copy of a DSH helper.** The fallback loads the host's module; the plugin still
   owns no DSH code. `@deepseek-ai/dsh-session-store` is still not a `peerDependency`, per ADR
   0010's evolution: the install gate walks every `@deepseek-ai/dsh-*` peer, and the plugin
   works on hosts where the package does not exist.
4. **The package entry is a wrapper that can fail loudly.** `package.json` `main` and
   `exports["."]` point at `src/dsh-plugin-entry.js`, which imports `src/dsh-plugin.js` inside a
   handler. On failure it writes the error to
   `<DSH_HOME>/logs/dsh-cindy-host/dsh-cindy-host-load-error.log`, prints one line to `stderr`,
   and **rethrows the original error**. `src/dsh-plugin.js` keeps every export; the wrapper
   re-exports them, and a test holds the two lists identical.
5. **The log records the error and the runtime, nothing else.** No environment, settings or
   credentials. It is bounded (an oversized file is replaced) and best effort: a DSH home that
   cannot be written costs the file copy, never the error.

## Alternatives

- **Vendor `interruptedTurnClosers`, `deriveEventMessage` and `isAppendSurfaceEvent` from
  `0.2.3-alpha.3`** (proposed in the issue) — rejected: the Desktop host exports all three from
  the session root. A private copy would drift from the host's fold the first time DSH changes
  an event rule, which is the failure ADR 0010 decision 3 warns about.
- **Declare `@deepseek-ai/dsh-session-store` as a peer dependency** — rejected: the DSH
  installer compares every `@deepseek-ai/dsh-*` peer with the runtime version and rejects the
  plugin when the host lacks the package, so this would reject the plugin on older hosts that
  have no such package.
- **Import the store by a relative path only** (`../../dsh-session-store/`) — rejected as the
  only path: under the host's `node_modules` it yields a second module instance instead of the
  host's, and counting `..` from an entry file ties the lookup to the session package's `main`.
  It remains the fallback, anchored on the manifest URL.
- **Keep loading the surface at module scope and only log better** — rejected: a `TypeError`
  raised from top-level code is exactly what the host swallowed. The ordering fix removes this
  failure; the wrapper is for the next one.
- **Swallow the failure and mount a degraded plugin** — rejected: fork, keyword search and
  reference history fold a session with `foldSurface`. A plugin that reports "running" while
  those views are empty is worse than one that refuses to mount.

## Consequences

- A `link:`-installed plugin runs on DSH `0.2.3-alpha.4` and later the same way a registry
  install does. Installs under the host's `node_modules` are unchanged: they still get the
  host's store by name and never reach the fallback.
- **Verification now has two installation shapes.** `tools/verify-dsh-release.mjs` keeps proving
  the tarball/profile shape; `test/dsh-session-surface.test.js` builds a linked layout with real
  modules on every `npm test`, and runs it against real DSH packages when
  `DSH_TEST_NATIVE_MODULES` points at an unpacked `node_modules`.
- `test/plugin-entry.test.js` covers the wrapper: same exports, same error rethrown, log
  written, bounded, free of the environment.
- A new plugin file is written on a DSH host only when loading has already failed. A home
  configured in the Desktop settings rather than `DSH_HOME` is not visible to the wrapper; the
  line on `stderr` still names the path it attempted.
- **The release gate's blind spot is recorded here:** a gate that installs one way proves one
  way. A change to how this plugin resolves a host package needs a second installation shape,
  not a second host version.

## Decision evolution

<!-- dated: 2026-12-25 -->
### First statement, from issue #5

Decisions 1–5 were introduced with `0.1.57`. Before it, `src/dsh-session-surface.js` tried the
legacy `./surface` subpath and otherwise imported both packages by name inside one
`Promise.all`, and `package.json` pointed at `src/dsh-plugin.js` directly.
