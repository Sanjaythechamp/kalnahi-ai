import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { collect, report } from '../lib/tally.ts';
import * as meter from '../lib/meter.ts';
import { DisplayError, sarvam } from '../lib/sarvam.ts';
import type { Profile } from '../lib/profile.ts';

const { costPaise, metered, overLimit, spentToday } = meter;
const chat = 'v2/chat/completions';
type Sent = { url: URL; method: string; body: Record<string, unknown> | undefined };
function cloud(t: TestContext, reply: (sent: Sent) => Response = () => Response.json([])) {
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  process.env = { ...original, SUPABASE_URL: 'https://db.example.org', SUPABASE_SERVICE_ROLE_KEY: 'test-only' };
  const calls: Sent[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const sent = { url: new URL(url), method: init.method!, body: init.body ? JSON.parse(String(init.body)) : undefined };
    assert.equal(sent.url.host, 'db.example.org');
    calls.push(sent);
    return reply(sent);
  });
  return calls;
}
const offline = () => {
  throw new TypeError('fetch failed');
};
const user = randomUUID();
const profile = (daily_limit_paise: number) => ({ user_id: user, daily_limit_paise }) as Profile;

test('costPaise adds each call at its rate and rounds up to a whole paisa', () => {
  assert.equal(costPaise([]), 0);
  assert.equal(costPaise([{ path: chat, tokens: 1 }]), 1);
  assert.equal(costPaise([{ path: chat, tokens: 4000 }]), 10);
  assert.equal(costPaise([{ path: 'text-to-speech', chars: 500 }]), 100);
  assert.equal(costPaise([{ path: 'speech-to-text', bytes: 40000 }]), 9);
  // Sarvam takes at most 30 seconds here, however large the file is.
  assert.equal(costPaise([{ path: 'speech-to-text', bytes: 5000000 }]), 25);
  assert.equal(costPaise([{ path: 'doc-ai/v1/job/extract' }]), 100);
  // 2.5 + 0.2 is rounded once, not per call.
  assert.equal(costPaise([{ path: chat, tokens: 1000 }, { path: 'text-to-speech', chars: 1 }]), 3);
});

test('chat charges input and output at their own prices when both counts are known', () => {
  assert.equal(costPaise([{ path: chat, tokens: 5000, input: 4000, output: 1000 }]), 7);
  assert.equal(costPaise([{ path: chat, input: 4000, output: 1000 }]), 7);
  // Tokens in the total that neither count explains are charged as output.
  assert.equal(costPaise([{ path: chat, tokens: 6000, input: 4000, output: 1000 }]), 9);
  // A total below its own parts is never cheaper than the parts.
  assert.equal(costPaise([{ path: chat, tokens: 1000, input: 4000, output: 1000 }]), 7);
  assert.equal(costPaise([{ path: chat, tokens: 0, input: 4000, output: 1000 }]), 7);
  // One count without the other says too little, so the total is charged as before.
  assert.equal(costPaise([{ path: chat, tokens: 4000, input: 3000 }]), 10);
  assert.equal(costPaise([{ path: chat, tokens: 4000, output: 1000 }]), 10);
});

test('sarvam reports the input and output tokens of a chat reply', async (t) => {
  let usage: object = { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ usage }));
  const ask = async () => (await collect(() => sarvam('k', chat, { messages: [] }))).calls[0];
  let call = await ask();
  assert.deepEqual([call.input, call.output, call.tokens], [30, 12, 42]);
  usage = { total_tokens: 42 };
  call = await ask();
  assert.deepEqual([call.input, call.output, call.tokens], [undefined, undefined, 42]);
  usage = { prompt_tokens: '30', completion_tokens: null, total_tokens: 42 };
  call = await ask();
  assert.equal(costPaise([call]), 1);
});

test('usage units count input and output tokens once', async (t) => {
  const calls = cloud(t);
  await metered(user, 'plan', async () => report({ path: chat, input: 4000, output: 1000 }));
  assert.equal(calls[0].body?.units, 5000);
  assert.equal(calls[0].body?.cost_paise, 7);
});

test('a chat reply without a token count is still charged', () => {
  assert.ok(costPaise([{ path: chat }]) > 0);
});

test('costPaise charges nothing for polling paths', () => {
  assert.equal(costPaise([{ path: 'doc-ai/v1/job/abc/status' }, { path: 'doc-ai/v1/job/abc/results' }]), 0);
});

test('collect keeps simultaneous requests apart and report does nothing outside it', async () => {
  report({ path: chat, tokens: 1 });
  const run = (tokens: number) =>
    collect(async () => {
      await new Promise((r) => setTimeout(r, 5 - tokens));
      report({ path: chat, tokens });
      return tokens;
    });
  const [a, b] = await Promise.all([run(1), run(2)]);
  assert.deepEqual(a, { result: 1, calls: [{ path: chat, tokens: 1 }] });
  assert.deepEqual(b, { result: 2, calls: [{ path: chat, tokens: 2 }] });
});

test('sarvam reports sizes only, and only for a successful call', async (t) => {
  let status = 200;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ usage: { total_tokens: 42 } }, { status }));
  const form = new FormData();
  form.append('file', new File(['12345'], 'secret.webm'));
  const { calls } = await collect(async () => {
    await sarvam('k', chat, { messages: ['secret'] });
    await sarvam('k', 'text-to-speech', { text: 'secret' });
    await sarvam('k', 'speech-to-text', form);
    status = 402;
    await sarvam('k', chat, { messages: [] });
  });
  assert.equal(calls.length, 3);
  assert.equal(calls[0].tokens, 42);
  assert.equal(calls[1].chars, 6);
  assert.equal(calls[2].bytes, 5);
  assert.doesNotMatch(JSON.stringify(calls), /secret/);
});

test('metered writes one row with the summed cost and no content', async (t) => {
  const calls = cloud(t);
  const result = await metered(user, 'talk', async () => {
    report({ path: chat, tokens: 4000 });
    report({ path: 'text-to-speech', chars: 100 });
    return 'private reply';
  });
  assert.equal(result, 'private reply');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url.pathname, '/rest/v1/kn_usage');
  assert.deepEqual(calls[0].body, { user_id: user, op: 'talk', ok: true, status: null, units: 4100, cost_paise: 30 });
});

test('metered writes a failed row with the cost of the completed calls and rethrows', async (t) => {
  const calls = cloud(t);
  const failure = new DisplayError('private detail', 502);
  failure.upstream = 402;
  await assert.rejects(
    metered(user, 'plan', async () => {
      report({ path: chat, tokens: 4000 });
      throw failure;
    }),
    (e) => e === failure,
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, { user_id: user, op: 'plan', ok: false, status: 402, units: 4000, cost_paise: 10 });
});

test('metered records a Sarvam timeout without a status', async (t) => {
  const calls = cloud(t);
  await assert.rejects(metered(user, 'plan', async () => offline()), TypeError);
  assert.equal(calls[0].body?.ok, false);
  assert.equal(calls[0].body?.status, null);
});

test('metered writes nothing when no Sarvam call was made', async (t) => {
  const calls = cloud(t);
  assert.equal(await metered(user, 'plan', async () => 1), 1);
  await assert.rejects(
    metered(user, 'transcribe', async () => {
      throw new DisplayError('Choose a WebM clip.');
    }),
    DisplayError,
  );
  assert.equal(calls.length, 0);
});

test('metered without a user just runs', async (t) => {
  const calls = cloud(t);
  const run = async () => {
    report({ path: chat, tokens: 10 });
    return 1;
  };
  assert.equal(await metered(undefined, 'plan', run), 1);
  assert.equal(calls.length, 0);
});

test('a failed usage write does not fail the request', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const calls = cloud(t, offline);
  const run = async () => {
    report({ path: chat, tokens: 10 });
    return 'private reply';
  };
  assert.equal(await metered(randomUUID(), 'plan', run), 'private reply');
  assert.equal(calls.length, 1);
  assert.equal(errors.mock.callCount(), 1);
});

test('spend that could not be written still counts, for that user and that day', async (t) => {
  let now = Date.parse('2027-01-05T06:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const errors = t.mock.method(console, 'error', () => {});
  cloud(t, ({ method }) => (method === 'POST' ? Response.json({}, { status: 500 }) : Response.json([{ cost_paise: 5 }])));
  const id = randomUUID();
  const run = async () => {
    report({ path: chat, tokens: 4000 });
    return 1;
  };
  assert.equal(await metered(id, 'plan', run), 1);
  assert.equal(await spentToday(id), 15);
  assert.equal(await metered(id, 'talk', run), 1);
  assert.equal(await spentToday(id), 25);
  assert.equal(await overLimit({ user_id: id, daily_limit_paise: 25 } as Profile), true);
  assert.equal(await spentToday(randomUUID()), 5);
  assert.deepEqual(errors.mock.calls.map((c) => c.arguments), [
    ['Usage write failed: plan 503'],
    ['Usage write failed: talk 503'],
  ]);
  now += 86400000;
  assert.equal(await spentToday(id), 5);
  // It stays dropped, it is not only hidden while the day differs.
  now -= 86400000;
  assert.equal(await spentToday(id), 5);
});

test('pagesOf goes by the bytes when a PDF is declared as an image', () => {
  const pdf = new TextEncoder().encode('junk %PDF-1.4 <</Type /Pages>> <</Type /Page>> <</Type /Page>> <</Type /Page>>');
  assert.equal(meter.pagesOf(pdf, 'image/png'), 3);
  const compressed = new Uint8Array(250000);
  compressed.set(new TextEncoder().encode('%PDF-1.7'));
  assert.equal(meter.pagesOf(compressed, 'image/jpeg'), 3);
  const image = new Uint8Array(250000);
  image.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(meter.pagesOf(image, 'image/png'), 1);
});

test('pagesOf counts the page objects of a PDF', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  const pdf = '%PDF-1.4 <</Type /Pages /Count 3>> <</Type /Page>> <</Type/Page/Parent 1 0 R>> <</Type\n/Page >>';
  assert.equal(meter.pagesOf(bytes(pdf), 'application/pdf'), 3);
  assert.equal(meter.pagesOf(new Uint8Array(250000), 'application/pdf'), 3);
  assert.equal(meter.pagesOf(new Uint8Array(0), 'application/pdf'), 1);
  assert.equal(meter.pagesOf(new Uint8Array(250000), 'image/png'), 1);
});

test('spentToday sums every row since IST midnight, failed ones too', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-26T19:00:00Z'));
  const calls = cloud(t, () => Response.json([{ cost_paise: 5 }, { cost_paise: 7 }]));
  assert.equal(await spentToday(user), 12);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].url.pathname, '/rest/v1/kn_usage');
  const query = calls[0].url.searchParams;
  assert.equal(query.get('at'), 'gte.2026-12-27T00:00:00+05:30');
  assert.equal(query.get('ok'), null);
  assert.equal(query.get('user_id'), 'eq.' + user);
});

test('spentToday reads past the 1000 rows Supabase returns at a time', async (t) => {
  cloud(t, ({ url }) =>
    Response.json(Array(url.searchParams.get('offset') === '0' ? 1000 : 1).fill({ cost_paise: 1 })),
  );
  assert.equal(await spentToday(user), 1001);
});

test('overLimit is true at or above the limit', async (t) => {
  cloud(t, () => Response.json([{ cost_paise: 100 }]));
  assert.equal(await overLimit(profile(101)), false);
  assert.equal(await overLimit(profile(100)), true);
  assert.equal(await overLimit(profile(99)), true);
});

test('a limit of zero allows nothing', async (t) => {
  cloud(t);
  assert.equal(await overLimit(profile(0)), true);
});

test('a failed spend lookup refuses the call', async (t) => {
  let reply: () => Response = offline;
  cloud(t, () => reply());
  const refused = { status: 503, message: 'Usage could not be checked. Try again shortly.' };
  await assert.rejects(overLimit(profile(2500)), refused);
  reply = () => Response.json({}, { status: 500 });
  await assert.rejects(overLimit(profile(2500)), refused);
});
