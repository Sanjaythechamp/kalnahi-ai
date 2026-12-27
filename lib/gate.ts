import { DisplayError } from './sarvam.ts';
import type { Profile } from './profile.ts';

const open = ['bootstrap', 'code', 'login', 'logout', 'register', 'service'];

// Decides from the account's state alone; anything but an active account is refused.
export function gate(action: string, profile: Profile | undefined) {
  if (open.includes(action) || profile?.state === 'active') return;
  if (!profile) throw new DisplayError('Finish creating your account.', 403);
  if (profile.state === 'pending') throw new DisplayError('Your account is waiting for approval.', 403);
  throw new DisplayError('This account has been turned off.', 403);
}

// The caller's address, from the header the host's trusted proxy sets.
export function clientKey(headers: Headers) {
  const name = process.env.KN_CLIENT_IP_HEADER?.trim();
  return (name && headers.get(name)?.split(',')[0].trim()) || undefined;
}
