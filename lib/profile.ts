import { z } from 'zod';
import { database } from './cloud.ts';
import { DisplayError } from './sarvam.ts';

export type State = 'pending' | 'active' | 'disabled';
export type Profile = {
  user_id: string;
  email: string;
  name: string;
  phone: string;
  state: State;
  daily_limit_paise: number;
  created_at: string;
  last_seen: string | null;
  app_version: string | null;
};

const clean = (email: string) => email.trim().toLowerCase();

export function isAdmin(email: string) {
  const owners = (process.env.KN_ADMIN_EMAILS || '').split(',').map(clean).filter(Boolean);
  return owners.includes(clean(email));
}

// New accounts wait for the owner's approval only when KN_APPROVAL is "on". Otherwise a verified email is enough.
export const approvalOn = () => process.env.KN_APPROVAL?.trim() === 'on';

export async function getProfile(userId: string): Promise<Profile | undefined> {
  const [row] = await database<Profile>('kn_profiles', 'GET', { user_id: 'eq.' + userId, select: '*' });
  return row;
}

const details = z
  .object({
    name: z.string().trim().min(1).max(60),
    phone: z
      .string()
      .trim()
      .regex(/^([0-9 +-]{7,20})?$/),
  })
  .strict();
export async function createProfile(user: { id: string; email: string }, input: unknown) {
  const { name, phone } = details.parse(input);
  const email = clean(user.email);
  const [row] = await database<Profile>(
    'kn_profiles',
    'POST',
    { select: '*' },
    { user_id: user.id, email, name, phone, state: isAdmin(email) || !approvalOn() ? 'active' : 'pending', daily_limit_paise: 2500 },
  );
  return row;
}

export function listProfiles() {
  return database<Profile>('kn_profiles', 'GET', { select: '*', order: 'created_at.desc' });
}

function update(userId: string, patch: Partial<Profile>) {
  return database<Profile>('kn_profiles', 'PATCH', { user_id: 'eq.' + userId }, patch);
}

async function change(userId: string, patch: Partial<Profile>) {
  const rows = await update(userId, patch);
  if (!rows.length) throw new DisplayError('That account no longer exists. Refresh the list.', 404);
}

export function setState(userId: string, state: State) {
  return change(userId, { state });
}

export function setLimit(userId: string, paise: number) {
  return change(userId, { daily_limit_paise: paise });
}

const seen = new Map<string, number>();
export async function touch(userId: string, version: string | null, now = Date.now()) {
  const last = seen.get(userId);
  if (last !== undefined && now - last < 60000) return;
  seen.set(userId, now);
  await update(userId, { last_seen: new Date(now).toISOString(), app_version: version });
}
