// "Update now": installs a new release straight from GitHub, for BetterWolf loaded with
// "Load unpacked" (the browser doesn't update those by itself).
//
//  1. The first time, you pick the BetterWolf folder and allow BetterWolf to edit it (browsers never
//     let a page change files without that). The folder is remembered; the browser may ask to
//     allow editing again on a later update.
//  2. The release's zip is downloaded from GitHub and unpacked here, in the browser.
//  3. Its files are written over the old ones (manifest.json last), then BetterWolf reloads itself.
//
// Your settings, notes and wallpapers live in the browser, not the folder, so they stay.
// Safety checks: the folder must be the BetterWolf that's running (same name and version), it must
// not be a code project (no .git), and the zip must hold BetterWolf at the release's version.
//
// Not for a store install: the Chrome Web Store doesn't allow extensions to replace their own code.
import { unzip } from './unzip.js';
import { compareVersions, currentVersion } from './updates.js';
import * as store from './store.js';

const DB = 'BetterWolf-updater', STORE = 'handles', KEY = 'folder';
export const JUST_UPDATED = 'upd:just';

/** True where "Update now" can work: an extension page in a browser with folder access. */
export const canUpdateInPlace = () => typeof window.showDirectoryPicker === 'function' && !!globalThis.chrome?.runtime?.reload;

/* ---------- the remembered folder (a handle kept in IndexedDB) ---------- */
function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { d.close(); resolve(req?.result); };
    tx.onerror = () => { d.close(); reject(tx.error); };
  });
}
const savedFolder = () => idb('readonly', (s) => s.get(KEY)).catch(() => null);
const saveFolder = (h) => idb('readwrite', (s) => s.put(h, KEY));
export const forgetFolder = () => idb('readwrite', (s) => s.delete(KEY));
export async function folderName() { return (await savedFolder())?.name || ''; }

async function readText(dir, name) {
  try { return await (await (await dir.getFileHandle(name)).getFile()).text(); } catch { return null; }
}
async function hasEntry(dir, name) {
  try { await dir.getDirectoryHandle(name); return true; } catch { /* not a folder */ }
  try { await dir.getFileHandle(name); return true; } catch { return false; }
}

/** Is this the folder the running BetterWolf is loaded from? Throws a message for the person if not. */
async function checkFolder(dir) {
  if (await hasEntry(dir, '.git')) throw new Error('That folder is a code project (it has .git). Update it with git instead, or pick the folder you installed BetterWolf from.');
  let m = null;
  try { m = JSON.parse(await readText(dir, 'manifest.json')); } catch { /* not readable */ }
  if (!m || m.name !== 'BetterWolf') throw new Error('That isnâ€™t the BetterWolf folder. Pick the folder that has BetterWolfâ€™s manifest.json in it.');
  const mine = await currentVersion();
  if (compareVersions(m.version, mine) !== 0) throw new Error(`That folder has BetterWolf ${m.version}, but ${mine} is running. Pick the folder BetterWolf is loaded from (see Details on the extensions page).`);
}

/** The BetterWolf folder, with permission to edit it. Must start from a click (the browser asks).
    beforePick: shown before the folder picker opens (says which folder to choose); false cancels. */
async function folderToUpdate(beforePick) {
  let dir = await savedFolder();
  if (dir) {
    const perm = await dir.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted' && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') dir = null;
    if (dir) {
      try { await checkFolder(dir); return dir; } catch { dir = null; } // moved or replaced: ask again
    }
  }
  if (beforePick && !(await beforePick())) throw new DOMException('Cancelled', 'AbortError');
  dir = await window.showDirectoryPicker({ id: 'BetterWolf', mode: 'readwrite' });
  await checkFolder(dir);
  await saveFolder(dir);
  return dir;
}

/* ---------- download, unpack, write ---------- */
async function download(url, onProgress) {
  const r = await fetch(url, { credentials: 'omit', cache: 'no-store' });
  if (!r.ok) throw new Error(`Couldnâ€™t download the update (${r.status}).`);
  const total = +r.headers.get('content-length') || 0;
  if (!r.body || !total) return r.arrayBuffer();
  const reader = r.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    onProgress?.(got / total);
  }
  return new Blob(parts).arrayBuffer();
}

/** The zip's files with its top folder ("BetterWolf/â€¦") taken off. */
export function stripTop(files) {
  const names = [...files.keys()];
  const top = names.length && names.every((n) => n.includes('/')) ? names[0].split('/')[0] + '/' : '';
  if (!top || !names.every((n) => n.startsWith(top))) return files;
  return new Map(names.map((n) => [n.slice(top.length), files.get(n)]));
}

/** Write files (path â†’ bytes) into dir, making folders as needed. manifest.json goes last. */
export async function writeFiles(dir, files, onProgress) {
  const order = [...files.keys()].filter((n) => n !== 'manifest.json');
  if (files.has('manifest.json')) order.push('manifest.json');
  const paths = order.filter((path) => {
    const parts = path.split('/').filter(Boolean);
    return parts.length && !parts.some((p) => p === '..' || p === '.') && !parts[0].startsWith('.betterwolf-update-');
  });
  const stageName = `.betterwolf-update-${crypto.randomUUID()}`;
  const stage = await dir.getDirectoryHandle(stageName, { create: true });
  const previous = new Map();
  const handleAt = async (root, path, create = true) => {
    const parts = path.split('/').filter(Boolean);
    let parent = root;
    for (const part of parts.slice(0, -1)) parent = await parent.getDirectoryHandle(part, { create });
    return [parent, await parent.getFileHandle(parts.at(-1), { create })];
  };
  const put = async (root, path, bytes) => {
    const [, file] = await handleAt(root, path);
    const writable = await file.createWritable();
    await writable.write(bytes);
    await writable.close();
  };
  try {
    // Finish the full new copy before touching any live files.
    for (let i = 0; i < paths.length; i++) {
      await put(stage, paths[i], files.get(paths[i]));
      onProgress?.((i + 1) / (paths.length * 2));
    }
    // Back up every live file before beginning the commit.
    for (const path of paths) {
      let live;
      try {
        const [, file] = await handleAt(dir, path, false);
        live = new Uint8Array(await (await file.getFile()).arrayBuffer());
      } catch (error) {
        if (error?.name !== 'NotFoundError') throw error;
        previous.set(path, false);
        continue;
      }
      await put(stage, `.backup/${path}`, live);
      previous.set(path, true);
    }
    const committed = [];
    try {
      for (let i = 0; i < paths.length; i++) {
        const [, staged] = await handleAt(stage, paths[i], false);
        await put(dir, paths[i], new Uint8Array(await (await staged.getFile()).arrayBuffer()));
        committed.push(paths[i]);
        onProgress?.((paths.length + i + 1) / (paths.length * 2));
      }
    } catch (error) {
      for (const path of committed.reverse()) {
        try {
          if (previous.get(path)) {
            const [, backup] = await handleAt(stage, `.backup/${path}`, false);
            await put(dir, path, new Uint8Array(await (await backup.getFile()).arrayBuffer()));
          } else {
            const [parent, file] = await handleAt(dir, path, false);
            await parent.removeEntry(file.name);
          }
        } catch { /* retain the original commit error */ }
      }
      throw error;
    }
  } finally {
    await dir.removeEntry(stageName, { recursive: true }).catch(() => {});
  }
}

/**
 * Install release rel ({ version, download }). onStep(text, fraction) reports progress
 * (fraction 0â€“1 of the whole update, or null while waiting on you).
 * Resolves just before BetterWolf reloads itself; throws an Error with a message for the person.
 */
export async function installUpdate(rel, onStep = () => {}, { beforePick } = {}) {
  if (!canUpdateInPlace()) throw new Error('This browser canâ€™t update BetterWolf in place. Use Download instead.');
  if (!/\.zip(\?|$)/i.test(rel.download || '')) throw new Error('This release has no zip to install. Use Download instead.');
  onStep('Choose your BetterWolf folderâ€¦', null);
  const dir = await folderToUpdate(beforePick);
  onStep('Downloadingâ€¦', 0);
  const buf = await download(rel.download, (f) => onStep(`Downloadingâ€¦ ${Math.round(f * 100)}%`, f * 0.7));
  onStep('Unpackingâ€¦', 0.72);
  const files = stripTop(await unzip(buf));
  let m = null;
  try { m = JSON.parse(new TextDecoder().decode(files.get('manifest.json'))); } catch { /* checked below */ }
  if (!m || m.name !== 'BetterWolf') throw new Error('The download isnâ€™t a BetterWolf release.');
  if (compareVersions(m.version, await currentVersion()) <= 0) throw new Error(`The download is BetterWolf ${m.version}, which isnâ€™t newer than what you have.`);
  onStep('Installingâ€¦', 0.75);
  await writeFiles(dir, files, (f) => onStep(`Installingâ€¦ ${Math.round(f * 100)}%`, 0.75 + f * 0.25));
  await store.set({ [JUST_UPDATED]: m.version }); // the next new tab says "Updated to â€¦"
  onStep('Restarting BetterWolfâ€¦', 1);
  setTimeout(() => chrome.runtime.reload(), 600);
}
