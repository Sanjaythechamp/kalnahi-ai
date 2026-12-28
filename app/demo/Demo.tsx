'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { Brand } from '../ui';
import shots from '../guide/shots.json';

// A one-minute walkthrough that plays by itself, like a video. Every scene is a real screen of the app,
// with the control being used marked on it. The pictures and the marks are the guide's.
type Scene = {
  shot: keyof typeof shots;
  spot?: string;
  title: string;
  text: string;
  // A line shown being typed, spoken or said in the call.
  line?: [kind: 'typed' | 'spoken' | 'call', text: string];
};
const scenes: Scene[] = [
  {
    shot: 'home',
    spot: 'type',
    title: 'Type what you need',
    text: 'Write it in your own words, in English, Hindi or Hinglish, and press Enter.',
    line: ['typed', 'Remind me to call the plumber at 6 PM'],
  },
  {
    shot: 'home',
    spot: 'mic',
    title: 'Or just say it',
    text: 'Tap the microphone, speak, and tap again to stop. Allow the microphone when the browser asks.',
    line: ['spoken', 'Kal subah 9 baje bijli ka bill bharna hai'],
  },
  {
    shot: 'review',
    spot: 'action',
    title: 'kalNahi makes a plan',
    text: 'It shows what it understood: the task, the day and the time. Tap the line to change anything.',
  },
  {
    shot: 'review',
    spot: 'approve',
    title: 'Press Create task',
    text: 'Nothing is saved before this. After it, the task is in your list.',
  },
  {
    shot: 'settings',
    spot: 'alerts',
    title: 'Turn on notifications',
    text: 'Open Settings from the round button at the top right and press Enable alerts. Your browser asks once: choose Allow.',
  },
  {
    shot: 'task',
    spot: 'when',
    title: 'A call is set by itself',
    text: 'Any task with a date and a time gets a call if you miss its reminder, one minute later. You can switch it off inside the task.',
  },
  {
    shot: 'call',
    spot: 'answer',
    title: 'Miss it, and kalNahi calls',
    text: 'If you do not respond to the reminder, the app rings like a phone. Press Answer. Keep kalNahi open in a tab for this.',
  },
  {
    shot: 'call',
    title: 'Talk to kalNahi',
    text: 'kalNahi speaks first and asks about the task. Just tell it what happened, in your own words.',
    line: ['call', 'Ho gaya, plumber aa raha hai'],
  },
  {
    shot: 'done',
    spot: 'task',
    title: 'kalNahi completes the task',
    text: 'It marks the task complete, asks once if you need anything else, and ends the call. Back in the app, the task shows Completed.',
    line: ['call', 'Done, I have marked it complete. Anything else?'],
  },
];
const seconds = 6;

export default function Demo() {
  const [n, go] = useState(0);
  const [playing, play] = useState(true);
  const [over, finish] = useState(false);
  const scene = scenes[n];
  const shot: {
    width: number;
    height: number;
    spots: Record<string, number[]>;
  } = shots[scene.shot];
  const box = scene.spot ? shot.spots[scene.spot] : undefined;
  const to = (i: number) => {
    finish(false);
    go(Math.max(0, Math.min(scenes.length - 1, i)));
  };
  // The time still to run in this scene, so a pause picks up where it stopped, like the bar above it.
  const left = useRef(seconds * 1000);
  useEffect(() => {
    left.current = seconds * 1000;
  }, [n, over]);
  useEffect(() => {
    if (!playing || over) return;
    const began = Date.now();
    const timer = setTimeout(() => {
      if (n < scenes.length - 1) return go(n + 1);
      play(false);
      finish(true);
    }, left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(0, left.current - (Date.now() - began));
    };
  }, [n, playing, over]);
  return (
    <div className="guide demo">
      <header>
        <div className="header">
          <a href="/" aria-label="kalNahi home">
            <Brand />
          </a>
          <a className="secondary guide-back" href="/">
            <ArrowLeft /> Back to the app
          </a>
        </div>
      </header>
      <main>
        <h1>See kalNahi in one minute</h1>
        <div className="demo-stage">
          <div className="demo-bars" aria-hidden="true">
            {scenes.map((s, i) => (
              <span key={i} className={i < n || over ? 'full' : undefined}>
                {i === n && !over && (
                  <i
                    key={n}
                    style={{
                      animationDuration: seconds + 's',
                      animationPlayState: playing ? 'running' : 'paused',
                    }}
                  />
                )}
              </span>
            ))}
          </div>
          <div className="demo-screen">
            <div className="guide-shot" style={{ aspectRatio: shot.width + ' / ' + shot.height }}>
              {/* Every screen stays loaded, so changing scene is a fade and never a blank. */}
              {(Object.keys(shots) as (keyof typeof shots)[]).map((id) => (
                <img key={id} src={'/guide/' + id + '.webp'} alt="" className={id === scene.shot ? 'on' : undefined} />
              ))}
              {box && (
                <span
                  key={n}
                  className="demo-mark"
                  style={{
                    left: box[0] + '%',
                    top: box[1] + '%',
                    width: box[2] + '%',
                    height: Math.min(box[3], 14) + '%',
                  }}
                />
              )}
            </div>
          </div>
          <div className="demo-text" key={n} aria-live="polite">
            <p className="guide-step">
              Step {n + 1} of {scenes.length}
            </p>
            <h2>{scene.title}</h2>
            <p>{scene.text}</p>
            {scene.line && (
              <p className={'demo-line ' + scene.line[0]}>
                {scene.line[0] !== 'typed' && (
                  <span className="demo-wave" aria-hidden="true">
                    <b />
                    <b />
                    <b />
                    <b />
                  </span>
                )}
                <span className="demo-words" style={{ ['--n' as string]: scene.line[1].length }}>
                  {scene.line[1]}
                </span>
              </p>
            )}
          </div>
          <div className="demo-controls">
            <button className="secondary" aria-label="Previous step" disabled={!n} onClick={() => to(n - 1)}>
              <ChevronLeft className="i" />
            </button>
            <button
              className="bluebtn"
              onClick={() => {
                if (over) to(0);
                play(over || !playing);
              }}
            >
              {over ? <RotateCcw className="i" /> : playing ? <Pause className="i" /> : <Play className="i" />}
              {over ? 'Watch again' : playing ? 'Pause' : 'Play'}
            </button>
            <button
              className="secondary"
              aria-label="Next step"
              disabled={n === scenes.length - 1}
              onClick={() => to(n + 1)}
            >
              <ChevronRight className="i" />
            </button>
          </div>
        </div>
        <p className="guide-end">
          <a className="primary" href="/">
            Open kalNahi
          </a>{' '}
          <a className="secondary" href="/guide">
            Read the full guide
          </a>
        </p>
      </main>
    </div>
  );
}
