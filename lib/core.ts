import { z } from 'zod';

export const kinds = ['task', 'event', 'email', 'whatsapp', 'instagram', 'service'] as const;
export const labels = {
  task: 'Personal task',
  event: 'Calendar block',
  email: 'Email',
  whatsapp: 'WhatsApp message',
  instagram: 'Instagram message',
  service: 'Service request',
};
export const planSchema = z
  .object({
    reply: z.string().trim().min(1).max(2400),
    actions: z
      .array(
        z
          .object({
            kind: z.enum(kinds),
            title: z.string().trim().min(1).max(180),
            date: z.string().max(10),
            time: z.string().max(5),
            minutes: z.number().int().min(1).max(720),
            recipient: z.string().max(254),
            details: z.string().max(1600),
          })
          .strict(),
      )
      .max(6),
  })
  .strict();
export type Plan = z.infer<typeof planSchema>;
export type Action = Plan['actions'][number];
export type Message = { role: 'user' | 'assistant'; text: string };
export type Offer = {
  date: string;
  time: string;
  minutes: number;
  fee: number;
  note: string;
};
export type RequestInfo = {
  id: string;
  title: string;
  details: string;
  phase: 'pending' | 'offered' | 'countered' | 'confirmed' | 'declined';
  offer?: Offer;
  version: number;
  response: string;
  expires: number;
  reference?: string;
};
export type Shift = { at: number; from: { date: string; time: string }; to: { date: string; time: string } };
export type Item = Action & {
  id: string;
  status: 'open' | 'draft' | 'waiting' | 'booked' | 'sent' | 'done' | 'uncertain';
  receipt?: string;
  remote?: boolean;
  reply?: { from: string; text: string; at: number };
  // Activity tracking for Patterns: created at, completed at, times moved to a later day.
  made?: number;
  finished?: number;
  moved?: number;
  // Every change of date or time after the first: when it was made, and the day and time before and after.
  shifts?: Shift[];
  service?: RequestInfo;
  ownerKey?: string;
  providerKey?: string;
  due?: string;
  // kalNahi calls: ring the owner when a timed task's reminder is ignored. See lib/ring.ts.
  ring?: boolean;
  rings?: { at: number; result: 'answered' | 'missed' | 'declined' }[];
  // Reminder time override set by Snooze, and the reminder time the owner acknowledged. Epoch ms.
  ringFrom?: number;
  ringAck?: number;
  // On a reminder task: the id of the email draft it is a reminder to send.
  mail?: string;
};
export type Evidence = {
  name: string;
  fields: {
    label: string;
    value: string;
    page?: number;
    confidence?: number;
  }[];
};
export const reminderStyles = ['Mom', 'Girlfriend', 'Friend', 'Father'] as const;
export type ReminderStyle = (typeof reminderStyles)[number];
export type Settings = {
  name: string;
  language: string;
  dark: boolean;
  reminderStyle?: ReminderStyle;
  // Minutes between an ignored reminder and the kalNahi call. Default 5.
  ringAfter?: number;
  // Seconds a call rings before it counts as missed (default 30), minutes before kalNahi calls again
  // (default 10), and how many calls one reminder gets (default 3).
  ringSeconds?: number;
  ringAgain?: number;
  ringTries?: number;
};
export type Connection = {
  sarvam: boolean;
  google: boolean;
  configured: boolean;
  source: string;
};
export const empty = (kind: Action['kind'] = 'task'): Action => ({
  kind,
  title: '',
  date: '',
  time: '',
  minutes: 30,
  details: '',
  recipient: '',
});
export const emailOk = (s: string) =>
  /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s) && s.length <= 254;
// People the user saved. They stay in the workspace and are never sent to the planner.
export type Contact = { id: string; name: string; phone: string; email: string; instagram?: string };
// Things the user sends to a person: drafted here, sent by the user in the other app.
export const isMessage = (kind: Action['kind']) => kind === 'email' || kind === 'whatsapp' || kind === 'instagram';
// Instagram handle without the @, or '' when it is not a valid one.
export function instagramUser(value: string) {
  const name = value.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?].*$/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(name) ? name.toLowerCase() : '';
}
// The first Instagram reel or post link in a piece of text.
export function reelLink(text: string) {
  const hit = /https?:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:reels?|p|tv)\/[A-Za-z0-9_-]+\/?(?:\?[^\s]*)?/i.exec(
    text,
  );
  return hit ? hit[0] : '';
}
// An Instagram action is a message, a reel or both: the reel link, when there is one, sits on the first
// line of details and the message follows it.
export function reelParts(details: string) {
  const link = reelLink(details.split('\n')[0]);
  const note = (link ? details.split('\n').slice(1).join('\n') : details).trim();
  return { link, note };
}
export const reelDetails = (link: string, note: string) => [link.trim(), note.trim()].filter(Boolean).join('\n');
// Opens the direct-message thread with that person. Instagram offers no way to prefill the message.
export function instagramUrl(recipient: string) {
  const user = instagramUser(recipient);
  return user ? 'https://ig.me/m/' + user : undefined;
}
// "98765 43210" is read as an Indian mobile number. Anything else needs its country code.
export function contactPhone(value: string) {
  const digits = value.replace(/[\s().-]/g, '');
  return internationalPhone(/^[6-9]\d{9}$/.test(digits) ? '+91' + digits : value);
}
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Saved contacts named in a piece of text, matched on the full name or the first name as a whole word.
export function contactsIn(text: string, contacts: Contact[]) {
  return contacts.filter((c) => {
    const names = [c.name.trim(), c.name.trim().split(/\s+/)[0]].filter((n) => n.length >= 2);
    return names.some((n) =>
      new RegExp('(^|[^\\p{L}\\p{M}])' + escapeRegExp(n) + '($|[^\\p{L}\\p{M}])', 'iu').test(text),
    );
  });
}
// Fill a missing number or address from saved contacts, only when exactly one contact fits.
export function fillRecipients<T extends Action>(actions: T[], contacts: Contact[], request = ''): T[] {
  if (!contacts.length) return actions;
  const messages = actions.filter((a) => isMessage(a.kind));
  return actions.map((a) => {
    if (!isMessage(a.kind) || a.recipient.trim()) return a;
    const field = a.kind === 'email' ? 'email' : a.kind === 'instagram' ? 'instagram' : 'phone';
    let found = contactsIn(a.title + (a.kind === 'instagram' ? '' : '\n' + a.details.split('\n')[0]), contacts);
    if (!found.length && messages.length === 1) found = contactsIn(request, contacts);
    const usable = found.filter((c) => c[field]);
    return usable.length === 1 ? { ...a, recipient: usable[0][field]! } : a;
  });
}
// A message draft with a send time that has arrived.
export function sendDue(i: Item, now = Date.now()) {
  return (
    isMessage(i.kind) &&
    i.status === 'draft' &&
    !!i.date &&
    !!i.time &&
    start(i) <= now
  );
}
// Best guess at who a message is for, read from its greeting line or its title.
// Used only to label the recipient field. Returns '' when unsure.
export function recipientName(action: Pick<Action, 'title' | 'details'>, me = '') {
  const word = "([A-Z\\u0900-\\u097F][A-Za-z\\u0900-\\u097F'-]{1,24})";
  const hit =
    new RegExp('^\\s*(?:[Hh]i|[Hh]ello|[Hh]ey|[Dd]ear|[Nn]amaste|नमस्ते)[ ,]+' + word + '[ \\t]*(?:[,!.:\\n]|$)').exec(
      action.details,
    ) ||
    new RegExp('\\b(?:[Tt]o|[Ff]or)\\s+' + word + '\\s*$').exec(action.title) ||
    new RegExp('^' + word + '\\s+(?:ko|को)(?:\\s|$)').exec(action.title);
  const name = hit?.[1] ?? '';
  const skip = ['there', 'team', 'all', 'sir', 'madam', 'maam', 'everyone', 'you', 'the'];
  if (!name || skip.includes(name.toLowerCase())) return '';
  if (me.trim() && name.toLowerCase() === me.trim().toLowerCase()) return '';
  return name;
}
export function internationalPhone(value: string) {
  const normalized = value.trim().replace(/[ ()-]/g, '');
  return /^\+[1-9]\d{6,14}$/.test(normalized) ? normalized : '';
}
function phoneNumbersIn(text: string) {
  return (text.match(/\+\d[\d ()-]*\d/g) || []).map(internationalPhone).filter(Boolean);
}
export function whatsappUrl(recipient: string, message: string): string | undefined {
  const phone = internationalPhone(recipient);
  if (!phone || !message.trim() || message.length > 1600) return;
  const url = new URL('https://wa.me/' + phone.slice(1));
  url.searchParams.set('text', message);
  return url.toString();
}
export const dayIST = (ms = Date.now()) => new Date(ms + 19800000).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export function pretty(
  day: string,
  options: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  },
) {
  return new Date(day + 'T12:00:00Z').toLocaleDateString('en-IN', {
    ...options,
    timeZone: 'Asia/Kolkata',
  });
}
export function clock(t: string) {
  if (!t) return '';
  const h = Number(t.slice(0, 2));
  return `${h % 12 || 12}:${t.slice(3)} ${h >= 12 ? 'PM' : 'AM'}`;
}
// The record of a task being moved: added when a patch gives an item that already had a day another day or time.
export function shifted(item: Item, patch: Partial<Item>, now: number): Partial<Item> {
  const to = { date: patch.date ?? item.date, time: patch.time ?? item.time };
  if (!item.date || !to.date || (to.date === item.date && to.time === item.time)) return {};
  return { shifts: [...(item.shifts || []), { at: now, from: { date: item.date, time: item.time }, to }].slice(-30) };
}
type Slot = Pick<Action, 'date' | 'time' | 'minutes'>;
export const start = (a: Slot) => Date.parse(a.date + 'T' + a.time + ':00+05:30');
export const end = (a: Slot) => start(a) + 60000 * a.minutes;
export function slotIssue(a: Slot, now = Date.now()) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(a.date) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(a.time) ||
    !Number.isFinite(start(a)) ||
    dayIST(start(a)) !== a.date
  )
    return 'Choose a valid date and time in India.';
  if (!Number.isInteger(a.minutes) || a.minutes < 1 || a.minutes > 720)
    return 'Choose a duration of 1–720 minutes.';
  if (start(a) <= now) return 'Choose a future time.';
  return '';
}
export const scheduled = (t: Item) => t.status === 'booked' && (t.kind === 'event' || t.kind === 'service');
export const overlaps = (x: Slot, y: Slot) => start(x) < end(y) && start(y) < end(x);
export function validate(actions: Action[], items: Item[], now = Date.now()) {
  if (!actions.length || actions.length > 6) return 'Review between one and six actions.';
  const slots: Slot[] = items.filter(scheduled);
  for (const a of actions) {
    if (!a.title.trim() || a.title.length > 180 || /[\r\n]/.test(a.title))
      return 'Each action needs a short title.';
    if (a.kind === 'email' && (!emailOk(a.recipient) || !a.details.trim()))
      return 'Enter the email address and message, or change the action to a task.';
    if (a.kind === 'whatsapp' && !whatsappUrl(a.recipient, a.details))
      return 'Enter a WhatsApp number starting with + and the country code, and a message of up to 1,600 characters.';
    if (a.kind === 'instagram' && (!instagramUser(a.recipient) || !a.details.trim()))
      return 'Enter the Instagram username and a message or a reel link, or change the action to a task.';
    if (isMessage(a.kind) && !a.date !== !a.time)
      return 'Choose both a date and a time to be reminded to send “' + a.title + '”, or clear both.';
    if (a.kind === 'event') {
      const issue = slotIssue(a, now);
      if (issue) return issue;
      if (slots.some((s) => overlaps(a, s)))
        return `“${a.title}” overlaps another booking. Select a different time.`;
      slots.push(a);
    }
  }
  return '';
}

function dateIn(text: string, today: string) {
  const iso = text.match(/\b\d{4}-\d{2}-\d{2}\b/);
  if (iso) return iso[0];
  if (/\btomorrow\b|\bkal\b|कल/i.test(text)) return addDays(today, 1);
  const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].findIndex(
    (d) => text.toLowerCase().includes(d),
  );
  if (weekday >= 0) return addDays(today, (weekday - new Date(today + 'T12:00Z').getUTCDay() + 7) % 7 || 7);
  return today;
}
function timeIn(text: string) {
  const hit =
    text.match(/(?:^|\s)([01]?\d|2[0-3])(?::([0-5]\d))?\s*(am|pm|baje|बजे)(?![a-z])/i) ||
    text.match(/\b([012]?\d):([0-5]\d)\b/);
  if (!hit) return '';
  const h = Number(hit[1]),
    mer = hit[3]?.toLowerCase();
  if ((mer === 'pm' || mer === 'am') && (h > 12 || h === 0)) return '';
  // An unqualified "3 baje" can be AM or PM. Let the user decide.
  if ((mer === 'baje' || mer === 'बजे') && !/shaam|evening|morning|afternoon|subah|शाम|सुबह|दोपहर/i.test(text))
    return '';
  const pm = mer === 'pm' || (mer !== 'am' && /shaam|evening|afternoon|शाम|दोपहर/i.test(text));
  const hour = pm ? (h % 12) + 12 : mer === 'am' || /subah|morning|सुबह/i.test(text) ? h % 12 : h;
  return String(hour).padStart(2, '0') + ':' + (hit[2] || '00');
}
// A plan is a proposal. Use the actual editable actions as the source of status,
// including the text spoken by Bulbul. Execution receipts are produced separately.
export function reviewCopy(actions: Action[], language: string) {
  const n = actions.length;
  const address = actions.some((a) => a.kind === 'email' && !emailOk(a.recipient));
  const phone = actions.some((a) => a.kind === 'whatsapp' && !internationalPhone(a.recipient));
  const reel = actions.some((a) => a.kind === 'instagram' && (!instagramUser(a.recipient) || !a.details.trim()));
  const date = actions.some((a) => a.kind === 'event' && (!a.date || !a.time));
  if (language === 'Hindi') {
    return [
      n + ' प्रस्ताव आपकी मंज़ूरी के लिए हैं। अभी कोई कार्रवाई नहीं हुई है।',
      address && 'ईमेल पता भरें।',
      phone && 'देश के कोड सहित WhatsApp नंबर भरें।',
      reel && 'Instagram username और संदेश या reel का link भरें।',
      date && 'तारीख और समय चुनें।',
    ]
      .filter(Boolean)
      .join(' ');
  }
  if (language === 'Hinglish') {
    return [
      n + ' ' + (n === 1 ? 'action' : 'actions') + ' review के लिए। अभी कुछ भी भेजा या schedule नहीं किया है।',
      address && 'Email address भरें।',
      phone && 'Country code के साथ WhatsApp number भरें।',
      reel && 'Instagram username और message या reel link भरें।',
      date && 'Date और time चुनें।',
    ]
      .filter(Boolean)
      .join(' ');
  }
  return [
    n + (n === 1 ? ' action' : ' actions') + ' for review. Nothing has been sent or scheduled.',
    address && 'Enter the email address.',
    phone && 'Enter the WhatsApp number with its country code.',
    reel && 'Add the Instagram username and a message or a reel link.',
    date && 'Choose the date and time.',
  ]
    .filter(Boolean)
    .join(' ');
}

// Keep explicit, independent focus time out of the email drafting context.
// Do not split a meeting time the user explicitly asks to put in the email.
export function separateFocus(text: string, today = dayIST()) {
  const fragments = text
    .split(/\s+(?:and then|and|aur|और|then)\s+|[;\n]+|[.।]\s+2[.)]\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (fragments.length !== 2) return;
  const index = fragments.findIndex(
    (s) =>
      /(?:\b(?:block|reserve)\b|ब्लॉक)/i.test(s) &&
      /(?:\b(?:focus|portfolio|personal|private|study|my calendar)\b|फ़?ोकस|पोर्टफोलियो|पढ़ाई)/i.test(s) &&
      !/(?:invite|with (?:her|him|them)|to the email|in the email|don['’]?t block|mat karo\s*$)/i.test(
        s.split(/[.।]\s+/)[0],
      ),
  );
  if (index < 0) return;
  const mail = fragments[1 - index].replace(/^.*?\b1[.)]\s+/, '').replace(/^test plan:\s*/i, '');
  if (!/(?:\b(?:e-?mail|follow[ -]?up)\b|ईमेल|मेल)/i.test(mail)) return;
  const clause = fragments[index].split(/[.।]\s+/)[0];
  if (/(?:@|\b(?:e-?mail|invite)\b|ईमेल|मेल)/i.test(clause)) return;
  const event = localPlan(clause, today).actions[0];
  if (event?.kind !== 'event') return;
  if (
    !/tomorrow|today|\b(?:kal|aaj)\b|कल|आज|\d{4}-\d{2}-\d{2}|(?:mon|tues|wednes|thurs|fri|satur|sun)day/i.test(
      clause,
    )
  )
    event.date = '';
  return { mail, event, eventFirst: index === 0 };
}

const emailAddress = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
function messageCommand(text: string) {
  const delimiter = /:\s*(?!\d)|\s+(?:saying|that says|with (?:the )?(?:message|body))\s+|\s+(?=["“])/i.exec(
    text,
  );
  const head = delimiter ? text.slice(0, delimiter.index) : text;
  const whatsapp = /\bwhats[\s-]?app\b|व्हाट्सऐप/i.test(head);
  const addresses = head.match(emailAddress) || [];
  if (!whatsapp && !addresses.length && !/\b(e-?mail|follow[ -]?up|mail)\b|ईमेल/i.test(head)) return;
  const recipients = whatsapp ? phoneNumbersIn(head) : addresses;
  const body = delimiter ? text.slice(delimiter.index + delimiter[0].length).trim() : undefined;
  return {
    kind: whatsapp ? ('whatsapp' as const) : ('email' as const),
    recipient: recipients.length === 1 ? recipients[0] : '',
    head,
    body: body?.replace(/^(?:"([\s\S]*)"|“([\s\S]*)”)$/, (_, plain, curly) => plain ?? curly),
  };
}

function requestParts(text: string) {
  const parts: string[] = [];
  let start = 0;
  for (const separator of text.matchAll(/"[^"]*"|“[^”]*”|\s+(?:and then|then|and|aur|और)\s+|[\n;]+/gi)) {
    if (/^["“]/.test(separator[0])) continue;
    const before = text.slice(start, separator.index);
    const after = text.slice(separator.index + separator[0].length);
    if (/\bbetween\s+\d{1,2}(?::\d\d)?\s*(?:am|pm)?$/i.test(before) && /^\d/.test(after)) continue;
    // Keep conjunctions and line breaks inside a dictated message.
    if (
      messageCommand(before)?.body !== undefined &&
      !/^(?:send|draft|e-?mail|whatsapp|block|schedule|book|reserve|remind|buy|add)\b/i.test(
        after.trimStart(),
      )
    )
      continue;
    if (before.trim()) parts.push(before.trim());
    start = separator.index + separator[0].length;
  }
  if (text.slice(start).trim()) parts.push(text.slice(start).trim());
  return parts;
}

const dateWord =
  /tomorrow|today|\b(?:kal|aaj)\b|कल|आज|\d{4}-\d{2}-\d{2}|(?:mon|tues|wednes|thurs|fri|satur|sun)day/i;
const serviceWord = /\b(service|servicing|repair|technician|plumber|amc)\b|सर्विस/i;
const eventWord = /\b(block|schedule|meeting|calendar|focus|book|slot)\b|ब्लॉक|मीटिंग/i;

// "between 10 AM and 1 PM", "10 se 1 ke beech", "10 AM to 1 PM". Minutes from midnight.
function windowIn(text: string) {
  const between = text.match(
    /between\s+(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\s+(?:and|to)\s+(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?/i,
  );
  const range = text.match(
    /(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\s*(?:baje\s*)?(?:se|to|-|–)\s*(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\s*(?:baje\s*)?(ke\s+(?:beech|bich))?/i,
  );
  // A bare "10 to 1" is too loose. Require AM, PM or "ke beech" outside the "between" form.
  const hit = between || (range && (range[3] || range[6] || range[7]) ? range : null);
  if (!hit) return;
  // Without AM or PM, read 8 to 12 as morning and 1 to 7 as afternoon.
  const at = (h: string, m: string | undefined, mer: string | undefined) => {
    const hour = Number(h);
    if (hour > 23 || (mer && (hour > 12 || hour === 0))) return NaN;
    const h24 = mer ? (hour % 12) + (mer.toLowerCase() === 'pm' ? 12 : 0) : hour < 8 ? hour + 12 : hour;
    return h24 * 60 + Number(m || 0);
  };
  const from = at(hit[1], hit[2], hit[3]);
  let to = at(hit[4], hit[5], hit[6]);
  if (to <= from && !hit[6]) to += 720;
  if (!(from >= 0 && to > from && to <= 1440)) return;
  return { from, to };
}
const hhmm = (m: number) =>
  String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// The visit window a person asked for in a service request. base is the day the request was written.
export function preferredWindow(details: string, base = dayIST()) {
  const w = windowIn(details);
  if (!w) return;
  const date = dateWord.test(details) ? dateIn(details, base) : '';
  return {
    ...w,
    date,
    label: (date ? pretty(date) + ' · ' : '') + clock(hhmm(w.from)) + ' – ' + clock(hhmm(w.to)),
  };
}
export function outsideWindow(offer: Slot, w?: { date: string; from: number; to: number }) {
  if (!w) return false;
  const at = Number(offer.time.slice(0, 2)) * 60 + Number(offer.time.slice(3));
  return (!!w.date && offer.date !== w.date) || at < w.from || at > w.to;
}

// Split a multi-sentence request into one group per action. A provider request collects its own
// conditions. A stated meeting becomes its own calendar block, so it stays out of the provider text.
function sentenceGroups(part: string) {
  if (messageCommand(part)?.body !== undefined) return [part];
  const sentences = part
    .split(/(?<=[.।!?])\s+(?!\d[.)])/)
    .map((v) => v.trim())
    .filter(Boolean);
  if (sentences.length < 2) return [part];
  const groups: { kind: string; text: string }[] = [];
  for (const sentence of sentences) {
    const kind = messageCommand(sentence)
      ? 'message'
      : serviceWord.test(sentence)
        ? 'service'
        : eventWord.test(sentence)
          ? 'event'
          : 'none';
    const last = groups[groups.length - 1];
    const target =
      kind === 'service'
        ? (groups.find((g) => g.kind === 'service') ?? (last?.kind === 'none' ? last : undefined))
        : kind === 'none' || last?.kind === 'none'
          ? last
          : undefined;
    if (!target) groups.push({ kind, text: sentence });
    else {
      target.text += ' ' + sentence;
      if (target.kind === 'none') target.kind = kind;
    }
  }
  return groups.length > 1 ? groups.map((g) => g.text) : [part];
}

export function whatsappRecipientsIn(text: string) {
  return requestParts(text).flatMap((part) => {
    const command = messageCommand(part);
    return command?.kind === 'whatsapp' && command.recipient ? [command.recipient] : [];
  });
}

export function localPlan(text: string, today = dayIST()): Plan {
  if (/^(hello|hi|hey|namaste)[!.\s]*$/i.test(text))
    return {
      reply:
        'I can split a request into tasks, prepare email drafts and block time. Try “Buy milk and block 30 minutes tomorrow at 3 PM.”',
      actions: [],
    };
  const parts = requestParts(text).flatMap(sentenceGroups);
  const window = windowIn(text);
  const sharedDate = text.split(/(?<=[.।!?])\s+/).find((v) => dateWord.test(v));
  if (parts.length > 6)
    return {
      reply: 'Please split that into groups of six actions or fewer.',
      actions: [],
    };
  const actions = parts.map((p) => {
    const a = empty();
    a.title = p.slice(0, 180);
    if (p.length > 180) a.details = p;
    const command = messageCommand(p);
    if (command) {
      a.kind = command.kind;
      a.recipient = command.recipient;
      const who = command.head.match(/^([\p{L}]+)\s+(?:ko|ke liye)\s/iu)?.[1];
      if (a.kind === 'whatsapp') a.title = 'WhatsApp message';
      else if (/follow[ -]?up/i.test(command.head))
        a.title = /meeting/i.test(command.head) ? 'Meeting follow-up' : 'Follow-up';
      else a.title = 'Email';
      a.details =
        command.body ??
        (a.kind === 'email' && /follow[ -]?up/i.test(command.head)
          ? 'Hi' +
            (who ? ' ' + who : '') +
            ',\n\nJust following up. Could you confirm a time that works for you?'
          : '');
    } else if (serviceWord.test(p)) {
      a.kind = 'service';
      a.title = /\bro\b|purifier/i.test(p) ? 'Water purifier service' : p.slice(0, 90);
      a.details = p;
    } else if (eventWord.test(p)) {
      a.kind = 'event';
      a.date = dateIn(!dateWord.test(p) && sharedDate ? sharedDate : p, today);
      a.time = timeIn(p);
      // "11 baje" next to a requested 10 to 1 window can only mean 11 AM.
      const bare = !a.time && window && p.match(/(?:^|\s)(\d{1,2})\s*(?:baje|बजे)/i);
      if (bare) {
        const fits = [Number(bare[1]) * 60, Number(bare[1]) * 60 + 720].filter(
          (m) => m >= window.from && m < window.to,
        );
        if (fits.length === 1) a.time = hhmm(fits[0]);
      }
      const stated = p.match(/^(?:\d{1,2}(?::\d\d)?\s*(?:baje|बजे)\s+)?(.+?)\s+(?:hai|hain|है|हैं)[.।]?$/i);
      if (stated) a.title = stated[1][0].toUpperCase() + stated[1].slice(1);
      const m = p.match(/(\d+)\s*(minutes?|mins?|hours?|hrs?|मिनट|घंटे)/i);
      if (m) a.minutes = Math.min(720, Math.max(1, Number(m[1]) * (/hour|hr|घंटे/i.test(m[2]) ? 60 : 1)));
      if (/portfolio/i.test(p)) a.title = 'Portfolio focus';
      else if (/focus/i.test(p)) a.title = 'Focus time';
      a.details = p;
    }
    return a;
  });
  return {
    reply: `I found ${actions.length} action${actions.length === 1 ? '' : 's'}. Check the details before approving.${actions.some((a) => a.kind === 'event' && !a.time) ? ' Please choose a time.' : ''}`,
    actions,
  };
}

export function ics(items: Item[]) {
  const stamp = (m: number) => new Date(m).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const esc = (v: string) =>
    v
      .replace(/\\/g, '\\\\')
      .replace(/[\r\n]+/g, '\\n')
      .replace(/[,;]/g, (m) => '\\' + m);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//kalNahi//Calendar//EN',
    ...items
      .filter(scheduled)
      .flatMap((a) => [
        'BEGIN:VEVENT',
        'UID:' + a.id + '@kalnahi.local',
        'DTSTAMP:' + stamp(Date.now()),
        'DTSTART:' + stamp(start(a)),
        'DTEND:' + stamp(end(a)),
        'SUMMARY:' + esc(a.title),
        'END:VEVENT',
      ]),
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
