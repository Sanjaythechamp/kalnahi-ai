'use client';
import { useEffect, useRef, useState } from 'react';
import { AlarmClock, Mail as MailIcon, Mic, MicOff, Phone, PhoneOff, Volume1, Volume2 } from 'lucide-react';
import { clock, pretty, type Item, type Settings } from '../lib/core';
import { ringSeconds } from '../lib/ring';
import { afterFailure, mailFor, mailLinks, talkSnapshot, unreachable, type Mail, type MailDraft, type TalkReply } from '../lib/talk';
import { api } from './inputs';
import { personalAudio } from './PersonalVoice';
import { listenOnce, ringtone } from './talkAudio';

type Turn = { role: 'user' | 'assistant'; text: string };
type Heard = TalkReply & { heard: string; silent: boolean; audio?: string };
export type TalkResult = 'answered' | 'missed' | 'declined' | 'snoozed';

// The kalNahi call: a ringing screen, then a spoken conversation with the AI.
export default function Talk(props: {
  item: Item;
  items: Item[];
  // Other items whose time came while this call is on. They ring after it, unless they are dealt with here.
  waiting: Item[];
  cfg: Settings;
  sample?: string;
  start: 'ringing' | 'answered';
  onReply: (reply: TalkReply, ids: Record<string, string>) => void;
  onEnd: (result: TalkResult, turns: Turn[]) => void;
  onDone: () => void;
}) {
  const { item, cfg } = props;
  const [stage, setStage] = useState<'ringing' | 'call' | 'down'>(props.start === 'ringing' ? 'ringing' : 'call');
  const [status, setStatus] = useState<'Thinking…' | 'Speaking…' | 'Listening…'>('Thinking…');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [reason, setReason] = useState('');
  // The email the AI put on screen. The owner opens it and presses Send in their own email app.
  const [mail, setMail] = useState<Mail>();
  // The email being written in this call. It is shown here and saved only when the owner confirms it.
  const [draft, setDraft] = useState<MailDraft>();
  const [muted, setMuted] = useState(false);
  const [loud, setLoud] = useState(true);
  // The conversation loop outlives renders, so it reads the latest props and switches from here.
  const live = useRef({ props, muted, loud, turns: [] as Turn[], over: false });
  live.current.props = props;
  live.current.muted = muted;
  live.current.loud = loud;
  const dialog = useRef<HTMLDialogElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const hangUp = useRef<AbortController | null>(null);

  function end(result: TalkResult) {
    if (live.current.over) return;
    live.current.over = true;
    hangUp.current?.abort();
    player.current?.pause();
    live.current.props.onEnd(result, live.current.turns);
  }

  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    if (stage !== 'ringing') return;
    const stop = ringtone();
    const timer = setTimeout(() => end('missed'), ringSeconds(live.current.props.cfg) * 1000);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [stage]);
  useEffect(() => {
    if (stage !== 'call') return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [stage]);
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [turns, status]);
  useEffect(() => {
    if (player.current) player.current.volume = loud ? 1 : 0.4;
  }, [loud]);

  async function speak(out: Heard, signal: AbortSignal) {
    const { sample, cfg } = live.current.props;
    let audio: HTMLAudioElement | undefined;
    try {
      if (sample) {
        // The personal voice engine can be slow or absent. A call cannot wait for it.
        audio = await Promise.race([
          personalAudio(sample, out.say, cfg.language).catch(() => undefined),
          new Promise<undefined>((resolve) => setTimeout(resolve, 3000)),
        ]);
        if (!audio && !signal.aborted) {
          const spoken = await api<{ audio: string }>('speak', {
            text: out.say,
            language: cfg.language,
            style: cfg.reminderStyle,
          });
          audio = new Audio('data:audio/wav;base64,' + spoken.audio);
        }
      } else if (out.audio) audio = new Audio('data:audio/wav;base64,' + out.audio);
    } catch {
      // The words are on screen even when they cannot be spoken.
    }
    if (!audio || signal.aborted) return;
    const sound = audio;
    sound.volume = live.current.loud ? 1 : 0.4;
    player.current = sound;
    await new Promise<void>((resolve) => {
      sound.onended = sound.onerror = () => resolve();
      signal.addEventListener('abort', () => resolve(), { once: true });
      sound.play().catch(() => resolve());
    });
  }

  useEffect(() => {
    if (stage !== 'call') return;
    const control = new AbortController();
    hangUp.current = control;
    const signal = control.signal;
    void (async () => {
      const said: Turn[] = live.current.turns;
      let clip: File | null = null;
      let pending: MailDraft | undefined;
      let quiet = 0,
        failures = 0;
      // Once the task this call is about is done or moved, the AI stops returning to it.
      let settled = false;
      for (;;) {
        setStatus('Thinking…');
        const { items, cfg, sample, waiting } = live.current.props;
        const snap = talkSnapshot(items, item.id);
        const due = new Set(waiting.map((i) => i.id));
        let out: Heard;
        try {
          const form = new FormData();
          form.append(
            'data',
            JSON.stringify({
              about: snap.about && { ...snap.about, title: snap.about.title.slice(0, 180) },
              others: snap.others.map((o) => ({ ...o, title: o.title.slice(0, 180) })),
              turns: said.slice(-12).map((t) => ({ role: t.role, text: t.text.slice(0, 600) })),
              name: cfg.name,
              language: cfg.language,
              style: cfg.reminderStyle,
              speech: !sample,
              pending,
              settled,
              waiting: Object.keys(snap.ids).filter((ref) => due.has(snap.ids[ref])).slice(0, 5),
            }),
          );
          if (clip) form.append('file', clip);
          out = await api<Heard>('talk', form);
          failures = 0;
        } catch (e) {
          if (signal.aborted) return;
          const next = afterFailure(e, ++failures);
          if (next.retry) continue;
          setReason(next.message);
          return setStage('down');
        }
        if (signal.aborted) return;
        if (out.silent) quiet++;
        else {
          quiet = 0;
          if (out.heard) said.push({ role: 'user', text: out.heard });
          said.push({ role: 'assistant', text: out.say });
          setTurns([...said]);
          live.current.props.onReply(out, snap.ids);
          if (out.changes.some((c) => snap.ids[c.ref] === item.id)) settled = true;
          pending = out.pending;
          setDraft(pending);
          const offered = mailFor(out, snap.ids, items);
          if (offered) setMail(offered);
          setStatus('Speaking…');
          await speak(out, signal);
          if (signal.aborted) return;
          if (out.end) return end('answered');
        }
        // Listen until something is said. Two silent stretches in a row end the call.
        for (clip = null; !clip; ) {
          if (quiet >= 2) return end('answered');
          setStatus('Listening…');
          try {
            clip = await listenOnce({
              maxMs: 30000,
              idleMs: 20000,
              quietMs: 1200,
              signal,
              muted: () => live.current.muted,
            });
          } catch {
            if (signal.aborted) return;
            setReason(unreachable);
            return setStage('down');
          }
          if (signal.aborted) return;
          if (!clip) quiet++;
        }
      }
    })();
    return () => control.abort();
  }, [stage]);

  const when = item.date && item.time ? pretty(item.date) + ' · ' + clock(item.time) : '';
  const time = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  return (
    <dialog
      ref={dialog}
      className={'talk talk-' + stage}
      aria-label={stage === 'ringing' ? 'Incoming kalNahi call' : 'kalNahi call'}
      onCancel={(e) => e.preventDefault()}
    >
      {stage === 'ringing' && (
        <>
          <p className="talk-label">Incoming kalNahi call</p>
          <div className="talk-face talk-pulse" aria-hidden="true">
            kN
          </div>
          <h2>kalNahi AI</h2>
          <p className="talk-about">About: {item.title}</p>
          {when && <p className="talk-when">Planned for {when}</p>}
          <div className="talk-keys">
            <button type="button" className="talk-key talk-red" onClick={() => end('declined')}>
              <span>
                <PhoneOff />
              </span>
              Decline
            </button>
            <button type="button" className="talk-key" onClick={() => end('snoozed')}>
              <span>
                <AlarmClock />
              </span>
              Snooze
            </button>
            <button type="button" className="talk-key talk-green" autoFocus onClick={() => setStage('call')}>
              <span>
                <Phone />
              </span>
              Answer
            </button>
          </div>
        </>
      )}
      {stage === 'call' && (
        <>
          <div className="talk-face talk-small" aria-hidden="true">
            kN
          </div>
          <h2>
            kalNahi AI <small>{time}</small>
          </h2>
          <p className="talk-about">{item.title}</p>
          {props.waiting.length > 0 && (
            <p className="talk-waiting" role="status">
              <AlarmClock aria-hidden="true" />
              <span>
                Also due: {props.waiting.slice(0, 2).map((i) => i.title + ' · ' + clock(i.time)).join(', ')}
                {props.waiting.length > 2 ? ' and ' + (props.waiting.length - 2) + ' more' : ''}. kalNahi calls about{' '}
                {props.waiting.length === 1 ? 'it' : 'them'} after this call.
              </span>
            </p>
          )}
          <div className="talk-feed" ref={feed} aria-live="polite">
            {turns.map((t, n) => (
              <p key={n} className={t.role === 'user' ? 'talk-me' : 'talk-ai'}>
                {t.text}
              </p>
            ))}
          </div>
          <p className={'talk-status' + (status === 'Listening…' && !muted ? ' talk-hearing' : '')} role="status">
            {status === 'Listening…' && muted ? 'Muted' : status}
          </p>
          {draft && (
            <div className="talk-mail" role="group" aria-label="Email being written, not saved yet">
              <p>
                <MailIcon aria-hidden="true" />
                <span>
                  <b>{draft.title}</b>
                  {draft.recipient ? 'To ' + draft.recipient : 'No recipient yet'}
                </span>
              </p>
              <pre>{draft.details}</pre>
              <small>
                Not saved yet. Say “yes” to save it, or ask for changes.
                {draft.date && draft.time ? ' Reminder: ' + pretty(draft.date) + ' · ' + clock(draft.time) + '.' : ''}
              </small>
            </div>
          )}
          {mail && !draft && (
            <div className="talk-mail" role="group" aria-label="Email ready to send">
              <p>
                <MailIcon aria-hidden="true" />
                <span>
                  <b>{mail.subject || 'Email'}</b>
                  {mail.to ? 'To ' + mail.to : 'Add the recipient in your email app'}
                </span>
              </p>
              <div>
                <a href={mailLinks(mail).gmail} target="_blank" rel="noopener noreferrer">
                  Open Gmail
                </a>
                <a href={mailLinks(mail).mailto}>Email app</a>
              </div>
              <small>Press Send there. Nothing is sent from this call.</small>
            </div>
          )}
          <div className="talk-keys">
            <button type="button" className="talk-key" aria-pressed={muted} onClick={() => setMuted(!muted)}>
              <span>{muted ? <MicOff /> : <Mic />}</span>
              {muted ? 'Unmute' : 'Mute'}
            </button>
            <button type="button" className="talk-key talk-red" onClick={() => end('answered')}>
              <span>
                <PhoneOff />
              </span>
              End
            </button>
            <button type="button" className="talk-key" aria-pressed={loud} onClick={() => setLoud(!loud)}>
              <span>{loud ? <Volume2 /> : <Volume1 />}</span>
              Speaker
            </button>
          </div>
        </>
      )}
      {stage === 'down' && (
        <>
          <p className="talk-label">kalNahi call</p>
          <h2>{item.title}</h2>
          {when && <p className="talk-when">Planned for {when}</p>}
          <p className="talk-about" role="alert">
            {reason}
          </p>
          <div className="talk-keys">
            {item.kind === 'task' && (
              <button
                type="button"
                className="talk-key talk-green"
                onClick={() => {
                  props.onDone();
                  end('answered');
                }}
              >
                <span>✓</span>
                Done
              </button>
            )}
            <button type="button" className="talk-key" onClick={() => end('snoozed')}>
              <span>
                <AlarmClock />
              </span>
              Snooze 10 min
            </button>
            <button type="button" className="talk-key talk-red" onClick={() => end('answered')}>
              <span>
                <PhoneOff />
              </span>
              Close
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
