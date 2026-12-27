import { z } from 'zod';
import { planSchema, reviewCopy, start, type Action, type Item } from './core.ts';
import { retimed } from './ring.ts';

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
  })
  .strict();
export type TalkReply = z.infer<typeof talkReply>;
export type TalkItem = Pick<Item, 'kind' | 'title' | 'date' | 'time' | 'status'> & { ref: string };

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
  return { about: about && view(about, 1), others: rest.map((i, n) => view(i, n + 2)), ids };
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

// Task changes and new tasks apply at once. Everything else waits in the review list for approval.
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
    items = items.map((i) => (i === item ? { ...i, ...patch } : i));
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
        ...(ring && action.date && action.time && start(action) > opts.now ? { ring: true } : {}),
      });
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
