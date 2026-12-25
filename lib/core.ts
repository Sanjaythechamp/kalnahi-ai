import { z } from 'zod';

export const kinds = ['task', 'event', 'email', 'whatsapp', 'service'] as const;
export const labels = {
  task: 'Personal task',
  event: 'Calendar block',
  email: 'Email',
  whatsapp: 'WhatsApp message',
  service: 'Service request',
};
export const planSchema = z
  .object({
    reply: z.string().trim().min(1).max(1000),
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
export type Item = Action & {
  id: string;
  status: 'open' | 'draft' | 'waiting' | 'booked' | 'sent' | 'done' | 'uncertain';
  receipt?: string;
  remote?: boolean;
  service?: RequestInfo;
  ownerKey?: string;
  providerKey?: string;
  due?: string;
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
export type Settings = { name: string; language: string; dark: boolean; reminderStyle?: ReminderStyle };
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
  const date = actions.some((a) => a.kind === 'event' && (!a.date || !a.time));
  if (language === 'Hindi') {
    return [
      n + ' प्रस्ताव आपकी मंज़ूरी के लिए हैं। अभी कोई कार्रवाई नहीं हुई है।',
      address && 'ईमेल पता भरें।',
      phone && 'देश के कोड सहित WhatsApp नंबर भरें।',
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
      date && 'Date और time चुनें।',
    ]
      .filter(Boolean)
      .join(' ');
  }
  return [
    n + (n === 1 ? ' action' : ' actions') + ' for review. Nothing has been sent or scheduled.',
    address && 'Enter the email address.',
    phone && 'Enter the WhatsApp number with its country code.',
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
  const parts = requestParts(text);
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
      const who = command.head.match(/^([\p{L}]+)\s+ko\s/iu)?.[1];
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
    } else if (/\b(service|servicing|repair|technician|plumber|amc)\b|सर्विस/i.test(p)) {
      a.kind = 'service';
      a.title = /\bro\b|purifier/i.test(p) ? 'Water purifier service' : p.slice(0, 90);
      a.details = p;
    } else if (/\b(block|schedule|meeting|calendar|focus|book|slot)\b|ब्लॉक|मीटिंग/i.test(p)) {
      a.kind = 'event';
      a.date = dateIn(p, today);
      a.time = timeIn(p);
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
