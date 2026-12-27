// `until` is when the newest accepted call leaves the window, so the key can be forgotten.
const hits = new Map<string, { times: number[]; until: number }>();
let swept = 0;

// Sliding window, held in memory: counts reset when the server restarts.
export function allow(key: string, max: number, windowMs: number, now = Date.now()) {
  // Only expired keys go, so a flood of new keys cannot reset an active limit.
  if (now - swept >= 60000) {
    swept = now;
    for (const [old, entry] of hits) if (entry.until <= now) hits.delete(old);
  }
  const entry = hits.get(key) || { times: [], until: 0 };
  entry.times = entry.times.filter((at) => at > now - windowMs);
  const ok = entry.times.length < max;
  if (ok) {
    entry.times.push(now);
    entry.until = Math.max(entry.until, now + windowMs);
  }
  hits.set(key, entry);
  return ok;
}

// Returns the newest place taken under a key, for a call that turned out not to count.
export function giveBack(key: string) {
  hits.get(key)?.times.pop();
}

// How many keys are held, for tests.
export function tracked() {
  return hits.size;
}
