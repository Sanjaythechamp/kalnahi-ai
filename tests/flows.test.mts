import test from 'node:test';
import assert from 'node:assert/strict';
import {
  localPlan,
  empty,
  validate,
  dayIST,
  addDays,
  ics,
  slotIssue,
  separateFocus,
  reviewCopy,
  whatsappUrl,
} from '../lib/core.ts';
import { snapshot } from '../lib/cloud.ts';
import { provider } from '../lib/provider.ts';
import { reason, transcribe, synthesize, startExtract, pollExtract } from '../lib/sarvam.ts';
import { encodeMail, free, publishEvent, sendEmail } from '../lib/google.ts';

const tomorrow = addDays(dayIST(), 1);
test('email and WhatsApp drafts retain their own recipient and dictated message', () => {
  const result = localPlan(
    'Send an email to priya@example.com saying "I will review and send the report." and send a WhatsApp message to +1 (202) 555-0147: Meet at 3 and bring notes.',
  );
  assert.equal(result.actions.length, 2);
  const [mail, message] = result.actions;
  assert.equal(mail.kind, 'email');
  assert.equal(mail.recipient, 'priya@example.com');
  assert.equal(mail.details, 'I will review and send the report.');
  assert.equal(message.kind, 'whatsapp');
  assert.equal(message.recipient, '+12025550147');
  assert.equal(message.details, 'Meet at 3 and bring notes.');
  assert.equal(validate(result.actions, []), '');
  const url = new URL(whatsappUrl(message.recipient, 'Hello & goodbye?')!);
  assert.equal(url.origin + url.pathname, 'https://wa.me/12025550147');
  assert.equal(url.searchParams.get('text'), 'Hello & goodbye?');
  assert.equal(whatsappUrl('202-555-0147', 'Hi'), undefined);
  assert.equal(whatsappUrl('+1 (202) 555-0147', ' '), undefined);
  const [named] = localPlan('WhatsApp Priya saying Call +1 (202) 555-0147 when ready').actions;
  assert.equal(named.recipient, '');
  assert.match(validate([named], []), /country code/);
  assert.ok(
    snapshot.safeParse({
      items: [{ ...message, id: crypto.randomUUID(), status: 'draft' }],
      cfg: { name: 'Test', language: 'English', dark: false },
      chat: [],
    }).success,
  );
});

test('live WhatsApp plans reject invented recipients and message-body phone numbers', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              reply: 'Sent',
              actions: [
                {
                  ...empty('whatsapp'),
                  title: 'Message',
                  recipient: '+12025550147',
                  details: 'Hi!',
                },
              ],
            }),
          },
        },
      ],
    }),
  );
  const settings = { name: 'Test', language: 'English' };
  for (const input of ['WhatsApp Priya saying Hi', 'WhatsApp Priya saying Call +12025550147']) {
    const plan = await reason('stub', input, [], settings);
    assert.equal(plan.actions[0].recipient, '');
    assert.match(plan.reply, /country code/);
  }
  const plan = await reason('stub', 'WhatsApp +1 (202) 555-0147 saying Hi!', [], settings);
  assert.equal(plan.actions[0].recipient, '+12025550147');
  assert.match(plan.reply, /review/);
});
test('live Hinglish regression: keep focus details out of the follow-up and avoid false completion', async (t) => {
  const text =
    'Test plan: priya@example.com ko meeting ka follow-up email draft karo aur kal shaam 7 baje 30 minutes ka portfolio focus block propose karo. Sirf review ke liye.';
  const cfg = { name: 'Sanjay', language: 'Hinglish' };
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body));
    assert.equal(body.messages.length, 2);
    const request = JSON.parse(body.messages[1].content);
    assert.deepEqual(request, {
      name: 'Sanjay',
      request: 'priya@example.com ko meeting ka follow-up email draft karo',
    });
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              reply: 'Calendar mein add kar diya hai.',
              actions: [
                {
                  ...empty('email'),
                  title: 'Meeting follow-up',
                  details: 'Any update on our meeting?',
                  recipient: 'other@example.com',
                },
              ],
            }),
          },
        },
      ],
    });
  });
  const p = await reason(
    'stub',
    text,
    [{ role: 'user', text: 'private note' }],
    cfg,
    { name: 'doc', fields: [{ label: 'private', value: 'private' }] },
    'private calendar',
  );
  assert.equal(p.actions.length, 2);
  assert.equal(p.actions[0].recipient, 'priya@example.com');
  assert.equal(p.actions[1].kind, 'event');
  assert.equal(p.actions[1].date, tomorrow);
  assert.equal(p.actions[1].time, '19:00');
  assert.equal(p.actions[1].minutes, 30);
  assert.doesNotMatch(p.actions[0].details, /portfolio/i);
  assert.doesNotMatch(p.reply, /add kar diya/i);
  assert.match(p.reply, /review/);
});
test('separate explicit focus time only and keep ambiguous times unset', () => {
  const date = '2026-12-24';
  const req =
    'Do alag actions chahiye. 1. priya@example.com ko sirf meeting ka follow-up email draft karo. 2. Mere personal calendar mein kal 7 PM IST se 30 minutes ka Portfolio focus block karo. Is personal block ka email mein zikr mat karo.';
  const result = separateFocus(req, date);
  assert.equal(result?.event.time, '19:00');
  assert.equal(result?.event.date, '2026-12-25');
  assert.doesNotMatch(result!.mail, /portfolio/i);
  assert.equal(separateFocus('Email Priya and propose a meeting at 7 PM'), undefined);
  assert.equal(
    separateFocus('Priya ko follow-up bhejo aur kal 7 baje focus block karo', date)?.event.time,
    '',
  );
  assert.equal(separateFocus('Block study time tomorrow at 10 AM and email Priya', date)?.eventFirst, true);
  assert.match(reviewCopy([empty('email')], 'English'), /Enter the email address/);
});
test('a time window is one service request', () => {
  const p = localPlan('Book RO service between 10 AM and 1 PM. Check AMC charges.');
  assert.equal(p.actions.length, 1);
  assert.match(p.actions[0].details, /between 10 AM and 1 PM/);
});
const event = {
  ...empty('event'),
  title: 'Project planning',
  date: tomorrow,
  time: '15:00',
  minutes: 30,
};
test('local multi-task request with real IST dates', () => {
  const p = localPlan(
    'Follow up with priya@example.com about our meeting and block 30 minutes for my portfolio tomorrow at 3 PM.',
    '2026-12-31',
  );
  assert.equal(p.actions.length, 2);
  assert.equal(p.actions[0].recipient, 'priya@example.com');
  assert.equal(p.actions[1].time, '15:00');
  assert.equal(p.actions[1].date, '2027-01-01');
  assert.equal(validate(p.actions, [], Date.parse('2026-12-30')), '');
  assert.equal(dayIST(Date.parse('2026-12-31T18:31Z')), '2027-01-01');
});
test('Hinglish, uncertain times and missing recipients', () => {
  const p = localPlan(
    'Priya ko meeting ke liye follow-up bhejo aur kal shaam 3 baje portfolio ke liye 30 minutes block karo.',
  );
  assert.equal(p.actions.length, 2);
  assert.equal(p.actions[1].time, '15:00');
  assert.match(validate(p.actions, []), /email address/);
  assert.equal(localPlan('kal 3 baje meeting schedule karo').actions[0].time, '');
  assert.match(slotIssue({ ...event, date: '2027-02-29' }), /valid date/);
});
test('schedule conflicts and export', () => {
  assert.match(validate([event, event], []), /overlaps/);
  assert.equal(validate([event, { ...event, time: '15:30' }], []), '');
  const item = { ...event, id: 'example', status: 'booked' as const };
  assert.match(validate([event], [item]), /overlaps/);
  assert.ok(ics([item]).includes('T093000Z'));
  assert.doesNotMatch(ics([{ ...item, status: 'draft' }]), /BEGIN:VEVENT/);
});
test('independent provider and owner, version checks, spending ceiling', () => {
  const created = provider({ op: 'create', title: 'Test purifier service' });
  if (!('ownerKey' in created)) throw Error('missing owner key');
  const { info, ownerKey, providerKey } = created;
  const ctx = { id: info.id, key: providerKey, version: 1 };
  const offer = {
    date: tomorrow,
    time: '12:00',
    minutes: 60,
    fee: 350,
    note: 'Test technician',
  };
  assert.throws(() => provider({ ...ctx, op: 'read', key: 'wrong' }), /invalid/);
  provider({ ...ctx, op: 'offer', offer });
  assert.throws(() => provider({ ...ctx, op: 'accept', key: ownerKey, version: 2 }), /Only/);
  provider({
    ...ctx,
    op: 'counter',
    key: ownerKey,
    version: 2,
    response: 'Waive the charge?',
  });
  provider({ ...ctx, op: 'offer', version: 3, offer: { ...offer, fee: 0 } });
  assert.throws(() => provider({ ...ctx, op: 'accept', key: ownerKey, version: 2 }), /changed/);
  assert.throws(() => provider({ ...ctx, op: 'accept', version: 4 }), /unavailable/);
  const result = provider({ ...ctx, op: 'accept', key: ownerKey, version: 4 });
  assert.ok(result.info.reference);
  assert.equal(result.info.phase, 'confirmed');
  assert.throws(() => provider({ ...ctx, op: 'accept', key: ownerKey, version: 4 }), /changed/);
});
test('Sarvam REST contracts with stubbed fetch, invalid model output rejected', async (t) => {
  let broken = false;
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const path = new URL(url).pathname;
    assert.equal(new Headers(options.headers).get('api-subscription-key'), 'stub-key');
    if (path === '/speech-to-text') {
      const f = options.body as FormData;
      assert.equal(f.get('model'), 'saaras:v4');
      assert.equal(f.get('mode'), 'codemix');
      assert.ok(f.has('file'));
      return Response.json({ transcript: 'कल 3 PM पर meeting' });
    }
    if (path === '/v2/chat/completions') {
      const body = JSON.parse(String(options.body));
      assert.equal(body.model, 'sarvam-105b');
      assert.equal(body.response_format.type, 'json_schema');
      const content = JSON.stringify({
        reply: 'Review',
        actions: broken
          ? [{ kind: 'send-money' }]
          : [
              event,
              {
                ...empty('email'),
                title: 'Note',
                recipient: 'invented@example.com',
              },
            ],
      });
      return Response.json({ choices: [{ message: { content } }] });
    }
    if (path === '/text-to-speech') {
      const body = JSON.parse(String(options.body));
      assert.equal(body.model, 'bulbul:v4-flash');
      assert.equal(body.language_code, 'hi-IN');
      return Response.json({ audios: ['test'] });
    }
    if (path.endsWith('/extract')) {
      assert.ok((options.body as FormData).has('schema'));
      return Response.json({ job_id: 'example' });
    }
    if (path.endsWith('/status')) return Response.json({ status: 'completed' });
    if (path.endsWith('/results'))
      return Response.json({
        result: { coverage: 'Visit covered' },
        annotations: {
          coverage: { confidence: 0.97, sources: [{ page: 1 }] },
        },
      });
    throw Error('Unexpected API');
  });
  const key = 'stub-key',
    cfg = { name: 'Test', language: 'Hinglish' };
  const answer = await transcribe(key, new File(['voice'], 'voice.webm', { type: 'audio/webm' }));
  const p = await reason(key, answer.text, [], cfg);
  assert.equal(p.actions[1].recipient, '');
  assert.equal((await synthesize(key, p.reply, 'Hinglish')).audio, 'test');
  const id = await startExtract(key, new File(['doc'], 'example.pdf', { type: 'application/pdf' }));
  assert.equal((await pollExtract(key, id)).fields?.[0].confidence, 0.97);
  broken = true;
  await assert.rejects(reason(key, answer.text, [], cfg), /incomplete/);
});
test('Google contracts with stubbed fetch, block conflicting Google event and mail header injection', async (t) => {
  const account = { token: 'fake', expires: Date.now() + 60000 };
  let busy = true;
  const email = {
    ...empty('email'),
    recipient: 'test@example.com',
    title: 'Hello',
    details: 'Follow up',
  };
  assert.throws(() =>
    encodeMail({
      ...email,
      recipient: email.recipient + '\r\nBcc: other@example.com',
    }),
  );
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body));
    if (url.endsWith('freeBusy'))
      return Response.json({
        calendars: { primary: { busy: busy ? [{}] : [] } },
      });
    if (url.endsWith('/events')) {
      assert.equal(body.summary, event.title);
      return Response.json({ id: 'event' });
    }
    if (url.endsWith('/send')) {
      assert.ok(Buffer.from(body.raw, 'base64url').toString().includes('To: test@example.com'));
      return Response.json({ id: 'sent' });
    }
    throw Error('Unexpected API');
  });
  await assert.rejects(free(account, event), /busy/);
  busy = false;
  assert.equal((await publishEvent(account, event, 'sample')).id, 'event');
  assert.equal((await sendEmail(account, email)).id, 'sent');
});
