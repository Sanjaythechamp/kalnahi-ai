import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, type Item } from '../lib/core.ts';
import { claimsOpen, talkTurn, wantsMail } from '../lib/talkAgent.ts';
import { afterFailure, applyTalk, mailFor, mailLinks, talkSnapshot, talkReply, type TalkReply } from '../lib/talk.ts';

const item = (id: string, patch: Partial<Item> = {}): Item => ({
  ...empty('task'), id, title: 'Task ' + id, date: '2027-01-04', time: '08:00', status: 'open', due: '2027-01-04', ...patch,
});
type Said = TalkReply & { email?: NonNullable<TalkReply['made']>; confirm?: boolean; drop?: boolean };
const reply = (patch: Partial<Said> = {}): Said => ({ say: 'Okay.', changes: [], actions: [], end: false, ...patch });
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
  const finished = { ...input, speech: false, turns: [{ role: 'user' as const, text: 'not done, 3 am' }], about: { ...input.about, status: 'done' as const } };
  t.mock.method(globalThis, 'fetch', async () =>
    chat(reply({ say: 'Moved to 3.', changes: [{ ref: '1', op: 'move', date: '2999-01-05', time: '03:00' }] })),
  );
  assert.deepEqual((await talkTurn('k', finished)).changes, [{ ref: '1', op: 'move', date: '2999-01-05', time: '03:00' }]);
});

test('markup and doubled full stops never reach the spoken line', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    chat(reply({ say: 'क्या ये हो गया?</arg_value>\n</say> याद दिला दूँगी।। ठीक… है..' })),
  );
  assert.equal((await talkTurn('k', { ...input, language: 'Hindi', speech: false })).say, 'क्या ये हो गया? याद दिला दूँगी। ठीक. है.');
});

// ---- Emails in a call: written, improved, read back, and saved only after the owner confirms.
const mail = (patch = {}) => ({ recipient: 'priya@example.org', title: 'Invoice', details: 'The invoice is ready.', date: '', time: '', ...patch });
const clip = () => new File([new Uint8Array(8)], 'a.webm', { type: 'audio/webm' });
const hearing = (t: { mock: { method: Function } }, heard: string, answers: unknown[]) => {
  const bodies: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('speech-to-text')) return json({ transcript: heard, language_code: 'en-IN' });
    bodies.push(String(options.body));
    return chat(answers[Math.min(bodies.length, answers.length) - 1]);
  });
  return bodies;
};

test('the email a call offers to open is an existing draft or the one saved in this turn, never anything else', () => {
  const items = [
    item('a'),
    item('m', { kind: 'email', status: 'draft', title: 'Invoice', details: 'Please find it attached.', recipient: 'priya@example.org' }),
    item('s', { kind: 'email', status: 'sent', title: 'Old', details: 'x', recipient: 'priya@example.org' }),
    item('n', { kind: 'email', status: 'draft', title: 'No address', details: 'Hello', recipient: 'Priya' }),
  ];
  const ids = { '1': 'a', '2': 'm', '3': 's', '4': 'n' };
  assert.deepEqual(mailFor(reply({ open: '2' }), ids, items), { to: 'priya@example.org', subject: 'Invoice', body: 'Please find it attached.' });
  // A name is not an address: the email app opens with the recipient left for the owner to fill in.
  assert.deepEqual(mailFor(reply({ open: '4' }), ids, items), { to: '', subject: 'No address', body: 'Hello' });
  assert.deepEqual(mailFor(reply({ open: 'new', made: mail({ title: 'Hi', details: 'Body' }) }), ids, items), { to: 'priya@example.org', subject: 'Hi', body: 'Body' });
  for (const open of ['', '1', '3', '9', 'new']) assert.equal(mailFor(reply({ open }), ids, items), undefined);
  assert.equal(mailFor(reply(), ids, items), undefined);
});

test('the links open a filled-in email in Gmail or in the email app', () => {
  const links = mailLinks({ to: 'priya@example.org', subject: 'Invoice & dates', body: 'Line one\nLine two' });
  assert.equal(links.gmail, 'https://mail.google.com/mail/?view=cm&fs=1&to=priya%40example.org&su=Invoice%20%26%20dates&body=Line%20one%0ALine%20two');
  assert.equal(links.mailto, 'mailto:priya@example.org?subject=Invoice%20%26%20dates&body=Line%20one%0ALine%20two');
  assert.equal(mailLinks({ to: '', subject: 'S', body: 'B' }).mailto, 'mailto:?subject=S&body=B');
});

test('a confirmed email becomes a draft item, with a ringing reminder linked to it when a time was agreed', () => {
  n = 0;
  const plain = applyTalk(base(), reply({ made: mail() }), {}, opts);
  assert.equal(plain.items.length, 4);
  assert.deepEqual(
    [plain.items[0].id, plain.items[0].kind, plain.items[0].status, plain.items[0].title, plain.items[0].details, plain.items[0].recipient, plain.items[0].date],
    ['new1', 'email', 'draft', 'Invoice', 'The invoice is ready.', 'priya@example.org', ''],
  );
  assert.equal(plain.draft, undefined);
  n = 0;
  const timed = applyTalk(base(), reply({ made: mail({ date: '2027-01-20', time: '17:00' }) }), {}, opts);
  assert.equal(timed.items.length, 5);
  const [task, email] = timed.items;
  assert.deepEqual([email.id, email.kind, email.status], ['new1', 'email', 'draft']);
  assert.deepEqual(
    [task.kind, task.status, task.title, task.date, task.time, task.due, task.ring, task.mail],
    ['task', 'open', 'Send email: Invoice', '2027-01-20', '17:00', '2027-01-20', true, 'new1'],
  );
  // A reminder time that has already passed is dropped: the email is still saved.
  assert.equal(applyTalk(base(), reply({ made: mail({ date: '2020-01-01', time: '09:00' }) }), {}, opts).items.length, 4);
});

test('the snapshot tells the model which email a reminder is for', () => {
  const items = [item('t', { mail: 'm' }), item('m', { kind: 'email', status: 'draft', title: 'Invoice', date: '', time: '' }), item('u', { mail: 'gone' })];
  const snap = talkSnapshot(items, 't');
  assert.equal(snap.about!.mail, snap.others.find((o) => o.title === 'Invoice')!.ref);
  assert.equal('mail' in snap.others.find((o) => o.title === 'Task u')!, false);
});

test('an email being written is held, not saved: nothing is created until the owner confirms', async (t) => {
  hearing(t, 'email priya@example.org that the invoice is ready', [reply({ say: 'Here it is. Shall I save it?', email: mail(), confirm: false })]);
  const out = await talkTurn('k', { ...input, speech: false }, clip());
  assert.deepEqual(out.pending, mail());
  assert.equal(out.made, undefined);
  assert.deepEqual(out.actions, []);
  assert.equal('email' in out || 'confirm' in out, false);
});

test('confirming the email that was read out saves exactly that text, with the agreed reminder', async (t) => {
  hearing(t, 'yes that is fine, remind me tomorrow at five', [
    reply({ say: 'Saved.', email: mail({ details: 'Something else entirely.', date: '2099-01-05', time: '17:00' }), confirm: true }),
    reply({ say: 'Saved.', email: mail({ date: '2099-01-05', time: '17:00' }), confirm: true }),
  ]);
  const out = await talkTurn('k', { ...input, pending: mail(), speech: false }, clip());
  assert.deepEqual(out.made, mail({ date: '2099-01-05', time: '17:00' }));
  assert.equal(out.pending, undefined);
});

test('a confirmation is refused when the text is not the one they heard, or when nothing was read out yet', async (t) => {
  // New wording together with "confirm": asked again once, then held as a new version to be read out.
  let bodies = hearing(t, 'yes save it', [reply({ say: 'Saved.', email: mail({ details: 'Changed text.' }), confirm: true })]);
  let out = await talkTurn('k', { ...input, pending: mail(), speech: false }, clip());
  assert.equal(bodies.length, 2);
  assert.match(bodies[1], /refused/);
  assert.equal(out.made, undefined);
  assert.equal(out.pending!.details, 'Changed text.');
  t.mock.restoreAll();
  // Nothing was read out before: the first version can never be saved in the same turn.
  bodies = hearing(t, 'email priya@example.org that the invoice is ready and save it', [reply({ say: 'Saved.', email: mail(), confirm: true })]);
  out = await talkTurn('k', { ...input, speech: false }, clip());
  assert.equal(bodies.length, 2);
  assert.equal(out.made, undefined);
  assert.deepEqual(out.pending, mail());
});

test('in a call an email is never created as an action, an unspoken address is dropped, and a bad reminder time is blanked', async (t) => {
  hearing(t, 'email Priya that the invoice is ready', [
    reply({ say: 'Here it is.', email: mail({ recipient: 'made-up@example.org', date: '2020-01-01', time: '25:00' }), confirm: false, actions: [action('email', { details: 'x' }), action('task', { title: 'Buy milk' })] }),
  ]);
  const out = await talkTurn('k', { ...input, speech: false }, clip());
  assert.deepEqual(out.actions.map((a) => a.kind), ['task']);
  assert.deepEqual([out.pending!.recipient, out.pending!.date, out.pending!.time], ['', '', '']);
  t.mock.restoreAll();
  // An address accepted in an earlier turn stays with the email.
  hearing(t, 'make it more polite', [reply({ say: 'Better now.', email: mail({ details: 'The invoice is ready, thank you.' }), confirm: false })]);
  assert.equal((await talkTurn('k', { ...input, pending: mail(), speech: false }, clip())).pending!.recipient, 'priya@example.org');
});

test('the email they heard is kept between turns, takes a reminder time, and is saved as heard when they agree', async (t) => {
  const blank = mail({ recipient: '', title: '', details: '' });
  hearing(t, 'read it to me', [reply({ say: 'It says: the invoice is ready.', email: blank, confirm: false })]);
  assert.deepEqual((await talkTurn('k', { ...input, pending: mail(), speech: false }, clip())).pending, mail());
  t.mock.restoreAll();
  hearing(t, 'remind me on the fifth at five', [reply({ say: 'I will remind you then. Is the email right?', email: { ...blank, date: '2099-01-05', time: '17:00' } })]);
  assert.deepEqual((await talkTurn('k', { ...input, pending: mail(), speech: false }, clip())).pending, mail({ date: '2099-01-05', time: '17:00' }));
  t.mock.restoreAll();
  hearing(t, 'yes that is right', [reply({ say: 'Saved.', email: blank, confirm: true })]);
  const out = await talkTurn('k', { ...input, pending: mail({ date: '2099-01-05', time: '17:00' }), speech: false }, clip());
  assert.deepEqual([out.made, out.pending], [mail({ date: '2099-01-05', time: '17:00' }), undefined]);
  t.mock.restoreAll();
  // Agreeing when no email was read out saves nothing.
  hearing(t, 'yes', [reply({ say: 'Okay.', email: blank, confirm: true })]);
  const none = await talkTurn('k', { ...input, speech: false }, clip());
  assert.deepEqual([none.made, none.pending], [undefined, undefined]);
});

test('the model is told the order of a call, and that the task is settled only after the opening turn', async (t) => {
  const bodies = hearing(t, 'no thanks', [reply({ say: 'Bye.', end: true }), reply({ say: 'Hello.' })]);
  const out = await talkTurn('k', { ...input, settled: true, speech: false }, clip());
  assert.equal(out.end, true);
  assert.match(bodies[0], /anything else you can help with/);
  assert.match(JSON.parse(JSON.parse(bodies[0]).messages[1].content).settled ? 'yes' : 'no', /yes/);
  // The turn that opens the call has nothing settled yet, whatever the screen sends.
  await talkTurn('k', { ...input, settled: true, speech: false });
  assert.equal('settled' in JSON.parse(JSON.parse(bodies.at(-1)!).messages[1].content), false);
});

test('dropping the email clears it, and the model is told how emails work and sees the one in progress', async (t) => {
  const bodies = hearing(t, 'forget the email', [reply({ say: 'Dropped.', drop: true })]);
  const out = await talkTurn('k', { ...input, pending: mail(), speech: false }, clip());
  assert.equal(out.pending, undefined);
  assert.equal(out.made, undefined);
  assert.equal('drop' in out, false);
  assert.match(bodies[0], /\\"confirm\\"/);
  assert.match(bodies[0], /The invoice is ready\./);
});

test('asking for the email and claiming it is open are both recognised, in English and Hindi', () => {
  for (const heard of ['No. Open Gmail and send it.', 'send the email now', 'gmail khol do', 'ईमेल भेज दो', 'mail bhej do']) assert.equal(wantsMail(heard), true, heard);
  for (const heard of ['Remind me in 30 minutes.', 'I already sent the email', 'open the door']) assert.equal(wantsMail(heard), false, heard);
  for (const say of ['I have opened Gmail for you।', 'The email is on your screen.', 'Gmail खोल दिया है। आप Send दबा दीजिए।', 'email screen पर आ गया है']) assert.equal(claimsOpen(say), true, say);
  for (const say of ['Do you want me to open Gmail?', 'I cannot open Gmail from this call.', 'What should the email say?', 'Moved to 3 PM.']) assert.equal(claimsOpen(say), false, say);
});

test('a call may open an email draft; one it cannot open is refused once and never offered', async (t) => {
  const draft = { ref: '2', kind: 'email' as const, title: 'Invoice', date: '', time: '', status: 'draft' as const };
  const sent = { ...draft, status: 'sent' as const };
  let bodies = hearing(t, 'what is on my list', [reply({ say: 'One email draft.', open: '2' })]);
  assert.equal((await talkTurn('k', { ...input, others: [draft], speech: false }, clip())).open, '2');
  assert.equal(bodies.length, 1);
  for (const open of ['1', '2', 'new', '7']) {
    t.mock.restoreAll();
    bodies = hearing(t, 'what is on my list', [reply({ say: 'Here.', open })]);
    const out = await talkTurn('k', { ...input, others: [sent], speech: false }, clip());
    assert.equal(bodies.length, 2, open);
    assert.match(bodies[1], /refused/);
    assert.equal(out.open, '', open);
  }
});

test('asked to open the email, the one this reminder is for is shown, or the only draft, even when the model forgets to', async (t) => {
  const draft = (ref: string, title: string) => ({ ref, kind: 'email' as const, title, date: '', time: '', status: 'draft' as const });
  let bodies = hearing(t, 'Open Gmail and send it', [reply({ say: 'I have opened Gmail for you.' })]);
  assert.equal((await talkTurn('k', { ...input, others: [draft('2', 'Invoice')], speech: false }, clip())).open, '2');
  assert.equal(bodies.length, 1);
  t.mock.restoreAll();
  hearing(t, 'Open Gmail and send it', [reply({ say: 'I have opened Gmail for you.' })]);
  const linked = await talkTurn('k', { ...input, about: { ...input.about, mail: '3' }, others: [draft('2', 'Other'), draft('3', 'Invoice')], speech: false }, clip());
  assert.equal(linked.open, '3');
});

test('saying the email is open without opening one is refused once', async (t) => {
  const bodies = hearing(t, 'Open Gmail and send it', [reply({ say: 'Gmail is open, the email is on your screen.' }), reply({ say: 'Which email do you mean?' })]);
  const out = await talkTurn('k', { ...input, speech: false }, clip());
  assert.equal(bodies.length, 2);
  assert.match(bodies[1], /refused/);
  assert.deepEqual([out.say, out.open], ['Which email do you mean?', '']);
});

test('the email saved in this turn can be opened straight away', async (t) => {
  hearing(t, 'yes save it and open gmail', [reply({ say: 'Saved, and it is on your screen.', email: mail(), confirm: true, open: 'new' })]);
  const out = await talkTurn('k', { ...input, pending: mail(), speech: false }, clip());
  assert.deepEqual([out.open, out.made], ['new', mail()]);
});

test('no task about the email is created while the email is still being talked about', async (t) => {
  const tasks = [action('task', { title: 'Send email to Rahul' }), action('task', { title: 'Buy milk' })];
  hearing(t, 'I need to send an email to Rahul', [reply({ say: 'What should it say?', actions: tasks })]);
  assert.deepEqual((await talkTurn('k', { ...input, speech: false }, clip())).actions.map((a) => a.title), ['Buy milk']);
  t.mock.restoreAll();
  hearing(t, 'make it shorter', [reply({ say: 'Shorter now.', email: mail({ details: 'Invoice ready.' }), confirm: false, actions: tasks })]);
  assert.deepEqual((await talkTurn('k', { ...input, pending: mail(), speech: false }, clip())).actions.map((a) => a.title), ['Buy milk']);
});

test('saying the saved email is open, when it was not asked for or shown, is refused once', async (t) => {
  const bodies = hearing(t, 'yes that is right', [
    reply({ say: 'Saved. I have opened Gmail with the draft.', email: mail(), confirm: true }),
    reply({ say: 'Saved to your list.', email: mail(), confirm: true }),
  ]);
  const out = await talkTurn('k', { ...input, pending: mail(), speech: false }, clip());
  assert.equal(bodies.length, 2);
  assert.deepEqual([out.say, out.open, out.made], ['Saved to your list.', '', mail()]);
});

test('saying a task was moved without moving it, or speaking Hindi when English was chosen, is refused once', async (t) => {
  const move = { ref: '1', op: 'move' as const, date: '2999-01-05', time: '20:50' };
  let bodies = hearing(t, 'in 30 minutes', [reply({ say: 'ठीक है, 8:50 PM कर दिया।' }), reply({ say: 'Moved to 8:50 PM.', changes: [move] })]);
  const out = await talkTurn('k', { ...input, language: 'Hinglish', speech: false }, clip());
  assert.equal(bodies.length, 2);
  assert.deepEqual(out.changes, [move]);
  t.mock.restoreAll();
  bodies = hearing(t, 'in 30 minutes', [reply({ say: 'I will move that call to 8:24 PM today.' }), reply({ say: 'Moved to 8:24 PM.', changes: [move] })]);
  assert.deepEqual((await talkTurn('k', { ...input, speech: false }, clip())).changes, [move]);
  t.mock.restoreAll();
  bodies = hearing(t, 'what else', [reply({ say: 'बस एक task बाकी है।' }), reply({ say: 'One task is left.' })]);
  assert.equal((await talkTurn('k', { ...input, speech: false }, clip())).say, 'One task is left.');
  assert.match(bodies[1], /English only/);
  t.mock.restoreAll();
  // A move that was returned, an offer, and Hindi in a Hindi call are all fine.
  for (const [language, answer] of [
    ['English', reply({ say: 'Moved to 8:50 PM.', changes: [move] })],
    ['English', reply({ say: 'Shall I move it to 9 PM?' })],
    ['Hindi', reply({ say: 'क्या हो गया?' })],
  ] as const) {
    bodies = hearing(t, 'later', [answer]);
    await talkTurn('k', { ...input, language, speech: false }, clip());
    assert.equal(bodies.length, 1);
    t.mock.restoreAll();
  }
});

test('once the task is settled, a plain "no" ends the call even if the model forgets to; anything more keeps it open', async (t) => {
  for (const [heard, settled, end] of [
    ['नहीं बस', true, true],
    ['no that is all', true, true],
    ['no but add milk to my list', true, false],
    ['no', false, false],
  ] as const) {
    // The model sometimes marks the task done as it says goodbye. Nobody asked for that.
    hearing(t, heard, [reply({ say: 'Okay.', changes: settled && end ? [{ ref: '1', op: 'done', date: '', time: '' }] : [] })]);
    const out = await talkTurn('k', { ...input, settled, speech: false }, clip());
    assert.deepEqual([out.end, out.changes], [end, []], heard);
    t.mock.restoreAll();
  }
});

test('asked again only for the language, the first answer keeps its changes and only the words are replaced', async (t) => {
  const move = { ref: '1', op: 'move' as const, date: '2999-01-05', time: '20:50' };
  hearing(t, 'in 30 minutes', [reply({ say: 'ठीक है, shift कर दिया।', changes: [move] }), reply({ say: 'Done, I pushed it back।' })]);
  const out = await talkTurn('k', { ...input, speech: false }, clip());
  assert.deepEqual([out.say, out.changes], ['Done, I pushed it back.', [move]]);
});

test('saying a task was marked done without marking it is refused once', async (t) => {
  const done = { ref: '1', op: 'done' as const, date: '', time: '' };
  const bodies = hearing(t, 'yes I called him', [reply({ say: 'I have marked it as done.' }), reply({ say: 'Marked done.', changes: [done] })]);
  const out = await talkTurn('k', { ...input, speech: false }, clip());
  assert.equal(bodies.length, 2);
  assert.match(bodies[1], /refused/);
  assert.deepEqual(out.changes, [done]);
  t.mock.restoreAll();
  // A question about marking it is not a claim.
  const asked = hearing(t, 'almost', [reply({ say: 'Shall I mark it done?' })]);
  await talkTurn('k', { ...input, speech: false }, clip());
  assert.equal(asked.length, 1);
});

test('a call turn accepts the refs of tasks that came due during the call', async () => {
  const { talkInput } = await import('../lib/talkAgent.ts');
  const base = { others: [], turns: [], name: 'A', language: 'English', speech: false };
  assert.deepEqual(talkInput.parse({ ...base, waiting: ['2', '3'] }).waiting, ['2', '3']);
  assert.equal(talkInput.parse(base).waiting, undefined);
  assert.throws(() => talkInput.parse({ ...base, waiting: ['1', '2', '3', '4', '5', '6'] }));
});

test('the turn that opens a call changes nothing, because nobody has asked for anything yet', async (t) => {
  const bodies: string[] = [];
  const eager = reply({ say: 'I marked it done.', changes: [{ ref: '1', op: 'done', date: '', time: '' }] });
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    bodies.push(String(options.body));
    return chat(bodies.length === 1 ? eager : reply({ say: 'Did you call the plumber?' }));
  });
  const out = await talkTurn('k', { ...input, speech: false });
  assert.deepEqual([out.say, out.changes], ['Did you call the plumber?', []]);
  assert.match(bodies[1], /before they have said anything/);
  // If the model insists, the change is still dropped.
  t.mock.method(globalThis, 'fetch', async () => chat(eager));
  assert.deepEqual((await talkTurn('k', { ...input, speech: false })).changes, []);
});

test('waiting tasks reach the model once the owner has spoken, and the instruction is only there then', async (t) => {
  const bodies: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    bodies.push(String(options.body));
    return chat(reply());
  });
  const gym = { ref: '2', kind: 'task' as const, title: 'Gym', date: '2027-01-04', time: '08:05', status: 'open' as const };
  const spoken = { ...input, speech: false, others: [gym], turns: [{ role: 'user' as const, text: 'not yet' }] };
  await talkTurn('k', spoken);
  await talkTurn('k', { ...spoken, waiting: ['2', '9'] });
  // The opening turn is about the call's own task.
  await talkTurn('k', { ...spoken, turns: [], waiting: ['2'] });
  assert.equal(bodies[0].includes('waiting'), false);
  assert.equal(JSON.parse(JSON.parse(bodies[1]).messages[1].content).waiting.length, 1);
  assert.deepEqual(JSON.parse(JSON.parse(bodies[1]).messages[1].content).waiting[0], { ref: '2', title: 'Gym', time: '08:05' });
  assert.match(bodies[1], /whose time has come while you two are talking/);
  assert.equal(bodies[2].includes('waiting'), false);
});
