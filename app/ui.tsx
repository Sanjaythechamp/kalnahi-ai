function mark() {
  return `<svg width="34" height="34" viewBox="0 0 40 40" aria-hidden="true">
<path fill="#6f54f7" d="M18 39C-3 36-3 12 13 3c7-4 13 4 8 11Q9 29 18 39"/>
<path fill="#2763ed" d="M9 32Q15 9 32 6c10-1 10 12-1 15Q16 24 9 32"/>
<path fill="#44b7fc" d="M13 30Q25 18 35 29c6 8-4 13-11 8Z"/>
</svg>`;
}

import { useEffect, useRef, type ReactNode } from 'react';
import { X, ChevronRight, Check, Mail, Calendar, ListChecks, Droplet, MessageCircle, Clapperboard } from 'lucide-react';
import {
  pretty,
  clock,
  addDays,
  dayIST,
  start,
  scheduled,
  type Action,
  type Item,
  labels,
  reelParts,
} from '../lib/core';
import { canRing, ringPhase } from '../lib/ring';
export function Brand() {
  return (
    <span className="brand">
      <span dangerouslySetInnerHTML={{ __html: mark() }} />
      <span>
        kalNahi <b>AI</b>
      </span>
    </span>
  );
}
export function Modal({
  title,
  onClose,
  children,
  voice = false,
  side = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  voice?: boolean;
  side?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [title]);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={voice ? 'voice' : side ? 'drawer' : ''}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="bar">
        {voice ? <Brand /> : <h2>{title}</h2>}
        <button type="button" onClick={onClose} className="icon" aria-label="Close">
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Symbol({ kind, done = false }: { kind: Action['kind']; done?: boolean }) {
  const shape = {
    task: <ListChecks />,
    event: <Calendar />,
    service: <Droplet />,
    email: <Mail />,
    whatsapp: <MessageCircle />,
    instagram: <Clapperboard />,
  };
  return (
    <span
      className={
        'tone ' + (done ? 'green' : { task: 'green', event: 'rose', email: 'purple', service: '', whatsapp: 'green', instagram: 'rose' }[kind])
      }
    >
      {done ? <Check /> : shape[kind]}
    </span>
  );
}
export function summary(i: Item) {
  if (i.status === 'uncertain') return 'Check Google before retrying';
  if (i.status === 'done') return 'Completed';
  if (i.status === 'booked')
    return pretty(i.date) + ' · ' + clock(i.time) + (i.remote ? ' · Google Calendar' : ' · Local calendar');
  if (i.kind === 'service')
    return {
      offered: 'New offer to review',
      pending: 'Waiting for a time',
      declined: 'Request declined',
      countered: 'Counteroffer sent',
      confirmed: 'Visit confirmed',
    }[i.service?.phase || 'pending'];
  const when = i.date && i.time ? 'Send ' + pretty(i.date) + ' · ' + clock(i.time) + ' · ' : '';
  if (i.kind === 'email')
    return i.status === 'sent' ? 'Sent · Waiting for a reply' : when + 'Draft · ' + i.recipient;
  if (i.kind === 'instagram')
    return i.status === 'sent' ? 'Instagram · Marked sent by you' : when + (reelParts(i.details).link ? 'Reel' : 'Instagram message') + ' for @' + i.recipient;
  if (i.kind === 'whatsapp')
    return i.status === 'sent' ? 'WhatsApp · Marked sent by you' : when + 'WhatsApp draft · ' + i.recipient;
  // A task kalNahi will call about, or already called about without an answer.
  if (canRing(i))
    return (
      (ringPhase(i, Date.now()) === 'missed' ? 'No answer · ' : '') +
      pretty(i.date) + ' · ' + clock(i.time) + ' · kalNahi will call'
    );
  return i.due ? 'Follow up ' + pretty(i.due) : labels[i.kind];
}
export function Rows({ items, open }: { items: Item[]; open: (i: Item) => void }) {
  return (
    <div className="card">
      {items.length ? (
        items.map((t) => (
          <button key={t.id} className="row" onClick={() => open(t)}>
            <Symbol kind={t.kind} done={t.status === 'done'} />
            <div>
              <h3>{t.title}</h3>
              <small>{summary(t)}</small>
            </div>
            <ChevronRight className="i" />
          </button>
        ))
      ) : (
        <p className="empty">No tasks here yet.</p>
      )}
    </div>
  );
}
export function Schedule({
  date,
  items,
  select,
  open,
}: {
  date: string;
  items: Item[];
  select: (date: string) => void;
  open: (i: Item) => void;
}) {
  const first = addDays(date, -((new Date(date + 'T12:00Z').getUTCDay() + 6) % 7));
  const list = items.filter((t) => scheduled(t) && t.date === date).sort((a, b) => start(a) - start(b));
  return (
    <div className="card">
      <div className="datebar">
        {Array.from({ length: 7 }, (_, i) => {
          const d = addDays(first, i);
          return (
            <button
              key={d}
              aria-pressed={date === d}
              className={'date ' + (d === dayIST() ? 'today' : '')}
              onClick={() => select(d)}
              aria-label={pretty(d)}
            >
              {pretty(d, { weekday: 'short' })}
              <span>{Number(d.slice(-2))}</span>
            </button>
          );
        })}
      </div>
      <div className="eventList">
        {list.length ? (
          list.map((i) => (
            <button className="event" key={i.id} onClick={() => open(i)}>
              <time>{clock(i.time)}</time>
              <i style={{ background: i.kind === 'service' ? 'var(--mint)' : 'var(--violet)' }} />
              <div>
                <b>{i.title}</b>
                <small>
                  {i.minutes} min · {i.remote ? 'Google Calendar' : 'Local calendar'}
                </small>
              </div>
            </button>
          ))
        ) : (
          <div className="empty">
            <Calendar />
            <p>No blocks on your local calendar.</p>
          </div>
        )}
      </div>
    </div>
  );
}
export function download(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
