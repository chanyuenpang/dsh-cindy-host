# DeviceLink protocol boundary for this Host

<!-- state: current -->
## Current behavior

The Cindy DeviceLink protocol decides what this Host may claim. Four questions were
answered from Cindy's own source before any UI was written, because the first answer
removed a feature the original request assumed existed. The relay server source
(`apps/server`) is **not** in the Cindy checkout, so relay behaviour is taken from the
shared protocol package both sides compile against, not from the server
implementation. The Host speaks envelope version `PROTOCOL_VERSION = 1`.

### Removed-device recovery incident (2026-11-30)

A controlled live reproduction on the installed plugin 0.1.46 opened the DeviceLink
WebSocket, then the server closed it with code `4410` and reason
`device removed; sign in again to register`; the same stored credentials received
HTTP 200 from the account device-directory endpoint. This establishes the cause of
the post-removal reconnect failure observed in that session, not the earlier
pre-removal incident. The inspected Cindy v0.1.150 protocol still uses envelope v1;
its official removal guidance requires explicit rejoin or registration with the
fresh login token. The installed plugin's `rebuildRuntime(_session, lease)` ignored
the fresh session, `restoreSession` refreshed the saved token before use, and Host
close handling routed the 4410 through ordinary retry rather than a terminal
recovery prompt. These installed-version findings do not establish that the
repository's 0.1.45 source or any later runtime has the same behavior. No rejoin,
code change, or deployment was performed; final observed state was disconnected
with reconnect pending false. See the [connection diagnosis evidence](<../../artifacts/connection-diagnosis-20261130/findings.md>) and its cited official protocol/recovery documentation.

The four answers:

1. **No pairing token or pairing URL.** There is no pairing concept in DeviceLink.
   The relay authenticates the WebSocket from the bearer token, binds the connection
   to a Cindy account, and fills `Envelope.src` itself. The only identity it ever
   hands back is `hello-ack`:
   `HelloAckPayload = { serverProtocolVersion, deviceId, userId, capabilities? }`.
   Evidence: `Cindy/packages/device-link-protocol/src/protocol.ts:28-121` (the
   `EnvelopeKind` union has no pairing kind) and `:110-121` (the `hello-ack`
   payload). A repository-wide search for `配对`/`pairing`/`pairingCode`/`deviceCode`
   across `apps/desktop/src`, `apps/mobile/src`, `packages/` and `cindy-protocol/`
   returns only unrelated request/tool-call pairing.
2. **The Android QR is the regional download page URL, not a DeviceLink payload.**
   `Cindy/apps/desktop/src/renderer/components/sidebar/MobileDownloadDialog.tsx:119-127`
   builds the code from `websiteUrl` (`resolveMobileDownloadUrl`), canonicalizing
   `cindy.com.cn → cindy.cn`; `.../i18n/locales/zh-CN/common.json:7241` says
   `"scanToOpen": "扫码打开 Cindy App，并登录同一账号"`. The phone is therefore linked by
   **account**, not by the code: scan → install → sign in.
3. **No relay frame reports a successful pairing, because association is
   account-scoped.** Observable evidence instead: `presence-changed` carries a
   `PresenceSnapshot` for every same-account device
   (`Cindy/packages/device-link/src/protocol.ts`, `.../src/client.ts:2202-2212`);
   `GET /api/device-link/devices` returns `DeviceView[]` for the whole account
   (`Cindy/packages/device-link/src/protocol.ts:203-219`); a phone that actually uses
   this Host sends `link-open` (dropped for listing-only controllers) or `invoke`.
   This bundle therefore defines `connected` as *a device opened a link to, or
   invoked, this Host* — an observed event, not a guess. Presence alone shows the
   device row but leaves the state at `waiting`.
4. **No pairing API and no ready-made QR component to reuse.** Cindy renders its
   download QR with the `qrcode` package's `toDataURL`
   (`MobileDownloadDialog.tsx:129-152`). Unused here, because this bundle renders no
   QR at all rather than inventing a payload Cindy does not understand.

What the relay requires:

- The relay only routes `link-open`/`invoke` to a target that advertised
  `remoteControlEnabled: true` in `hello` (`CONTROL_KINDS` in
  `device-link-protocol/src/protocol.ts:75`). A Host silent about it is invisible to
  the phone.
- The Host's `hello` payload therefore carries `remoteControlEnabled: policy.isEnabled()`
  (exactly the user's own opt-in) plus `deviceName`, `platform`, `appVersion`, and
  `busy: false`. A policy change is re-announced with `presence-set`.

Media fetch (`device-link:media:fetch`) answers a controller that asks this machine for one of
its files, taking `{ url, thumbnail?, skipCache? }` and answering in three layers that mirror
the desktop reference `apps/desktop/src/main/device-link/mediaFetch.ts`:

1. **Downsample** when `thumbnail: true` and the file is png/jpeg/webp within
   `THUMBNAIL_INPUT_MAX_BYTES = 48 MiB`: EXIF rotate, resize to `THUMBNAIL_MAX_EDGE = 1024`
   longest edge, webp `THUMBNAIL_WEBP_QUALITY = 80`, under a 5 s soft timeout. A product within
   `THUMBNAIL_INLINE_MAX_BYTES = 700 KiB` comes back inline as
   `{ ossKey: '', mimeType: 'image/webp', size, inlineBase64 }`, which skips the whole
   upload → presign → download round trip. The codec is the harness's own `sharp`, resolved from
   `process.argv[1]` (the `dsh web` entry) and then from this module, so this Host carries no
   second native image stack.
2. **Inline the original** when the downsample cannot happen (no codec, a non-downsamplable
   format, a render failure, or an over-budget product) but the original is `image/*` and at
   most `INLINE_ORIGINAL_MAX_BYTES = 512 KiB`: `ossKey: ''` plus the original `mimeType` and
   `inlineBase64`. The controller accepts inline bytes only for `image/*`.
3. **Stage and return a key** otherwise: upload, return `{ ossKey, mimeType, size }`, and reuse
   one object per unchanged file for `STAGING_CACHE_TTL_MS = 30 min` (`STAGING_CACHE_MAX = 512`
   entries, keyed by path|size|mtime). `skipCache: true` bypasses the cache, which is how a
   controller reports that the object its key named is gone while the file itself did not
   change.

Layers degrade downward and never fail the fetch: the controller always accepts the `ossKey`
form, so an unavailable codec or a failed render is not an error. The whole fetch is bounded by
`MEDIA_FETCH_MAX_BYTES = 25 MiB` (a controller-supplied `maxBytes` is clamped by
`Math.min(request.maxBytes, maxBytes)`), which means the 48 MiB downsample ceiling is normally
unreachable — a request that large is refused before any render. `thumbnail: false` keeps the
pre-existing behaviour (a staged key over the original bytes). Directory constraints are optional, matching Cindy's native media-fetch contract: an absolute path is accepted without `baseDir`/`workdir`; when either is supplied, realpath containment is enforced and malformed constraints are rejected. This optionality does not replace the separate authenticated-controller policy; never-serve paths, regular-file checks, and the 25 MiB media-fetch limit still apply. `test/host-media-fetch.test.js` covers rootless PNG bytes and constrained/unconstrained resolution.

## Desktop/mobile session compatibility

- `local-db:sessions:list(limit, status, { includePinned })` returns only the requested active/archived bucket, applies the limit, appends pinned rows outside the recent window, and excludes deleted rows. Sessions without a real non-empty title are absent from discovery, while exact `sessions:get` still addresses an untitled draft before its first prompt.
- `local-db:sessions:patch-meta` treats deletion of a missing source session as successful only for a pure deletion metadata patch (`status: 'deleted'`, optionally with `pinnedAt`): after flags persist and the session-row read succeeds, an absent row is acknowledged with `{ id, ...writtenFields }`. This makes repeated deletion idempotent without fabricating a complete session. Persistence/read failures still fail; absent-session archive, restore, pin, rename, or mixed edits remain `NOT_FOUND`.
- **Native archive ownership:** `src/dsh-session-archive.js` adapts injected DSH `workspaceRegistry.archivedSessionIds`, `archiveSession` and `unarchiveSession`; the plugin composes it into the session controller. Archive/restore writes use this durable registry, not a Host-only hidden flag, and missing native capability or native/storage refusal is returned as failure. Reads fold the native archive set into list/get/activity projections. A committed workspace-domain change invalidates list state and publishes the existing session-patched row update. Successful explicit archive/restore clears that session's legacy Host archive overlay; there is no bulk migration. Archiving clears the pin while preserving history and workspace membership; delete remains a controller-only hide. The archive gesture does not request `stopActivity`, so running sessions are refused by DSH. Anchors: `src/dsh-session-archive.js`, `src/dsh-plugin.js`, `test/dsh-session-archive.test.js`; suite evidence for the 2026-11-03 integration is in the completed plan, with full suite 937 passed, 1 skipped, 0 failed.
- Project grouping evidence is exact transcript-derived `_count.messages` plus first durable `userSendAt`, warmed in bounded batches and invalidated by live events. Unknown evidence remains null; the Host never fabricates activity to force grouping.
- **Session-list consistency and delivery (implemented in source; local.6 target-path acceptance recorded):** `src/dsh-session-source.js` owns one disposable `SessionListView` over native DSH session services. It subscribes before baseline, fences reads and commits with source/version generations, exposes strict fresh reads without stale-success fallback, selects the requested window before bounded evidence reads, and keeps list evidence separate from transcript-body cache. `src/session-list-delivery.js` owns bounded/coalesced per-peer delivery and compatibility reseeds; `{}` on `sessions:created` is sent only when the explicit `listReseedValidated` gate approves that target. `src/host.js` maps native row changes to field patches and reseeds where required. `src/session-list-transfer.js` negotiates gzip, SHA-256 tags, and `notModified` per request, retaining plain responses for legacy callers; it does not claim delta or reliable transport. The current sources default the generic reseed gate to disabled. Anchors: `src/dsh-session-source.js`, `src/session-list-delivery.js`, `src/session-list-transfer.js`, `src/host.js`, and `src/dsh-plugin.js`.
- **Session-list recovery and activation boundary (2026-11-17):** local.4's initial migration-isolation fix was followed by local.5, which separated optional enrichment invalidation from the core list version, and local.6, which additionally separated known-row raw revalidation from collection/catalog invalidation while retaining collection-change and validated-row fences. Current workspace anchors include `src/dsh-session-source.js` (`viewRevision`, `enrichmentRevision`, and `listVersion`) and `src/host.js` list-read version checks; these are source facts, not a fresh test run. The completed source plan records 1,359 passed, 8 skipped, 0 failed for local.6, a controlled native-source comparison, and package installation/hash verification. After user-driven DSH restart, the active instance was confirmed local.6; the user confirmed the target task appeared and consecutive refreshes worked, and three additional real same-channel list reads returned 202 rows including the target in approximately 1.68, 2.56, and 3.60 seconds. This supports current recovery for the observed task/refresh path, not a zero-timeout guarantee for arbitrary load. Five earlier real budget timeouts in the same process remain recorded; their stage-level causes were not fully attributed. Do not attribute recovery to re-login, or equate installation with activation. Detailed post-restart evidence: [local.6 acceptance verification](<../../artifacts/session-list-row-fence-20261117-local6/verification.md>).
- **Cindy comparison, snapshot-qualified:** in the inspected Cindy `main` snapshot `40922def130fbaa4b6fd7d6b06d05e96a82b0633` (2026-11-15), mobile Home subscribes to session events, obtains a fresh bounded list snapshot, updates known rows from patches, and reseeds on `created`. Desktop list reads merge equivalent in-flight requests rather than retaining a result-TTL cache, and select a bounded ID window before fetching row metadata. Unknown-title patches do not create rows. The 2026-11-16 architecture review did not find a sufficient current-source anchor to rely on a fixed healthy-state 60-second mobile pull; do not treat such polling as a Host correctness premise. These are inspected-source findings, not proof of the version installed on a phone. Official anchors are Cindy `apps/mobile/src/session/HomeSurface.tsx`, `apps/mobile/src/session/remoteSessionStore.ts`, `apps/desktop/src/main/localDb/ipc/sessionListSingleFlight.ts`, `apps/desktop/src/main/localDb/sessionQueries.ts`, and `apps/desktop/src/main/device-link/sessionPatchStage.ts`.
- The 2026-11-16 architecture design selected a complete consistency/performance strategy for future implementation: a single rebuildable `SessionListView` and `ListDelivery` owner; truly fresh/version-fenced reads; readable-core-before-created; explicit authoritative `updatedAt` + `lastActivityAt`; bounded window/evidence work; and scoped patch/reseed recovery. It conditionally reuses `sessions:created {}` only after target-consumer end-to-end qualification; this is not a general Cindy invalidation protocol. Host anti-entropy is a proposed nominal 60-second Host policy, not a claim about mobile polling. Gzip/tag/notModified are included and delta/full-channel reliable transport excluded for the stated reasons. This is a **design decision, not implemented behavior**: no business code, deployment, performance acceptance, or phone acceptance was completed. The design report is [session-list synchronization architecture](<../tasks/2026-11-16/会话列表同步整体架构设计/feature-architecture/2026-11-16-0720-你是feature-architect-不继承主代理上下文-直接-a44043841f617767d77bcd02f81f93873f123903c8b48776d2fec4bb82dcedd6.md>). The underlying investigation passed 109 scoped tests, not rerun during knowledge maintenance; proposed p95 targets remain targets, not measured results.
- Ordinary assistant/user prose crosses as a string so Cindy desktop does not render `{"text":…}` literally. Thinking is the exception: historical reasoning rows use the native `thinking` role with structured `{ text }` content because mobile `normalizeThinking` filters a plain string. `src/cindy-message-row.js` preserves this distinction. Public in-flight reasoning chunks are exposed as a display-only `thinking` overlay by `src/reasoning-stream.js` and coalesced by `src/reasoning-publisher.js`; the overlay is retired when the authoritative assistant message or turn/step boundary arrives. This does not persist raw chunks or expose provider-private metadata. `test/reasoning-mobile-contract.test.js` pins the real mobile normalizer and covers historical and streamed payload compatibility.
- **Queued UI rows separate display text from persisted SDK content.** In `src/host-input-queue.js`, both `toQueuedRemoteMessage` and `queuedRowFromController` put the already-flattened string in `chatMessage.content`, while `persistedContent` retains the serialized content blocks. Cindy desktop promotes the queue's `chatMessage` directly into the transcript; its quote/navigation text helper calls `.split` on the content string, so an array here causes a renderer `TypeError`. This is a confirmed contract failure and renderer error path, not proof by itself of an Electron main-process crash. `test/host-input-queue.test.js` covers the builders and queue projection contract.
- **Retire consumed queue entries within the runtime fold.** DSH's formal user-message event can prove a queued prompt was consumed before the enqueue/steer request returns. A remove-only retirement loses that proof if the queue row has not arrived yet; a later ACK or stale baseline/inbox can then re-create the same client ID as pending/steering. The tracker now records consumed `(sessionId, clientId)` keys in a bounded 2,048-entry in-memory map, retaining the most recently retired keys; it filters them from mark, baseline/queue/adopt, authoritative inbox and pending-ACK projections. This is not a persistent queue or cross-restart deduplication ledger. Cancellation/UI deletion is not consumption; real unconsumed queue items remain visible. `src/host.js` wires formal-message retirement and clears the tracker on runtime teardown.
- **Current durable input delivery and queue confirmation support the latest Cindy flow.** Host 0.1.27 added a transactional per-input delivery owner: complete replayable payload is persisted before ACK; `inputDeliveryVersion: 1`, per-`clientId` receipts, clear boundaries, cancellation and real persisted-history lookup are emitted from durable evidence, not inferred from DSH prompt admission. Same-session admission/cancel/clear serialize, recovery uses DSH inbox/history evidence, and the implementation does not claim exactly-once external side effects. Host 0.1.28 fixed the subsequent busy-queue confirmation defect: an actually pending DSH inbox occurrence remains in `pendingQueue` across enqueue ACK, pushes and polling until claim/consumption evidence changes it; a stale/empty mirror must not hide it. Real DSH busy-session and actual Android projection/ACK-epoch tests passed, with no duplicate user rows. After 0.1.28 activation the user confirmed phone and desktop queue behavior was normal. 0.1.29 is the current published source/test synchronization release with business logic unchanged from 0.1.28; it was not restarted into production, so the currently verified production runtime remains 0.1.28. Physical weak-network reconnect was not separately tested. See `.release/ack-0.1.28/package/src/host-input-delivery.js`, `.release/ack-0.1.28/package/src/host-input-queue.js`, `.release/ack-0.1.28/package/src/cindy-channels.js`, tests `latest-mobile-outbox`, `host-delivery-runtime`, `host-delivery-crash`, and `native-busy-queue-ack`, and [0.1.28 release evidence](<../../.release/ack-0.1.28/release-evidence.json>).
- Every live `maker:event` status has both `isRunning:true` and a non-empty Cindy status string (`running` or `waiting on input`); a missing string is a protocol violation because the desktop status bar normalizes it with `.trim()`.
- Approval and `ask_user_question` use one Host pending registry but fan out to Cindy and the local DSH UI. The first valid answer settles atomically, the losing surface is aborted/dismissed, and a late answer is rejected. A bare `Promise.race` without loser cancellation is forbidden.

## Nine native capability subsets (2026-11-03)

The current Host source adapts the nine groups below through existing Cindy phone/DeviceLink channels. DSH native services remain the business-state and authorization owners; operations use runtime service getters, applicable source/account generations and authorized session/catalog reads. A static SDK export or a served channel does not establish support in a running profile. The accepted native-only boundary is recorded in [ADR 0019](<adr/0019-native-capability-subset-boundary.md>).

| Group | Implemented native subset | Explicit boundary |
|---|---|---|
| Pin | Registry membership via pin/unpin; native change events refresh rows; retries do not reorder an already-pinned session. | Wire pinnedAt is a fixed membership sentinel, not a native timestamp or exact order. Legacy overlay clears on explicit operation, not bulk migration. Mixed metadata/native writes are rejected. |
| Manual compact | Receiving Agent's scoped commands.find/execute, verified compact definition; wait for actual success/no-op/error and refresh history/usage after execution. | Nonempty instructions and vendor compact aliases are rejected. Cancellation may follow a native commit; no promised rollback or automatic replay. |
| Ordinary fork | Locate committed message/client ID in the current surface, map user-before or complete assistant-turn-end, then native fork. | Reject unknown/shadowed/incomplete/unsafe cuts and branch navigation/rewind. Preserve a real created child ID on attachment/read failure; receipts are bounded in-process, not durable exactly-once creation. |
| Keyword search | Native literal filterEvents and authorized session observations; accepted filters, sorting and limits execute within scan/response budgets. | poolCapped marks incomplete results; vectorUsed is false. No hybrid/vector/FTS claim or silent filter loss. |
| Background jobs | Native fenced jobs.list(sessionId), active snapshot and existing agent_task_update state events; stopping remains nonterminal. | Unknown pendingContinuations stays absent. No output cursor consumption, fake stopped-on-disappearance, or job kill/output-tail channels: the old Host audit strings were not official protocol entries. |
| Subagents | Reauthorize the durable parent/descendant catalog on every list/detail/transcript read; local one-shot/continuable children, own history, 25-row pagination/tail and native live/consumed-work evidence. | No Agent activation; inactive is not completed. External/diagnostic/unknown states fail explicitly. Resume/steer/stop and unverified returned-result capability stay false; pi is a wire alias, not a Pi engine. |
| Reminders | Native schedule catalog and existing-session bindings; writable recurring five-field cron or whole-second intervals >=60 seconds; native expected-value update; existing one-shot records readable/deletable; committed change events. | No new-session/worktree/model/notification/script overrides, manual/pause/resume/run-now simulation, or delivery-as-run/completion accounting. |
| Workspace ordering | Unique registered local Workspace keys, custom order, verified ownerStamp; serialized insertBefore operations re-read native state and preserve unrequested relative order. | Reject activity mode, unknown/ambiguous/duplicate/cross-device keys. No independent ordering store or atomic replace/CAS promise; partial errors retain actual same-owner snapshot when available. |
| Cross-session references | Authorized current-surface user/assistant history, filters/cursors/truncation markers and terminal from the same observation. | Target probe remains supported:false/version:1. Nonempty structured frozen/anchored references are rejected before route admission, durable prepare/dispatch/edit and cold replay; source readability is not target snapshot consumption. |

Implementation ownership: [pin/archive](<../../src/dsh-session-archive.js>), [compact](<../../src/dsh-manual-compact.js>), [fork](<../../src/dsh-fork.js>), [keyword](<../../src/dsh-keyword-search.js>), [jobs](<../../src/dsh-background-jobs.js>), [subagent reads](<../../src/dsh-subagent-reads.js>), [reminders](<../../src/dsh-reminders.js>), [Workspace order](<../../src/dsh-project-order.js>), [reference source](<../../src/dsh-reference-history.js>) and [reference guards](<../../src/session-reference-boundary.js>). [Plugin composition](<../../src/dsh-plugin.js#L753-L808>) resolves actual native services; [channels](<../../src/cindy-channels.js>) and [Host lifecycle](<../../src/host.js>) own protocol dispatch, cancellation and peer isolation, not business-state replicas.

The [delivery matrix](<../../doc/native-capability-adaptation-20261103.md>) records Host-only targeted verification and read-only official schema/API references. The recorded audit is 72 served / 124 declined / 0 unclassified, with 12 classified pushes; these are dated audit results, not profile or input-variant guarantees. No implementation tests were rerun for this knowledge update. This source adaptation was not published/reloaded and has no handset or live-profile acceptance. Deployment, actual mounted-service/preset checks and real phone form behavior remain separate authorized work; see [verification scope](<dsh-cindy-host-verification.md>). The subsequent 2026-11-04 upstream review found the synchronized Cindy `main` at `ac785430449042f120a296b881a25ae52333f1e1`, with nine new invoke entries and one push versus the fixed 2026-10-28 protocol baseline; core envelope version remains 1. Its distinct audit of the newer source returned 72 served / 160 declined / 2 unclassified and exposed imported-constant and consumer-call-site scan gaps. This newer result does not replace or invalidate the earlier dated adaptation audit. The review recommends correcting audit coverage and explicitly rejecting unsupported cross-account scopes; these are follow-up work, not implemented Host behavior. See [upstream review](<../../doc/cindy-upstream-review-20261104.md>) for the scope-qualified evidence and official source anchors.

Pitfalls:

- Because any same-account Cindy client is a valid controller, `connected` means "a
  Cindy client reached this Host", not "a phone reached this Host". Device rows
  always name the platform so the card can distinguish a linked desktop.
- Do not infer a pairing handshake or synthesize QR content: neither exists in the
  protocol.
- Do not treat presence as connection: presence only lists a same-account device.

Code anchors:

- `src/host.js` (`PROTOCOL_VERSION`, `hello` payload, `presence-set`)
- `src/host-status.js` (ledger-based `connected`/`waiting` derivation)
- `src/host-media-fetch.js` (`THUMBNAILABLE_MIMES`, `resolveThumbnailCodec`,
  `MEDIA_FETCH_MAX_BYTES`, `THUMBNAIL_*`, `INLINE_ORIGINAL_MAX_BYTES`, `STAGING_CACHE_*`)
- `src/cindy-channels.js` (`device-link:media:fetch` branch, `skipCache` passthrough)
- `src/host-input-queue.js` (`createInputQueueTracker`, retirement key/cap, queue filtering and projection)
- `src/host.js` (`retireQueuedItem` on formal durable-message evidence; tracker teardown)
- `.release/ack-0.1.28/package/src/host-input-delivery.js` (durable delivery coordinator)
- `.release/ack-0.1.28/package/src/host-input-queue.js` (actual inbox projection)
- `.release/ack-0.1.28/package/src/cindy-channels.js` (`around-client-id` and delivery protocol channels)
- `test/host-input-queue.test.js` (string content, late ACK/snapshot filtering, session isolation, cleanup and capacity boundaries)
- `test/host.test.js` (runtime enqueue/steer delivery ordering and stale-ACK integration regression)
- `.release/ack-0.1.28/package/test/latest-mobile-outbox.test.js`, `host-delivery-runtime.test.js`, `host-delivery-crash.test.js`, and `native-busy-queue-ack.test.js` (latest outbox, persistence/recovery and busy queue caller-driven evidence)
- `doc/cindy-phone-link.md` (the four questions with their Cindy source anchors)
- Cindy checkout cited above: `packages/device-link-protocol/src/protocol.ts`,
  `packages/device-link/src/protocol.ts`, `.../src/client.ts`,
  `apps/desktop/src/renderer/components/sidebar/MobileDownloadDialog.tsx`,
  `apps/desktop/src/i18n/locales/zh-CN/common.json`

Verification rules:

- `test/host.test.js` asserts `hello` declares `remoteControlEnabled` (including
  revoked/disabled variants) and that `presence-changed` alone leaves the state at
  `waiting`.
- `test/host-input-queue.test.js` asserts both queue-row builders emit string
  `chatMessage.content` and that baseline/re-entry projections remain renderable,
  including empty text. It also covers consumed-key filtering across late ACKs and
  stale snapshots, session isolation, cleanup, and the 2,048-entry bound.
- `test/host.test.js` exercises real Host runtime ordering for enqueue and steering,
  including durable consumption before ACK and verifies that the late ACK does not
  restore the delivered row.
- The immutable 0.1.28 release suite covers latest mobile outbox semantics, durable
  owner/crash recovery, and the native busy-queue ACK race; a real DSH busy agent
  retained the pending inbox item through ACK, pushes, and polling. The user then
  confirmed phone and desktop behavior after 0.1.28 activation. This does not claim
  physical weak-network reconnection was tested or that this proves every past
  incident had a single cause; 0.1.29 source/repository publication did not restart
  production, so runtime activation evidence is for 0.1.28.
- Earlier live check for this Host (before the 2026-11-30 removal incident): `hello-ack` returned a real `deviceId` and `userId`,
  and the account's device directory resolved real names/platforms
  (`<phone>`/android, `YOP`/win32).

### Remote desktop is refused, and the client blames the version

`device-link:remote-desktop:v1` (offer/get/answer/ice/stop) is Cindy's WebRTC screen
share with input injection, served by the desktop app
(`Cindy/docs/dev-rules/remote-desktop-connectivity.md`,
`apps/desktop/src/main/remote-desktop/windowsHost.ts`). This Host has no screen
capture or input path, so the family stays fail-closed: `tools/channel-audit.mjs`
lists it as a plan-rule exclusion and `tools/acceptance.mjs` asserts
`CHANNEL_NOT_ALLOWED`. A Cindy client renders that refusal as "upgrade the desktop
Cindy app", because it reads a missing channel as an old app version. That wording
belongs to the client, not to this bundle: neither a plugin release bump nor a
different `HOST_APP_VERSION` makes remote desktop work, and the `0.1.82` on the
settings card is the handshake identity, not an installed Cindy version.

<!-- state: history -->
## Evolution history

<!-- dated: 2026-11-17 -->
### Session-list implementation and local.4–local.6 recovery

The implementation owns a version-fenced `SessionListView`, bounded delivery/reseed, and negotiated gzip/tag/notModified transfer. local.4 recovery isolated explicitly native `migration-required` rows from phone discovery rather than allowing one legacy migration refusal to fail the full list; exact reads and current-format I/O/replay failures still surface honestly, and a row is revalidated and rediscovered when native status becomes current. Follow-up local.5 separated optional enrichment invalidation from core list-version/router-flight invalidation. local.6 further made known-row raw revalidation session-scoped while retaining collection membership and verified-row fences. The completed local.6 plan reports 1,359 passed, 8 skipped, 0 failed and records installation verification plus a controlled native-source comparison. After user restart, local.6 activation and target-task visibility/continuous refresh were confirmed, with three additional same-channel real list reads returning 202 rows including the target. Five real budget timeouts earlier in that process remain unresolved at stage level; current acceptance is scoped recovery, not a universal zero-timeout claim. Installation alone was not treated as activation, and the generic `{}` reseed compatibility gate remains disabled pending target-client validation.

<!-- dated: 2026-11-16 -->
### Session-list architecture design completed; implementation remains pending

The end-to-end design replaced the earlier follow-up recommendations with a specified consistency, performance, recovery, and release-gate strategy. Its authority boundary remains DSH native facts; the proposed Host projection/delivery owners are rebuildable coordination, not a second business database. Explicit activity-time pair, fresh/version fences, conditional consumer-qualified reseed, Host-owned anti-entropy, and transport encoding choices are recorded in the [architecture report](<../tasks/2026-11-16/会话列表同步整体架构设计/feature-architecture/2026-11-16-0720-你是feature-architect-不继承主代理上下文-直接-a44043841f617767d77bcd02f81f93873f123903c8b48776d2fec4bb82dcedd6.md>). Only the official sorting-helper field-priority counterexample was directly exercised in this design pass; the design was not implemented, deployed, performance-tested, or phone-accepted. Target consumer compatibility remains a hard gate before using `{}` as reseed.

<!-- dated: 2026-11-03 -->
### Baseline gap review replaced by native-subset adaptation

The [three-way gap review](<../../doc/protocol-gap-review-20261103.md>) described Host 0.1.32, the local Cindy checkout and installed DSH 0.2.1-rc.5 before these adapters were integrated. Its six missing-integration groups and three partial groups are historical discovery, not current absence claims. Architecture reconciliation corrected its job stop/output interpretation: DSH has native job controls, but the official Cindy remote allowlist has no equivalent precise stop/output-tail entry. Source history also cannot stand in for frozen target snapshot admission. Those variants remain explicitly unsupported; only existing-protocol native subsets were implemented. The review's absent substantive independent researcher result remains no second-pass approval.

<!-- dated: 2026-09-17 -->
### QR pairing was a requested surface and was dropped

The original request assumed a QR pairing step, and this Host was to have no QR only
as a scope choice. Once answer 2 above showed that Cindy's only QR is the regional
download page and answer 1 showed there is no pairing token to encode, the user
dropped the QR requirement explicitly, and the bundle was built to render no QR at
all rather than inventing a payload Cindy cannot consume. The reversal is retained
because reader-facing docs and earlier plans still describe the QR as an open feature;
the current bundle has no QR surface.

<!-- dated: 2026-10-28 -->
### Durable mobile delivery and busy-queue confirmation

The 0.1.26 release rejected the latest Cindy durable-outbox history-confirmation call.
0.1.27 added transactional durable delivery and real clientId history lookup. User
acceptance then exposed a separate busy-queue projection race in which an empty mirror
could erase a still-pending DSH inbox item. 0.1.28 corrected that projection using the
real inbox occurrence and native Android ACK epoch behavior; a real busy DSH session and
automated mobile/desktop paths passed, and the user confirmed both phone and desktop
queue behavior after 0.1.28 activation. 0.1.29 published the synchronized source/tests
without changing the 0.1.28 business logic; production remained loaded on 0.1.28. Physical
weak-network reconnect remains unverified.

<!-- dated: 2026-10-29 -->
### Make media-fetch directory constraints optional

The Host previously rejected an absolute media path unless the request also named
`baseDir` or `workdir`, returning `no-root`. That Host-added requirement was removed
to match Cindy's native contract: a rootless absolute path is accepted; a supplied
root still receives realpath containment checks, and malformed constraint values are
refused. The change addresses the project-folder PNG export compatibility failure
without changing the separate authenticated-controller policy or other file checks.
Regression coverage in `test/host-media-fetch.test.js` includes rootless PNG byte
preservation and both rootless and constrained resolver paths. Deployment and Linux
phone end-to-end acceptance remain unverified.
