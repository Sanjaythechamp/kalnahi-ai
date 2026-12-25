'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Sun,
  Moon,
  House,
  MessageCircle,
  CalendarDays,
  ListChecks,
  AudioLines,
  ArrowUp,
  Plus,
  FileText,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Volume2,
  Check,
  Settings2,
} from 'lucide-react';
import { Brand, Modal, Orb, Schedule, Symbol, Rows, summary, download } from './ui';
import { api, ClientError, Field, Voice, ProviderView, Editor, RecipientField, errorOf } from './inputs';
import Calls, { isCallReviewRequest, useCallReview } from './Calls';
import { reminderStyles, type ReminderStyle } from '../lib/core';
import PersonalVoice, { personalAudio, voiceKey } from './PersonalVoice';
import { speakReminder } from './reminderVoice';
import {
  activity,
  applyOffer,
  followUps,
  googleResult,
  planningHistory,
  waitingForOffer,
  type ActivityItem as Item,
  type Chat,
} from './activity';
import {
  type Plan,
  type Evidence,
  type Settings,
  type Action,
  type Connection,
  type RequestInfo,
  labels,
  kinds,
  dayIST,
  reviewCopy,
  pretty,
  addDays,
  clock,
  ics,
  scheduled,
  empty,
  validate,
  emailOk,
  whatsappUrl,
  slotIssue,
  overlaps,
} from '../lib/core';

type Draft = Plan & { engine: string };

type Workspace = { items: Item[]; chat: Chat[]; doc?: Evidence; draft?: Draft; cfg: Settings };
type Link = Connection & { account?: string };
type ServiceResult = { info: RequestInfo; ownerKey: string; providerKey: string };
const local: Link = { source: 'local', sarvam: false, google: false, configured: false };
const initial: Workspace = {
  items: [],
  chat: [],
  cfg: { name: 'Sanjay', language: 'Hinglish', dark: false },
};
const key = 'kalnahi.workspace.1';
const navigation = { Today: House, Chat: MessageCircle, Tasks: ListChecks, Calendar: CalendarDays };
type Page = keyof typeof navigation;
const filterChoices = ['All', 'Needs you', 'In progress', 'Done'] as const;
const titles = {
  settings: 'Assistant settings',
  review: 'Review your plan',
  voice: 'Voice',
  detail: 'Task details',
  document: 'Document evidence',
  add: 'Add to your day',
  google: 'Confirm with Google',
  reset: 'Clear this workspace?',
  edit: 'Edit draft',
  calls: 'Missed calls',
};
type Panel = keyof typeof titles | '';
const groupOf = (v: Item) =>
  v.status === 'done'
    ? 'Done'
    : v.status === 'draft' ||
        v.googleUncertain ||
        v.status === 'uncertain' ||
        v.service?.phase === 'offered' ||
        (v.due && v.due <= dayIST())
      ? 'Needs you'
      : 'In progress';
const example =
  'Follow up with priya@example.com about our meeting and block 30 minutes for my portfolio tomorrow at 3 PM.';
const hinglish =
  'Priya ko meeting ke liye follow-up bhejo aur kal shaam 3 baje portfolio ke liye 30 minutes block karo.';
const repair =
  'Book RO service for Saturday between 10 AM and 1 PM. Check the visit fee under my AMC. Do not approve any charges.';
const explain =
  'You can plan tasks by typing a request.';
const strip = (a: Action): Action => ({
  kind: a.kind,
  title: a.title,
  date: a.date,
  time: a.time,
  minutes: a.minutes,
  recipient: a.recipient,
  details: a.details,
});

function readWorkspace(): Workspace {
  const text = localStorage.getItem(key);
  if (!text)
    return { ...initial, cfg: { ...initial.cfg, dark: matchMedia('(prefers-color-scheme:dark)').matches } };
  return JSON.parse(text);
}
import { Access, useCloudSave, type Account } from './Account';
import { Usage } from './Usage';
export default function App() {
  return (
    <Access<Workspace>>
      {(account) => <WorkspaceApp key={account?.user.id || 'local'} account={account} />}
    </Access>
  );
}
function WorkspaceApp({ account }: { account?: Account<Workspace> }) {
  const callReview = useCallReview();
  const [ready, setReady] = useState(false),
    [provider, providerOf] = useState<string[]>([]);
  const [w, set] = useState(initial),
    [link, connect] = useState(local);
  const [page, navigate] = useState<Page>('Today'),
    [panel, open] = useState<Panel>(''),
    [selected, selectId] = useState('');
  const [day, selectDay] = useState(dayIST()),
    [filter, choose] = useState<(typeof filterChoices)[number]>('All');
  const [query, type] = useState(''),
    [busy, progress] = useState(''),
    [error, problem] = useState(''),
    [notice, tell] = useState('');
  const [counter, respond] = useState(''),
    [editing, edit] = useState<Action>(empty()),
    [now, tick] = useState(Date.now());
  const [listening, playback] = useState(false);
  const [upload, pick] = useState<File>(),
    [docJob, remember] = useState<{ job: string; name: string }>();
  const feed = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    audio = useRef<HTMLAudioElement | null>(null),
    locking = useRef(false);
  const cloud = useCloudSave(account, w, ready);
  const today = dayIST(now),
    draft = w.draft,
    items = w.items,
    cfg = w.cfg;
  const planning = link.sarvam ? 'Sarvam AI' : 'Local mode';
  const chosen = items.find((v) => v.id === selected);
  const approveLabel =
    'Approve ' + (draft?.actions.length || 0) + ' action' + (draft?.actions.length === 1 ? '' : 's');
  const needs = items.filter((a) => groupOf(a) === 'Needs you'),
    active = items.filter((a) => groupOf(a) === 'In progress');
  const slot = items.filter((a) => scheduled(a) && a.date === day);
  const due = followUps(items, today);
  const first = needs[0] || active[0];
  const decision = needs.length + Number(Boolean(draft));
  const greeting = Number(
    new Date(now).toLocaleString('en-GB', { hour: '2-digit', timeZone: 'Asia/Kolkata', hourCycle: 'h23' }),
  );
  const greet = greeting < 12 ? 'Good morning' : greeting < 17 ? 'Good afternoon' : 'Good evening';
  const view = (p: Panel) => {
    problem('');
    tell('');
    open(p);
  };
  const close = () => {
    if (!locking.current) view('');
  };
  const config = (patch: Partial<Settings>) => set((old) => ({ ...old, cfg: { ...old.cfg, ...patch } }));
  function go(p: Page) {
    view('');
    navigate(p);
    if (p === 'Today') selectDay(today);
    if (p === 'Tasks') choose('All');
    window.scrollTo(0, 0);
  }
  function details(a: Item) {
    selectId(a.id);
    respond('');
    view('detail');
  }
  function update(id: string, patch: Partial<Item>, log?: string) {
    set((old) => {
      const item = old.items.find((i) => i.id === id);
      if (!item) return old;
      return {
        ...old,
        items: old.items.map((v) => (v.id === id ? { ...v, ...patch } : v)),
        chat: log ? activity(old.chat, item.title + '\n' + log) : old.chat,
      };
    });
  }
  function changeDraft(actions: Action[]) {
    set((old) => (old.draft ? { ...old, draft: { ...old.draft, actions } } : old));
    problem('');
  }
  function create(kind: Action['kind']) {
    view('review');
    if (draft) {
      tell('Finish or discard your current plan before starting a new one.');
      return;
    }
    const action = empty(kind);
    if (kind === 'event') action.date = day;
    if (kind === 'whatsapp') action.title = 'WhatsApp message';
    set((old) => ({
      ...old,
      draft: {
        engine: 'manual',
        reply: 'Enter the details to continue.',
        actions: [action],
      },
    }));
  }
  useEffect(() => {
    const match = location.hash.match(/^#provider\/([\da-f-]+)\/([\da-f-]+)$/);
    if (match) {
      providerOf([match[1], match[2]]);
      setReady(true);
      return;
    }
    try {
      if (account) {
        const payload = account.data.payload;
        set(
          payload || {
            ...initial,
            cfg: { ...initial.cfg, name: account.user.email.split('@')[0].slice(0, 60) },
          },
        );
        const reviews = account.data.reminders.filter((r) =>
          payload?.items.some(
            (i) => i.id === r.item_id && i.due === r.due && ['open', 'sent', 'waiting'].includes(i.status),
          ),
        );
        if (reviews.length) tell(reviews.length + ' scheduled follow-up(s) ready in Tasks.');
      } else set(readWorkspace());
    } catch {
      problem('Local storage is unavailable. Changes may be lost on reload.');
    }
    setReady(true);
    api<Link>('status')
      .then(connect)
      .catch(() => problem('Could not reach the server.'));
    const params = new URL(location.href).searchParams;
    if (params.get('example') === 'service') {
      navigate('Chat');
      type(repair);
    }
    if (params.get('view') === 'calls') open('calls');
    const google = params.get('google');
    if (google) {
      history.replaceState({}, '', location.pathname);
      if (google === 'connected') tell('Google connected.');
      else problem('Google sign-in failed. Check the redirect URI and test users.');
    }
    const timer = setInterval(() => tick(Date.now()), 30000);
    function sync(e: StorageEvent) {
      if (!account && e.key === key) {
        set(readWorkspace());
        open('');
        tell('Loaded the newest changes from another tab.');
      }
    }
    window.addEventListener('storage', sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener('storage', sync);
      audio.current?.pause();
    };
  }, []);
  useEffect(() => {
    if (!ready || provider.length) return;
    document.documentElement.classList.toggle('dark', cfg.dark);
    try {
      if (!account) localStorage.setItem(key, JSON.stringify(w));
    } catch {
      problem('Could not save changes. Local storage may be full.');
    }
  }, [w, ready, provider, cfg.dark]);
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [page, w.chat]);
  useEffect(() => {
    if (ready && !provider.length) document.title = page + ' · kalNahi AI';
  }, [ready, page, provider]);
  const [reminders, enableReminders] = useState(false);
  const alerted = useRef(new Set<string>());
  const announced = useRef(new Set<string>());
  const sampleKey = cfg.reminderStyle ? voiceKey(account?.user.id || 'local', cfg.reminderStyle) : '';
  const [voiceRevision, refreshVoice] = useState(0);
  const [hasVoice, setHasVoice] = useState(false);
  const voiceGeneration = useRef(0);
  useEffect(() => {
    setHasVoice(!!sampleKey && !!localStorage.getItem(sampleKey));
    return () => { voiceGeneration.current++; audio.current?.pause(); playback(false); };
  }, [sampleKey, voiceRevision]);
  async function playReminder(style: ReminderStyle) {
    const sample = sampleKey && localStorage.getItem(sampleKey);
    const version = ++voiceGeneration.current;
    try {
      const message = cfg.language === 'English' ? 'You have a follow-up to review. Open Kal Nahi.' : 'आपका एक काम बाकी है। कल नहीं खोलकर देखिए।';
      if (!sample) {
        audio.current?.pause();
        return speakReminder(style, cfg.language, () => problem('The reminder voice could not play in this browser.'));
      }
      const player = await personalAudio(sample, message, cfg.language);
      if (version !== voiceGeneration.current) return;
      audio.current?.pause(); audio.current = player;
      await player.play();
    } catch (e) { if (version === voiceGeneration.current) problem(errorOf(e)); }
  }
  useEffect(() => {
    if (!ready || provider.length || !cfg.reminderStyle) return;
    const fresh = followUps(items, today).map((i) => today + '/' + i.id).filter((k) => !announced.current.has(k));
    if (!fresh.length) return;
    fresh.forEach((k) => announced.current.add(k));
    void playReminder(cfg.reminderStyle);
  }, [ready, provider, items, today, cfg.reminderStyle, cfg.language]);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  const polling = useRef(false);
  const nextPoll = useRef(0);
  useEffect(() => {
    if (!ready || provider.length || !items.some((i) => i.status === 'waiting')) return;
    let disposed = false;
    async function poll() {
      if (document.hidden || locking.current || polling.current || !navigator.onLine) return;
      const pending = items.filter(
        (i) => waitingForOffer(i, Date.now()) && !(panel === 'detail' && selected === i.id && counter.trim()),
      );
      if (!pending.length) return;
      const item = pending[nextPoll.current++ % pending.length];
      const info = item.service!;
      polling.current = true;
      try {
        const result = await api<ServiceResult>('service', { op: 'read', id: info.id, key: item.ownerKey });
        if (!disposed && !locking.current && result.info.version > info.version)
          set((old) => applyOffer(old, item.id, result.info));
      } catch {
        // Manual refresh displays the exact error. Retry when the tab is active.
      } finally {
        polling.current = false;
      }
    }
    const timer = setInterval(poll, 15000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [ready, provider, items, panel, selected, counter]);
  useEffect(() => {
    if (!ready || !reminders || provider.length) return;
    const fresh = followUps(items, today)
      .map((i) => today + '/' + i.id)
      .filter((k) => !alerted.current.has(k));
    if (!fresh.length) return;
    try {
      const n = new Notification('kalNahi AI', {
        body: 'You have follow-ups to review. Open Tasks to see them.',
        tag: 'kalnahi-followups',
      });
      n.onclick = () => {
        window.focus();
        n.close();
      };
      fresh.forEach((k) => alerted.current.add(k));
    } catch {
      enableReminders(false);
      problem('Browser alerts are unavailable. Review due tasks on Today.');
    }
  }, [ready, reminders, items, today, provider]);
  async function toggleReminders() {
    if (reminders) return enableReminders(false);
    try {
      if ('Notification' in window && (await Notification.requestPermission()) === 'granted') {
        enableReminders(true);
        return;
      }
    } catch {}
    problem('Allow notifications in a supported browser, or review due tasks on Today.');
  }
  async function run(message: string, work: () => Promise<void>) {
    if (locking.current) return;
    locking.current = true;
    progress(message);
    problem('');
    tell('');
    try {
      await work();
    } catch (e) {
      problem(errorOf(e));
    } finally {
      locking.current = false;
      progress('');
    }
  }
  function hear(text: string) {
    if (listening) {
      audio.current?.pause();
      playback(false);
      return;
    }
    void run('Preparing audio…', async () => {
      const version = ++voiceGeneration.current;
      const sample = sampleKey && localStorage.getItem(sampleKey);
      const sound = sample ? await personalAudio(sample, text, cfg.language) :
        new Audio('data:audio/wav;base64,' + (await api<{ audio: string }>('speak', { text, language: cfg.language })).audio);
      if (version !== voiceGeneration.current) return;
      audio.current?.pause();
      audio.current = sound;
      sound.onended = () => playback(false);
      sound.onerror = () => playback(false);
      await sound.play();
      playback(true);
    });
  }
  async function plan(value: string) {
    const text = value.trim();
    if (!text) return;
    if (isCallReviewRequest(text)) {
      type('');
      view('calls');
      return;
    }
    if (draft) {
      view('review');
      tell('Finish or discard the current plan before starting another.');
      type(value);
      return;
    }
    type(text);
    open('');
    await run('Preparing your plan…', async () => {
      const context = items
        .filter((i) => scheduled(i) && i.date >= today)
        .map((i) => i.date + ' ' + i.time + ' for ' + i.minutes + ' minutes, busy')
        .join('; ')
        .slice(0, 1800);
      const result = await api<Draft>('plan', {
        text,
        language: cfg.language,
        name: cfg.name,
        doc: w.doc,
        context,
        history: planningHistory(w.chat),
      });
      type('');
      set((old) => ({
        ...old,
        chat: [
          ...old.chat,
          { role: 'user', text },
          { role: 'assistant', text: result.reply, engine: result.engine },
        ].slice(-80) as Chat[],
        draft: result.actions.length ? result : undefined,
      }));
      if (result.actions.length) view('review');
      else go('Chat');
    });
  }
  function suggested(value: string) {
    view('');
    type(value);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(0, 0);
    });
  }
  async function approve() {
    if (!draft) return;
    const err = validate(draft.actions, items);
    if (err) {
      problem(err);
      return;
    }
    if (draft.actions.filter((a) => a.kind === 'service').length > 1) {
      problem('Please create one provider request at a time.');
      return;
    }
    await run('Saving approved actions…', async () => {
      const added: Item[] = [];
      for (const a of draft.actions) {
        const id = crypto.randomUUID();
        const message = a.kind === 'email' || a.kind === 'whatsapp';
        const item: Item = {
          ...strip(a),
          id,
          status: message ? 'draft' : a.kind === 'event' ? 'booked' : 'open',
        };
        if (a.kind === 'service') {
          const data = await api<ServiceResult>('service', {
            op: 'create',
            title: a.title,
            details: a.details,
          });
          Object.assign(item, {
            status: 'waiting',
            service: data.info,
            ownerKey: data.ownerKey,
            providerKey: data.providerKey,
          });
        }
        added.push(item);
      }
      const result = added.map((a) => a.title + ' — ' + summary(a)).join('\n');
      set((old) => ({
        ...old,
        items: [...added, ...old.items],
        draft: undefined,
        chat: activity(old.chat, result),
      }));
      go('Tasks');
      tell('Added to this workspace. External actions require a separate confirmation.');
      const service = added.find((v) => v.kind === 'service');
      if (service) details(service);
      else if (added.length === 1 && added[0].status === 'draft') details(added[0]);
    });
  }
  function refreshOffer(i: Item, op = 'read') {
    if (!i.service) return;
    const info = i.service;
    void run('Updating request…', async () => {
      if (op === 'accept' && info.offer) {
        const err = slotIssue(info.offer);
        if (err) throw Error(err);
        if (items.some((v) => scheduled(v) && overlaps(v, info.offer!)))
          throw Error('This overlaps your schedule. Request another time.');
      }
      const { info: next } = await api<ServiceResult>('service', {
        op,
        id: info.id,
        key: i.ownerKey,
        version: info.version,

        response: op === 'counter' ? counter : undefined,
        ...(op === 'accept' && { checkGoogle: link.google, account: link.account }),
      });
      if (next.version <= info.version) {
        tell('No new provider updates.');
        return;
      }
      set((old) => applyOffer(old, i.id, next));
      respond('');
      tell(
        next.phase === 'confirmed'
          ? 'Provider offer accepted. Added to your local calendar.'
          : 'Request updated.',
      );
    });
  }
  function sendGoogle(i: Item) {
    void run('Waiting for Google…', async () => {
      try {
        const action = strip(i);
        if (i.kind === 'service') action.kind = 'event';
        const { receipt } = await api<{ receipt: string }>('write', {
          account: link.account,
          id: i.id,
          action,
          approved: true,
        });
        const result =
          i.kind === 'email'
            ? 'Gmail accepted the message. Awaiting a reply.'
            : 'Event added to Google Calendar.';
        update(i.id, googleResult(i, receipt), result + '\nGoogle reference · ' + receipt);
        view('detail');
        tell(i.kind === 'email' ? 'Gmail accepted your message.' : 'Event created in Google Calendar.');
      } catch (e) {
        if (!(e instanceof ClientError) || e.status >= 500) {
          update(i.id, googleResult(i), 'Google result unverified. Check your account before retrying.');
          view('detail');
        }
        throw e;
      }
    });
  }
  function changeConnection(path: string, data: object = {}) {
    void run('Checking connection…', async () => {
      connect(await api<Link>(path, data));
      tell('Connection updated.');
    });
  }
  async function extract() {
    if (!upload && !docJob) return;
    await run('Extracting evidence…', async () => {
      let record = docJob;
      if (!record && upload) {
        const form = new FormData();
        form.append('file', upload);
        const { job } = await api<{ job: string }>('document', form);
        record = { job, name: upload.name };
        remember(record);
      }
      if (!record) return;
      for (let step = 0; step < 20; step++) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        const result = await api<{ fields?: Evidence['fields']; partial?: boolean }>('result', {
          job: record.job,
        });
        if (result.fields) {
          const doc = { name: record.name, fields: result.fields };
          set((old) => ({ ...old, doc }));
          remember(undefined);
          pick(undefined);
          tell(
            result.partial
              ? 'Some pages were unreadable. Check the extracted text.'
              : 'Check each field against your original document.',
          );
          return;
        }
      }
      tell('Still processing. Check again without uploading twice.');
    });
  }
  useEffect(() => {
    if (error) document.querySelector('[role="alert"].error')?.scrollIntoView({ block: 'center' });
  }, [error]);
  if (!ready)
    return (
      <main>
        <Brand />
      </main>
    );
  if (account && cloud.issue)
    return (
      <main className="stack" style={{ maxWidth: 530, padding: 24, margin: '8vh auto' }}>
        <h2>Cloud changes paused</h2>
        <p role="alert" className="error">
          {cloud.issue}
        </p>
        <p>
          Download a private copy before reloading. It may contain service links and document details. Check
          any recent external actions before repeating them.
        </p>
        <button
          className="secondary"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([JSON.stringify(w)], { type: 'application/json' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = 'kalnahi-unsaved.json';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Download unsaved copy
        </button>
        {cloud.retryable && (
          <button className="primary" onClick={cloud.retry}>
            Retry saving
          </button>
        )}
        <button className="secondary" onClick={() => location.reload()}>
          Reload saved workspace
        </button>
      </main>
    );
  if (provider.length) return <ProviderView id={provider[0]} access={provider[1]} />;
  const alerts = (
    <>
      {busy && (
        <p className="info status" role="status">
          {busy}
        </p>
      )}
      {notice && (
        <p className="info status" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="error status" role="alert">
          {error}
        </p>
      )}
    </>
  );
  function voice() {
    view('voice');
  }
  function composer() {
    const sending = !!query.trim();
    return (
      <form
        className="compose"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (sending) void plan(query);
          else voice();
        }}
      >
        <button type="button" aria-label="Add task or document" className="icon" onClick={() => view('add')}>
          <Plus />
        </button>
        <input
          ref={input}
          aria-label="Message kalNahi"
          placeholder="What can I take care of?"
          autoComplete="off"
          value={query}
          onChange={(e) => type(e.target.value)}
          maxLength={1600}
          disabled={!!busy}
        />
        {w.doc && (
          <button
            type="button"
            title={w.doc.name}
            aria-label="Attached evidence"
            className="icon link"
            onClick={() => view('document')}
          >
            <FileText />
          </button>
        )}
        <button
          className="primary"
          type="submit"
          aria-label={sending ? 'Create plan' : 'Voice mode'}
          disabled={!!busy}
        >
          {sending ? <ArrowUp /> : <AudioLines />}
          <span>{sending ? 'Send' : 'Voice'}</span>
        </button>
      </form>
    );
  }
  function sound(text: string) {
    return (
      (link.sarvam || hasVoice) && (
        <button className="link" disabled={!!busy} onClick={() => hear(text)}>
          <Volume2 />
          {listening ? 'Stop audio' : 'Listen'}
        </button>
      )
    );
  }
  const callout = draft ? (
    <div className="card pad service">
      <div className="inline">
        <Symbol kind="task" />
        <h3>Plan ready for review</h3>
      </div>
      <p>{draft.actions.map((a) => a.title || labels[a.kind]).join(' · ') || 'No actions left'}</p>
      <button className="bluebtn" onClick={() => view('review')}>
        Review plan
      </button>
    </div>
  ) : first ? (
    <div className="card pad service">
      <div className="inline">
        <Symbol kind={first.kind} />
        <div>
          <h3>{first.title}</h3>
          <small>{labels[first.kind]}</small>
        </div>
      </div>
      <p>{summary(first)}</p>
      <button className="bluebtn" onClick={() => details(first)}>
        Review
      </button>
    </div>
  ) : (
    <div className="card pad service">
      <div className="inline">
        <Symbol kind="service" />
        <div>
          <h3>Plan a service visit</h3>
          <small>Home · Try a request</small>
        </div>
      </div>
      <p>Ask for an RO service, review the fee and choose a time that fits your day.</p>
      <div className="actions">
        <button className="bluebtn" onClick={() => suggested(repair)}>
          Use example
        </button>
        <button className="secondary" onClick={() => view('document')}>
          <FileText />
          Add agreement
        </button>
      </div>
    </div>
  );
  const schedule = <Schedule date={day} items={items} select={selectDay} open={details} />;
  const top = (title: string, sub: string) => (
    <div className="pagehead">
      <h1>{title}</h1>
      <p>{sub}</p>
    </div>
  );
  const home = (
    <>
      <section className="hero">
        <div className="eyebrow">
          <Sun />
          {pretty(today, { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
        <h1>
          {greet}, <span>{cfg.name.trim() || 'there'}.</span>
        </h1>
        <p>
          {decision ? decision + ' to review' : 'All caught up'} &nbsp;·&nbsp; {active.length} in progress
        </p>
        <Orb onClick={voice} />
        {page === 'Today' && composer()}
        <div className="actions">
          <button className="chip" onClick={() => create('email')}>Draft email</button>
          <button className="chip" onClick={() => create('whatsapp')}>Draft WhatsApp</button>
          <button className="chip" onClick={() => view('calls')}>Check missed calls</button>
        </div>
      </section>
      <div className="grid">
        <section>
          <div className="title">
            <h2>
              {decision ? 'Needs your input' : first ? 'Up next' : 'Get started'}
              {decision > 0 && <span className="count hot">{decision}</span>}
            </h2>
          </div>
          {callout}
          <div className="title second">
            <h2>{active.length ? 'In progress' : 'Quick actions'}</h2>
            <button className="link" onClick={() => go('Tasks')}>
              View tasks
            </button>
          </div>
          {active.length ? (
            <Rows items={active.slice(0, 4)} open={details} />
          ) : (
            <div className="card">
              <button className="row" onClick={() => suggested(example)}>
                <Symbol kind="email" />
                <div>
                  <h3>Follow up and block time</h3>
                  <small>Try two actions in one request</small>
                </div>
                <ArrowUpRight className="i" />
              </button>
              <button className="row" onClick={() => create('event')}>
                <Symbol kind="event" />
                <div>
                  <h3>Reserve focus time</h3>
                  <small>Choose a date and duration</small>
                </div>
                <Plus className="i" />
              </button>
            </div>
          )}
        </section>
        <section>
          <div className="title">
            <h2>{day === today ? 'Today’s schedule' : pretty(day)}</h2>
            <button className="link" onClick={() => go('Calendar')}>
              <CalendarDays />
              Calendar
            </button>
          </div>
          {schedule}
          <div className="title second">
            <h2>Connections</h2>
            <button className="link" onClick={() => view('settings')}>
              Manage
            </button>
          </div>
          <div className="card pad">
            <div className="inline">
              <Symbol kind="task" />
              <div>
                <h3>{planning}</h3>
                <small>{link.sarvam ? 'Text, speech and document tools' : explain}</small>
              </div>
            </div>
          </div>
        </section>
      </div>
    </>
  );
  function chatView() {
    return (
      <section className="narrow">
        {top(
          'Chat',
          link.sarvam
            ? 'Sarvam 105B · Includes up to six messages per turn. Task updates stay out of planning.'
            : explain,
        )}
        <div className="card chat">
          <div ref={feed} className="feed" role="log">
            <div className="bubblehead">
              <Brand />
            </div>
            <div className="bubble">
              Tell me what you want to get done. I’ll prepare a plan for you to review.
            </div>
            {w.chat.map((m, index) => (
              <div key={index} className={'bubble ' + (m.role === 'user' ? 'mine' : '')}>
                {m.text}
                {m.engine && (
                  <>
                    <br />
                    <small>
                      {m.engine === 'activity'
                        ? 'Task update'
                        : m.engine === 'sarvam'
                          ? 'Sarvam 105B'
                          : 'Local rules'}
                    </small>
                  </>
                )}
                {m.role === 'assistant' && m.engine !== 'activity' && sound(m.text)}
              </div>
            ))}
          </div>
          <div className="chatbottom">
            <div className="actions">
              {draft ? (
                <button className="bluebtn" onClick={() => view('review')}>
                  Review plan
                </button>
              ) : (
                <>
                  <button className="chip" onClick={() => suggested(repair)}>
                    RO service
                  </button>
                  <button className="chip" onClick={() => suggested(hinglish)}>
                    Hinglish
                  </button>
                  <button className="chip" onClick={() => suggested(example)}>
                    Two actions
                  </button>
                </>
              )}
            </div>
            {composer()}
          </div>
        </div>
      </section>
    );
  }
  function tasksView() {
    return (
      <section className="narrow">
        <div className="between">
          {top('Tasks', 'Review, track and finish your work.')}
          <button className="secondary" onClick={() => create('task')}>
            <Plus />
            New task
          </button>
        </div>
        {draft && <div className="status">{callout}</div>}
        <div className="tabs">
          {filterChoices.map((f) => (
            <button key={f} className="chip" aria-pressed={filter === f} onClick={() => choose(f)}>
              {f}
            </button>
          ))}
        </div>
        <Rows items={items.filter((i) => filter === 'All' || groupOf(i) === filter)} open={details} />
      </section>
    );
  }
  function calendarView() {
    return (
      <section className="narrow">
        <div className="between">
          {top(pretty(day, { month: 'long', year: 'numeric' }), 'Local schedule · India time')}
          <button className="secondary" disabled={day === today} onClick={() => selectDay(today)}>
            Jump to today
          </button>
        </div>
        <div className="title">
          <button className="icon" aria-label="Previous week" onClick={() => selectDay(addDays(day, -7))}>
            <ChevronLeft />
          </button>
          <h2>{pretty(day)}</h2>
          <button className="icon" aria-label="Next week" onClick={() => selectDay(addDays(day, 7))}>
            <ChevronRight />
          </button>
        </div>
        {schedule}
        <div className="between second">
          <button className="secondary" onClick={() => create('event')}>
            <Plus />
            Block time
          </button>
          <button
            className="link"
            disabled={!slot.length}
            onClick={() => download(ics(slot), 'kalNahi-' + day + '.ics', 'text/calendar;charset=utf-8')}
          >
            <Download />
            Export day
          </button>
        </div>
        <small>
          Only events saved here appear. Google availability is checked before confirming a service visit when
          connected and when adding an event to Google.
        </small>
      </section>
    );
  }
  function settings() {
    return (
      <div className="stack">
        <h3>AI voice</h3>
        <label className="field">
          Reminder voice style
          <select value={cfg.reminderStyle || ''} onChange={(event) => {
            window.speechSynthesis?.cancel();
            config({ reminderStyle: (event.target.value || undefined) as ReminderStyle | undefined });
          }}>
            <option value="">Off</option>
            {reminderStyles.map((style) => <option key={style}>{style}</option>)}
          </select>
        </label>
        {cfg.reminderStyle && <button className="secondary" onClick={() => {
          if (cfg.reminderStyle) void playReminder(cfg.reminderStyle);
        }}>Preview reminder voice</button>}
        {cfg.reminderStyle && <PersonalVoice key={sampleKey} storageKey={sampleKey} style={cfg.reminderStyle}
          language={cfg.language} changed={() => refreshVoice(n => n + 1)} />}
        {account && (
          <section className="stack">
            <h3>{account.user.email}</h3>
            <small>Cloud workspace · {cloud.state}</small>
            <button className="secondary" onClick={() => void run('Signing out…', cloud.signOut)}>
              Sign out
            </button>
          </section>
        )}
        <h3>Sarvam</h3>
        <button className="secondary" disabled={!!busy} onClick={() => void run('Connecting to Sarvam…', async () => {
          try {
            connect(await api<Link>('connect-sarvam'));
            tell('Connected to Sarvam.');
          } catch {
            connect(old => ({ ...old, sarvam: false, source: 'local' }));
            problem('Unable to connect to Sarvam.');
          }
        })}>Connect Sarvam</button>
        {link.sarvam && <p className="note">Speech, planning and document reading use Sarvam. Audio and documents are sent when you use those tools.</p>}
        <h3>Google</h3>
        {link.google ? (
          <>
            <small>{link.account}</small>
            <button className="secondary" onClick={() => changeConnection('signout')}>
              Disconnect Google
            </button>
          </>
        ) : link.configured ? (
          <button
            className="secondary"
            onClick={() =>
              run('Opening Google…', async () => {
                const r = await api<{ url: string }>('google');
                location.assign(r.url);
              })
            }
          >
            Connect Gmail and Calendar
          </button>
        ) : (
          <p className="note">
            Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local to enable Google. You can use email
            drafts and calendar exports without connecting.
          </p>
        )}

        <h3>Follow-up reminders</h3>
        <p className="note">
          Get a browser alert for due reviews while this tab is open. Alerts hide task details.
        </p>
        <button className="secondary" aria-pressed={reminders} onClick={toggleReminders}>
          {reminders ? 'Turn off alerts' : 'Enable alerts for this tab'}
        </button>
        <Field label="Display name" value={cfg.name} max={16} update={(name) => config({ name })} />
        <label className="field">
          Assistant language
          <select value={cfg.language} onChange={(e) => config({ language: e.target.value })}>
            {['Hinglish', 'Hindi', 'English'].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <p className="note">
          {account
            ? 'This account stores tasks, drafts, messages, extracted fields and provider links in the cloud. You can share the private provider link with a consenting tester.'
            : 'This browser saves your tasks, chat and extracted fields. Service requests stay on this computer.'}
        </p>
        <Usage account={account?.user.id} />
        {!account && (
          <button className="link" onClick={() => view('reset')}>
            Clear local workspace
          </button>
        )}
      </div>
    );
  }
  function review(plan: Draft) {
    const reviewText = plan.engine === 'sarvam' ? reviewCopy(plan.actions, cfg.language) : plan.reply;
    return (
      <div className="stack">
        <div className="between">
          <span className="tag purple">
            {plan.engine === 'sarvam' ? 'Sarvam 105B' : plan.engine === 'local' ? 'Local rules' : 'Manual'}
          </span>
          {sound(reviewText)}
        </div>
        <p className="text">{reviewText}</p>
        {plan.actions.map((a, i) => (
          <Editor
            key={i}
            item={a}
            index={i}
            change={(v) => changeDraft(plan.actions.map((x, j) => (i === j ? v : x)))}
            remove={() => changeDraft(plan.actions.filter((_, j) => i !== j))}
          />
        ))}
        {plan.actions.length < 6 && (
          <button className="link" onClick={() => changeDraft([...plan.actions, empty()])}>
            <Plus />
            Add action
          </button>
        )}
        <p className="note">
          Approval saves tasks, drafts and calendar blocks in{' '}
          {account ? 'your cloud account' : 'this browser'}.
          {plan.actions.some((a) => a.kind === 'service') &&
            (account ? ' You can share the service link with your provider.' : ' The service link works on this computer.')}
          {plan.actions.some((a) => a.kind === 'email') && ' Review the saved email draft before sending.'}
          {plan.actions.some((a) => a.kind === 'event') && ' Adding a Google Calendar event requires another confirmation.'}
          {plan.actions.some((a) => a.kind === 'whatsapp') && ' Open the saved draft to send it in WhatsApp.'}
        </p>
        <button className="bluebtn" disabled={!!busy || !plan.actions.length} onClick={approve}>
          <Check />
          {approveLabel}
        </button>
        <button
          className="link"
          disabled={!!busy}
          onClick={() => {
            set((old) => ({ ...old, draft: undefined }));
            close();
          }}
        >
          Discard plan
        </button>
      </div>
    );
  }
  function documentPanel() {
    return (
      <div className="stack">
        {w.doc && (
          <>
            <h3>{w.doc.name}</h3>
            {w.doc.fields.map((f) => (
              <div key={f.label}>
                <b style={{ textTransform: 'capitalize' }}>{f.label}</b>{' '}
                <small>
                  {f.page ? 'Page ' + f.page : ''}{' '}
                  {typeof f.confidence === 'number' ? Math.round(f.confidence * 100) + '% confidence' : ''}
                </small>
                <p className="text">{f.value}</p>
              </div>
            ))}
            <p className="note">
              These fields accompany your next Sarvam requests until you detach the document. Check the
              original before acting.
            </p>
            <button
              className="primary"
              onClick={() => {
                go('Chat');
                suggested(repair);
              }}
            >
              Use in service request
            </button>
            <button className="link" onClick={() => set((old) => ({ ...old, doc: undefined }))}>
              Detach and erase fields
            </button>
          </>
        )}
        {!link.sarvam ? (
          <p>Document reading is currently unavailable.</p>
        ) : (
          <>
            <label className="field">
              PDF, JPEG or PNG · Up to 5 MB
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                disabled={!!busy}
                onChange={(e) => {
                  remember(undefined);
                  pick(e.target.files?.[0]);
                }}
              />
            </label>
            <p className="note">
              {upload?.name} · Extract sends the complete file to Sarvam Document AI. Each page can consume
              credits. Use a single redacted page if possible.
            </p>
            <button className="primary" onClick={extract} disabled={(!upload && !docJob) || !!busy}>
              {docJob ? 'Check result' : 'Extract with Sarvam'}
            </button>
          </>
        )}
      </div>
    );
  }
  function serviceView(i: Item, info: RequestInfo) {
    const proposed = info.phase === 'offered' ? info.offer : undefined;
    const conflict = proposed && items.some((v) => scheduled(v) && overlaps(v, proposed));
    const href = location.origin + '/#provider/' + info.id + '/' + i.providerKey;
    const expired = info.expires <= Date.now();
    return (
      <>
        {info.offer && (
          <div className="facts">
            <b>Provider offer</b>
            <div>
              {pretty(info.offer.date)} · {clock(info.offer.time)} IST · {info.offer.minutes} min
            </div>
            <strong>Visit fee ₹{info.offer.fee}</strong>
            <p className="text">{info.offer.note}</p>
          </div>
        )}
        {info.reference && <p className="info">Confirmed with provider · {info.reference}</p>}
        {info.response && <p className="text">Your response · {info.response}</p>}
        {info.phase !== 'confirmed' &&
          info.phase !== 'declined' &&
          (expired ? (
            <p className="error">This provider link has expired.</p>
          ) : (
            <>
              {proposed && (
                <>
                  {conflict && <p className="error">Time conflict. This overlaps a local booking.</p>}
                  {proposed.fee > 0 && (
                    <p className="error">Above the ₹0 limit. Ask for a waiver or close this request.</p>
                  )}
                  {!conflict && proposed.fee === 0 && (
                    <p className="note">
                      Verify the proposed date and time against your preferences.{' '}
                      {link.google
                        ? 'We’ll check Google availability before confirmation. Adding a Google event requires separate approval.'
                        : 'Only your local schedule will be checked. Connect Google in Settings to check your primary calendar.'}
                    </p>
                  )}
                  {!conflict && proposed.fee === 0 && (
                    <button className="bluebtn" disabled={!!busy} onClick={() => refreshOffer(i, 'accept')}>
                      Confirm ₹0 visit on local calendar
                    </button>
                  )}
                  <Field
                    type="textarea"
                    label="Reply with a counteroffer"
                    max={500}
                    value={counter}
                    update={respond}
                    placeholder="Please check the visit fee and suggest another time."
                  />
                  <button
                    className="secondary"
                    disabled={!!busy || !counter.trim()}
                    onClick={() => refreshOffer(i, 'counter')}
                  >
                    Send to provider view
                  </button>
                </>
              )}
              <div className="actions">
                <a href={href} target="_blank" rel="noopener noreferrer">
                  Open provider view ↗
                </a>
                <button className="link" disabled={!!busy} onClick={() => refreshOffer(i)}>
                  <RefreshCw />
                  Refresh offer
                </button>
              </div>
              <small>
                {account
                  ? 'Share this private link only with your provider.'
                  : 'Open the provider view in a second tab on this computer.'}{' '}
                Links expire after 48 hours. Offers refresh automatically while the tab is visible and you’re
                not writing a reply.
              </small>
              {account && (
                <button
                  className="link"
                  onClick={() =>
                    void run('Copying link…', async () => {
                      await navigator.clipboard.writeText(href);
                      tell('Provider link copied. Anyone with the link can respond to this request.');
                    })
                  }
                >
                  Copy provider link
                </button>
              )}
              <button className="link" disabled={!!busy} onClick={() => refreshOffer(i, 'decline')}>
                Close service request
              </button>
            </>
          ))}
      </>
    );
  }
  function detail(i: Item) {
    const sendable = i.kind === 'email' && i.status === 'draft';
    const whatsappDraft = i.kind === 'whatsapp' && i.status === 'draft';
    const whatsapp = whatsappDraft && whatsappUrl(i.recipient, i.details);
    const mailto = sendable && !link.google && emailOk(i.recipient)
      ? 'mailto:' + encodeURIComponent(i.recipient).replace('%40', '@') +
        '?subject=' + encodeURIComponent(i.title) + '&body=' + encodeURIComponent(i.details)
      : undefined;
    return (
      <div className="stack">
        <div className="inline">
          <Symbol kind={i.kind} />
          <div>
            <h3>{i.title}</h3>
            <small>{summary(i)}</small>
          </div>
        </div>
        {i.recipient && (i.kind === 'email' || i.kind === 'whatsapp') && <strong>To {i.recipient}</strong>}
        {i.details && <p className="text">{i.details}</p>}
        {i.kind === 'service' && w.doc && (
          <details>
            <summary>Check attached evidence · {w.doc.name}</summary>
            {w.doc.fields.map((f) => (
              <p className="text" key={f.label}>
                <b>{f.label}</b> · {f.value}
              </p>
            ))}
          </details>
        )}
        {i.kind === 'service' && i.service && serviceView(i, i.service)}
        {i.status === 'booked' && (
          <div className="facts">
            {pretty(i.date)} · {clock(i.time)} IST · {i.minutes} minutes
          </div>
        )}
        {i.remote && <small>Google reference · {i.receipt}</small>}
        {(i.status === 'uncertain' || i.googleUncertain) && (
          <p className="error">
            Google did not confirm the result. Check your account manually before repeating this action.
          </p>
        )}
        {(sendable || whatsappDraft) && (
          <div className="actions">
            <button
              className="secondary"
              onClick={() => {
                edit(strip(i));
                view('edit');
              }}
            >
              Edit draft
            </button>
            {sendable && <button
              className="secondary"
              onClick={() =>
                download(
                  'To: ' +
                    i.recipient +
                    '\r\nSubject: ' +
                    i.title +
                    '\r\nContent-Type: text/plain; charset=UTF-8\r\nX-Unsent: 1\r\n\r\n' +
                    i.details,
                  'kalNahi-draft.eml',
                  'message/rfc822',
                )
              }
            >
              Save .eml
            </button>}
          </div>
        )}
        {whatsapp && (
          <>
            <a className="bluebtn" href={whatsapp} target="_blank" rel="noreferrer">Open in WhatsApp</a>
            <small>Press Send in WhatsApp. When you return, you can mark this draft as sent.</small>
            <button
              className="secondary"
              onClick={() => update(i.id, { status: 'sent' }, 'You marked this WhatsApp message as sent.')}
            >
              I sent this in WhatsApp
            </button>
          </>
        )}
        {mailto && (
          <>
            <a className="bluebtn" href={mailto}>Open in email app</a>
            <small>Press Send in your email app. This copy stays a draft here.</small>
          </>
        )}
        {(sendable || i.status === 'booked') &&
          !i.remote &&
          !i.googleUncertain &&
          (link.google ? (
            <button className="primary" onClick={() => view('google')}>
              {sendable ? 'Review Gmail send' : 'Review Google event'}
            </button>
          ) : (
            <button className="link" onClick={() => view('settings')}>
              Google connection settings
            </button>
          ))}
        {i.status === 'booked' && (
          <button
            className="link"
            onClick={() => {
              selectDay(i.date);
              go('Calendar');
            }}
          >
            View calendar
          </button>
        )}
        {['sent', 'open', 'waiting'].includes(i.status) && (
          <>
            <Field
              label="Review again on"
              type="date"
              value={i.due || ''}
              update={(due) => update(i.id, { due })}
            />
            <small>
              Due reviews appear on Today. Enable browser alerts in Settings. No automatic emails.
            </small>
          </>
        )}
        {(i.kind === 'task' || i.status === 'sent' || (i.kind === 'service' && i.status === 'booked')) && (
          <button
            className="secondary"
            onClick={() => {
              update(
                i.id,
                { status: i.status === 'done' ? 'open' : 'done', due: '' },
                i.status === 'done' ? 'Task reopened.' : 'Marked complete.',
              );
              close();
            }}
          >
            {i.status === 'done'
              ? 'Reopen task'
              : i.kind === 'service'
                ? 'Mark visit completed'
                : 'Mark complete'}
          </button>
        )}
      </div>
    );
  }
  return (
    <>
      <header>
        <div className="header">
          <button aria-label="kalNahi home" onClick={() => go('Today')}>
            <Brand />
          </button>
          <nav aria-label="Main">
            {(Object.keys(navigation) as Page[]).map((n) => {
              const Icon = navigation[n];
              return (
                <button
                  className="tab"
                  key={n}
                  aria-current={n === page ? 'page' : undefined}
                  onClick={() => go(n)}
                >
                  <Icon className="i" />
                  {n}
                </button>
              );
            })}
          </nav>
          <div className="tools">
            <button className={'tag ' + (link.sarvam ? 'green' : 'purple')} onClick={() => view('settings')}>
              {planning}
            </button>
            <button className="icon" aria-label="Change theme" onClick={() => config({ dark: !cfg.dark })}>
              {cfg.dark ? <Sun /> : <Moon />}
            </button>
            <button className="avatar" aria-label="Settings" onClick={() => view('settings')}>
              {cfg.name.trim().slice(0, 1).toUpperCase() || <Settings2 />}
            </button>
          </div>
        </div>
      </header>
      <main>
        {!panel && alerts}
        {page === 'Today' && due.length > 0 && (
          <div className="info status" role="status">
            {due.length === 1 ? 'One follow-up is due.' : due.length + ' follow-ups are due.'}{' '}
            <button
              className="link"
              onClick={() => {
                go('Tasks');
                choose('Needs you');
              }}
            >
              Review tasks
            </button>
          </div>
        )}
        {page === 'Today'
          ? home
          : page === 'Tasks'
            ? tasksView()
            : page === 'Chat'
              ? chatView()
              : calendarView()}
      </main>
      <footer className="between">
        <span>
          {planning} · {account ? 'Cloud workspace · ' + cloud.state : 'Private workspace on this device'}
        </span>
        <button className="link" onClick={() => view('settings')}>
          Settings
        </button>
      </footer>
      {panel && (
        <Modal title={titles[panel]} onClose={close} voice={panel === 'voice'}>
          {alerts}
          {panel === 'settings' && settings()}
          {panel === 'calls' && <Calls review={callReview} />}
          {panel === 'review' && draft && review(draft)}
          {panel === 'voice' && (
            <Voice
              connected={link.sarvam}
              language={cfg.language}
              submit={plan}
              local={() => {
                go('Chat');
                requestAnimationFrame(() => input.current?.focus());
              }}
              seed={cfg.language === 'English' ? example : hinglish}
            />
          )}
          {panel === 'detail' && chosen && detail(chosen)}
          {panel === 'document' && documentPanel()}
          {panel === 'edit' && chosen && (
            <div className="stack">
              {(editing.kind === 'email' || editing.kind === 'whatsapp') && (
                <RecipientField kind={editing.kind} value={editing.recipient} update={(recipient) => edit({ ...editing, recipient })} />
              )}
              <Field
                label={editing.kind === 'email' ? 'Subject' : 'Title'}
                value={editing.title}
                update={(title) => edit({ ...editing, title })}
              />
              <Field
                type="textarea"
                label="Message"
                value={editing.details}
                max={1600}
                update={(details) => edit({ ...editing, details })}
              />
              <button
                className="primary"
                onClick={() => {
                  const err = validate([editing], []);
                  if (err) {
                    problem(err);
                    return;
                  }
                  update(chosen.id, editing);
                  view('detail');
                }}
              >
                Save draft
              </button>
            </div>
          )}
          {panel === 'google' && chosen && (
            <div className="stack">
              <p>Account · {link.account}</p>
              <h3>{chosen.title}</h3>
              {chosen.kind === 'email' ? (
                <>
                  <b>To {chosen.recipient}</b>
                  <p className="text">{chosen.details}</p>
                </>
              ) : (
                <p>
                  Primary calendar · {chosen.date} at {clock(chosen.time)} IST for {chosen.minutes} minutes.
                  No guests.
                </p>
              )}
              <button className="bluebtn" disabled={!!busy} onClick={() => sendGoogle(chosen)}>
                {chosen.kind === 'email' ? 'Send email now' : 'Check availability and add event'}
              </button>
              <button className="secondary" onClick={close}>
                Cancel
              </button>
            </div>
          )}
          {panel === 'add' && (
            <>
              <button className="row" onClick={() => view('document')}>
                <FileText />
                Read an agreement or invoice
              </button>
              {draft ? (
                <button className="row" onClick={() => view('review')}>
                  Review current plan
                </button>
              ) : (
                kinds.map((k) => (
                  <button className="row" key={k} onClick={() => create(k)}>
                    <Symbol kind={k} />
                    {labels[k]}
                  </button>
                ))
              )}
            </>
          )}
          {panel === 'reset' && (
            <div className="stack">
              <p>
                This clears local tasks, plans, messages and extracted fields in this browser. It leaves
                Google data and existing provider links unchanged.
              </p>
              <button
                className="primary"
                onClick={() => {
                  set({ ...initial, cfg });
                  pick(undefined);
                  remember(undefined);
                  type('');
                  go('Today');
                }}
              >
                Clear local data
              </button>
              <button className="secondary" onClick={close}>
                Cancel
              </button>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
