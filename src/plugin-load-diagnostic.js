// Records why this plugin failed to load, before the failure is handed back
// to the host.
//
// A module that throws while evaluating never reaches `apply`, so there is no
// `ctx.logger`, no status route and no diagnostics object to report through.
// On DSH Desktop such a failure leaves the plugin listed as not running with
// no error in the console file or in `.dsh/logs` (issue #5), which made a
// one-line import problem look like a dead plugin.
//
// This module must stay dependency-free and must never throw: a diagnostic
// that fails is dropped, and the original error is returned untouched.
import { appendFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const LOG_FILE_NAME = 'dsh-cindy-host-load-error.log';
const MAX_BYTES = 64 * 1024;

/**
 * `$DSH_HOME` (absolute or relative to the working directory, as DSH resolves
 * it), else `~/.dsh`. Mirrors `@deepseek-ai/dsh-home-paths` without depending on
 * it; a home configured in the DSH app settings rather than the environment is
 * not visible here.
 */
export function loadErrorLogPath({ env = process.env, home = homedir() } = {}) {
  const override = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : '';
  const dshHome = override ? resolve(override) : join(home, '.dsh');
  return join(dshHome, 'logs', 'dsh-cindy-host', LOG_FILE_NAME);
}

function describe(error) {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/**
 * Render one recorded failure. Only the error itself and the runtime identity
 * are included: never the environment, settings or credentials.
 */
export function formatLoadError(error, { now = new Date(), version, entry } = {}) {
  const lines = [
    `[${now.toISOString()}] dsh-cindy-host${version ? ` ${version}` : ''} failed to load`,
    `runtime: node ${process.version}${process.versions.electron ? `, electron ${process.versions.electron}` : ''}, ${process.platform}/${process.arch}`,
  ];
  if (entry) lines.push(`entry: ${entry}`);
  lines.push(`error: ${describe(error)}`);
  if (error instanceof Error && error.stack) lines.push(error.stack);
  return `${lines.join('\n')}\n\n`;
}

function announce(message) {
  try {
    console.error(`[dsh-cindy-host] ${message}`);
  } catch {
    // A closed stderr must not hide the original error.
  }
}

/**
 * Append the failure to the load-error log, then return the same error so the
 * caller rethrows it. Every step is best effort: an unreadable or missing DSH
 * home only costs the file copy, and the error still reaches `stderr`.
 */
export async function reportPluginLoadFailure(error, options = {}) {
  announce(`plugin failed to load: ${describe(error)}`);
  const logPath = options.logPath ?? loadErrorLogPath(options);
  try {
    await mkdir(dirname(logPath), { recursive: true });
    const record = formatLoadError(error, options);
    // Keep the file bounded: an oversized log is replaced instead of grown.
    if ((await stat(logPath).catch(() => null))?.size > MAX_BYTES) await writeFile(logPath, record, { flag: 'w' });
    else await appendFile(logPath, record, { flag: 'a' });
    announce(`failure details were written to ${logPath}`);
  } catch {
    announce(`failure details could not be written to ${logPath}`);
  }
  return error;
}
