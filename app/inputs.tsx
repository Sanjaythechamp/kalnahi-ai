import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Upload, AudioLines, Trash2 } from 'lucide-react';
import { Brand, Orb } from './ui';
import ContactChoice from './ContactChoice';
import {
  type Action,
  type RequestInfo,
  type Offer,
  labels,
  kinds,
  clock,
  pretty,
  addDays,
  dayIST,
} from '../lib/core';

export class ClientError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
import { currentUser } from './identity';
import { recordUsage } from '../lib/usage';
export async function api<T>(path: string, data: object = {}): Promise<T> {
  const user = currentUser();
  const response = await performRequest<T>(path, data);
  recordUsage(user, path, response);
  return response;
}
async function performRequest<T>(path: string, data: object): Promise<T> {
  const form = data instanceof FormData;
  const res = await fetch('/api/' + path, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'x-kn-user': currentUser() || '',
      'x-kalnahi': '1',
      ...(form ? {} : { 'Content-Type': 'application/json' }),
    },
    body: form ? data : JSON.stringify(data),
  });
  const payload = await res.json().catch(() => ({ error: 'Server unavailable. Please retry.' }));
  if (!res.ok || payload.error) throw new ClientError(payload.error || 'Request failed.', res.status);
  return payload;
}
export function errorOf(e: unknown) {
  return e instanceof Error ? e.message : 'Please retry.';
}
export function Field({
  label,
  value,
  update,
  type = 'text',
  max = 180,
  placeholder = '',
  required = false,
}: {
  label: string;
  value: string;
  update: (s: string) => void;
  type?: string;
  max?: number;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label className="field">
      {label}
      {type === 'textarea' ? (
        <textarea
          rows={3}
          maxLength={max}
          required={required}
          placeholder={placeholder}
          value={value}
          onChange={(e) => update(e.target.value)}
        />
      ) : (
        <input
          required={required}
          autoComplete="off"
          type={type}
          maxLength={max}
          value={value}
          placeholder={placeholder}
          onChange={(e) => update(e.target.value)}
        />
      )}
    </label>
  );
}
export function RecipientField({
  kind,
  value,
  update,
}: {
  kind: 'email' | 'whatsapp';
  value: string;
  update: (recipient: string) => void;
}) {
  const email = kind === 'email';
  return (
    <>
      <Field
        type={email ? 'email' : 'tel'}
        label={email ? 'Recipient email' : 'Phone number with country code'}
        placeholder={email ? 'name@example.com' : '+91 …'}
        max={254}
        value={value}
        update={update}
      />
      <ContactChoice key={kind} kind={kind} onChoose={update} />
    </>
  );
}
export function SlotFields({
  item,
  change,
}: {
  item: Pick<Action, 'date' | 'time' | 'minutes'>;
  change: (v: Partial<Pick<Action, 'date' | 'time' | 'minutes'>>) => void;
}) {
  return (
    <div className="formgrid">
      <Field label="Date" type="date" value={item.date} update={(date) => change({ date })} />
      <Field label="Time (IST)" type="time" value={item.time} update={(time) => change({ time })} />
      <Field
        label="Minutes"
        type="number"
        value={String(item.minutes || '')}
        update={(v) => change({ minutes: Number(v) })}
      />
    </div>
  );
}
export function Editor({
  item,
  index,
  change,
  remove,
}: {
  item: Action;
  index: number;
  change: (a: Action) => void;
  remove: () => void;
}) {
  const patch = (v: Partial<Action>) => change({ ...item, ...v });
  return (
    <div className="plan stack">
      <div className="between">
        <b>Action {index + 1}</b>
        <button type="button" className="icon" aria-label="Remove action" onClick={remove}>
          <Trash2 />
        </button>
      </div>
      <label className="field">
        Action type
        <select value={item.kind} onChange={(e) => patch({ kind: e.target.value as Action['kind'] })}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
        </select>
      </label>
      <Field
        label={item.kind === 'email' ? 'Subject' : 'Title'}
        value={item.title}
        update={(title) => patch({ title })}
      />
      {item.kind === 'event' && <SlotFields item={item} change={patch} />}
      {(item.kind === 'email' || item.kind === 'whatsapp') && (
        <RecipientField
          kind={item.kind}
          value={item.recipient}
          update={(recipient) => patch({ recipient })}
        />
      )}
      {(item.details || item.kind !== 'event') && (
        <Field
          type="textarea"
          label={
            item.kind === 'email' || item.kind === 'whatsapp'
              ? 'Message'
              : item.kind === 'service'
                ? 'Instructions visible to provider'
                : 'Notes'
          }
          value={item.details}
          max={1600}
          update={(details) => patch({ details })}
        />
      )}
      {item.kind === 'service' && (
        <small>
          Creates a private link that expires after two days. Only free visits can be confirmed. Leave out
          private details.
        </small>
      )}
    </div>
  );
}
export function Voice({
  connected,
  language,
  submit,
  local,
  seed,
}: {
  connected: boolean;
  language: string;
  submit: (s: string) => void;
  local: () => void;
  seed: string;
}) {
  const rec = useRef<MediaRecorder | null>(null),
    closed = useRef(false);
  const [mode, setMode] = useState<'idle' | 'requesting' | 'live' | 'loading' | 'review'>('idle');
  const [text, setText] = useState(''),
    [err, error] = useState(''),
    [elapsed, seconds] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      if (rec.current) {
        rec.current.onstop = null;
        rec.current.stream.getTracks().forEach((t) => t.stop());
        rec.current = null;
      }
    };
  }, []);
  useEffect(() => {
    if (mode !== 'live') return;
    const timer = setInterval(() => seconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [mode]);
  useEffect(() => {
    if (elapsed >= 28 && rec.current?.state === 'recording') rec.current.stop();
  }, [elapsed]);
  async function upload(f: File) {
    error('');
    setMode('loading');
    try {
      if (f.size > 5242880 || !f.size) throw Error('Choose a nonempty clip under 5 MB.');
      const form = new FormData();
      form.append('file', f);
      const { text } = await api<{ text: string }>('transcribe', form);
      setText(text);
      setMode('review');
    } catch (e) {
      error(errorOf(e));
      setMode('idle');
    }
  }
  async function record() {
    error('');
    setMode('requesting');
    seconds(0);
    let stream: MediaStream | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
        throw Error('Try uploading a short audio clip instead.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (closed.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) =>
        MediaRecorder.isTypeSupported(t),
      );
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      rec.current = recorder;
      const parts: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((t) => t.stop());
        rec.current = null;
        if (!closed.current) void upload(new File(parts, 'audio', { type: recorder.mimeType.split(';')[0] }));
      };
      recorder.start();
      setMode('live');
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      error('Microphone unavailable. You can upload a clip or type your request.');
      setMode('idle');
    }
  }
  return (
    <div className={'voicebody ' + (mode === 'live' ? 'live' : '')}>
      <Orb />
      <div className="eyebrow">
        <AudioLines />
        {connected ? 'Saaras v4 · ' + language : 'Voice'}
      </div>
      <h1>
        {
          {
            idle: 'What can I take care of?',
            requesting: 'Waiting for microphone…',
            live: 'Listening · ' + elapsed + 's',
            loading: 'Transcribing…',
            review: 'Check your request',
          }[mode]
        }
      </h1>
      {mode === 'idle' && (
        <p className="muted">
          {connected
            ? 'Speak in Hindi, English or a mix of both.'
            : 'Voice transcription is currently unavailable. You can still type your request.'}
        </p>
      )}
      {mode === 'review' && (
        <textarea
          rows={3}
          className="editbox"
          aria-label="Transcript"
          maxLength={1600}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      {err && (
        <div className="error" role="alert">
          {err}
        </div>
      )}
      <div className="actions">
        {mode === 'idle' &&
          (connected ? (
            <>
              <button className="primary" onClick={record}>
                <Mic />
                Record
              </button>
              <button className="chip" onClick={() => file.current?.click()}>
                <Upload />
                Upload clip
              </button>
            </>
          ) : (
            <>
              <button
                className="chip"
                onClick={() => {
                  setText(seed);
                  setMode('review');
                }}
              >
                Try text
              </button>
            </>
          ))}
        {mode === 'live' && (
          <button className="primary" onClick={() => rec.current?.stop()}>
            <Square />
            Stop and transcribe
          </button>
        )}
        {mode === 'review' && (
          <>
            <button className="primary" disabled={!text.trim()} onClick={() => submit(text)}>
              Create plan
            </button>
            <button className="chip" onClick={() => setMode('idle')}>
              Start over
            </button>
          </>
        )}
      </div>
      <input
        type="file"
        hidden
        ref={file}
        accept="audio/webm,audio/mp4,audio/mpeg,audio/ogg,audio/wav"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
          e.target.value = '';
        }}
      />
      {mode === 'idle' && (
        <button className="link" onClick={local}>
          Type instead
        </button>
      )}
      {connected && (
        <small className="note">
          Recording stops at 28 seconds. Completed clips go to Sarvam. Closing while recording discards the
          clip.
        </small>
      )}
    </div>
  );
}
export function ProviderView({ id, access }: { id: string; access: string }) {
  const [request, set] = useState<RequestInfo>(),
    [err, error] = useState(''),
    [busy, working] = useState(false);
  const [offer, change] = useState<Offer>({
    date: addDays(dayIST(), 1),
    time: '12:00',
    minutes: 60,
    fee: 0,
    note: '',
  });
  async function submit(op: string) {
    working(true);
    error('');
    try {
      const { info } = await api<{ info: RequestInfo }>('service', {
        op,
        id,
        key: access,
        version: request?.version,
        offer: op === 'offer' ? offer : undefined,
      });
      set(info);
    } catch (e) {
      error(errorOf(e));
    } finally {
      working(false);
    }
  }
  useEffect(() => {
    void submit('read');
  }, []);
  return (
    <main className="provider">
      <Brand />
      <div className="card pad stack">
        <div className="between">
          <span className="tag purple">Provider view · Private request</span>
          <button className="link" disabled={busy} onClick={() => submit('read')}>
            Refresh
          </button>
        </div>
        {err && (
          <div role="alert" className="error">
            {err}
          </div>
        )}
        {request && (
          <>
            <h2>{request.title}</h2>
            <p className="text">{request.details}</p>
            {request.offer && (
              <p className="info">
                Offer · {pretty(request.offer.date)} at {clock(request.offer.time)} IST ·{' '}
                {request.offer.minutes} min · ₹{request.offer.fee}
              </p>
            )}
            {request.response && <p className="text">Customer response · {request.response}</p>}
            {request.phase === 'confirmed' ? (
              <b>Free visit confirmed · {request.reference}</b>
            ) : request.phase === 'declined' ? (
              <b>Request closed</b>
            ) : (
              <>
                <p className="note">
                  {request.phase === 'offered'
                    ? 'Offer sent. Refresh to see the response, or replace your offer below.'
                    : 'Propose a visit to the customer. Submitting a time lets them accept this offer.'}
                </p>
                <SlotFields item={offer} change={(v) => change({ ...offer, ...v })} />
                <Field
                  label="Visit fee in rupees"
                  type="number"
                  value={String(offer.fee)}
                  update={(v) => change({ ...offer, fee: Number(v) })}
                />
                <Field
                  label="Note for the customer"
                  max={400}
                  value={offer.note}
                  update={(note) => change({ ...offer, note })}
                />
                <div className="actions">
                  <button className="primary" disabled={busy} onClick={() => submit('offer')}>
                    Submit offer
                  </button>
                  <button className="secondary" disabled={busy} onClick={() => submit('decline')}>
                    Decline
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
