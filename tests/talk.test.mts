import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, type Item } from '../lib/core.ts';
import { talkTurn } from '../lib/talkAgent.ts';
import { afterFailure, applyTalk, talkSnapshot, talkReply, type TalkReply } from '../lib/talk.ts';

const item = (id: string, patch: Partial<Item> = {}): Item => ({
  ...empty('task'), id, title: 'Task ' + id, date: '2027-01-04', time: '08:00', status: 'open', due: '2027-01-04', ...patch,
});
const reply = (patch: Partial<TalkReply> = {}): TalkReply => ({ say: 'Okay.', changes: [], actions: [], end: false, ...patch });
const action = (kind: Item['kind'], patch = {}) => ({ ...empty(kind), title: kind + ' x', ring: false, ...patch });
let n = 0;
const opts = { now: 1800000000000, language: 'English', newId: () => 'new' + ++n };
type Space = Parameters<typeof applyTalk>[0];
const base = (): Space => ({
  items: [item('a', { ring: true, ringAck: 5, ringFrom: 6 }), item('b', { kind: 'event', status: 'booked' }), item('c', { status: 'done' })],
  chat: [],
});

test('the snapshot gives short refs, puts the call task first and leaves private fields out', () => {
  const items = [item('z', { recipient: '+911234567890', details: 'secret', date: '' }), item('a'), item('d', { status: 'done' }), item('e', { date: '2027-01-03' })];
  const snap = talkSnapshot(items, 'a');
  assert.deepEqual(snap.about, { ref: '1', kind: 'task', title: 'Task a', date: '2027-01-04', time: '08:00', status: 'open' });
  assert.deepEqual(snap.others.map((o) => o.title), ['Task e', 'Task z']);
  assert.deepEqual(snap.ids, { '1': 'a', '2': 'e', '3': 'z' });
  assert.equal(JSON.stringify(snap).includes('secret'), false);
  assert.equal(talkSnapshot(Array.from({ length: 60 }, (_, k) => item('i' + k)), 'i0').others.length, 40);
});

test('done and move apply to open tasks and reset the ring', () => {
  const ids = { '1': 'a', '2': 'b', '3': 'c' };
  const done = applyTalk(base(), reply({ changes: [{ ref: '1', op: 'done', date: '', time: '' }] }), ids, opts);
  assert.equal(done.items[0].status, 'done');
  assert.equal(done.items[0].finished, opts.now);
  const moved = applyTalk(base(), reply({ changes: [{ ref: '1', op: 'move', date: '2027-01-05', time: '08:35' }] }), ids, opts);
  assert.deepEqual(
    [moved.items[0].date, moved.items[0].time, moved.items[0].due, moved.items[0].moved, moved.items[0].ringAck, moved.items[0].ringFrom],
    ['2027-01-05', '08:35', '2027-01-05', 1, undefined, undefined],
  );
});

test('changes the AI may not make are ignored and the rest still applies', () => {
  const ids = { '1': 'a', '2': 'b', '3': 'c' };
  const out = applyTalk(base(), reply({
    changes: [
      { ref: '9', op: 'done', date: '', time: '' },
      { ref: '2', op: 'move', date: '2027-01-06', time: '10:00' },
      { ref: '1', op: 'move', date: 'tomorrow', time: '10:00' },
      { ref: '1', op: 'move', date: '2027-01-04', time: '25:99' },
    ],
    actions: [action('task', { title: 'Buy milk' })],
  }), ids, opts);
  assert.equal(out.items.find((i) => i.id === 'b')!.date, '2027-01-04');
  assert.equal(out.items.find((i) => i.id === 'c')!.status, 'done');
  assert.deepEqual([out.items.find((i) => i.id === 'a')!.date, out.items.find((i) => i.id === 'a')!.time], ['2027-01-04', '']);
  assert.equal(out.items[0].title, 'Buy milk');
});

test('new tasks are added at once; ring only with a date and a time', () => {
  const out = applyTalk(base(), reply({
    actions: [
      action('task', { title: 'Gym', date: '2027-02-05', time: '18:00', ring: true }),
      action('task', { title: 'Bill', date: '2027-02-05', ring: true }),
      action('task', { title: 'Yesterday', date: '2027-01-05', time: '18:00', ring: true }),
    ],
  }), {}, opts);
  const [gym, bill, past] = out.items;
  assert.deepEqual([gym.status, gym.ring, gym.due, gym.made], ['open', true, '2027-02-05', opts.now]);
  assert.equal(past.ring, undefined, 'a task whose time has already passed must not ring at once');
  assert.equal(bill.ring, undefined);
  assert.equal('ring' in bill && bill.ring !== undefined, false);
});

test('messages and bookings from a call become drafts, never items', () => {
  const out = applyTalk(base(), reply({ actions: [action('whatsapp', { ring: true }), action('event')] }), {}, opts);
  assert.equal(out.items.length, 3);
  assert.equal(out.draft!.actions.length, 2);
  assert.equal(out.draft!.engine, 'sarvam');
  assert.equal(out.draft!.actions.some((a) => 'ring' in a), false);
});

test('drafts that do not fit the review list are reported in chat', () => {
  const start = { ...base(), draft: { reply: 'r', engine: 'sarvam', actions: Array.from({ length: 5 }, () => empty('email')) } };
  const out = applyTalk(start, reply({ actions: [action('email', { title: 'One' }), action('email', { title: 'Two' }), action('whatsapp', { title: 'Three' })] }), {}, opts);
  assert.equal(out.draft!.actions.length, 6);
  assert.equal(out.chat.length, 1);
  assert.match(out.chat[0].text, /^2 drafts from the call did not fit in the review list: Two, Three\./);
});

test('the reply schema rejects extra keys and oversized speech', () => {
  assert.equal(talkReply.safeParse(reply()).success, true);
  assert.equal(talkReply.safeParse({ ...reply(), sent: true }).success, false);
  assert.equal(talkReply.safeParse(reply({ say: 'x'.repeat(601) })).success, false);
});

const input = {
  about: { ref: '1', kind: 'task' as const, title: 'Call the plumber', date: '2027-01-04', time: '08:00', status: 'open' as const },
  others: [], turns: [], name: 'Sam', language: 'English' as const, speech: true,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const chat = (content: unknown) => json({ choices: [{ message: { content: JSON.stringify(content) } }] });

test('opening turn: no clip, the model opens, the task list goes out without private fields, speech comes back', async (t) => {
  const seen: { url: string; body: string }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    seen.push({ url, body: String(options.body) });
    return url.endsWith('text-to-speech') ? json({ audios: ['UklGRg=='] }) : chat(reply({ say: 'Good morning Sam.' }));
  });
  const out = await talkTurn('k', input);
  assert.deepEqual([out.heard, out.silent, out.say, out.audio], ['', false, 'Good morning Sam.', 'UklGRg==']);
  assert.deepEqual(seen.map((s) => s.url.split('/').pop()), ['completions', 'text-to-speech']);
  assert.match(seen[0].body, /Call the plumber/);
  assert.equal(seen[0].body.includes('"model":"sarvam-105b"'), true);
});

test('nothing intelligible: the turn is silent and the model is not called', async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url);
    return json({ transcript: '  ' });
  });
  const clip = new File([new Uint8Array(8)], 'a.webm', { type: 'audio/webm' });
  const out = await talkTurn('k', input, clip);
  assert.deepEqual([out.silent, out.say, out.changes.length], [true, '', 0]);
  assert.equal(urls.length, 1);
});

test('a spoken turn: heard text is returned, invented recipients are removed, a speech failure does not fail the turn', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('speech-to-text')) return json({ transcript: 'WhatsApp Priya that I am late', language_code: 'en-IN' });
    if (url.endsWith('text-to-speech')) return json({}, 500);
    return chat(reply({ say: 'Draft ready.', actions: [action('whatsapp', { recipient: '+919999999999', details: 'I am late' })] }));
  });
  const out = await talkTurn('k', input, new File([new Uint8Array(8)], 'a.webm', { type: 'audio/webm' }));
  assert.equal(out.heard, 'WhatsApp Priya that I am late');
  assert.equal(out.actions[0].recipient, '');
  assert.equal(out.audio, undefined);
});

test('a malformed model reply is retried once, then reported', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => (++calls, chat({ say: '' })));
  await assert.rejects(talkTurn('k', { ...input, speech: false }), /could not answer/);
  assert.equal(calls, 2);
});

test('a change the AI may not make is refused: it is asked again once and the change is removed either way', async (t) => {
  const bodies: string[] = [];
  const others = [
    { ref: '2', kind: 'event' as const, title: 'Team sync', date: '2099-01-05', time: '11:00', status: 'booked' as const },
    { ref: '3', kind: 'task' as const, title: 'Gym', date: '2099-01-05', time: '18:00', status: 'open' as const },
  ];
  const bad = [
    { ref: '2', op: 'move' as const, date: '2099-01-06', time: '11:00' },
    { ref: '3', op: 'move' as const, date: '2020-12-28', time: '11:00' },
    { ref: '7', op: 'done' as const, date: '', time: '' },
  ];
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    bodies.push(String(options.body));
    return chat(reply({ say: 'Moved it.', changes: bodies.length === 1 ? bad : [bad[0], { ref: '3', op: 'done', date: '', time: '' }] }));
  });
  const out = await talkTurn('k', { ...input, others, turns: [{ role: 'user', text: 'move my sync' }], speech: false });
  assert.equal(bodies.length, 2);
  assert.match(bodies[1], /refused/);
  assert.deepEqual(out.changes, [{ ref: '3', op: 'done', date: '', time: '' }]);
});

test('a new task that repeats an existing one is refused, so a moved task is not duplicated', async (t) => {
  const bodies: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    bodies.push(String(options.body));
    return chat(reply({
      say: 'Moved.',
      changes: [{ ref: '1', op: 'move', date: '2099-01-04', time: '09:00' }],
      actions: [action('task', { title: ' call the Plumber ', date: '2099-01-04', time: '08:30', ring: true }), action('task', { title: 'Buy milk' })],
    }));
  });
  const out = await talkTurn('k', { ...input, turns: [{ role: 'user', text: 'later' }], speech: false });
  assert.equal(bodies.length, 2);
  assert.deepEqual(out.actions.map((a) => a.title), ['Buy milk']);
  assert.equal(out.changes.length, 1);
  const sent = JSON.parse(JSON.parse(bodies[0]).messages[1].content);
  assert.match(sent.soon['30 minutes from now'], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
});

test('a move to a time that has already passed is refused, like a move to a past day', async (t) => {
  const { dayIST } = await import('../lib/core.ts');
  const gym = { ref: '3', kind: 'task' as const, title: 'Gym', date: '2099-01-05', time: '18:00', status: 'open' as const };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => (++calls, chat(reply({
    say: 'Moved.',
    changes: [
      { ref: '3', op: 'move', date: dayIST(), time: '00:00' },
      { ref: '1', op: 'move', date: '2099-01-06', time: '9pm' },
    ],
  }))));
  const out = await talkTurn('k', { ...input, others: [gym], turns: [{ role: 'user', text: 'later' }], speech: false });
  assert.equal(calls, 2);
  assert.deepEqual(out.changes, []);
});

test('harmless overruns are trimmed instead of discarding the whole reply', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => (++calls, chat({
    say: 'x'.repeat(700),
    changes: [
      { ref: '1', op: 'move', date: '2099-01-06', time: '21:30:00' },
      { ref: '1', op: 'move', date: '2099-01-07', time: '' },
    ],
    actions: Array.from({ length: 7 }, (_, k) => action('task', { title: 'New ' + k })),
    end: false,
  })));
  const out = await talkTurn('k', { ...input, turns: [{ role: 'user', text: 'later' }], speech: false });
  assert.equal(calls, 1);
  assert.equal(out.say.length, 600);
  assert.deepEqual(out.changes.map((c) => c.date + ' ' + c.time), ['2099-01-06 21:30', '2099-01-07 ']);
  assert.equal(out.actions.length, 6);
});

test('a clip Sarvam cannot read, or words in a script the owner does not use, count as silence', async (t) => {
  const clip = () => new File([new Uint8Array(8)], 'a.webm', { type: 'audio/webm' });
  let urls: string[] = [];
  let stt: () => Response = () => json({ error: 'bad audio' }, 400);
  t.mock.method(globalThis, 'fetch', async (url: string) => (urls.push(url), stt()));
  assert.equal((await talkTurn('k', input, clip())).silent, true);
  stt = () => json({ transcript: 'ஆமாம்.', language_code: 'ta-IN' });
  assert.equal((await talkTurn('k', input, clip())).silent, true);
  assert.equal(urls.every((u) => u.endsWith('speech-to-text')), true);
  stt = () => json({}, 500);
  await assert.rejects(talkTurn('k', input, clip()));
});

test('a task finished in a call stops being due', () => {
  const out = applyTalk(base(), reply({ changes: [{ ref: '1', op: 'done', date: '', time: '' }] }), { '1': 'a' }, opts);
  assert.equal(out.items[0].due, '');
});

test('a reply that trails off after the spoken line is still used, with no changes', async (t) => {
  let calls = 0;
  const cut = '{"note":"They asked about the tap.", "say":"Turn off the valve under the sink."\n  \n  \n  ';
  t.mock.method(globalThis, 'fetch', async () => (++calls, json({ choices: [{ message: { content: cut } }] })));
  const out = await talkTurn('k', { ...input, turns: [{ role: 'user', text: 'tap?' }], speech: false });
  assert.deepEqual([calls, out.say, out.changes.length, out.actions.length, out.end], [1, 'Turn off the valve under the sink.', 0, 0, false]);
});

test('the call keeps one gender: the words and the voice agree with the chosen style', async (t) => {
  for (const [style, system, speaker] of [
    [undefined, /You are a woman\./, 'simran_enhi_customer'],
    ['Mom', /You are a woman\./, 'simran_enhi_customer'],
    ['Father', /You are a man\./, 'sunny_enhi_customer'],
  ] as const) {
    const seen: { url: string; body: string }[] = [];
    const mock = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      seen.push({ url, body: String(options.body) });
      return url.endsWith('text-to-speech') ? json({ audios: ['UklGRg=='] }) : chat(reply({ say: 'नमस्ते।' }));
    });
    await talkTurn('k', { ...input, language: 'Hinglish', style });
    mock.mock.restore();
    assert.match(JSON.parse(seen[0].body).messages[0].content, system);
    const speech = JSON.parse(seen[1].body);
    assert.deepEqual([speech.speaker, speech.enable_preprocessing, speech.model], [speaker, true, 'bulbul:v4-flash']);
  }
});

const refused = (status: number, message = 'Server words.') => Object.assign(new Error(message), { status });
const unreachable = 'kalNahi AI is not reachable. Check the microphone permission and your connection.';
test('a refused call stops at once with the reason the server gave', () => {
  for (const status of [401, 403, 429]) assert.deepEqual(afterFailure(refused(status), 1), { retry: false, message: 'Server words.' });
});

test('any other call failure is tried once more, then shows the connection advice', () => {
  for (const e of [refused(500), refused(502), refused(503), refused(400), new TypeError('Failed to fetch'), 'odd', undefined]) {
    assert.deepEqual(afterFailure(e, 1), { retry: true, message: unreachable });
    assert.deepEqual(afterFailure(e, 2), { retry: false, message: unreachable });
  }
});

test('a voice name Sarvam no longer offers falls back to its default voice', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const speakers: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (!url.endsWith('text-to-speech')) return chat(reply({ say: 'Good morning Sam.' }));
    const body = JSON.parse(String(options.body));
    speakers.push(body.speaker);
    return body.speaker ? json({ error: 'unknown speaker' }, 400) : json({ audios: ['UklGRg=='] });
  });
  const out = await talkTurn('k', input);
  assert.equal(out.audio, 'UklGRg==');
  assert.deepEqual(speakers, ['aparna_en_companion', undefined]);
  // Said once per voice, with the voice's name and nothing that was spoken.
  await talkTurn('k', input);
  assert.deepEqual(logged.mock.calls.map((c) => c.arguments), [['Sarvam refused the voice: aparna_en_companion']]);
  await talkTurn('k', { ...input, style: 'Father' });
  assert.deepEqual(logged.mock.calls[1].arguments, ['Sarvam refused the voice: sunny_en_social']);
  assert.equal(logged.mock.callCount(), 2);
});

test('moving a finished task reopens it, and a finished task cannot be marked done again', () => {
  const ids = { '1': 'a', '2': 'b', '3': 'c' };
  const moved = applyTalk(base(), reply({ changes: [{ ref: '3', op: 'move', date: '2027-01-05', time: '03:00' }] }), ids, opts);
  const c = moved.items.find((i) => i.id === 'c')!;
  assert.deepEqual([c.status, c.date, c.time, c.finished], ['open', '2027-01-05', '03:00', undefined]);
  const again = applyTalk(base(), reply({ changes: [{ ref: '3', op: 'done', date: '', time: '' }] }), ids, opts);
  assert.equal(again.items.find((i) => i.id === 'c')!.finished, undefined);
});

test('the server lets a call move a task it marked done, and still refuses done on it', async (t) => {
  const finished = { ...input, speech: false, about: { ...input.about, status: 'done' as const } };
  t.mock.method(globalThis, 'fetch', async () =>
    chat(reply({ say: 'Moved to 3.', changes: [{ ref: '1', op: 'move', date: '2999-01-05', time: '03:00' }] })),
  );
  assert.deepEqual((await talkTurn('k', finished)).changes, [{ ref: '1', op: 'move', date: '2999-01-05', time: '03:00' }]);
});

test('markup and doubled full stops never reach the spoken line', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    chat(reply({ say: 'क्या ये हो गया?</arg_value>\n</say> याद दिला दूँगी।। ठीक… है..' })),
  );
  assert.equal((await talkTurn('k', { ...input, speech: false })).say, 'क्या ये हो गया? याद दिला दूँगी। ठीक. है.');
});
