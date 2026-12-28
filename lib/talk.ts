import { z } from 'zod';
import { emailOk, planSchema, reviewCopy, shifted, start, type Action, type Item } from './core.ts';
import { retimed } from './ring.ts';

// An email worked on during a call. date and time are when the owner wants to be reminded to send it.
export const mailDraft = z
  .object({
    recipient: z.string().max(254),
    title: z.string().max(180),
    details: z.string().max(1600),
    date: z.string().max(10),
    time: z.string().max(5),
  })
  .strict();
export type MailDraft = z.infer<typeof mailDraft>;
// What the AI returns for one turn of a kalNahi call.
const talkAction = planSchema.shape.actions.element.extend({ ring: z.boolean() });
export const talkReply = z
  .object({
    say: z.string().trim().min(1).max(600),
    changes: z
      .array(z.object({ ref: z.string().max(4), op: z.enum(['done', 'move']), date: z.string().max(10), time: z.string().max(5) }).strict())
      .max(10),
    actions: z.array(talkAction).max(6),
    end: z.boolean(),
    // The email to put on the call screen with a button that opens it: an item's ref, "new" for the email
    // saved in this turn, or "" for none.
    open: z.string().max(4).optional(),
    // The email still being written and read back: held by the call screen, saved nowhere.
    pending: mailDraft.optional(),
    // The email the owner confirmed in this turn: the only way a call saves an email.
    made: mailDraft.optional(),
  })
  .strict();
export type TalkReply = z.infer<typeof talkReply>;
export type TalkItem = Pick<Item, 'kind' | 'title' | 'date' | 'time' | 'status'> & { ref: string; mail?: string };

// The owner's items as the model sees them: short refs instead of ids, and no recipients or details.
export function talkSnapshot(items: Item[], aboutId: string) {
  const about = items.find((i) => i.id === aboutId);
  const rest = items
    .filter((i) => i.id !== aboutId && i.status !== 'done')
    .sort((a, b) => ((a.date || '9') + a.time < (b.date || '9') + b.time ? -1 : 1))
    .slice(0, 40);
  const ids: Record<string, string> = {};
  const view = (i: Item, n: number): TalkItem => {
    ids[String(n)] = i.id;
    return { ref: String(n), kind: i.kind, title: i.title, date: i.date, time: i.time, status: i.status };
  };
  const out = { about: about && view(about, 1), others: rest.map((i, n) => view(i, n + 2)), ids };
  // A reminder to send an email names that email, so "open it" in the call means that one.
  const refOf = (id?: string) => Object.keys(ids).find((ref) => ids[ref] === id);
  for (const [seen, i] of [[out.about, about] as const, ...out.others.map((o, n) => [o, rest[n]] as const)]) {
    const ref = i?.mail && refOf(i.mail);
    if (seen && ref) seen.mail = ref;
  }
  return out;
}

// The email a call puts on screen for the owner to open and send themselves. Only a draft is offered: an
// existing one, or the one saved in this turn. Nothing is sent from a call.
export type Mail = { to: string; subject: string; body: string };
export function mailFor(reply: Pick<TalkReply, 'open' | 'made'>, ids: Record<string, string>, items: Item[]): Mail | undefined {
  if (!reply.open) return;
  const from =
    reply.open === 'new' ? reply.made : items.find((i) => i.id === ids[reply.open!] && i.kind === 'email' && i.status === 'draft');
  return from && { to: emailOk(from.recipient) ? from.recipient : '', subject: from.title, body: from.details };
}
export function mailLinks(mail: Mail) {
  const [to, subject, body] = [mail.to, mail.subject, mail.body].map(encodeURIComponent);
  return {
    gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${to}&su=${subject}&body=${body}`,
    mailto: `mailto:${to.replace('%40', '@')}?subject=${subject}&body=${body}`,
  };
}

export const unreachable = 'kalNahi AI is not reachable. Check the microphone permission and your connection.';
// What a call does when a turn fails for the nth time in a row: try once more, or stop and say why. Trying
// again cannot help when the server refused the person, and only its own words say what to do.
export function afterFailure(error: unknown, failures: number): { retry: boolean; message: string } {
  if (error instanceof Error && 'status' in error && [401, 403, 429].includes(Number(error.status)))
    return { retry: false, message: error.message };
  return { retry: failures < 2, message: unreachable };
}

const isDate = (s: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s);
const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
type Draft = { reply: string; actions: Action[]; engine: string };

// Task changes and new tasks apply at once, and so does an email the owner confirmed in the call: it is
// saved as a draft, with a ringing reminder to send it when a time was agreed. Everything else waits in the
// review list for approval.
export function applyTalk<W extends { items: Item[]; chat: { role: 'user' | 'assistant'; text: string }[]; draft?: Draft }>(
  old: W,
  reply: TalkReply,
  ids: Record<string, string>,
  opts: { now: number; language: string; newId: () => string },
): W {
  let items = old.items;
  for (const change of reply.changes) {
    const item = items.find((i) => i.id === ids[change.ref]);
    if (!item || item.kind !== 'task' || (item.status !== 'open' && item.status !== 'done')) continue;
    let patch: Partial<Item>;
    if (change.op === 'done') {
      if (item.status !== 'open') continue;
      patch = { status: 'done', finished: opts.now, due: '' };
    } else if (!isDate(change.date)) continue;
    else
      patch = retimed({
        // Moving a finished task reopens it: a wrong "done" during the call is put right this way.
        ...(item.status === 'done' ? { status: 'open' as const, finished: undefined } : {}),
        date: change.date,
        time: isTime(change.time) ? change.time : '',
        due: change.date,
        ...(change.date > item.date && item.date ? { moved: (item.moved || 0) + 1 } : {}),
      });
    items = items.map((i) => (i === item ? { ...i, ...patch, ...shifted(item, patch, opts.now) } : i));
  }
  const added: Item[] = [];
  const drafts: Action[] = [];
  for (const { ring, ...action } of reply.actions) {
    if (action.kind !== 'task') drafts.push(action);
    else
      added.push({
        ...action,
        id: opts.newId(),
        status: 'open',
        made: opts.now,
        ...(action.date ? { due: action.date } : {}),
        // A time that has already passed would ring the moment the call ends.
        ...(action.date && action.time && start(action) > opts.now ? { ring: true } : {}),
      });
  }
  if (reply.made) {
    const { date, time, ...mail } = reply.made;
    const id = opts.newId();
    const email: Item = { ...mail, kind: 'email', date: '', time: '', minutes: 30, id, status: 'draft', made: opts.now };
    const remind = { date, time, minutes: 30 };
    if (isDate(date) && isTime(time) && start(remind) > opts.now)
      added.unshift({
        kind: 'task',
        title: ('Send email: ' + mail.title).slice(0, 180),
        details: '',
        recipient: '',
        ...remind,
        id: opts.newId(),
        status: 'open',
        made: opts.now,
        due: date,
        ring: true,
        mail: id,
      });
    added.splice(added.findIndex((i) => i.mail === id) + 1, 0, email);
  }
  const before = old.draft?.actions || [];
  const fit = drafts.slice(0, Math.max(0, 6 - before.length));
  const left = drafts.slice(fit.length);
  const actions = [...before, ...fit];
  return {
    ...old,
    items: [...added, ...items],
    draft: fit.length ? { ...old.draft, engine: old.draft?.engine || 'sarvam', actions, reply: reviewCopy(actions, opts.language) } : old.draft,
    chat: left.length
      ? [
          ...old.chat,
          {
            role: 'assistant' as const,
            text:
              left.length +
              (left.length === 1 ? ' draft' : ' drafts') +
              ' from the call did not fit in the review list: ' +
              left.map((a) => a.title).join(', ') +
              '. Ask again after reviewing the current drafts.',
          },
        ]
      : old.chat,
  };
}
