import { createHash } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { type Action, emailOk, slotIssue } from './core.ts';
import { DisplayError } from './sarvam.ts';
import { database } from './cloud.ts';

type RecordRow = { fingerprint: string; receipt: string | null };
function known(row: RecordRow | undefined, fingerprint: string) {
  if (!row || row.fingerprint !== fingerprint)
    throw new DisplayError('The saved action or account has changed. Review it again.', 409);
  if (!row.receipt)
    throw new DisplayError('Already attempted. Check your Google account before retrying.', 502);
  return { receipt: row.receipt };
}
// The Gmail message ID recorded when this approved action was sent. Reply lookups start here,
// so a browser can only ask about messages this app sent.
export async function sentReceipt(
  user: string | undefined,
  id: string,
  root = join(process.cwd(), '.kalnahi', 'writes'),
) {
  z.uuid().parse(id);
  let row: RecordRow | undefined;
  if (user)
    [row] = await database<RecordRow>('kn_actions', 'GET', {
      user_id: 'eq.' + user,
      action_id: 'eq.' + id,
      select: 'fingerprint,receipt',
    });
  else
    row = await readFile(join(root, id + '.json'), 'utf8').then(
      (text) => JSON.parse(text) as RecordRow,
      () => undefined,
    );
  if (!row?.receipt) throw new DisplayError('No sent email was found for this task.', 404);
  return row.receipt;
}
export async function approvedWrite(
  user: string | undefined,
  account: string,
  id: string,
  action: Action,
  send: () => Promise<{ id?: string }>,
  root = join(process.cwd(), '.kalnahi', 'writes'),
) {
  z.uuid().parse(id);
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([account, action]))
    .digest('hex');
  const record = { fingerprint, receipt: null };
  const filter = { user_id: 'eq.' + user, action_id: 'eq.' + id };
  const file = join(root, id + '.json');
  if (user) {
    try {
      await database(
        'kn_actions',
        'POST',
        { select: 'action_id' },
        { user_id: user, action_id: id, ...record },
      );
    } catch (e) {
      if (!(e instanceof DisplayError && e.status === 409)) throw e;
      const [saved] = await database<RecordRow>('kn_actions', 'GET', {
        ...filter,
        select: 'fingerprint,receipt',
      });
      return known(saved, fingerprint);
    }
  } else {
    await mkdir(root, { recursive: true });
    try {
      await writeFile(file, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      return known(JSON.parse(await readFile(file, 'utf8')), fingerprint);
    }
  }
  let confirmed = false;
  try {
    if (action.kind === 'email' && (!emailOk(action.recipient) || !action.details.trim()))
      throw new DisplayError('Review the email fields.', 400);
    if (action.kind === 'event' && slotIssue(action)) throw new DisplayError(slotIssue(action), 400);
    const result = await send();
    if (!result.id) throw Error('Unverified result');
    confirmed = true;
    const receipt = result.id;
    if (user) {
      const [saved] = await database(
        'kn_actions',
        'PATCH',
        { ...filter, receipt: 'is.null', select: 'action_id' },
        { receipt },
      );
      if (!saved) throw Error('Receipt write failed');
    } else {
      await writeFile(file + '.tmp', JSON.stringify({ fingerprint, receipt }), { flag: 'wx', mode: 0o600 });
      await rename(file + '.tmp', file);
    }
    return { receipt };
  } catch (e) {
    // Only release the reservation after an explicit local validation or availability rejection.
    if (!confirmed && e instanceof DisplayError && e.status < 500) {
      if (user)
        await database('kn_actions', 'DELETE', { ...filter, receipt: 'is.null', select: 'action_id' });
      else await unlink(file);
      throw e;
    }
    throw new DisplayError('Result unverified. Check your Google account before retrying.', 502);
  }
}
