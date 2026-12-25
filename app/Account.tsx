'use client';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { Brand } from './ui';
import { api, ClientError, errorOf } from './inputs';
import { setUser } from './identity';

type User = { id: string; email: string };
type Review = { item_id: string; due: string };
type ResponseData<T> = { payload: T | null; version: number; reminders: Review[] };
export type Account<T> = { user: User; data: ResponseData<T> };
export function Access<T>({ children }: { children: (account?: Account<T>) => ReactNode }) {
  const [account, setAccount] = useState<Account<T>>();
  const [state, view] = useState<'loading' | 'login' | 'open' | 'failed'>('loading');
  const [message, report] = useState('');
  const [busy, wait] = useState(false);
  useEffect(() => {
    let active = true;
    async function init() {
      if (/^#provider\/[\da-f-]+\/[\da-f-]+$/.test(location.hash)) {
        if (active) view('open');
        return;
      }
      const result = await api<{ cloud: boolean; user?: User }>('bootstrap');
      if (!active) return;
      if (result.cloud && !result.user) return view('login');
      setUser(result.user?.id);
      if (result.cloud && result.user) {
        const data = await api<ResponseData<T>>('workspace', { op: 'read' });
        if (!active) return;
        setAccount({ user: result.user, data });
      }
      view('open');
    }
    init().catch((e) => {
      if (active) {
        report(errorOf(e));
        view('failed');
      }
    });
    return () => {
      active = false;
    };
  }, []);
  if (state === 'open') return children(account);
  return (
    <main style={{ maxWidth: 430, margin: '10vh auto', padding: 24, height: 'auto' }} className="stack">
      <Brand />
      {state === 'loading' && <p role="status">Opening workspace…</p>}
      {state === 'login' && (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            wait(true);
            report('');
            try {
              await api('login', { email: fields.get('email'), password: fields.get('password') });
              location.replace('/');
            } catch (e) {
              report(errorOf(e));
              wait(false);
            }
          }}
        >
          <h2>Sign in to your workspace</h2>
          <p className="note">
            Use your invited pilot account. Service providers can open their private link directly.
          </p>
          <label className="field">
            Email
            <input type="email" name="email" required autoComplete="username" />
          </label>
          <label className="field">
            Password
            <input type="password" name="password" autoComplete="current-password" required />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      )}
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
