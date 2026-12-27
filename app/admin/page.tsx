'use client';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, ClientError, errorOf } from '../inputs';
import { setUser } from '../identity';
import { Brand } from '../ui';
import { pretty } from '../../lib/core';
import { lane } from '../../lib/lane';
import type { paidOps } from '../../lib/meter';
import type { Profile } from '../../lib/profile';

type User = Profile & { admin: boolean; online: boolean; callsToday: number; paiseToday: number };
type People = { users: User[]; pending: number; active: number; paiseToday: number };
type Day = { day: string; paise: number; calls: number; byOp: Record<string, { calls: number; paise: number }> };
type Failure = { at: string; email: string; op: string; status: number | null };

const tabs = ['Users', 'Usage', 'Errors'] as const;
type Tab = (typeof tabs)[number];
const ops: Record<(typeof paidOps)[number], string> = {
  plan: 'Plan',
  transcribe: 'Transcribe',
  speak: 'Speak',
  document: 'Document',
  talk: 'Talk',
  insight: 'Insight',
  improve: 'Improve email',
};
const opName = (op: string) => (ops as Record<string, string>)[op] ?? op;
const actions = {
  pending: { op: 'approve', label: 'Approve', state: 'active' },
  active: { op: 'disable', label: 'Disable', state: 'disabled' },
  disabled: { op: 'enable', label: 'Enable', state: 'active' },
} as const;
const statuses = { pending: 'Pending', active: 'Active', disabled: 'Disabled' };
const estimate = "Estimated from Sarvam's published prices.";

const money = (paise: number) => (paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
const rupees = (paise: number) => (paise / 100).toFixed(paise % 100 ? 2 : 0);
const moment = (at: string) =>
  new Date(at).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
function ago(at: string | null) {
  if (!at) return 'never';
  const minutes = Math.max(1, Math.round((Date.now() - Date.parse(at)) / 60000));
  if (minutes < 60) return minutes + ' min ago';
  const [n, unit] = minutes < 1440 ? [Math.round(minutes / 60), 'hour'] : [Math.round(minutes / 1440), 'day'];
  return n + ' ' + unit + (n === 1 ? '' : 's') + ' ago';
}

export default function AdminPage() {
  const [allowed, allow] = useState(false);
  const [failed, fail] = useState('');
  useEffect(() => {
    let active = true;
    api<{ user?: { id: string }; profile?: { admin: boolean } }>('bootstrap').then(
      ({ user, profile }) => {
        if (!active) return;
        if (!profile?.admin) return location.replace('/');
        setUser(user?.id);
        allow(true);
      },
      (e) => active && fail(errorOf(e)),
    );
    return () => {
      active = false;
    };
  }, []);
  if (allowed) return <Admin />;
  // Nothing here says what this page is until the server has confirmed an owner.
  if (!failed) return null;
  return (
    <main className="stack">
      <p role="alert" className="error">
        {failed}
      </p>
      <button className="secondary" onClick={() => location.reload()}>
        Retry
      </button>
    </main>
  );
}

// Loads again whenever `key` changes. An answer to an older key is dropped.
function useList<T>(body: object, key: string) {
  const [state, set] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    let active = true;
    api<T>('admin', body).then(
      (data) => active && set({ key, data }),
      (e) => active && set({ key, error: errorOf(e) }),
    );
    return () => {
      active = false;
    };
  }, [key]);
  return state?.key === key ? state : undefined;
}

function Admin() {
  const [tab, choose] = useState<Tab>('Users');
  const [people, setPeople] = useState<People>();
  const [error, report] = useState('');
  const [loading, wait] = useState(true);
  const [round, again] = useState(0);
  const latest = useRef(0);
  const fetching = useRef(false);
  async function load(quiet = false) {
    const turn = ++latest.current;
    fetching.current = true;
    wait(true);
    try {
      const data = await api<People>('admin', { op: 'users' });
      if (turn !== latest.current) return;
      setPeople(data);
      report('');
    } catch (e) {
      if (turn === latest.current && !quiet) report(errorOf(e));
    } finally {
      if (turn === latest.current) {
        fetching.current = false;
        wait(false);
      }
    }
  }
  useEffect(() => void load(), []);
  // A saved change is shown at once, in place, so the row does not move from under the pointer.
  function patch(id: string, change: Partial<User>) {
    // A list requested before this change would undo it on screen, so ask again.
    if (fetching.current) void load(true);
    setPeople((old) => {
      if (!old) return old;
      const users = old.users.map((u) => (u.user_id === id ? { ...u, ...change } : u));
      const count = (state: string) => users.filter((u) => u.state === state).length;
      return { ...old, users, pending: count('pending'), active: count('active') };
    });
  }
  function move(e: KeyboardEvent) {
    const at = tabs.indexOf(tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at + tabs.length - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[to % tabs.length];
    choose(next);
    document.getElementById('tab-' + next)?.focus();
  }
  return (
    <div className="admin">
      <header>
        <div className="header">
          <a href="/" aria-label="kalNahi AI home">
            <Brand />
          </a>
          <button
            className="secondary"
            onClick={() => {
              void load();
              again(round + 1);
            }}
          >
            Refresh
          </button>
        </div>
      </header>
      <main>
        <h1>Admin</h1>
        <p className="admin-totals">
          {people &&
            `${people.pending} pending · ${people.active} active · ${money(people.paiseToday)} today (estimate)`}
        </p>
        <div className="tabs" role="tablist" aria-label="Admin" onKeyDown={move}>
          {tabs.map((name) => (
            <button
              key={name}
              id={'tab-' + name}
              role="tab"
              className="chip"
              aria-selected={tab === name}
              aria-controls="admin-panel"
              tabIndex={tab === name ? 0 : -1}
              onClick={() => choose(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <section id="admin-panel" role="tabpanel" aria-labelledby={'tab-' + tab} className="stack">
          {tab === 'Users' && (
            <>
              <Progress loading={loading && !people} error={error} />
              {people && <Users users={people.users} patch={patch} reload={() => void load(true)} />}
            </>
          )}
          {tab === 'Usage' && <Usage users={people?.users ?? []} round={round} />}
          {tab === 'Errors' && <Errors round={round} />}
        </section>
      </main>
    </div>
  );
}

function Progress({ loading, error }: { loading: boolean; error?: string }) {
  return (
    <>
      {loading && <p role="status">Loading…</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </>
  );
}

// On a phone the tables are laid out as cards, which makes some browsers drop the table roles, so
// they are given explicitly.
function Head({ columns }: { columns: string[] }) {
  return (
    <thead role="rowgroup">
      <tr role="row">
        {columns.map((name) => (
          <th key={name} role="columnheader" scope="col">
            {name || <span className="sr">Action</span>}
          </th>
        ))}
      </tr>
    </thead>
  );
}

type Change = { patch: (id: string, change: Partial<User>) => void; reload: () => void };
function Users({ users, ...change }: { users: User[] } & Change) {
  if (!users.length)
    return (
      <p className="card empty">No one has registered yet. Share the app and new accounts will appear here.</p>
    );
  return (
    <div className="card">
      <table role="table" aria-label="Users" className="admin-users">
        <Head
          columns={['Name', 'Email', 'Last seen', 'Version', 'Calls today', '₹ today', 'Limit', 'Status', '']}
        />
        <tbody role="rowgroup">
          {users.map((u) => (
            <UserRow key={u.user_id} user={u} {...change} />
          ))}
        </tbody>
        <tfoot role="rowgroup">
          <tr role="row">
            <td role="cell" colSpan={6}>
              {estimate}
            </td>
            <td role="cell" colSpan={3} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function UserRow({ user, patch, reload }: { user: User } & Change) {
  const [amount, edit] = useState(rupees(user.daily_limit_paise));
  const [waiting, wait] = useState(0);
  const [saved, confirm] = useState(false);
  // Kept apart, so that starting an action does not hide why the limit was refused.
  const [errors, report] = useState({ limit: '', action: '' });
  const [run] = useState(lane);
  const busy = waiting > 0;
  const id = user.user_id;
  const who = `${user.name} (${user.email})`;
  const { op, label, state } = actions[user.state];
  const protectedOwner = user.admin && op === 'disable';
  const atLimit = user.state === 'active' && user.paiseToday >= user.daily_limit_paise;
  useEffect(() => edit(rupees(user.daily_limit_paise)), [user.daily_limit_paise]);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => confirm(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);
  // One change at a time for each account. Clicking a button while the limit is being edited saves the limit
  // first, so the action waits for that instead of being lost. Undefined means a repeat that was dropped.
  async function send(kind: 'limit' | 'action', body: object, change: Partial<User>) {
    const done = run(JSON.stringify(body), async () => {
      try {
        await api('admin', { ...body, user: id });
        patch(id, change);
        return true;
      } catch (e) {
        report((old) => ({ ...old, [kind]: errorOf(e) }));
        // Without a clear refusal the change may still have been made, so ask for the real list.
        if (!(e instanceof ClientError) || e.status >= 500) reload();
        return false;
      }
    });
    if (!done) return;
    report((old) => ({ ...old, [kind]: '' }));
    wait((n) => n + 1);
    const ok = await done;
    wait((n) => n - 1);
    return ok;
  }
  async function saveLimit() {
    if (amount === rupees(user.daily_limit_paise)) return;
    // A blank or half-typed number is sent as null, which the server refuses; it must not become 0.
    const paise = amount.trim() ? Number((Number(amount) * 100).toFixed(4)) : null;
    const ok = await send('limit', { op: 'limit', paise }, { daily_limit_paise: paise! });
    if (ok === undefined) return;
    edit(rupees(ok ? paise! : user.daily_limit_paise));
    confirm(ok);
  }
  return (
    <tr role="row">
      <th role="rowheader" scope="row" className="admin-name">
        {user.name}
        {user.admin && <small>Owner</small>}
      </th>
      <td role="cell" className="admin-email">
        {user.email}
      </td>
      <td role="cell" data-label="Last seen">
        {user.online ? <span className="admin-online">online</span> : ago(user.last_seen)}
      </td>
      <td role="cell" data-label="Version">
        {user.app_version || '—'}
      </td>
      <td role="cell" data-label="Calls today" className="num">
        {user.callsToday}
      </td>
      <td role="cell" data-label="₹ today" className="num">
        {money(user.paiseToday)}
        {atLimit && <span className="tag attention">At limit</span>}
      </td>
      <td role="cell" data-label="Limit">
        <span className="field admin-limit">
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={1000}
            aria-label={'Daily limit in rupees for ' + who}
            value={amount}
            readOnly={busy}
            onChange={(e) => edit(e.target.value)}
            onBlur={() => void saveLimit()}
            onKeyDown={(e) => e.key === 'Enter' && void saveLimit()}
            // Scrolling the page over a focused number field would change the limit.
            onWheel={(e) => e.currentTarget.blur()}
          />
          <small role="status">{saved && 'Saved'}</small>
        </span>
      </td>
      <td role="cell" data-label="Status">
        <span className={'tag ' + { pending: 'attention', active: 'green', disabled: 'off' }[user.state]}>
          {statuses[user.state]}
        </span>
      </td>
      <td role="cell" className="admin-action">
        {protectedOwner ? (
          <small>An owner account cannot be turned off.</small>
        ) : (
          <button
            className={op === 'approve' ? 'primary' : 'secondary'}
            aria-label={label + ' ' + who}
            aria-disabled={busy}
            // The second click of a double click would land on the opposite action.
            onClick={(e) => e.detail < 2 && void send('action', { op }, { state })}
          >
            {label}
          </button>
        )}
        {[errors.limit, errors.action].filter(Boolean).map((error, i) => (
          <small key={i} role="alert" className="admin-problem">
            {error}
          </small>
        ))}
      </td>
    </tr>
  );
}

function Usage({ users, round }: { users: User[]; round: number }) {
  const [user, pick] = useState('');
  const list = useList<{ days: Day[] }>({ op: 'usage', ...(user && { user }) }, user + ' ' + round);
  const days = list?.data?.days;
  return (
    <>
      <label className="field admin-pick">
        User
        <select value={user} onChange={(e) => pick(e.target.value)}>
          <option value="">Everyone</option>
          {users.map((u) => (
            <option key={u.user_id} value={u.user_id}>
              {u.name} ({u.email})
            </option>
          ))}
        </select>
      </label>
      <Progress loading={!list} error={list?.error} />
      {days?.length === 0 && <p className="card empty">No AI use in the last 30 days.</p>}
      {!!days?.length && (
        <div className="card">
          <table role="table" aria-label="Usage by day" className="admin-usage">
            <Head columns={['Day', 'Calls', '₹', ...Object.values(ops)]} />
            <tbody role="rowgroup">
              {days.map((d) => (
                <tr role="row" key={d.day}>
                  <th role="rowheader" scope="row">
                    {pretty(d.day)}
                  </th>
                  <td role="cell" data-label="Calls" className="num">
                    {d.calls}
                  </td>
                  <td role="cell" className="num">
                    {money(d.paise)}
                  </td>
                  {Object.entries(ops).map(([op, name]) => {
                    const calls = d.byOp[op]?.calls ?? 0;
                    return (
                      <td role="cell" key={op} data-label={name} className={'num op' + (calls ? '' : ' none')}>
                        {calls}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot role="rowgroup">
              <tr role="row">
                <td role="cell" colSpan={3}>
                  {estimate}
                </td>
                <td role="cell" colSpan={6} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}

function Errors({ round }: { round: number }) {
  const list = useList<{ errors: Failure[] }>({ op: 'errors' }, String(round));
  const errors = list?.data?.errors;
  return (
    <>
      <Progress loading={!list} error={list?.error} />
      {errors?.length === 0 && <p className="card empty">No failed requests.</p>}
      {!!errors?.length && (
        <div className="card">
          <table role="table" aria-label="Failed requests" className="admin-errors">
            <Head columns={['Time', 'User', 'Operation', 'Status']} />
            <tbody role="rowgroup">
              {errors.map((e, i) => (
                <tr role="row" key={i}>
                  <td role="cell" className="num">
                    {moment(e.at)}
                  </td>
                  <td role="cell" className="admin-email">
                    {e.email || '—'}
                  </td>
                  <td role="cell">{opName(e.op)}</td>
                  <td role="cell" className="num">
                    {e.status ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
