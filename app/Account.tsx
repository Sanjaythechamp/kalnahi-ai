'use client';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { Brand } from './ui';
import { api, ClientError, errorOf } from './inputs';
import { setUser } from './identity';
import { SignIn, type SignInStep } from './SignIn';
import { codeStillGood, signInProblem, unreached } from '../lib/signin';

type User = { id: string; email: string };
type Review = { item_id: string; due: string };
type ResponseData<T> = { payload: T | null; version: number; reminders: Review[] };
// `admin` only decides whether the menu shows a link. The server checks every admin request itself.
export type Account<T> = { user: User; admin: boolean; data: ResponseData<T> };
// Where a person stands: a sign-in step, or `open` with their workspace (none in local mode).
type Entry<T> = { state: SignInStep | 'open'; user?: User; admin?: boolean; data?: ResponseData<T> };
async function enter<T>(): Promise<Entry<T>> {
  const { cloud, user, profile } = await api<{
    cloud: boolean;
    user?: User;
    profile?: { state: 'pending' | 'active' | 'disabled'; admin: boolean };
  }>('bootstrap');
  setUser(user?.id);
  if (!cloud) return { state: 'open' };
  if (!user) return { state: 'email' };
  if (!profile) return { state: 'name', user };
  if (profile.state !== 'active') return { state: profile.state, user };
  const { admin } = profile;
  return { state: 'open', user, admin, data: await api<ResponseData<T>>('workspace', { op: 'read' }) };
}
export function Access<T>({ children }: { children: (account?: Account<T>) => ReactNode }) {
  const [account, setAccount] = useState<Account<T>>();
  const [state, view] = useState<'loading' | SignInStep | 'open' | 'failed'>('loading');
  const [email, setEmail] = useState('');
  const [message, report] = useState('');
  const [busy, wait] = useState(false);
  const [notice, tell] = useState('');
  const working = useRef(false);
  // The address whose code has been sent and not yet used.
  const sentTo = useRef('');
  function show({ state, user, admin, data }: Entry<T>) {
    if (user) setEmail(user.email);
    if (user && data) setAccount({ user, admin: !!admin, data });
    view(state);
  }
  function fail(e: unknown, message = errorOf(e)) {
    report(message);
    view('failed');
  }
  useEffect(() => {
    if (/^#provider\/[\da-f-]+\/[\da-f-]+$/.test(location.hash)) return view('open');
    let active = true;
    enter<T>().then(
      (entry) => active && show(entry),
      (e) => active && fail(e),
    );
    return () => {
      active = false;
    };
  }, []);
  // One request at a time. A failure leaves the person on the same step with the server's message, and is
  // returned.
  async function run(task: () => Promise<void>): Promise<unknown> {
    if (working.current) return;
    working.current = true;
    wait(true);
    report('');
    tell('');
    try {
      await task();
    } catch (e) {
      report(signInProblem(e));
      return e;
    } finally {
      working.current = false;
      wait(false);
    }
  }
  // After a sign-in or registration that worked, the form is spent, so a failure here offers Retry instead.
  const proceed = () => enter<T>().then(show, (e) => fail(e, signInProblem(e)));
  if (state === 'open') return children(account);
  if (state !== 'loading' && state !== 'failed')
    return (
      <SignIn
        step={state}
        email={email}
        busy={busy}
        error={message}
        notice={notice}
        onEmail={(email) =>
          void run(async () => {
            try {
              await api('code', { email });
              sentTo.current = email;
            } catch (e) {
              if (!codeStillGood(e, email, sentTo.current)) throw e;
              // The code already in their inbox still works, so they go on to enter it, with the server's message.
              report(signInProblem(e));
            }
            setEmail(email);
            view('code');
          })
        }
        onCode={(token) =>
          void run(async () => {
            await api('login', { email, token });
            sentTo.current = '';
            await proceed();
          })
        }
        onResend={async () => {
          const problem = await run(async () => {
            await api('code', { email });
            sentTo.current = email;
          });
          return problem === undefined ? 'sent' : unreached(problem) ? 'unreached' : 'refused';
        }}
        onName={(name, phone) =>
          void run(async () => {
            await api('register', { name, phone });
            await proceed();
          })
        }
        onRestart={() => {
          if (state === 'pending')
            return void run(async () => {
              const entry = await enter<T>();
              show(entry);
              if (entry.state === 'pending') tell('Still waiting for approval.');
            });
          report('');
          view('email');
        }}
        onSignOut={() =>
          void run(async () => {
            await api('logout');
            setUser();
            setEmail('');
            view('email');
          })
        }
      />
    );
  return (
    <main style={{ maxWidth: 430, margin: '10vh auto', padding: 24, height: 'auto' }} className="stack">
      <Brand />
      {state === 'loading' && <p role="status">Opening workspace…</p>}
      {message && (
        <p role="alert" className="error">
          {message}
        </p>
      )}
      {state === 'failed' && (
        <button className="secondary" onClick={() => location.reload()}>
          Retry
        </button>
      )}
    </main>
  );
}

export function useCloudSave<T>(account: Account<T> | undefined, data: T, ready: boolean) {
  const last = useRef<T | undefined>(undefined);
  const version = useRef(account?.data.version || 0);
  const queue = useRef<T | undefined>(undefined);
  const saving = useRef(false);
  const failed = useRef(false);
  const [state, status] = useState('Saved');
  const [issue, problem] = useState('');
  const [retryable, allowRetry] = useState(false);
  async function flush() {
    if (saving.current || failed.current || !queue.current) return;
    saving.current = true;
    status('Saving…');
    try {
      while (queue.current) {
        const payload: T = queue.current;
        queue.current = undefined;
        const next = await api<{ version: number }>('workspace', {
          op: 'save',
          version: version.current,
          payload,
        });
        version.current = next.version;
      }
      status('Saved');
    } catch (e) {
      failed.current = true;
      allowRetry(!(e instanceof ClientError) || e.status >= 500 || e.status === 429);
      problem(errorOf(e));
      status('Unsaved');
    } finally {
      saving.current = false;
    }
  }
  useEffect(() => {
    if (!ready || !account || data === last.current) return;
    const initial = !last.current;
    last.current = data;
    if (initial) return;
    queue.current = data;
    void flush();
  }, [account, data, ready]);
  useEffect(() => {
    if (!account) return;
    const leaving = (e: BeforeUnloadEvent) => {
      if (saving.current || failed.current || queue.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener('beforeunload', leaving);
    return () => window.removeEventListener('beforeunload', leaving);
  }, [account]);
  function retry() {
    if (!retryable || saving.current || !failed.current) return;
    failed.current = false;
    allowRetry(false);
    queue.current = data;
    void flush().then(() => {
      if (!failed.current) problem('');
    });
  }
  return {
    state,
    issue,
    retry,
    retryable,
    signOut: async () => {
      if (saving.current || failed.current || queue.current)
        throw Error('Check unsaved changes before signing out.');
      await api('logout');
      setUser();
      location.replace('/');
    },
  };
}
