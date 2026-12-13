// Once a day, check this fork's manifest on GitHub. When it is newer, link to this
// repository's BetterWolf.xpi so LibreWolf users install the Firefox package.
//
// The request is public and sends no user data.
// Versions compare by their numbers: manifest "1.0.0" vs a release tagged "v1" or "v1.0.0".
import * as store from './store.js';
import { note } from './quiet-errors.js';

export const REPO = 'adriangbustos/BetterWolf';
export const XPI_URL = `https://github.com/${REPO}/releases/latest/download/BetterWolf.xpi`;
const MANIFEST_URL = `https://raw.githubusercontent.com/${REPO}/main/manifest.json`;
const KEY = 'upd:xpi:last';         // separate from the older ZIP-release check cache
const DISMISSED = 'upd:dismissed'; // the version whose notice you closed
const DAY = 24 * 60 * 60 * 1000;

/** The installed version, from the manifest. */
export async function currentVersion() {
  try { if (globalThis.chrome?.runtime?.getManifest) return chrome.runtime.getManifest().version; } catch { /* not an extension page */ }
  try { return (await (await fetch('manifest.json', { cache: 'no-store' })).json()).version; } catch { return '0'; }
}

const parts = (v) => String(v || '').replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
/** > 0 when a is newer than b. "v1" equals "1.0.0". */
export function compareVersions(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length, 3); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

async function latestBuild() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(MANIFEST_URL, { credentials: 'omit', cache: 'no-store', signal: ctrl.signal });
    if (!r.ok) throw new Error('GitHub manifest ' + r.status);
    const manifest = await r.json();
    if (manifest.name !== 'BetterWolf' || !manifest.version) throw new Error('Invalid BetterWolf manifest');
    return {
      version: String(manifest.version),
      title: `BetterWolf ${manifest.version}`,
      notes: `https://github.com/${REPO}/commits/main/`,
      download: XPI_URL,
      at: Date.now(),
    };
  } finally {
    clearTimeout(t);
  }
}

/**
 * The newer BetterWolf build, or null when you're up to date (or it is switched off/dismissed).
 * Asks GitHub at most once a day unless force is set (Settings Ã¢â€ â€™ About Ã¢â€ â€™ Check now).
 */
export async function checkForUpdate({ force = false, ignoreDismissed = false } = {}) {
  const got = await store.get([KEY, DISMISSED]);
  let latest = got[KEY]?.latest || null;
  if (force || !got[KEY] || Date.now() - got[KEY].at > DAY) {
    try {
      latest = await latestBuild();
      await store.set({ [KEY]: { at: Date.now(), latest } });
    } catch (e) {
      note('update check failed', e);
      if (force) throw e;
    }
  }
  if (!latest?.version) return null;
  const mine = await currentVersion();
  if (compareVersions(latest.version, mine) <= 0) return null;
  if (!ignoreDismissed && got[DISMISSED] === latest.version) return null;
  return latest;
}

export const dismissUpdate = (version) => store.set({ [DISMISSED]: version });
