function mark() {
  return `<svg width="34" height="34" viewBox="0 0 40 40" aria-hidden="true">
<path fill="#6f54f7" d="M18 39C-3 36-3 12 13 3c7-4 13 4 8 11Q9 29 18 39"/>
<path fill="#2763ed" d="M9 32Q15 9 32 6c10-1 10 12-1 15Q16 24 9 32"/>
<path fill="#44b7fc" d="M13 30Q25 18 35 29c6 8-4 13-11 8Z"/>
</svg>`;
}
// A continuous series of fine contours makes a translucent, slowly turning voice orb.
function orb(id: string) {
  const curve = (n: number) =>
    Array.from({ length: 62 }, (_, k) => {
      const q = k / 61,
        s = 4 * Math.sin(q * 4);
      return `<path d="M-5 ${102 + q * 143} Q${68 + q * 43} ${12 + q * 248} ${155 + s} ${117 + q * 65} T315 ${47 + q * 102}" opacity="${0.06 + Math.pow(Math.sin(q * 6), 6) * 0.23}" stroke="white" stroke-width="${n}"/>`;
    }).join('');
  return `<svg viewBox="0 0 300 300" aria-hidden="true"><defs>
 <clipPath id="clip${id}"><circle cx="150" cy="150" r="116"/></clipPath>
 <linearGradient id="body${id}" x2=".75" y2="1"><stop stop-color="#b0fbff"/><stop offset=".23" stop-color="#65c4ff"/><stop offset=".44" stop-color="#5272fa"/><stop offset=".62" stop-color="#8052fa"/><stop offset=".87" stop-color="#f9bdf6"/><stop offset="1" stop-color="#fffbee"/></linearGradient>
 <linearGradient id="blue${id}" x1="0" y1="0" x2=".95" y2=".52"><stop stop-color="white"/><stop offset=".23" stop-color="#34dffe"/><stop offset=".66" stop-color="#2834f0"/><stop offset="1" stop-color="#b073ff"/></linearGradient>
 <linearGradient id="pink${id}" x2=".18" y2="1"><stop stop-color="#ffd3ff"/><stop offset=".45" stop-color="#ffb7ef"/><stop offset=".67" stop-color="#955eff"/><stop offset="1" stop-color="#fbe5ff"/></linearGradient>
 <radialGradient id="rim${id}"><stop offset=".62" stop-color="white" stop-opacity="0"/><stop offset=".87" stop-color="white" stop-opacity=".17"/><stop offset=".97" stop-color="white" stop-opacity=".69"/><stop offset="1" stop-color="#d7cfff"/></radialGradient>
 <filter id="blur${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9"/></filter>
 </defs>
 <circle cx="150" cy="150" r="139" fill="none" stroke="white" opacity=".38"/>
 <circle cx="150" cy="150" r="128" fill="#fcfdff" fill-opacity=".25" stroke="white" stroke-opacity=".66"/>
 <g clip-path="url(#clip${id})">
 <circle cx="150" cy="150" r="116" fill="url(#body${id})"/>
 <g class="silk b"><path d="M8 145Q82 23 145 104T286 46L282 188C154 220 95 74 8 145" fill="url(#pink${id})"/>
 <path d="M18 117Q77 20 151 110T280 56" fill="none" stroke="#fff8fc" stroke-width="14" filter="url(#blur${id})"/>
 <path d="M0 197C110 337 155 62 304 147Q251 272 153 256T0 197" fill="url(#blue${id})"/>
 <path d="M5 204C90 299 170 64 312 146" fill="none" stroke="#cceaff" stroke-width="19" filter="url(#blur${id})"/>
 </g>
 <g class="silk"><path d="M0 150C86 0 162 273 292 65L300 190Q219 294 112 170T0 244" fill="url(#blue${id})" opacity=".71"/>
 <path d="M0 153C86 0 162 273 292 65" fill="none" stroke="#d8fbff" stroke-width="13" filter="url(#blur${id})"/>
 <path d="M3 161C83 12 150 278 298 68" fill="none" stroke="#f9ffff" stroke-width="1.9" opacity=".85"/>
 <path d="M30 177Q77 74 156 173T286 135Q218 297 111 210T30 177" fill="url(#pink${id})" opacity=".61"/>
 <g fill="none" transform="rotate(-4 150 150)">${curve(0.8)}</g></g>
 <ellipse cx="135" cy="70" rx="82" ry="21" transform="rotate(-22 135 70)" fill="white" opacity=".72" filter="url(#blur${id})"/>
 <circle cx="150" cy="150" r="116" fill="url(#rim${id})"/>
 </g><circle cx="150" cy="150" r="116" stroke="white" fill="none" stroke-width="1.4" opacity=".8"/></svg>`;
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
const globe = orb('day'),
  talk = orb('talk');
export function Orb({ onClick }: { onClick?: () => void }) {
  return onClick ? (
    <button
      type="button"
      className="orb"
      aria-label="Open voice mode"
      onClick={onClick}
      dangerouslySetInnerHTML={{ __html: globe }}
    />
  ) : (
    <div className="pearl" dangerouslySetInnerHTML={{ __html: talk }} />
  );
}
export function Modal({
  title,
  onClose,
  children,
  voice = false,
  live = false,
  side = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  voice?: boolean;
  live?: boolean;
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
      className={voice ? 'voice' + (live ? ' live' : '') : side ? 'drawer' : ''}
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
    return i.status === 'sent' ? 'Instagram · Marked sent by you' : when + 'Reel for @' + i.recipient;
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
