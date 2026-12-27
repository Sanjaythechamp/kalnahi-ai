import { useState } from 'react';
import { LoaderCircle, Mic } from 'lucide-react';
import { clock, type Item } from '../lib/core';
import { dayLabel, homeList } from '../lib/home';
import { summary } from './ui';
import type { RecorderState } from './useRecorder';

export const micLabels: Record<RecorderState, string> = {
  idle: 'Speak a task',
  requesting: 'Waiting for microphone',
  live: 'Stop recording',
  loading: 'Transcribing…',
};

export default function Home({
  items,
  today,
  open,
  recording,
  busy,
  onVoice,
}: {
  items: Item[];
  today: string;
  open: (i: Item) => void;
  recording: RecorderState;
  busy: boolean;
  onVoice: () => void;
}) {
  const [search, find] = useState('');
  const list = homeList(items, search);
  return (
    <section className="home">
      <h1 className="sr">Your tasks</h1>
      <input
        type="search"
        aria-label="Search tasks"
        placeholder="Search tasks"
        value={search}
        onChange={(e) => find(e.target.value)}
      />
      {list.map((i) => (
        <button className="taskcard" key={i.id} onClick={() => open(i)}>
          <h3>{i.title}</h3>
          <small>{summary(i)}</small>
          {(i.time || i.date) && (
            <span className="when">
              <span>{clock(i.time)}</span>
              <span>{dayLabel(i.date, today)}</span>
            </span>
          )}
        </button>
      ))}
      {!list.length && (
        <p className="nothing">
          {search.trim()
            ? `No task matches “${search.trim()}”.`
            : 'Nothing to do yet. Tap the microphone and say what you need, or type it below.'}
        </p>
      )}
      <p className="promise">Nothing is sent without your approval</p>
      {/* aria-disabled keeps the keyboard focus here, so the same key that started recording stops it. */}
      <button
        className="micfab"
        aria-label={micLabels[recording]}
        aria-pressed={recording === 'live'}
        aria-disabled={recording === 'requesting' || recording === 'loading'}
        disabled={busy}
        onClick={onVoice}
      >
        {recording === 'loading' ? <LoaderCircle className="spin" /> : <Mic />}
      </button>
    </section>
  );
}
