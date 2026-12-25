// Locates the three native Session surface helpers a DSH host provides.
//
// Hosts differ in where the helpers live and in which specifiers a plugin may
// resolve:
//
//   - DSH <= 0.2.3-alpha.3 exports all three from `@deepseek-ai/dsh-session/surface`.
//   - DSH >= 0.2.3-alpha.4 keeps the two event helpers on the session root and
//     moved `foldSurface` to `@deepseek-ai/dsh-session-store`.
//   - A plugin installed into a profile resolves both packages by name. A
//     plugin mounted from elsewhere (`link:` to a source directory) resolves
//     the session package the host hands it, but not the store
//     (`ERR_MODULE_NOT_FOUND`), and the old `./fork` / `./store` subpaths are
//     not exported (`ERR_PACKAGE_PATH_NOT_EXPORTED`). The store package still
//     sits next to the session package inside the host.
//
// Every port is injected so the order and the failure messages are testable
// without a DSH installation. See issue #5 and ADR 0013.

const SESSION = '@deepseek-ai/dsh-session';
const STORE_NAME = 'dsh-session-store';
const STORE = `@deepseek-ai/${STORE_NAME}`;
const EVENT_HELPERS = ['deriveEventMessage', 'isAppendSurfaceEvent'];
const ALL_HELPERS = [...EVENT_HELPERS, 'foldSurface'];

// "This host does not hand the plugin that package", as opposed to a broken
// package or a module that was located and then threw while evaluating.
const NOT_RESOLVABLE = new Set([
  'ERR_MODULE_NOT_FOUND',
  'ERR_PACKAGE_PATH_NOT_EXPORTED',
  'ERR_UNSUPPORTED_DIR_IMPORT',
  'ERR_UNSUPPORTED_RESOLVE_REQUEST',
]);
const ABSENT = new Set(['ENOENT', 'ENOTDIR', 'ERR_FILE_NOT_FOUND']);

// For a module import, `specifier` names the package that must be the one not
// found. A missing dependency *inside* an already located module carries the
// same code, and its "imported from <file>" tail names the importing file, so
// only the quoted package counts; anything else is a real failure and surfaces.
// A resolution error names a file instead, so there only the code is judged.
function notResolvable(error, specifier = null) {
  if (!NOT_RESOLVABLE.has(error?.code)) return false;
  if (specifier === null || error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') return true;
  return /^Cannot find package '([^']+)' imported from /.exec(String(error.message))?.[1] === specifier;
}

function pick(surface, names) {
  const absent = names.filter(name => typeof surface?.[name] !== 'function');
  if (absent.length) throw new TypeError(`DSH session surface is missing ${absent.join(', ')}`);
  return Object.fromEntries(names.map(name => [name, surface[name]]));
}

// DSH installs `@deepseek-ai/dsh-session-store` beside
// `@deepseek-ai/dsh-session` (in Desktop both are in `app.asar/dsh/node_modules`).
async function storeBesideSession({ resolve, readManifest, importModule }, tried) {
  // Anchor on the session manifest URL rather than counting `..` from the
  // entry file, so the lookup does not depend on the session package's `main`.
  const anchors = [];
  try {
    anchors.push(resolve(`${SESSION}/package.json`));
  } catch (error) {
    if (!notResolvable(error)) throw error;
    tried.push(`${SESSION}/package.json (${error.code})`);
  }
  // A host that does not re-export the manifest: every reviewed carrier keeps
  // its entry at `<package>/lib/index.js`.
  anchors.push(new URL('../package.json', resolve(SESSION)).href);
  const seen = new Set();
  for (const anchor of anchors) {
    const manifestUrl = new URL(`../${STORE_NAME}/package.json`, anchor).href;
    if (seen.has(manifestUrl)) continue;
    seen.add(manifestUrl);
    let manifest;
    try {
      manifest = await readManifest(manifestUrl);
    } catch (error) {
      if (!ABSENT.has(error?.code)) throw error;
      continue;
    }
    // Never import a directory that merely has this name.
    if (manifest?.name !== STORE) continue;
    const entry = new URL(manifest.main || 'index.js', new URL('./', manifestUrl)).href;
    return { foldSurface: pick(await importModule(entry), ['foldSurface']).foldSurface, source: entry };
  }
  return {};
}

export async function resolveSessionSurface({ resolve, importModule, readManifest }) {
  const tried = [];

  // Legacy single subpath. Resolving the URL first keeps an evaluation error
  // inside a legacy module from being mistaken for a missing export path.
  let legacyUrl = null;
  try {
    legacyUrl = resolve(`${SESSION}/surface`);
  } catch (error) {
    if (!notResolvable(error)) throw error;
    tried.push(`${SESSION}/surface (${error.code})`);
  }
  if (legacyUrl) {
    const surface = await importModule(legacyUrl);
    if (ALL_HELPERS.every(name => typeof surface?.[name] === 'function')) {
      return { ...pick(surface, ALL_HELPERS), source: `${SESSION}/surface` };
    }
    tried.push(`${SESSION}/surface (loaded, but does not export every helper)`);
  }

  const helpers = pick(await importModule(resolve(SESSION)), EVENT_HELPERS);

  // 1. The public package, when the host hands it to the plugin: the module
  //    instance the host itself uses.
  try {
    return { ...helpers, ...pick(await importModule(STORE), ['foldSurface']), source: STORE };
  } catch (error) {
    if (!notResolvable(error, STORE)) throw error;
    tried.push(`${STORE} (${error.code})`);
  }

  // 2. The store package installed beside the resolved session package.
  const beside = await storeBesideSession({ resolve, readManifest, importModule }, tried);
  if (beside.foldSurface) return { ...helpers, foldSurface: beside.foldSurface, source: beside.source };

  throw new TypeError(
    `DSH session surface is missing foldSurface: neither ${STORE} nor a ${STORE} package beside `
    + `${resolve(SESSION)} could be loaded (tried: ${tried.join('; ') || 'none'}). `
    + 'The installed DSH does not provide the Session Store package this plugin requires.',
  );
}
