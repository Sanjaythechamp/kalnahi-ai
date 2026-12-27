import { AsyncLocalStorage } from 'node:async_hooks';

// The size of each Sarvam call made while handling one request. Never its content.
// `tokens` is a chat reply's total, `input` and `output` its two parts.
export type Call = {
  path: string;
  tokens?: number;
  input?: number;
  output?: number;
  chars?: number;
  bytes?: number;
  pages?: number;
};
const open = new AsyncLocalStorage<Call[]>();

// Never throws: a failure from `run` comes back as `error`, together with the calls made before it.
export async function collect<T>(
  run: () => Promise<T>,
): Promise<{ result?: T; error?: unknown; calls: Call[] }> {
  const calls: Call[] = [];
  try {
    return { result: await open.run(calls, run), calls };
  } catch (error) {
    return { error, calls };
  }
}
export function report(call: Call) {
  open.getStore()?.push(call);
}
