// Wallpapers (IndexedDB) and the downloadable 3D Wallpaper Engine model (Cache Storage).
// Shared by the new tab page and the engine page — both run on the extension's origin.

/* ---------------- wallpapers ---------------- */

const DB_NAME = 'BetterWolf';
const DB_VERSION = 1;
const STORE = 'wallpapers';

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    const out = fn(s);
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
  }));
}

/** { id, name, createdAt, bg: Blob, fg: Blob|null, thumb: Blob, clockTop: number(vh) } */
export const putWallpaper = (w) => tx('readwrite', (s) => { s.put(w); return w; });
export const getWallpaper = (id) => tx('readonly', (s) => s.get(id));
export const deleteWallpaper = (id) => tx('readwrite', (s) => s.delete(id));
export const clearWallpapers = () => tx('readwrite', (s) => s.clear());
export async function listWallpapers() {
  const all = await tx('readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => a.createdAt - b.createdAt);
}

const bytesToBase64 = (bytes) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

/** Portable JSON-safe wallpaper data for backup files. */
export async function exportWallpaperData() {
  const records = await listWallpapers();
  return Promise.all(records.map(async (wallpaper) => {
    const encode = async (blob) => blob instanceof Blob
      ? { type: blob.type, base64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())) }
      : null;
    return {
      id: wallpaper.id,
      name: wallpaper.name,
      createdAt: wallpaper.createdAt,
      clockTop: wallpaper.clockTop,
      clockFade: wallpaper.clockFade,
      bg: await encode(wallpaper.bg),
      fg: await encode(wallpaper.fg),
      thumb: await encode(wallpaper.thumb),
    };
  }));
}

/** Restore embedded wallpaper images without deleting wallpapers already on this device. */
export async function importWallpaperData(records) {
  if (records == null) return;
  if (!Array.isArray(records) || records.length > 100) throw new Error('Invalid wallpaper backup');
  const decode = (image) => {
    if (image == null) return null;
    if (typeof image.base64 !== 'string' || image.base64.length > 100_000_000) throw new Error('Invalid wallpaper image');
    const binary = atob(image.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: String(image.type || 'application/octet-stream').slice(0, 100) });
  };
  for (const record of records) {
    if (!record || typeof record.id !== 'string' || typeof record.name !== 'string' || !record.bg || !record.thumb) {
      throw new Error('Invalid wallpaper record');
    }
    await putWallpaper({
      id: record.id,
      name: record.name.slice(0, 120),
      createdAt: Number(record.createdAt) || Date.now(),
      clockTop: Number.isFinite(+record.clockTop) ? +record.clockTop : undefined,
      clockFade: Number.isFinite(+record.clockFade) ? +record.clockFade : undefined,
      bg: decode(record.bg),
      fg: decode(record.fg),
      thumb: decode(record.thumb),
    });
  }
}

/* ---------------- engine model ---------------- */

// Depth Anything V2 Small (Apache-2.0), 8-bit quantised ONNX export — about 27 MB.
// "model_quantized" is the variant Transformers.js uses by default in browsers.
export const MODEL_URL = 'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_quantized.onnx';
export const MODEL_SIZE_MB = 27;
const CACHE = 'BetterWolf-engine-v2';
const OLD_CACHES = [];

export async function engineInstalled() {
  try {
    const c = await caches.open(CACHE);
    return !!(await c.match(MODEL_URL));
  } catch {
    return false;
  }
}

/** Download the model once, reporting progress (0–1). Resolves when cached. */
export async function downloadEngine(onProgress = () => {}, signal) {
  const res = await fetch(MODEL_URL, { signal, credentials: 'omit' });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const total = +res.headers.get('content-length') || MODEL_SIZE_MB * 1024 * 1024;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  if (got < 1_000_000) throw new Error('Download was incomplete');
  const blob = new Blob(chunks, { type: 'application/octet-stream' });
  // ONNX files are protobuf; a stray HTML/JSON error page would start with "<" or "{".
  const head = new Uint8Array(await blob.slice(0, 1).arrayBuffer())[0];
  if (head === 0x3c || head === 0x7b) throw new Error('The server sent a web page instead of the model');
  const c = await caches.open(CACHE);
  await c.put(MODEL_URL, new Response(blob, { headers: { 'content-length': String(blob.size) } }));
  for (const old of OLD_CACHES) await caches.delete(old).catch(() => {});
  onProgress(1);
  return blob.size;
}

export async function loadModelBytes() {
  const c = await caches.open(CACHE);
  const r = await c.match(MODEL_URL);
  if (!r) throw new Error('Engine is not downloaded');
  return new Uint8Array(await r.arrayBuffer());
}

/** Remove the model (wallpapers you already made are kept). */
export async function removeEngine() {
  await caches.delete(CACHE);
  for (const old of OLD_CACHES) await caches.delete(old).catch(() => {});
}
