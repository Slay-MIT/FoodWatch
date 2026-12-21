export const Paths = { document: { uri: 'file:///docs/' } };
export class Directory { exists = true; constructor(..._a: unknown[]) {} create() {} }
export class File { uri = 'file:///x.jpg'; constructor(..._a: unknown[]) {} copySync() {} delete() {} }
