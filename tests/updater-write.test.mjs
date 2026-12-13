import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.addEventListener ||= () => {};
const { writeFiles } = await import('../js/updater.js');

class MemoryFS {
  files = new Map();
  dirs = new Set(['']);
  fail;
  failed = false;
  root = new MemoryDir(this, '');

  async close(path, bytes) {
    if (!this.failed && this.fail?.(path)) {
      this.failed = true;
      throw new Error('simulated write failure');
    }
    this.files.set(path, bytes);
  }
}

class MemoryDir {
  constructor(fs, path) { this.fs = fs; this.path = path; }
  child(name) { return this.path ? `${this.path}/${name}` : name; }
  async getDirectoryHandle(name, { create = false } = {}) {
    const path = this.child(name);
    if (!this.fs.dirs.has(path)) {
      if (!create) throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
      this.fs.dirs.add(path);
    }
    return new MemoryDir(this.fs, path);
  }
  async getFileHandle(name, { create = false } = {}) {
    const path = this.child(name);
    if (!this.fs.files.has(path) && !create) throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
    return new MemoryFile(this.fs, path);
  }
  async removeEntry(name, { recursive = false } = {}) {
    const path = this.child(name);
    const prefix = `${path}/`;
    const files = [...this.fs.files.keys()].filter((p) => p === path || p.startsWith(prefix));
    const dirs = [...this.fs.dirs].filter((p) => p === path || p.startsWith(prefix));
    if (!recursive && (files.length || dirs.some((p) => p !== path))) throw new Error('not empty');
    for (const p of files) this.fs.files.delete(p);
    for (const p of dirs) this.fs.dirs.delete(p);
  }
}

class MemoryFile {
  constructor(fs, path) { this.fs = fs; this.path = path; this.name = path.split('/').at(-1); }
  async getFile() {
    if (!this.fs.files.has(this.path)) throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
    return new Blob([this.fs.files.get(this.path)]);
  }
  async createWritable() {
    let bytes;
    return {
      write: async (value) => { bytes = value instanceof Uint8Array ? value.slice() : new Uint8Array(value); },
      close: async () => this.fs.close(this.path, bytes),
    };
  }
}

const text = (fs, path) => new TextDecoder().decode(fs.files.get(path));
const update = new Map([
  ['a.txt', new TextEncoder().encode('new A')],
  ['b.txt', new TextEncoder().encode('new B')],
]);

test('a staging failure leaves the installed files untouched', async () => {
  const fs = new MemoryFS();
  fs.files.set('a.txt', new TextEncoder().encode('old A'));
  fs.files.set('b.txt', new TextEncoder().encode('old B'));
  fs.fail = (path) => path.includes('.betterwolf-update-') && path.endsWith('/b.txt');

  await assert.rejects(writeFiles(fs.root, update), /simulated write failure/);
  assert.equal(text(fs, 'a.txt'), 'old A');
  assert.equal(text(fs, 'b.txt'), 'old B');
});

test('a commit failure rolls already-replaced files back', async () => {
  const fs = new MemoryFS();
  fs.files.set('a.txt', new TextEncoder().encode('old A'));
  fs.files.set('b.txt', new TextEncoder().encode('old B'));
  fs.fail = (path) => path === 'b.txt';

  await assert.rejects(writeFiles(fs.root, update), /simulated write failure/);
  assert.equal(text(fs, 'a.txt'), 'old A');
  assert.equal(text(fs, 'b.txt'), 'old B');
});
