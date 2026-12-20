/**
 * Runs tasks with the same key one after another, in the order they were asked for;
 * tasks with different keys run side by side. A failed task doesn't stop the ones
 * behind it. Used so two saves of the same list can't overlap and lose a change.
 */
export function serialQueue() {
  const tails = new Map<string, Promise<unknown>>();
  return function run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const result = (tails.get(key) ?? Promise.resolve()).then(task, task);
    const tail = result.catch(() => {});
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
}
