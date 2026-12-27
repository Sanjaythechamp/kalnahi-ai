// Runs tasks one after another, in the order given. A failed task does not stop the next one. A task whose
// key is already running or waiting is dropped, and undefined is returned.
export function lane() {
  const held = new Set<string>();
  let last: Promise<unknown> = Promise.resolve();
  return function run<T>(key: string, task: () => Promise<T>): Promise<T> | undefined {
    if (held.has(key)) return;
    held.add(key);
    const result = last.then(task).finally(() => held.delete(key));
    last = result.catch(() => {});
    return result;
  };
}
