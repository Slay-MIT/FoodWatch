/** In-memory stand-in for security/secureStorage with injectable faults (used by fault-injection tests). */
export const fake = {
  data: new Map<string, string>(),
  /** 'before': throws without storing. 'after': stores, then throws. */
  setFault: null as null | 'before' | 'after',
  getFault: false,
  setCalls: 0,
  reset() {
    fake.data.clear();
    fake.setFault = null;
    fake.getFault = false;
    fake.setCalls = 0;
  },
};
export const BACKUP_PREFIX = 'foodwatch.backup.';
export async function backupSecureItem(): Promise<void> {}
export async function getSecureItem(key: string): Promise<string | null> {
  if (fake.getFault) throw new Error('read failed');
  return fake.data.get(key) ?? null;
}
export async function getSecureItems(keys: string[]): Promise<(string | null)[]> {
  if (fake.getFault) throw new Error('read failed');
  return keys.map((k) => fake.data.get(k) ?? null);
}
export async function setSecureItem(key: string, value: string): Promise<void> {
  fake.setCalls++;
  if (fake.setFault === 'before') throw new Error('write failed');
  fake.data.set(key, value);
  if (fake.setFault === 'after') throw new Error('write acknowledgement lost');
}
export async function removeSecureItem(key: string): Promise<void> {
  fake.data.delete(key);
}
