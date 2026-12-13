// A bounded ZIP reader for release archives. Reject invalid offsets, oversized archives,
// and entries whose inflated data exceeds the declared size before returning any files.

const MAX_FILES = 4096;
const MAX_TOTAL = 256 * 1024 * 1024;
const MAX_FILE = 128 * 1024 * 1024;
const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);
const need = (bytes, start, length) => Number.isSafeInteger(start) && Number.isSafeInteger(length) && start >= 0 && length >= 0 && start + length <= bytes.length;

async function inflate(bytes, max) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) {
      await reader.cancel();
      throw new Error('Zip entry too large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

/** ArrayBuffer of a .zip → Map of path → Uint8Array (folders left out). */
export async function unzip(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (need(bytes, i, 22) && u32(v, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = u16(v, eocd + 10);
  if (count > MAX_FILES) throw new Error('Too many files in zip');
  const cdSize = u32(v, eocd + 12), cdStart = u32(v, eocd + 16);
  if (!need(bytes, cdStart, cdSize) || cdStart + cdSize > eocd) throw new Error('Damaged zip file');
  let p = cdStart, total = 0;
  const files = new Map();
  const names = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (!need(bytes, p, 46) || u32(v, p) !== 0x02014b50) throw new Error('Damaged zip file');
    const method = u16(v, p + 10), compressed = u32(v, p + 20), size = u32(v, p + 24);
    const nameLen = u16(v, p + 28), extraLen = u16(v, p + 30), commentLen = u16(v, p + 32);
    const local = u32(v, p + 42);
    const recordLen = 46 + nameLen + extraLen + commentLen;
    if (!need(bytes, p, recordLen)) throw new Error('Damaged zip file');
    const name = names.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += recordLen;
    if (name.endsWith('/')) continue;
    if (size > MAX_FILE || total + size > MAX_TOTAL) throw new Error('Zip too large');
    total += size;
    if (!need(bytes, local, 30) || u32(v, local) !== 0x04034b50) throw new Error('Damaged zip file');
    const start = local + 30 + u16(v, local + 26) + u16(v, local + 28);
    if (!need(bytes, start, compressed)) throw new Error('Damaged zip file');
    const data = bytes.subarray(start, start + compressed);
    let out;
    if (method === 0) {
      if (compressed !== size) throw new Error('Damaged zip file: stored sizes differ');
      out = data.slice();
    } else if (method === 8) {
      out = await inflate(data, Math.min(MAX_FILE, size));
      if (out.length !== size) throw new Error('Damaged zip file: inflated size differs');
    } else {
      throw new Error(`Unsupported zip compression (${method})`);
    }
    files.set(name, out);
  }
  if (p > cdStart + cdSize) throw new Error('Damaged zip file');
  return files;
}
