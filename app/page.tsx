'use client';

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import {
  House,
  MessageCircle,
  CalendarDays,
  ListChecks,
  AudioLines,
  Square,
  ArrowUp,
  Play,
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
  Sparkles,
  BookOpen,
  Menu,
  ShieldCheck,
  TrendingUp,
  LifeBuoy,
  Users,
  Trash2,
  Send,
} from 'lucide-react';
import { Brand, Modal, Schedule, Symbol, Rows, summary, download } from './ui';
import {
  api,
  ClientError,
  Field,
  Voice,
  ProviderView,
  Editor,
  RecipientField,
  SendTime,
  ReelFields,
  errorOf,
} from './inputs';
import {
  recipientName,
  contactPhone,
  fillRecipients,
  sendDue,
  isMessage,
  instagramUser,
  instagramUrl,
  reelParts,
  type Contact,
} from '../lib/core';
import { patterns, patternFacts, localSummary, recoveryDates, sampleItems, hourLabel } from '../lib/patterns';
// The missed-calls review is switched off for now. Its panel stays so it can be linked again.
import Calls, { useCallReview } from './Calls';
import Talk, { type TalkResult } from './Talk';
import Home, { micLabels } from './Home';
import { useRecorder } from './useRecorder';
import { clockOf, joinSpoken } from '../lib/home';
import * as bell from '../lib/ring';
import * as phone from './native';
import { PhoneAlerts } from './PhoneAlerts';
import { chime } from './talkAudio';
import { applyTalk, type TalkReply } from '../lib/talk';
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
  preferredWindow,
  outsideWindow,
  shifted,
} from '../lib/core';

// A day and time as the shift history shows them: "Tue, 30 Dec, 5:00 PM".
const slotText = (s: { date: string; time: string }) => pretty(s.date) + (s.time ? ', ' + clock(s.time) : '');

type Draft = Plan & { engine: string; limited?: true };

type Workspace = {
  items: Item[];
  chat: Chat[];
  doc?: Evidence;
  draft?: Draft;
  cfg: Settings;
  contacts?: Contact[];
};
type Link = Connection & { account?: string };
type ServiceResult = { info: RequestInfo; ownerKey: string; providerKey: string };
const local: Link = { source: 'local', sarvam: false, google: false, configured: false };
const initial: Workspace = {
  items: [],
  chat: [],
  cfg: { name: 'Sanjay', language: 'Hinglish', dark: false },
};
const key = 'kalnahi.workspace.1';
// A task that gets its date and time later is called about too, unless the switch was already set by hand.
const callByDefault = (i: Item, date: string, time: string) => (i.ring === undefined && date && time ? { ring: true } : {});
const navigation = {
  Today: House,
  Chat: MessageCircle,
  Tasks: ListChecks,
  Calendar: CalendarDays,
  Patterns: TrendingUp,
};
type Page = keyof typeof navigation;
const filterChoices = ['All', 'Pending', 'Needs you', 'In progress', 'Done'] as const;
const titles = {
  settings: 'Assistant settings',
  review: 'Review your plan',
  voice: 'Upload a voice clip',
  detail: 'Task details',
  document: 'Document evidence',
  add: 'Add to your day',
  google: 'Confirm with Google',
  reset: 'Clear this workspace?',
  edit: 'Edit draft',
  calls: 'Missed calls',
  menu: 'Menu',
  contacts: 'Contacts',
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
  if (!text) return initial;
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
  const [style, describe] = useState<{ stamp: string; text: string }>();
  const [patternDemo, showPatternDemo] = useState(false);
  const [person, fill] = useState({ name: '', phone: '', email: '', instagram: '' });
  const snoozed = useRef(new Set<string>());
  const [, redraw] = useState(0);
  const [upload, pick] = useState<File>(),
    [docJob, remember] = useState<{ job: string; name: string }>();
  const [clearing, askClear] = useState(false);
  const chatTop = useRef<HTMLElement>(null);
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
  const approveLabel = (draft?.actions.length || 0) > 1 ? 'Create ' + draft!.actions.length + ' tasks' : 'Create task';
  const needs = items.filter((a) => groupOf(a) === 'Needs you'),
    active = items.filter((a) => groupOf(a) === 'In progress');
  // Recipients already used in this workspace, newest first, offered as one-tap suggestions.
  const used = (kind: 'email' | 'whatsapp' | 'instagram') => [
    ...new Set(items.filter((a) => a.kind === kind && a.recipient.trim()).map((a) => a.recipient.trim())),
  ];
  const people = w.contacts || [];
  const contacts = {
    email: [
      ...people.filter((c) => c.email).map((c) => ({ label: c.name + ' · ' + c.email, value: c.email })),
      ...used('email'),
    ],
    whatsapp: [
      ...people.filter((c) => c.phone).map((c) => ({ label: c.name + ' · ' + c.phone, value: c.phone })),
      ...used('whatsapp'),
    ],
    instagram: [
      ...people
        .filter((c) => c.instagram)
        .map((c) => ({ label: c.name + ' · @' + c.instagram, value: c.instagram! })),
      ...used('instagram'),
    ],
  };
  // Message drafts whose send time has arrived.
  const sendNow = items.filter((i) => sendDue(i, now) && !snoozed.current.has(i.id));
  const slot = items.filter((a) => scheduled(a) && a.date === day);
  const due = followUps(items, today, now);
  const first = needs[0] || active[0];
  const decision = needs.length + Number(Boolean(draft));
  const view = (p: Panel) => {
    problem('');
    tell('');
    open(p);
  };
  const close = () => {
    if (!locking.current) view('');
  };
  // Settings are edited as a copy and take effect only when Save is pressed.
  const [pending, setPending] = useState<Partial<Settings>>({});
  const [settingsSaved, setSettingsSaved] = useState(false);
  const config = (patch: Partial<Settings>) => {
    setPending((old) => ({ ...old, ...patch }));
    setSettingsSaved(false);
  };
  const unsaved = (Object.keys(pending) as (keyof Settings)[]).some((k) => pending[k] !== cfg[k]);
  function saveSettings() {
    set((old) => ({ ...old, cfg: { ...old.cfg, ...pending } }));
    setPending({});
    setSettingsSaved(true);
  }
  // Leaving Settings without saving drops the changes.
  useEffect(() => {
    if (panel === 'settings') return;
    setPending({});
    setSettingsSaved(false);
  }, [panel]);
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
  function update(id: string, change: Partial<Item>, log?: string) {
    // A new date or time starts that task's reminder and call over.
    const patch = bell.retimed(change);
    set((old) => {
      const item = old.items.find((i) => i.id === id);
      if (!item) return old;
      // Record when things get finished and how often they are pushed later. Patterns reads these.
      const track: Partial<Item> = shifted(item, patch, Date.now());
      if (patch.status === 'done' && item.status !== 'done') track.finished = Date.now();
      if (patch.status && patch.status !== 'done' && item.status === 'done') track.finished = undefined;
      if (patch.due && item.due && patch.due > item.due) track.moved = (item.moved || 0) + 1;
      return {
        ...old,
        items: old.items.map((v) => (v.id === id ? { ...v, ...patch, ...track } : v)),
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
    if (kind === 'instagram') action.title = 'Instagram message';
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
  // A reminder shown above the chat takes its height out of the chat, so the conversation stays above the dock
  // instead of being pushed under it.
  useLayoutEffect(() => {
    const el = chatTop.current;
    if (!el?.parentElement) return;
    const fit = () => {
      const above = el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top;
      el.style.setProperty('--above', Math.max(0, Math.round(above)) + 'px');
    };
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  });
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
    const fresh = followUps(items, today, now).map((i) => today + '/' + i.id).filter((k) => !announced.current.has(k));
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
    const fresh = followUps(items, today, now)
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
      chime();
    } catch {
      enableReminders(false);
      problem('Browser alerts are unavailable. Review due tasks on Today.');
    }
  }, [ready, reminders, items, today, provider]);
  useEffect(() => {
    if (!ready || !reminders) return;
    const fresh = items.filter((i) => sendDue(i, now) && !alerted.current.has('send/' + i.id));
    if (!fresh.length) return;
    try {
      const n = new Notification('Time to send your message', {
        body: fresh.length === 1 ? fresh[0].title : fresh.length + ' messages are ready to send.',
        tag: 'kalnahi-send',
      });
      n.onclick = () => {
        window.focus();
        n.close();
      };
      fresh.forEach((i) => alerted.current.add('send/' + i.id));
      chime();
    } catch {
      // The in-app banner still shows.
    }
  }, [ready, reminders, items, now]);
  // kalNahi calls: a timed task with the switch on reminds at its time and rings if that is ignored.
  const [ringNow, ringTick] = useState(Date.now());
  const [talking, talk] = useState<{ id: string; start: 'ringing' | 'answered'; at: number }>();
  const draftedInCall = useRef(false);
  // The writer's own email before Improve with AI replaced it, kept for Undo while that improved text is shown.
  const [unimproved, setUnimproved] = useState<{ title: string; details: string; after: string }>();
  const reminded = useRef(new Set<string>());
  const anyRing = items.some(bell.canRing);
  // In the Android app, what the phone did while kalNahi was closed is applied before anything rings here.
  const [shellRead, setShellRead] = useState(false);
  const ringReady = ready && !provider.length && shellRead;
  const reminding = ringReady ? items.filter((i) => bell.ringPhase(i, ringNow, cfg) === 'remind') : [];
  // One call at a time. A call that comes due during another waits for it to end, and then for the line to rest.
  const [restUntil, rest] = useState(0);
  const ringing = ringReady && !talking && ringNow >= restUntil ? bell.nextRing(items, ringNow, cfg) : undefined;
  const waiting = talking ? bell.waitingCalls(items, talking.id, ringNow, cfg) : [];
  const talkItem = talking && items.find((i) => i.id === talking.id);
  // Reminders nobody has responded to yet, shown as a count on the app icon and in the window title.
  // Only a task can be ticked off, so only a task stays counted after its calls went unanswered.
  const unanswered = ringReady
    ? items.filter((i) => {
        const phase = bell.ringPhase(i, ringNow, cfg);
        return phase !== 'none' && (phase !== 'missed' || i.kind === 'task');
      }).length
    : 0;
  useEffect(() => {
    if (!ready || provider.length) return;
    document.title = (unanswered ? '(' + unanswered + ') ' : '') + page + ' · kalNahi AI';
    // The icon badge only exists for the installed app; elsewhere the title carries the count.
    const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    (unanswered ? nav.setAppBadge?.(unanswered) : nav.clearAppBadge?.())?.catch(() => {});
  }, [ready, page, provider, unanswered]);
  useEffect(() => {
    if (!anyRing) return;
    ringTick(Date.now());
    const timer = setInterval(() => ringTick(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [anyRing]);
  useEffect(() => {
    if (!ringing) return;
    talk({ id: ringing.id, start: 'ringing', at: Date.now() });
    // Bring the window to the front so the call is seen, not just heard. Without it the call still rings here.
    fetch('/api/surface', { method: 'POST', headers: { 'x-kalnahi': '1', 'Content-Type': 'application/json' }, body: '{}' }).catch(
      () => {},
    );
  }, [ringing?.id]);
  useEffect(() => {
    if (!ready || provider.length) return;
    const url = new URL(location.href);
    const id = url.searchParams.get('talk');
    if (!id) return;
    url.searchParams.delete('talk');
    history.replaceState({}, '', url.pathname + url.search);
    if (items.some((i) => i.id === id && bell.callable(i))) talk({ id, start: 'answered', at: Date.now() });
  }, [ready]);
  useEffect(() => {
    if (!ready) return;
    const take = () =>
      phone
        .takeOutcomes()
        .then((list) => {
          if (!list.length) return;
          set((old) => ({
            ...old,
            items: old.items.map((i) => list.filter((o) => o.id === i.id).reduce((x, o) => ({ ...x, ...bell.outcomePatch(x, o) }), i)),
          }));
        })
        .catch(() => {})
        .finally(() => setShellRead(true));
    void take();
    // While the Android app is in the background the phone rings, not this page, so the two never ring together.
    const back = () => {
      if (document.visibilityState === 'visible') void take();
      else if (phone.inShell()) setShellRead(false);
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [ready]);
  // The phone keeps its own copy of what is still to ring, so it can do so with the app closed.
  useEffect(() => {
    if (ready && shellRead && !provider.length) phone.syncAlarms(bell.alarms(items, Date.now(), cfg));
  }, [ready, shellRead, provider.length, items, cfg.ringAfter, cfg.ringAgain, cfg.ringTries, cfg.ringSeconds]);
  // If the task vanishes mid-call (deleted in another tab), release the line so later calls can ring.
  useEffect(() => {
    if (talking && !talkItem) talk(undefined);
  }, [talking, talkItem]);
  useEffect(() => {
    for (const i of reminding) {
      const mark = i.id + '/' + bell.ringTime(i);
      if (reminded.current.has(mark)) continue;
      reminded.current.add(mark);
      chime();
      if (!reminders) continue;
      try {
        const n = new Notification(i.title, { body: 'Planned for ' + clock(i.time) + '.', tag: 'kalnahi-ring-' + i.id });
        n.onclick = () => {
          window.focus();
          n.close();
          update(i.id, bell.acknowledged(i));
        };
      } catch {
        // The in-app reminder still shows.
      }
    }
  }, [reminding.map((i) => i.id + '/' + bell.ringTime(i)).join(), reminders]);
  // The microphone on Home. What it hears goes into the text box to be corrected, never straight to a plan.
  const recorder = useRecorder((heard) => {
    type((typed) => joinSpoken(typed, heard));
    requestAnimationFrame(() => {
      const box = input.current;
      box?.focus();
      box?.setSelectionRange(box.value.length, box.value.length);
    });
  });
  // Never keep listening once the microphone button is out of sight: another page, a panel, a call or a save problem.
  useEffect(() => {
    const hidden = page !== 'Today' || panel || talking || cloud.issue;
    if (hidden && recorder.state !== 'loading') recorder.cancel();
  }, [page, panel, talking, cloud.issue]);
  useEffect(() => {
    if (recorder.state !== 'requesting' && recorder.state !== 'live') return;
    function leave(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      recorder.cancel();
    }
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [recorder.state]);
  function talkReplied(reply: TalkReply, ids: Record<string, string>) {
    if (reply.actions.some((a) => a.kind !== 'task')) draftedInCall.current = true;
    set((old) =>
      applyTalk(old, reply, ids, { now: Date.now(), language: cfg.language, newId: () => crypto.randomUUID() }),
    );
  }
  function talkEnded(result: TalkResult, turns: { role: 'user' | 'assistant'; text: string }[]) {
    const id = talking?.id;
    // An answered call is stamped with when it began, so a task moved during a long call still rings at its new time.
    const at = result === 'answered' && talking ? talking.at : Date.now();
    set((old) => {
      const item = old.items.find((i) => i.id === id);
      if (!item) return old;
      const patch = result === 'snoozed' ? bell.snoozed(item, Date.now()) : bell.rang(item, result, at);
      return {
        ...old,
        items: old.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
        chat: turns.length
          ? ([...activity(old.chat, 'Call about ' + item.title), ...turns].slice(-80) as Chat[])
          : old.chat,
      };
    });
    talk(undefined);
    phone.callEnded();
    rest(Date.now() + bell.restAfter(result));
    ringTick(Date.now());
    if (draftedInCall.current) view('review');
    draftedInCall.current = false;
  }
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
        new Audio('data:audio/wav;base64,' + (await api<{ audio: string }>('speak', { text, language: cfg.language, style: cfg.reminderStyle })).audio);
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
      // Numbers and addresses come from saved contacts on this device, never from the model.
      const filled = fillRecipients(result.actions, people, text);
      if (filled.some((a, n) => a !== result.actions[n])) {
        result.actions = filled;
        if (result.engine === 'sarvam') result.reply = reviewCopy(filled, cfg.language);
      }
      const notice = "Today's AI limit is reached, so this plan used the basic planner. It resets at midnight.";
      set((old) => ({
        ...old,
        chat: [
          ...old.chat,
          { role: 'user', text },
          {
            role: 'assistant',
            text: result.limited ? notice + ' ' + result.reply : result.reply,
            engine: result.engine,
          },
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
        const message = isMessage(a.kind);
        const item: Item = {
          ...strip(a),
          id,
          status: message ? 'draft' : a.kind === 'event' ? 'booked' : 'open',
          made: Date.now(),
        };
        // A dated task is a reminder: flag it on that day and include it in browser alerts.
        if (a.kind === 'task' && a.date) item.due = a.date;
        // Anything with a time gets the kalNahi call by default. The switch on the item turns it off.
        if (a.date && a.time && bell.callable(item)) item.ring = true;
        // A message with a send time is flagged on that day and announced at that time.
        if (message && a.date && a.time) item.due = a.date;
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
      // Say what happens next in plain words. Only things that leave the app need the second sentence.
      const calls = added.filter(bell.canRing);
      tell(
        added.every((v) => v.kind === 'task')
          ? calls.length === 1 && added.length === 1
            ? 'Saved. kalNahi will remind you at ' + clock(calls[0].time) + ' and call if you do not respond.'
            : calls.length
              ? 'Saved. kalNahi will remind you at each task’s time and call if you do not respond.'
              : 'Saved to your tasks.'
          : 'Added to this workspace. External actions require a separate confirmation.',
      );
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
  function checkReply(i: Item) {
    void run('Checking Gmail for a reply…', async () => {
      const { reply } = await api<{ reply: Item['reply'] | null }>('reply', {
        account: link.account,
        id: i.id,
      });
      if (!reply) {
        tell('No reply yet.');
        return;
      }
      const changed = reply.at !== i.reply?.at;
      update(i.id, { reply }, changed ? 'Reply received from ' + reply.from : undefined);
      tell(changed ? 'Reply received.' : 'No newer reply.');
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
    if (recorder.state === 'live') return recorder.stop();
    if (recorder.state !== 'idle') return;
    if (!link.sarvam) {
      view('');
      tell('Voice needs Sarvam connected. Type your task below.');
      window.scrollTo(0, 0);
      input.current?.focus();
      return;
    }
    if (page === 'Today') view('');
    else go('Today');
    recorder.start();
  }
  function composer() {
    const sending = !!query.trim();
    const mic = {
      'aria-label': recorder.state === 'idle' ? 'Voice mode' : micLabels[recorder.state],
      'aria-disabled': recorder.state === 'requesting' || recorder.state === 'loading',
    };
    const MicIcon = recorder.state === 'live' ? Square : AudioLines;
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
          placeholder="What do you want to do?"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            type(e.target.value);
            if (recorder.error) recorder.cancel();
          }}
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
        {sending && (
          <button type="button" {...mic} className="icon" disabled={!!busy} onClick={voice}>
            <MicIcon />
          </button>
        )}
        <button
          className="primary"
          type="submit"
          {...(sending ? { 'aria-label': 'Create plan' } : mic)}
          disabled={!!busy || (sending && recorder.state !== 'idle')}
        >
          {sending ? <ArrowUp /> : <MicIcon />}
          <span>{sending ? 'Send' : recorder.state === 'live' ? 'Stop' : 'Voice'}</span>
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
  ) : null;
  const schedule = <Schedule date={day} items={items} select={selectDay} open={details} />;
  const top = (title: string, sub: string) => (
    <div className="pagehead">
      <h1>{title}</h1>
      <p>{sub}</p>
    </div>
  );
  const home = (
    <Home
      items={items}
      today={today}
      open={details}
      recording={recorder.state}
      busy={!!busy}
      onVoice={voice}
    />
  );
  function menu() {
    return (
      <div className="stack">
        {callout && (
          <section>
            <div className="title">
              <h2>
                {decision || draft ? 'Needs your input' : 'Up next'}
                {decision > 0 && <span className="count hot">{decision}</span>}
              </h2>
            </div>
            {callout}
          </section>
        )}
        {active.length > 0 && (
          <section>
            <div className="title">
              <h2>In progress</h2>
              <button className="link" onClick={() => go('Tasks')}>
                View tasks
              </button>
            </div>
            <Rows items={active.slice(0, 4)} open={details} />
          </section>
        )}
        <section>
          <div className="title">
            <h2>Quick actions</h2>
          </div>
          <div className="card">
            <a className="row" href="/guide">
              <span className="glyph">
                <BookOpen />
              </span>
              <div>
                <h3>App guide</h3>
                <small>See how to use kalNahi, screen by screen</small>
              </div>
              <ChevronRight className="i" />
            </a>
            <a className="row" href="/demo">
              <span className="glyph">
                <Play />
              </span>
              <div>
                <h3>Watch the demo</h3>
                <small>One minute: add a task, turn on alerts, get the call</small>
              </div>
              <ChevronRight className="i" />
            </a>
            <button
              className="row"
              onClick={() => suggested(cfg.language === 'English' ? example : hinglish)}
            >
              <span className="glyph">
                <Sparkles />
              </span>
              <div>
                <h3>Try an example</h3>
                <small>Try two actions in one request</small>
              </div>
              <ArrowUpRight className="i" />
            </button>
            <button className="row" onClick={() => create('task')}>
              <Symbol kind="task" />
              <div>
                <h3>Add a personal task</h3>
                <small>A reminder with a day and a time</small>
              </div>
              <Plus className="i" />
            </button>
            <button className="row" onClick={() => create('whatsapp')}>
              <Symbol kind="whatsapp" />
              <div>
                <h3>Draft WhatsApp</h3>
                <small>Choose a time or send it when ready</small>
              </div>
              <Plus className="i" />
            </button>
            <button className="row" onClick={() => create('email')}>
              <Symbol kind="email" />
              <div>
                <h3>Draft email</h3>
                <small>Write it here, review it, then send</small>
              </div>
              <Plus className="i" />
            </button>
            <button className="row" onClick={() => create('event')}>
              <Symbol kind="event" />
              <div>
                <h3>Block time</h3>
                <small>Choose a date and duration</small>
              </div>
              <Plus className="i" />
            </button>
            <button className="row" onClick={() => create('instagram')}>
              <Symbol kind="instagram" />
              <div>
                <h3>Message on Instagram</h3>
                <small>Send a message or a reel to someone</small>
              </div>
              <Plus className="i" />
            </button>
            <button className="row" onClick={() => view('contacts')}>
              <span className="glyph">
                <Users />
              </span>
              <div>
                <h3>Contacts</h3>
                <small>
                  {people.length
                    ? people.length + (people.length === 1 ? ' person saved' : ' people saved')
                    : 'Save numbers once, then just say the name'}
                </small>
              </div>
              <ChevronRight className="i" />
            </button>
            <button className="row" onClick={() => suggested(repair)}>
              <Symbol kind="service" />
              <div>
                <h3>Plan a service visit</h3>
                <small>Try an RO service request</small>
              </div>
              <ArrowUpRight className="i" />
            </button>
            <button className="row" onClick={() => view('document')}>
              <Symbol kind="task" />
              <div>
                <h3>Add an agreement or invoice</h3>
                <small>Read the terms before a service request</small>
              </div>
              <Plus className="i" />
            </button>
            {account?.admin && (
              <a className="row" href="/admin">
                <span className="glyph">
                  <ShieldCheck />
                </span>
                <h3>Admin</h3>
                <ChevronRight className="i" />
              </a>
            )}
          </div>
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
        </section>
        <section>
          <div className="title">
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
    );
  }
  function chatView() {
    return (
      <section className="narrow" ref={chatTop}>
        {top(
          'Chat',
          link.sarvam
            ? 'Sarvam 105B · Includes up to six messages per turn. Task updates stay out of planning.'
            : explain,
        )}
        <div className="card chat">
          <div ref={feed} className="feed" role="log">
            <div className="bubblehead between">
              <Brand />
              {w.chat.length > 0 && !clearing && (
                <button className="link" onClick={() => askClear(true)}>
                  <Trash2 /> Clear chat
                </button>
              )}
            </div>
            {clearing && (
              <div className="info clearchat" role="alertdialog" aria-label="Clear chat">
                <span>Clear all messages in this chat? Your tasks stay as they are.</span>
                <span className="actions">
                  <button
                    className="bluebtn"
                    onClick={() => {
                      // Only the conversation goes. Tasks, drafts and a plan waiting for review are kept.
                      set((old) => ({ ...old, chat: [] }));
                      askClear(false);
                      tell('Chat cleared. Your tasks were not changed.');
                    }}
                  >
                    Clear messages
                  </button>
                  <button className="secondary" onClick={() => askClear(false)}>
                    Cancel
                  </button>
                </span>
              </div>
            )}
            <div className="bubble">
              Create a task from here: tell me what you want to get done and I’ll prepare a plan for you to review.
              You can also just chat with me and ask general questions.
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
          {draft && (
            <div className="chatbottom">
              <div className="actions">
                <button className="bluebtn" onClick={() => view('review')}>
                  Review plan
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }
  // Instagram cannot be handed a message. Put the reel link and the message on the clipboard, then open
  // that person's chat.
  function sendReel(i: Item) {
    const { link, note } = reelParts(i.details);
    const url = instagramUrl(i.recipient);
    if (!url || !(link || note)) {
      problem('Add the Instagram username and a message or a reel link first.');
      return;
    }
    const text = [link, note].filter(Boolean).join('\n');
    const opened = window.open(url, '_blank', 'noopener');
    void navigator.clipboard.writeText(text).then(
      () => tell((link ? 'Reel link' : 'Message') + ' copied. Paste it in the Instagram chat and press Send.'),
      () => tell('Could not copy automatically. Copy the text from this task, then paste it in Instagram.'),
    );
    if (!opened) problem('Your browser blocked the Instagram window. Allow pop-ups for this page and try again.');
    selectId(i.id);
    view('detail');
  }
  function messageTo(c: Contact) {
    if (draft) {
      view('review');
      tell('Finish or discard your current plan before starting a new one.');
      return;
    }
    set((old) => ({
      ...old,
      draft: {
        engine: 'manual',
        reply: 'Write the message and choose when to be reminded.',
        actions: [
          c.phone
            ? { ...empty('whatsapp'), title: 'Message to ' + c.name, recipient: c.phone }
            : c.email
              ? { ...empty('email'), title: 'Email to ' + c.name, recipient: c.email }
              : { ...empty('instagram'), title: 'Message to ' + c.name, recipient: c.instagram || '' },
        ],
      },
    }));
    view('review');
  }
  function contactsPanel() {
    const name = person.name.trim();
    const phone = person.phone.trim() ? contactPhone(person.phone) : '';
    const email = person.email.trim();
    const insta = person.instagram.trim() ? instagramUser(person.instagram) : '';
    const issue = !name
      ? ''
      : person.phone.trim() && !phone
        ? 'Enter the number with its country code, for example +91 98765 43210.'
        : email && !emailOk(email)
          ? 'Check the email address.'
          : person.instagram.trim() && !insta
            ? 'Check the Instagram username. Use letters, numbers, dots and underscores.'
            : !phone && !email && !insta
            ? 'Add a phone number, an email address or an Instagram username.'
            : people.some((c) => c.name.toLowerCase() === name.toLowerCase())
              ? 'You already saved someone with this name. Use a different name, such as “Rahul office”.'
              : '';
    const save = () => {
      set((old) => ({
        ...old,
        contacts: [
          ...(old.contacts || []),
          { id: crypto.randomUUID(), name, phone, email, ...(insta && { instagram: insta }) },
        ].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      }));
      fill({ name: '', phone: '', email: '', instagram: '' });
      tell(name + ' saved. You can now say “message ' + name.split(/\s+/)[0] + ' at 5 PM”.');
    };
    return (
      <div className="stack contacts">
        <p className="note">
          Save people once. Then say or type “send a message to Rahul at 5 PM” and kalNahi fills in the number.
          Contacts stay in your workspace and are not sent to the AI.
        </p>
        <form
          className="stack"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (name && !issue) save();
          }}
        >
          <Field
            label="Name"
            placeholder="e.g. Rahul"
            max={60}
            value={person.name}
            update={(v) => fill({ ...person, name: v })}
          />
          <Field
            label="WhatsApp number"
            type="tel"
            placeholder="e.g. +91 98765 43210"
            max={20}
            value={person.phone}
            update={(v) => fill({ ...person, phone: v })}
          />
          <Field
            label="Email (optional)"
            type="email"
            placeholder="e.g. rahul@gmail.com"
            max={254}
            value={person.email}
            update={(v) => fill({ ...person, email: v })}
          />
          <Field
            label="Instagram username (optional)"
            placeholder="e.g. rahul.sharma"
            max={60}
            value={person.instagram}
            update={(v) => fill({ ...person, instagram: v })}
          />
          {issue && <small className="error">{issue}</small>}
          <button className="primary" type="submit" disabled={!name || !!issue}>
            <Plus />
            Save contact
          </button>
        </form>
        {people.length > 0 && (
          <div className="card">
            {people.map((c) => (
              <div className="row person" key={c.id}>
                <span className="avatar">{c.name.slice(0, 1).toUpperCase()}</span>
                <div>
                  <h3>{c.name}</h3>
                  <small>
                    {[c.phone, c.email, c.instagram && '@' + c.instagram].filter(Boolean).join(' · ')}
                  </small>
                </div>
                <button className="icon" aria-label={'Message ' + c.name} onClick={() => messageTo(c)}>
                  <Send />
                </button>
                <button
                  className="icon"
                  aria-label={'Delete ' + c.name}
                  onClick={() =>
                    set((old) => ({ ...old, contacts: (old.contacts || []).filter((v) => v.id !== c.id) }))
                  }
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  function patternsView() {
    const own = patterns(items, now);
    // Until three tasks are finished there is little to show. An example is always one click away.
    const forming = own.timed < 3;
    const demo = patternDemo;
    const p = demo ? patterns(sampleItems(now), now) : own;
    const facts = patternFacts(p);
    const stamp = JSON.stringify(facts);
    const summary = demo ? localSummary(p) : style?.stamp === stamp ? style.text : '';
    const recover = () => {
      const dates = recoveryDates(p, now);
      set((old) => ({
        ...old,
        items: old.items.map((v) => (dates[v.id] ? { ...v, due: dates[v.id] } : v)),
        chat: activity(
          old.chat,
          'Recovery plan\n' +
            p.focus.length +
            ' for today' +
            (p.later.length ? ', ' + p.later.length + ' spread over the next days.' : '.'),
        ),
      }));
      tell('Recovery plan saved. Today has ' + p.focus.length + (p.focus.length === 1 ? ' task.' : ' tasks.'));
    };
    const ask = () =>
      run('Reading your pattern…', async () => {
        const text = link.sarvam
          ? (await api<{ text: string }>('insight', { facts, name: cfg.name, language: cfg.language })).text
          : localSummary(p);
        describe({ stamp, text });
      });
    return (
      <section className="narrow patterns">
        <div className="between">
          {top('Your pattern', 'How you actually get things done, worked out from your own tasks.')}
          {!forming && !demo && (
            <button className="secondary" onClick={() => showPatternDemo(true)}>
              See an example
            </button>
          )}
        </div>
        {(forming || demo) && (
          <div className="card pad forming">
            <div>
              <h3>{demo ? 'This is an example' : 'Your pattern is still forming'}</h3>
              <small>
                {demo
                  ? 'These numbers are made up to show what kalNahi learns. Nothing here is saved to your tasks.'
                  : 'Finish ' +
                    (3 - own.timed) +
                    (own.timed === 2 ? ' more task' : ' more tasks') +
                    ' and kalNahi will show your best time, your streak and what you keep postponing.'}
              </small>
            </div>
            <button className="secondary" onClick={() => showPatternDemo(!demo)}>
              {demo ? 'Back to my pattern' : 'See an example'}
            </button>
          </div>
        )}
        {p.missed.length > 0 && (
          <div className="card pad recovery">
            <div className="inline">
              <LifeBuoy className="i" />
              <div>
                <h3>Recovery mode</h3>
                <small>
                  You missed {p.missed.length} {p.missed.length === 1 ? 'task' : 'tasks'}.{' '}
                  {p.later.length
                    ? 'Let’s focus on the ' + p.focus.length + ' most important today.'
                    : 'Let’s get ' + (p.focus.length === 1 ? 'it' : 'them') + ' done today.'}
                </small>
              </div>
            </div>
            <Rows items={p.focus} open={demo ? () => {} : details} />
            {p.later.length > 0 && (
              <small>
                The other {p.later.length} will be spread over the next days, two per day, so today stays
                manageable.
              </small>
            )}
            {!demo && (
              <button className="bluebtn" onClick={recover}>
                Use this recovery plan
              </button>
            )}
          </div>
        )}
        <div className="stats">
          <div className="card pad stat">
            <small>Completed</small>
            <strong>
              {p.done}
              <span> of {p.total}</span>
            </strong>
            <div className="meter" role="img" aria-label={p.rate + ' percent complete'}>
              <i style={{ width: p.rate + '%' }} />
            </div>
          </div>
          <div className="card pad stat">
            <small>Best time</small>
            <strong>
              {p.window && p.window.count >= 2
                ? hourLabel(p.window.from) + ' – ' + hourLabel(p.window.from + 2)
                : '—'}
            </strong>
            <small>{p.window && p.window.count >= 2 ? 'When you finish most' : 'Needs 3 completed tasks'}</small>
          </div>
          <div className="card pad stat">
            <small>Postponed</small>
            <strong>{p.postponed}</strong>
            <small>{p.repeat ? p.repeat + ' more than once' : 'Moved to a later day'}</small>
          </div>
          <div className="card pad stat">
            <small>Streak</small>
            <strong>
              {p.streak}
              <span> {p.streak === 1 ? 'day' : 'days'}</span>
            </strong>
            <small>Days in a row with a completion</small>
          </div>
        </div>
        <div className="title second">
          <h2>What kalNahi noticed</h2>
        </div>
        <div className="card pad">
          {p.insights.length ? (
            <ul className="noticed">
              {p.insights.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="note">
              Not enough activity yet. Create tasks and mark them complete, and your patterns will appear here.
              Timing is tracked from today onward.
            </p>
          )}
        </div>
        <div className="title second">
          <h2>Your working style</h2>
        </div>
        <div className="card pad stack">
          {summary ? (
            <>
              <p className="text">{summary}</p>
              {sound(summary)}
            </>
          ) : (
            <p className="note">
              {link.sarvam
                ? 'Get a short AI read of how you work. Only counts are sent, never your task text.'
                : 'Get a short read of how you work. Connect Sarvam in Settings for an AI-written version.'}
            </p>
          )}
          {!demo && (
            <button className="primary" disabled={!!busy || p.total < 3} onClick={ask}>
              <Sparkles />
              {summary ? 'Refresh summary' : 'Describe my working style'}
            </button>
          )}
          {p.total < 3 && <small>Available once you have at least 3 tasks.</small>}
        </div>
        {p.byKind.length > 0 && (
          <>
            <div className="title second">
              <h2>By type</h2>
            </div>
            <div className="card pad stack">
              {p.byKind.map((k) => (
                <div className="kindrow" key={k.kind}>
                  <span>{labels[k.kind]}</span>
                  <div className="meter" role="img" aria-label={k.rate + ' percent complete'}>
                    <i style={{ width: k.rate + '%' }} />
                  </div>
                  <small>
                    {k.done} of {k.total}
                  </small>
                </div>
              ))}
            </div>
          </>
        )}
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
              {f === 'Done' ? 'Completed' : f}
            </button>
          ))}
        </div>
        <Rows
          items={items.filter((i) =>
            filter === 'All' ? true : filter === 'Pending' ? i.status !== 'done' : groupOf(i) === filter,
          )}
          open={details}
        />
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
    const s = { ...cfg, ...pending };
    const styleKey = s.reminderStyle ? voiceKey(account?.user.id || 'local', s.reminderStyle) : '';
    return (
      <div className="stack">
        <PhoneAlerts />
        <h3>AI voice</h3>
        <label className="field">
          Reminder voice style
          <select value={s.reminderStyle || ''} onChange={(event) => {
            window.speechSynthesis?.cancel();
            config({ reminderStyle: (event.target.value || undefined) as ReminderStyle | undefined });
          }}>
            <option value="">Off</option>
            {reminderStyles.map((style) => <option key={style}>{style}</option>)}
          </select>
        </label>
        {s.reminderStyle && <button className="secondary" onClick={() => {
          if (s.reminderStyle) void playReminder(s.reminderStyle);
        }}>Preview reminder voice</button>}
        {s.reminderStyle && <PersonalVoice key={styleKey} storageKey={styleKey} style={s.reminderStyle}
          language={s.language} changed={() => refreshVoice(n => n + 1)} />}
        {account && (
          <section className="stack">
            <h3>{account.user.email}</h3>
            <small>Cloud workspace · {cloud.state}</small>
            <button className="secondary" onClick={() => void run('Signing out…', cloud.signOut)}>
              Sign out
            </button>
          </section>
        )}
        {/* A signed-in user has no key of their own to test: the server's key is checked on load. */}
        {(!account || link.sarvam) && <h3>Sarvam</h3>}
        {!account && <button className="secondary" disabled={!!busy} onClick={() => void run('Connecting to Sarvam…', async () => {
          try {
            connect(await api<Link>('connect-sarvam'));
            tell('Connected to Sarvam.');
          } catch {
            connect(old => ({ ...old, sarvam: false, source: 'local' }));
            problem('Unable to connect to Sarvam.');
          }
        })}>Connect Sarvam</button>}
        {link.sarvam && <p className="note">Speech, planning and document reading use Sarvam. Audio and documents are sent when you use those tools.</p>}
        {(!account || link.google || link.configured) && <h3>Google</h3>}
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
        ) : account ? null : (
          <p className="note">
            Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local to enable Google. You can use email
            drafts and calendar exports without connecting.
          </p>
        )}

        <h3>kalNahi calls</h3>
        <label className="field">
          Call me after
          <select value={s.ringAfter ?? bell.AFTER_MINUTES} onChange={(event) => config({ ringAfter: Number(event.target.value) })}>
            {[1, 5, 10, 15].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'minute' : 'minutes'}
              </option>
            ))}
          </select>
        </label>
        <p className="note">
          For anything with a time and “Call me if I miss this” on: tasks, calendar blocks and messages waiting to be
          sent. kalNahi rings in this tab when a reminder gets no response. Titles are shared with Sarvam during a call.
        </p>
        <label className="field">
          Ring for
          <select value={s.ringSeconds ?? bell.RING_SECONDS} onChange={(event) => config({ ringSeconds: Number(event.target.value) })}>
            {[15, 20, 30, 45, 60].map((n) => (
              <option key={n} value={n}>
                {n} seconds
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          If I do not answer, call again after
          <select value={s.ringAgain ?? bell.AGAIN_MINUTES} onChange={(event) => config({ ringAgain: Number(event.target.value) })}>
            {[2, 5, 10, 15, 30].map((n) => (
              <option key={n} value={n}>
                {n} minutes
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Call up to
          <select value={s.ringTries ?? bell.TRIES} onChange={(event) => config({ ringTries: Number(event.target.value) })}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'time' : 'times'}
              </option>
            ))}
          </select>
        </label>
        <p className="note">
          kalNahi stops calling once the task is done, moved or answered. A call never interrupts another one: a task
          that comes due during a call shows on the call screen and rings a minute after you hang up.
        </p>
        <h3>Follow-up reminders</h3>
        <p className="note">
          Get a browser alert for due reviews while this tab is open. Alerts hide task details.
        </p>
        <button className="secondary" aria-pressed={reminders} onClick={toggleReminders}>
          {reminders ? 'Turn off alerts' : 'Enable alerts for this tab'}
        </button>
        <Field label="Display name" value={s.name} max={16} update={(name) => config({ name })} />
        <label className="inline">
          <input type="checkbox" checked={s.dark} onChange={(e) => config({ dark: e.target.checked })} />
          Dark theme
        </label>
        <label className="field">
          Assistant language
          <select value={s.language} onChange={(e) => config({ language: e.target.value })}>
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
        {/* The manual budget tracker is for the owner's own key; accounts are metered on the server. */}
        {!account && <Usage />}
        {!account && (
          <button className="link" onClick={() => view('reset')}>
            Clear local workspace
          </button>
        )}
        <div className="savebar">
          <button className="bluebtn" disabled={!unsaved} onClick={saveSettings}>
            <Check />
            Save settings
          </button>
          <small role="status">
            {unsaved ? (
              'You have changes that are not saved yet.'
            ) : settingsSaved ? (
              <em className="saved">
                <Check />
                Saved
              </em>
            ) : (
              'Change a setting, then press Save.'
            )}
          </small>
        </div>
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
            me={cfg.name}
            contacts={contacts}
          />
        ))}
        {plan.actions.length < 6 && (
          <button className="link" onClick={() => changeDraft([...plan.actions, empty()])}>
            <Plus />
            Add action
          </button>
        )}
        <p className="note">
          This saves tasks, drafts and calendar blocks in{' '}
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
    // Provider links last 48 hours, so the request was written on this day.
    const wanted = preferredWindow(i.details, dayIST(info.expires - 48 * 3600000));
    const outside = !!proposed && outsideWindow(proposed, wanted);
    return (
      <>
        {wanted && <p className="note">You asked for · {wanted.label}</p>}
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
                  {outside && (
                    <p className="error">
                      Outside the time you asked for ({wanted!.label}). Ask for another time, or confirm only
                      if you accept the change.
                    </p>
                  )}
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
                      {outside ? 'Accept the different time and confirm ₹0 visit' : 'Confirm ₹0 visit on local calendar'}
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
    const reelDraft = i.kind === 'instagram' && i.status === 'draft';
    // A reminder to send an email leads to that email.
    const linkedMail = i.mail ? items.find((m) => m.id === i.mail && m.kind === 'email') : undefined;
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
        {i.recipient && isMessage(i.kind) && (
          <strong>To {i.kind === 'instagram' ? '@' + i.recipient : i.recipient}</strong>
        )}
        {i.details && <p className="text">{i.details}</p>}
        {!!i.shifts?.length && (
          <details className="shifts" open={i.shifts.length <= 3}>
            <summary>
              Moved {i.shifts.length === 1 ? 'once' : i.shifts.length + ' times'}
            </summary>
            <ol>
              {i.shifts.map((s, n) => (
                <li key={s.at + '/' + n}>
                  <span>
                    <s>{slotText(s.from)}</s> → <b>{slotText(s.to)}</b>
                  </span>
                  <small>
                    Changed on{' '}
                    {new Date(s.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                  </small>
                </li>
              ))}
            </ol>
          </details>
        )}
        {linkedMail && (
          <button className="secondary" onClick={() => details(linkedMail)}>
            Open the email: {linkedMail.title}
          </button>
        )}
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
        {i.kind === 'email' && i.reply && (
          <div className="facts">
            <b>Reply from {i.reply.from}</b>
            <small>{new Date(i.reply.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</small>
            <p className="text">{i.reply.text}</p>
          </div>
        )}
        {i.kind === 'email' && i.remote && i.status !== 'draft' && (
          link.google ? (
            <button className="secondary" disabled={!!busy} onClick={() => checkReply(i)}>
              {i.reply ? 'Check for a newer reply' : 'Check for reply'}
            </button>
          ) : (
            <small>Connect Google in Settings to check for a reply to this email.</small>
          )
        )}
        {(i.status === 'uncertain' || i.googleUncertain) && (
          <p className="error">
            Google did not confirm the result. Check your account manually before repeating this action.
          </p>
        )}
        {(sendable || whatsappDraft || reelDraft) && (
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
        {reelDraft && (
          <>
            <button className="bluebtn" onClick={() => sendReel(i)}>
              Copy and open Instagram
            </button>
            <small>
              Instagram opens on @{i.recipient}’s chat. Paste it there and press Send. When you return, mark this
              as sent.
            </small>
            <button
              className="secondary"
              onClick={() => update(i.id, { status: 'sent' }, 'You marked this Instagram message as sent.')}
            >
              I sent this on Instagram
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
          ) : sendable ? (
            <>
              <button
                className="primary"
                onClick={() => {
                  view('settings');
                  tell('Connect Google once to send from here. You confirm every email before it goes.');
                }}
              >
                Send email
              </button>
              <small>Sending from kalNahi needs your Google account connected in Settings.</small>
            </>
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
        {i.kind === 'task' && i.status === 'open' && (
          <div className="facts stack">
            <b>kalNahi call</b>
            <Field label="Task date" type="date" value={i.date} update={(date) => update(i.id, { date, due: date, ...callByDefault(i, date, i.time) })} />
            <Field label="Task time" type="time" value={i.time} update={(time) => update(i.id, { time, ...callByDefault(i, i.date, time) })} />
            <label className="inline">
              <input
                type="checkbox"
                checked={!!i.ring && !!i.date && !!i.time}
                disabled={!i.date || !i.time}
                onChange={(event) => update(i.id, { ring: event.target.checked })}
              />
              Call me if I miss this
            </label>
            <small>
              {i.date && i.time
                ? 'You get a reminder at this time. If you do not respond, kalNahi rings in this tab ' +
                  (cfg.ringAfter ?? bell.AFTER_MINUTES) +
                  ' minutes later and you can talk with the AI. Unanswered, it calls again every ' +
                  (cfg.ringAgain ?? bell.AGAIN_MINUTES) +
                  ' minutes, up to ' +
                  (cfg.ringTries ?? bell.TRIES) +
                  ' calls in all. Keep kalNahi open.'
                : 'Add a date and a time to this task to get a call.'}
            </small>
            {bell.ringPhase(i, ringNow, cfg) === 'missed' && <span className="noanswer">No answer</span>}
            {(i.rings || []).map((r) => (
              <small key={r.at}>
                {new Date(r.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}
                {' · '}
                {{ answered: 'Answered', declined: 'Declined', missed: 'No answer' }[r.result]}
              </small>
            ))}
          </div>
        )}
        {i.kind !== 'task' && bell.callable(i) && !!i.date && !!i.time && (
          <div className="facts stack">
            <b>kalNahi call</b>
            <label className="inline">
              <input type="checkbox" checked={!!i.ring} onChange={(event) => update(i.id, { ring: event.target.checked })} />
              Call me if I miss this
            </label>
            <small>
              You get a reminder at {clock(i.time)}. If you do not respond, kalNahi rings in this tab {cfg.ringAfter ?? bell.AFTER_MINUTES} minutes
              later.
            </small>
            {(i.rings || []).map((r) => (
              <small key={r.at}>
                {new Date(r.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}
                {' · '}
                {{ answered: 'Answered', declined: 'Declined', missed: 'No answer' }[r.result]}
              </small>
            ))}
          </div>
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
      {page === 'Today' && <div className="glow" />}
      <header>
        <div className="header">
          <button className="icon burger" aria-label="Open menu" onClick={() => view('menu')}>
            <Menu />
            {(decision > 0 || draft) && <span className="dot" />}
          </button>
          <button aria-label="kalNahi home" onClick={() => go('Today')}>
            <Brand />
          </button>
          <span className="header-links">
            <a className="guide-link demo-link" href="/demo" aria-label="Demo video">
              <Play /> <span>Demo</span>
            </a>
            <a className="guide-link" href="/guide">
              <BookOpen /> Guide
            </a>
            <button className="guide-link settings-link" aria-label="Settings" onClick={() => view('settings')}>
              <Settings2 /> <span>Settings</span>
            </button>
          </span>
        </div>
      </header>
      <main>
        {reminding.map((i) => (
          <div className="ringbar" role="alert" key={i.id}>
            <div>
              <strong>{i.title}</strong>
              <small>Planned for {clock(i.time)}. kalNahi will call you if you do not respond.</small>
            </div>
            <div className="actions">
              {i.kind === 'task' && (
                <button className="secondary" onClick={() => update(i.id, { status: 'done', due: '' }, 'Marked complete.')}>
                  Done
                </button>
              )}
              <button className="secondary" onClick={() => update(i.id, bell.snoozed(i, Date.now()))}>
                Snooze 10 min
              </button>
              <button
                className="bluebtn"
                onClick={() => {
                  update(i.id, bell.acknowledged(i));
                  details(i);
                }}
              >
                Open
              </button>
            </div>
          </div>
        ))}
        {!panel && alerts}
        {!panel &&
          sendNow.map((i) => {
            const wa = i.kind === 'whatsapp' ? whatsappUrl(i.recipient, i.details) : undefined;
            return (
              <div className="info status sendnow" role="alert" key={i.id}>
                <Send className="i" />
                <div>
                  <b>Time to send: {i.title}</b>
                  <small>
                    {clock(i.time)} · {(i.kind === 'instagram' && i.recipient ? '@' : '') + (i.recipient || 'no recipient yet')}
                  </small>
                </div>
                {wa ? (
                  <a
                    className="bluebtn"
                    href={wa}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => details(i)}
                  >
                    Send on WhatsApp
                  </a>
                ) : i.kind === 'instagram' ? (
                  <button className="bluebtn" onClick={() => sendReel(i)}>
                    Copy and open Instagram
                  </button>
                ) : (
                  <button className="bluebtn" onClick={() => details(i)}>
                    Review and send
                  </button>
                )}
                <button
                  className="secondary"
                  onClick={() => {
                    snoozed.current.add(i.id);
                    redraw((n) => n + 1);
                  }}
                >
                  Later
                </button>
              </div>
            );
          })}
        {page === 'Today' && draft && !panel && (
          <div className="info status" role="status">
            A plan is waiting for your review.{' '}
            <button className="link" onClick={() => view('review')}>
              Review plan
            </button>
          </div>
        )}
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
              : page === 'Patterns'
                ? patternsView()
                : calendarView()}
        <footer className="between">
          <span>
            {planning} · {account ? 'Cloud workspace · ' + cloud.state : 'Private workspace on this device'}
          </span>
          <button className="link" onClick={() => view('settings')}>
            Settings
          </button>
        </footer>
      </main>
      <div className="dock">
        {recorder.state === 'live' || recorder.state === 'loading' ? (
          <div className="livestrip" role="status">
            <span>{recorder.state === 'live' ? 'Listening…' : 'Transcribing…'}</span>
            {/* Hidden from screen readers, which would otherwise read it out every second. */}
            {recorder.state === 'live' && <span aria-hidden="true">{clockOf(recorder.elapsed)}</span>}
          </div>
        ) : busy && !panel ? (
          <p className="busy" role="status">
            {busy}
          </p>
        ) : (
          recorder.error && (
            <p className="micerror" role="alert">
              {recorder.error}
            </p>
          )
        )}
        {composer()}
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
      </div>
      {talking && talkItem && (
        <Talk
          key={talking.id}
          waiting={waiting}
          item={talkItem}
          items={items}
          cfg={cfg}
          sample={(sampleKey && localStorage.getItem(sampleKey)) || undefined}
          start={talking.start}
          onReply={talkReplied}
          onEnd={talkEnded}
          onDone={() => update(talking.id, { status: 'done', due: '' }, 'Marked complete.')}
        />
      )}
      {panel && (
        <Modal title={titles[panel]} onClose={close} voice={panel === 'voice'} side={panel === 'menu'}>
          {busy && (
            <p className="info status" role="status">
              {busy}
            </p>
          )}
          {alerts}
          {panel === 'settings' && settings()}
          {panel === 'menu' && menu()}
          {panel === 'contacts' && contactsPanel()}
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
              {isMessage(editing.kind) && (
                <RecipientField
                  kind={editing.kind}
                  value={editing.recipient}
                  update={(recipient) => edit({ ...editing, recipient })}
                  name={recipientName(editing, cfg.name)}
                  title={editing.title}
                  suggestions={contacts[editing.kind]}
                />
              )}
              <Field
                label={editing.kind === 'email' ? 'Subject' : 'Title'}
                value={editing.title}
                update={(title) => edit({ ...editing, title })}
              />
              {editing.kind === 'instagram' ? (
                <ReelFields details={editing.details} update={(details) => edit({ ...editing, details })} />
              ) : (
                <Field
                  type="textarea"
                  label="Message"
                  value={editing.details}
                  max={1600}
                  update={(details) => edit({ ...editing, details })}
                />
              )}
              {editing.kind === 'email' && (
                <div className="improve">
                  <button
                    className="secondary"
                    disabled={!!busy || !editing.details.trim()}
                    onClick={() =>
                      link.sarvam
                        ? void run('Improving your email…', async () => {
                            const before = { title: editing.title, details: editing.details };
                            const better = await api<{ title: string; details: string }>('improve', before);
                            if (better.details.trim() === before.details.trim() && better.title === before.title)
                              return tell('It already reads well. Nothing was changed.');
                            setUnimproved({ ...before, after: better.details });
                            edit({ ...editing, ...better });
                            tell('Improved. Read it before you save. Undo brings your own text back.');
                          })
                        : problem('Improve with AI needs Sarvam connected.')
                    }
                  >
                    <Sparkles /> Improve with AI
                  </button>
                  {unimproved && unimproved.after === editing.details && (
                    <button
                      className="link"
                      onClick={() => {
                        edit({ ...editing, title: unimproved.title, details: unimproved.details });
                        setUnimproved(undefined);
                        tell('Your own text is back.');
                      }}
                    >
                      Undo
                    </button>
                  )}
                  <small>Improves the wording only. It does not add facts or send anything.</small>
                </div>
              )}
              {isMessage(editing.kind) && <SendTime item={editing} change={(v) => edit({ ...editing, ...v })} />}
              <button
                className="primary"
                onClick={() => {
                  const err = validate([editing], []);
                  if (err) {
                    problem(err);
                    return;
                  }
                  update(chosen.id, { ...editing, due: editing.date && editing.time ? editing.date : '' });
                  snoozed.current.delete(chosen.id);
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
              <button className="row" onClick={() => view('voice')}>
                <AudioLines />
                Upload a voice clip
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
