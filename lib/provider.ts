import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { slotIssue, type Offer, type RequestInfo } from './core.ts';
import { DisplayError } from './sarvam.ts';

// Local pilot. Only bearer links scoped to ONE request are issued to a provider.
const root = () => join(process.cwd(), '.kalnahi', 'requests');
type RecordData = { info: RequestInfo; providerKey: string; ownerKey: string };
function write(row: RecordData) {
  mkdirSync(root(), { recursive: true });
  const name = join(root(), row.info.id + '.json');
  writeFileSync(name + '.tmp', JSON.stringify(row), { mode: 0o600 });
  renameSync(name + '.tmp', name);
}
export const offerSchema = z.object({
  date: z.string().max(10),
  time: z.string().max(5),
  minutes: z.number().int().min(1).max(720),
  fee: z.number().int().min(0).max(100000),
  note: z.string().max(400),
});
export const requestSchema = z.object({
  op: z.enum(['create', 'read', 'offer', 'counter', 'accept', 'decline']),
  id: z.uuid().optional(),
  key: z.uuid().optional(),
  version: z.number().int().optional(),
  title: z.string().min(1).max(180).optional(),
  details: z.string().max(1600).optional(),
  response: z.string().max(500).optional(),
  offer: offerSchema.optional(),
});
type RequestData = z.infer<typeof requestSchema>;
type AvailabilityCheck = (offer: Offer) => Promise<void>;
const missing = () => new DisplayError('This request link is invalid or expired.', 404);
const stale = () => new DisplayError('The offer changed. Refresh to review it again.', 409);

function createRecord(data: RequestData): RecordData {
  if (!data.title?.trim()) throw new DisplayError('Enter a service request title.');
  return {
    info: {
      id: randomUUID(),
      title: data.title,
      details: data.details || '',
      phase: 'pending',
      version: 1,
      response: '',
      expires: Date.now() + 48 * 3600000,
    },
    ownerKey: randomUUID(),
    providerKey: randomUUID(),
  };
}

// Check permissions and the exact version before checking a private calendar.
// The submitted offer is only used for provider writes. Owners accept the stored terms.
function review(data: RequestData, current: RequestInfo, owner: boolean): RequestInfo {
  if (data.op === 'read' && owner) return current;
  if (current.expires <= Date.now()) throw missing();
  if (data.op === 'read') return current;
  if (data.version !== current.version || ['declined', 'confirmed'].includes(current.phase)) throw stale();

  const info = { ...current, version: current.version + 1 };
  if (!owner && data.op === 'offer' && data.offer) {
    const err = slotIssue(data.offer);
    if (err) throw new DisplayError(err);
    info.phase = 'offered';
    info.offer = data.offer;
  } else if (owner && data.op === 'counter' && data.response?.trim() && info.phase === 'offered') {
    info.phase = 'countered';
    info.response = data.response;
  } else if (owner && data.op === 'accept' && info.phase === 'offered' && info.offer) {
    if (info.offer.fee !== 0) throw new DisplayError('Only ₹0 visits can be accepted in this pilot.');
    const err = slotIssue(info.offer);
    if (err) throw new DisplayError(err);
    info.phase = 'confirmed';
    info.reference = 'KN-' + info.id.slice(0, 8).toUpperCase();
  } else if (data.op === 'decline') {
    info.phase = 'declined';
  } else throw new DisplayError('This action is unavailable.', 403);
  return info;
}

function inspectLocal(data: RequestData) {
  if (!data.id || !z.uuid().safeParse(data.id).success || !data.key) throw missing();
  const path = join(root(), data.id + '.json');
  if (!existsSync(path)) throw missing();
  const row: RecordData = JSON.parse(readFileSync(path, 'utf8'));
  const owner = data.key === row.ownerKey;
  if (!owner && data.key !== row.providerKey) throw missing();
  return { ...row, info: review(data, row.info, owner) };
}

export function provider(data: RequestData) {
  if (data.op === 'create') {
    const row = createRecord(data);
    write(row);
    return row;
  }
  const row = inspectLocal(data);
  if (data.op !== 'read') write(row);
  return { info: row.info };
}

export async function checkedLocalProvider(data: RequestData, beforeAccept?: AvailabilityCheck) {
  if (data.op === 'accept' && beforeAccept) await beforeAccept(inspectLocal(data).info.offer!);
  // The provider may have replaced the offer while the calendar call was pending.
  return provider(data);
}

type CloudRecord = {
  id: string;
  user_id: string;
  provider_digest: string;
  owner_digest: string;
  info: RequestInfo;
};

const digest = (key: string) => createHash('sha256').update(key).digest('hex');

async function requests(method: 'POST' | 'GET' | 'PATCH', filters: Record<string, string>, body?: object) {
  const origin = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!origin || !key) throw new DisplayError('Cloud service requests are not configured.', 503);
  const url = new URL('/rest/v1/kn_requests', origin);
  url.search = new URLSearchParams(filters).toString();
  const response = await fetch(url, {
    method,
    headers: {
      apikey: key,
      ...(key.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + key }),
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new DisplayError('Could not reach cloud service requests. Refresh and retry.', 502);
  return response.json();
}

// Called only on the server. userId comes from Supabase Auth, never the request body.
// Store only digests in the request table and keep link secrets out of URL filters.
export async function cloudProvider(data: RequestData, userId?: string, beforeAccept?: AvailabilityCheck) {
  if (data.op === 'create') {
    if (!userId) throw new DisplayError('Sign in to request a service.', 401);
    const record = createRecord(data);
    const row: CloudRecord = {
      id: record.info.id,
      user_id: userId,
      provider_digest: digest(record.providerKey),
      owner_digest: digest(record.ownerKey),
      info: record.info,
    };
    const [saved] = await requests('POST', { select: 'id' }, row);
    if (saved?.id !== row.id) throw new DisplayError('Could not verify the service request.', 502);
    return record;
  }

  if (!data.id || !data.key) throw missing();
  const id = 'eq.' + data.id;
  const [row]: CloudRecord[] = await requests('GET', {
    id,
    select: 'id,user_id,provider_digest,owner_digest,info',
  });
  if (!row || row.id !== data.id) throw missing();
  const hash = digest(data.key);
  const owner = !!userId && userId === row.user_id && hash === row.owner_digest;
  if (!owner && hash !== row.provider_digest) throw missing();
  const info = review(data, row.info, owner);
  if (data.op === 'read') return { info };
  if (data.op === 'accept' && beforeAccept) {
    await beforeAccept({ ...info.offer! });
    review(data, row.info, owner);
  }

  // A single conditional UPDATE wins even across simultaneous server instances.
  const [saved] = await requests(
    'PATCH',
    {
      id,
      user_id: 'eq.' + row.user_id,
      version: 'eq.' + row.info.version,
      expires_ms: 'gt.' + Date.now(),
      select: 'id',
    },
    { info },
  );
  if (!saved) throw stale();
  return { info };
}
