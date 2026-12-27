import { database } from './cloud.ts';
import { dayIST } from './core.ts';
import { DisplayError } from './sarvam.ts';
import { collect, type Call } from './tally.ts';
import type { Profile } from './profile.ts';

export const paidOps = ['plan', 'transcribe', 'speak', 'document', 'talk', 'insight', 'improve'] as const;

// Sarvam's pay-as-you-go prices in paise, read from https://www.sarvam.ai/api-pricing on 2026-12-27.
// Sarvam 105B costs ₹10 per million input tokens (₹0.25 cached) and ₹25 per million output tokens.
// Input and output are charged at their own prices when the reply counts them apart. Cached input is
// charged in full, so it reads a little high. With only a total, every token is charged at the output
// price: too high, never too low.
// The page does not say whether tax is included.
// The page does not name `saaras:v4`, so speech to text uses its general speech-to-text price.
// Approximations: audio seconds are bytes / 4000 and at most 30, and document pages come from `pagesOf`.
const chatSize = ({ tokens, input, output }: Call) => {
  const parts = input !== undefined && output !== undefined ? input + output : undefined;
  // A reply without a token count is taken as 5000 tokens, about one planning request.
  if (tokens === undefined && parts === undefined) return 5000;
  // A total lower than its own parts is not believed: the larger figure is charged.
  return Math.max(tokens ?? 0, parts ?? 0);
};
// `less` is what the size overstates.
const rates: Record<string, { size: (call: Call) => number; paise: number; less?: (call: Call) => number }> = {
  'v2/chat/completions': {
    size: chatSize,
    paise: 2.5 / 1000,
    // Input tokens cost 1 paisa per 1000 instead.
    less: (c) => (c.output === undefined ? 0 : (Math.min(c.input ?? 0, chatSize(c)) * 1.5) / 1000),
  },
  // ₹0.49 per minute
  'speech-to-text': { size: (c) => Math.min(30, (c.bytes ?? Infinity) / 4000), paise: 49 / 60 },
  // Bulbul V4 Flash, ₹2 per 1000 characters
  'text-to-speech': { size: (c) => c.chars ?? 0, paise: 200 / 1000 },
  // Extraction, ₹1 per page
  'doc-ai/v1/job/extract': { size: (c) => c.pages ?? 1, paise: 100 },
};

// An estimate meant to err high: pages left over from earlier edits of the file are counted too, and a PDF
// with no readable page object is taken as one page per 100 KB. It can still read low when page objects are
// compressed: a mixed file shows only some of them, and pages of plain text can be far below 100 KB.
export function pagesOf(bytes: Uint8Array, type: string): number {
  const text = Buffer.from(bytes).toString('latin1');
  // The type is whatever the browser declared, so the bytes decide too.
  if (type !== 'application/pdf' && !text.slice(0, 1024).includes('%PDF-')) return 1;
  const found = text.match(/\/Type\s*\/Page(?![A-Za-z0-9])/g);
  return Math.max(1, found?.length ?? Math.ceil(bytes.length / 100000));
}

// A path without a rate, such as status and result polling, costs nothing.
export function costPaise(calls: Call[]) {
  const sum = calls.reduce((n, c) => {
    const rate = rates[c.path];
    return rate ? n + rate.size(c) * rate.paise - (rate.less?.(c) ?? 0) : n;
  }, 0);
  // Drop floating-point dust first, so that exactly 100 paise is not rounded up to 101.
  return Math.ceil(Number(sum.toFixed(6)));
}
// Tokens, characters, seconds and pages added together: a rough size, not a quantity to bill from.
const units = (calls: Call[]) => Math.ceil(calls.reduce((n, c) => n + (rates[c.path]?.size(c) ?? 0), 0));

// Today's spend that could not be written, so a failing table does not switch the limit off. Held in this
// process only: a restart forgets it.
const unwritten = new Map<string, { day: string; paise: number }>();
// For one account, or for everyone.
export function heldToday(userId?: string) {
  const day = dayIST();
  for (const [id, held] of unwritten) if (held.day !== day) unwritten.delete(id);
  if (userId) return unwritten.get(userId)?.paise ?? 0;
  return [...unwritten.values()].reduce((n, held) => n + held.paise, 0);
}

// Runs one paid operation and records its size and cost. Without a user (local mode) it only runs it.
// `pages` is the length of the document being sent, when there is one.
export async function metered<T>(
  userId: string | undefined,
  op: (typeof paidOps)[number],
  run: () => Promise<T>,
  pages?: number,
): Promise<T> {
  if (!userId) return run();
  const outcome = await collect(run);
  const { error } = outcome;
  const calls = outcome.calls.map((c) => ({ ...c, pages }));
  const ok = !('error' in outcome);
  const status = (error instanceof DisplayError && error.upstream) || null;
  // Our own refusals before any call are not usage. Any other error is a call that never got an answer.
  if (calls.length || status || (!ok && !(error instanceof DisplayError))) {
    const row = { user_id: userId, op, ok, status, units: units(calls), cost_paise: costPaise(calls) };
    // Waited for, so the user's next request sees it. The result is already paid for: a failed write must not lose it.
    await database('kn_usage', 'POST', { select: 'id' }, row).catch((e) => {
      console.error('Usage write failed: ' + op + ' ' + (e instanceof DisplayError ? e.status : 'no answer'));
      unwritten.set(userId, { paise: heldToday(userId) + row.cost_paise, day: dayIST() });
    });
  }
  if (!ok) throw error;
  return outcome.result as T;
}

// Every matching usage row: Supabase returns at most 1000 at a time.
export async function usageRows<T>(query: Record<string, string>) {
  const page = 1000;
  const all: T[] = [];
  for (;;) {
    const rows = await database<T>('kn_usage', 'GET', {
      ...query,
      order: 'id',
      limit: String(page),
      offset: String(all.length),
    });
    for (const row of rows) all.push(row);
    if (rows.length < page) return all;
  }
}

export async function spentToday(userId: string) {
  try {
    const rows = await usageRows<{ cost_paise: number }>({
      user_id: 'eq.' + userId,
      at: 'gte.' + dayIST() + 'T00:00:00+05:30',
      select: 'cost_paise',
    });
    return rows.reduce((n, row) => n + row.cost_paise, 0) + heldToday(userId);
  } catch {
    throw new DisplayError('Usage could not be checked. Try again shortly.', 503);
  }
}

export async function overLimit(profile: Profile) {
  return (await spentToday(profile.user_id)) >= profile.daily_limit_paise;
}
