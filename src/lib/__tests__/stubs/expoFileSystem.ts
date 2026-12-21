/** Fake file system that remembers which files exist and how many copies were made. */
export const fs = { files: new Set<string>(), copies: 0, failCopy: false, reset() { fs.files.clear(); fs.copies = 0; fs.failCopy = false; } };
export const Paths = { document: { uri: 'file:///docs/' } };
export class Directory {
  exists = true;
  uri: string;
  constructor(parent: { uri: string }, name: string) { this.uri = `${parent.uri}${name}/`; }
  create() {}
}
export class File {
  uri: string;
  constructor(a: string | Directory, name?: string) { this.uri = typeof a === 'string' ? a : `${a.uri}${name}`; }
  get exists() { return fs.files.has(this.uri); }
  copySync(dest: File) { if (fs.failCopy) throw new Error('disk full'); fs.copies++; fs.files.add(dest.uri); }
  delete() { fs.files.delete(this.uri); }
}
