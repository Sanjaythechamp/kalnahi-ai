import { z } from 'zod';
import { database } from './cloud.ts';
import { addDays, dayIST } from './core.ts';
import { heldToday, usageRows } from './meter.ts';
import { getProfile, isAdmin, listProfiles, setLimit, setState } from './profile.ts';
import { DisplayError } from './sarvam.ts';

// The caller has already been checked to be an owner: see `admin` in the API route.
const user = z.uuid().toLowerCase();
const request = z.discriminatedUnion('op', [
  z.object({ op: z.literal('users') }).strict(),
  z.object({ op: z.literal('usage'), user: user.optional() }).strict(),
  z.object({ op: z.literal('errors') }).strict(),
  z.object({ op: z.literal(['approve', 'enable', 'disable']), user }).strict(),
  z.object({ op: z.literal('limit'), user, paise: z.unknown() }).strict(),
]);
const limitPaise = z.number().int().min(0).max(100000);

// `caller` is the id of the signed-in owner.
export async function admin(body: unknown, caller: string): Promise<unknown> {
  const req = request.parse(body);
  switch (req.op) {
    case 'users':
      return users();
    case 'usage':
      return usage(req.user);
    case 'errors':
      return errors();
    case 'approve':
    case 'enable':
      await setState(req.user, 'active');
      return { ok: true };
    case 'disable': {
      const own = req.user === caller.toLowerCase();
      const profile = own ? undefined : await getProfile(req.user);
      if (own || (profile && isAdmin(profile.email)))
        throw new DisplayError('An owner account cannot be turned off.');
      await setState(req.user, 'disabled');
      return { ok: true };
    }
    case 'limit': {
      const paise = limitPaise.safeParse(req.paise);
      if (!paise.success) throw new DisplayError('Enter a limit between ₹0 and ₹1,000.');
      await setLimit(req.user, paise.data);
      return { ok: true };
    }
  }
}

// Calls count successful rows only. Money counts every row, plus today's spend that could not be
// written, so that it matches what the daily limit counts.
async function users() {
  const [profiles, rows] = await Promise.all([
    listProfiles(),
    usageRows<{ user_id: string; ok: boolean; cost_paise: number }>({
      at: 'gte.' + dayIST() + 'T00:00:00+05:30',
      select: 'user_id,ok,cost_paise',
    }),
  ]);
  const today = new Map<string, { calls: number; paise: number }>();
  for (const row of rows) {
    const sum = today.get(row.user_id) ?? { calls: 0, paise: 0 };
    sum.calls += Number(row.ok);
    sum.paise += row.cost_paise;
    today.set(row.user_id, sum);
  }
  const seen = (at: string | null) => (at ? Date.parse(at) : 0);
  const list = profiles
    .map((p) => ({
      ...p,
      admin: isAdmin(p.email),
      online: Date.now() - seen(p.last_seen) <= 5 * 60000,
      callsToday: today.get(p.user_id)?.calls ?? 0,
      paiseToday: (today.get(p.user_id)?.paise ?? 0) + heldToday(p.user_id),
    }))
    .sort(
      (a, b) =>
        Number(b.state === 'pending') - Number(a.state === 'pending') || seen(b.last_seen) - seen(a.last_seen),
    );
  return {
    users: list,
    pending: list.filter((u) => u.state === 'pending').length,
    active: list.filter((u) => u.state === 'active').length,
    paiseToday: list.reduce((n, u) => n + u.paiseToday, 0),
  };
}

type Day = { day: string; paise: number; calls: number; byOp: Record<string, { calls: number; paise: number }> };
async function usage(userId?: string) {
  const today = dayIST();
  const rows = await usageRows<{ at: string; op: string; ok: boolean; cost_paise: number }>({
    ...(userId && { user_id: 'eq.' + userId }),
    at: 'gte.' + addDays(today, -29) + 'T00:00:00+05:30',
    select: 'at,op,ok,cost_paise',
  });
  const days = new Map<string, Day>();
  const on = (day: string) => {
    const entry = days.get(day) ?? { day, paise: 0, calls: 0, byOp: {} };
    days.set(day, entry);
    return entry;
  };
  for (const row of rows) {
    const day = on(dayIST(Date.parse(row.at)));
    const op = (day.byOp[row.op] ??= { calls: 0, paise: 0 });
    for (const sum of [day, op]) {
      sum.calls += Number(row.ok);
      sum.paise += row.cost_paise;
    }
  }
  const held = heldToday(userId);
  if (held) on(today).paise += held;
  return { days: [...days.values()].sort((a, b) => b.day.localeCompare(a.day)) };
}

async function errors() {
  const [profiles, rows] = await Promise.all([
    listProfiles(),
    database<{ user_id: string; at: string; op: string; status: number | null }>('kn_usage', 'GET', {
      ok: 'eq.false',
      select: 'user_id,at,op,status',
      order: 'at.desc,id.desc',
      limit: '100',
    }),
  ]);
  const emails = new Map(profiles.map((p) => [p.user_id, p.email]));
  return {
    errors: rows.map(({ user_id, at, op, status }) => ({ at, email: emails.get(user_id) ?? '', op, status })),
  };
}
