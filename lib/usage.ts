// Only aggregate successful app operations. No request data or provider responses are retained.
export const operations = ['connect', 'plan', 'transcribe', 'speak', 'document'] as const;
type Operation = (typeof operations)[number];
export type Totals = Record<Operation, number> & { spentPaise?: number };
export const budgetPaise = 50000;
export const usageChange = 'kalnahi:usage';
export const usageKey = (account?: string) => 'kalnahi.usage.' + (account || 'local');

export function parseSpend(input: string) {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(input.trim())) return;
  return Math.round(Number(input) * 100);
}

export function readUsage(account?: string): Totals {
  const raw = localStorage.getItem(usageKey(account));
  const data = raw ? JSON.parse(raw) : {};
  const totals: Totals = { connect: 0, plan: 0, transcribe: 0, speak: 0, document: 0 };
  for (const key of [...operations, 'spentPaise'] as const) {
    if (Number.isSafeInteger(data?.[key]) && data[key] >= 0) totals[key] = data[key];
  }
  return totals;
}

function writeUsage(account: string | undefined, totals: Totals) {
  localStorage.setItem(usageKey(account), JSON.stringify(totals));
  window.dispatchEvent(new Event(usageChange));
}

export function saveSpend(account: string | undefined, input: string) {
  const spentPaise = parseSpend(input);
  if (spentPaise === undefined) return false;
  writeUsage(account, { ...readUsage(account), spentPaise });
  return true;
}

export function recordUsage(account: string | undefined, action: string, result: unknown) {
  const key = operations.find((op) => op === action);
  if (!key || (key === 'plan' && (result as { engine?: string } | null)?.engine !== 'sarvam')) return;
  try {
    const totals = readUsage(account);
    totals[key]++;
    writeUsage(account, totals);
  } catch {
    // A blocked or full browser store must never turn a successful API response into a retry.
  }
}
