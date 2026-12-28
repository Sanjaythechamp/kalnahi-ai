import type { Alarm, Outcome } from '../lib/ring';

// The Android app is this same website inside a shell that adds one thing a browser cannot do: ring and
// notify while kalNahi is closed or the phone is locked. The shell puts `Capacitor` on the window; in a
// browser none of this does anything.
type Shell = { isNativePlatform?: () => boolean; nativePromise?: (plugin: string, method: string, options?: object) => Promise<unknown> };
const shell = () => {
  const cap = typeof window === 'undefined' ? undefined : (window as unknown as { Capacitor?: Shell }).Capacitor;
  return cap?.isNativePlatform?.() && cap.nativePromise ? cap : undefined;
};
const ask = (method: string, options?: object) => shell()?.nativePromise?.('CallAlarm', method, options);

export const inShell = () => !!shell();
// The full list of reminders and calls still to come. The phone sets its own alarms from it.
export function syncAlarms(alarms: Alarm[]) {
  ask('sync', { alarms })?.catch(() => {});
}
// What happened on the phone while the app was closed: answered from the lock screen, snoozed, missed.
export async function takeOutcomes(): Promise<Outcome[]> {
  const reply = (await ask('outcomes')) as { outcomes?: Outcome[] } | undefined;
  return Array.isArray(reply?.outcomes) ? reply.outcomes : [];
}
// The call is over, so the app goes back behind the lock screen.
export function callEnded() {
  ask('callEnded')?.catch(() => {});
}

// What decides whether the phone can remind and ring, and its diary of what it did lately.
export type PhoneStatus = {
  notifications: boolean;
  callChannel: boolean;
  exact: boolean;
  fullScreen: boolean;
  battery: boolean;
  maker: string;
  android: string;
  alarms: number;
  next: number;
  log: string[];
};
export const phoneStatus = async () => (await ask('status')) as PhoneStatus | undefined;
// A test reminder in 15 seconds and a test call in 30.
export const testCall = () => ask('test');
export const openPhoneSetting = (what: 'notifications' | 'battery' | 'fullScreen' | 'exact' | 'app') => ask('open', { what });
