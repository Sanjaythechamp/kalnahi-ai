'use client';
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Brand } from '../ui';
import shots from './shots.json';

// Each chapter is one real screen of the app. A numbered box on the picture and the line with the same number
// explain one control; choosing either marks the other. The boxes are measured from the app when the pictures are taken.
type Shot = { width: number; height: number; spots: Record<string, number[]> };
type Chapter = { id: keyof typeof shots; title: string; intro: string; spots: [key: string, name: string, text: string][]; after?: string[] };

const chapters: Chapter[] = [
  {
    id: 'home',
    title: 'The home screen',
    intro: 'This is what you see when you open kalNahi. Your tasks are in the middle. You add new ones from the bottom.',
    spots: [
      ['menu', 'Menu', 'Quick actions: write an email, block time, save contacts. A red dot means something is waiting for you.'],
      ['guide', 'Guide', 'Opens this guide. It is always here if you forget something.'],
      ['settings', 'Settings', 'Your name, language, reminder voice and connections.'],
      ['search', 'Search tasks', 'Type a word to find a task.'],
      ['task', 'A task', 'Tap a task to see it, change its time or mark it complete. “kalNahi will call” means you get a call at that time.'],
      ['mic', 'Speak a task', 'Tap, say what you need, and tap again to stop. For example: “Remind me to call the plumber at 6 PM.”'],
      ['type', 'Type a task', 'Write what you want to do in your own words, then press Enter.'],
      ['tabs', 'Tabs', 'Today, Chat, Tasks, Calendar and Patterns. Tasks shows everything; Calendar shows it by day.'],
    ],
  },
  {
    id: 'review',
    title: 'Add a task and create it',
    intro: 'After you speak or type, kalNahi shows a plan. Nothing is saved until you press Create task.',
    spots: [
      ['action', 'One action', 'Each line is one thing kalNahi will create. Tap it to change the title, time or text.'],
      ['remove', 'Remove', 'Takes this one action out of the plan.'],
      ['add', 'Add action', 'Add another task, email or calendar block to the same plan.'],
      ['approve', 'Create task', 'Saves everything in the plan. Tasks with a time will remind you.'],
      ['discard', 'Discard plan', 'Throws the whole plan away. Nothing is saved.'],
    ],
  },
  {
    id: 'task',
    title: 'Open a task',
    intro: 'Tap any task to see this screen.',
    spots: [
      ['email', 'Open the email', 'Shown on a reminder to send an email. It takes you to the email that is ready to send.'],
      ['when', 'Date and time', 'Change when you want to be reminded.'],
      ['done', 'Mark complete', 'Press this when the work is finished. The reminder stops.'],
    ],
  },
  {
    id: 'call',
    title: 'When kalNahi calls you',
    intro: 'If you do not respond to a reminder, kalNahi rings on your screen like a phone call. Keep the app open in a tab for this to work.',
    spots: [
      ['answer', 'Answer', 'Start talking with kalNahi about this task. Allow the microphone when your browser asks.'],
      ['snooze', 'Snooze', 'Ask kalNahi to call again a little later.'],
      ['decline', 'Decline', 'Stop this call. The task stays in your list.'],
    ],
    after: [
      'In the call, kalNahi speaks first. Wait until it finishes, then speak. It listens after every answer.',
      'Say “I have done it” and it marks the task complete. Say “remind me in one hour” and it moves the reminder.',
      'To write an email in the call, say “I need to send an email to …” and tell it what to say. Say “improve it” for better wording and “read it to me” to hear it.',
      'The email appears on the call screen marked “Not saved yet”. It is saved only after you say “yes”. If you agreed a reminder time, the reminder is made at the same moment.',
      'Say “open Gmail” and an Open Gmail button appears with the email filled in. You press Send yourself. Nothing is ever sent from a call.',
    ],
  },
  {
    id: 'email',
    title: 'Write an email and improve it with AI',
    intro: 'Open the menu and choose Draft email, or open an email in your list and press Edit draft.',
    spots: [
      ['to', 'Email address', 'Who the email goes to.'],
      ['subject', 'Subject', 'The subject line of the email.'],
      ['message', 'Message', 'Write it roughly, in your own words. Short notes are fine.'],
      ['improve', 'Improve with AI', 'Rewrites your message so it is clear and polite. It keeps your meaning and adds no new facts. Read it, and press Undo if you liked yours better.'],
      ['save', 'Save draft', 'Keeps the email in your list. You can then open it in your email app and send it.'],
    ],
  },
  {
    id: 'menu',
    title: 'The menu',
    intro: 'Tap the three lines at the top left to open it.',
    spots: [
      ['input', 'Needs your input', 'Things that are waiting for you, with a Review button.'],
      ['draft', 'Draft email', 'Start a new email. You can also draft a WhatsApp message or block time in your calendar.'],
      ['contacts', 'Contacts', 'Save a number or email once. After that you only say the name.'],
      ['guide', 'App guide', 'Opens this guide.'],
    ],
  },
  {
    id: 'settings',
    title: 'Settings',
    intro: 'Tap the round button with your initial at the top right.',
    spots: [
      ['voice', 'Reminder voice style', 'Choose how reminders sound: Mom, Friend, Father and more, or Off.'],
      ['alerts', 'Alerts', 'Press “Enable alerts” so your browser can show a reminder even when you are in another tab.'],
      ['language', 'Language', 'Hinglish, Hindi or English. kalNahi speaks and writes in the language you choose.'],
    ],
  },
];

export default function Guide() {
  const [chosen, choose] = useState<Record<string, string>>({});
  return (
    <div className="guide">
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
        <h1>How to use kalNahi AI</h1>
        <p className="guide-lead">
          kalNahi remembers your tasks and calls you when they are due. Each picture below is a real screen of the app.
          Tap a number on a picture to see what that button does.
        </p>
        <nav className="guide-jump" aria-label="Chapters">
          {chapters.map((c, i) => (
            <a key={c.id} href={'#' + c.id}>
              {i + 1}. {c.title}
            </a>
          ))}
        </nav>
        {chapters.map((c, n) => {
          const shot: Shot = shots[c.id];
          const spots = c.spots.filter(([key]) => shot.spots[key]);
          const active = chosen[c.id] ?? spots[0]?.[0];
          return (
            <section key={c.id} id={c.id} className="guide-chapter">
              <div className="guide-shot" style={{ aspectRatio: shot.width + ' / ' + shot.height }}>
                <img src={'/guide/' + c.id + '.webp'} alt={'The kalNahi screen: ' + c.title} width={shot.width} height={shot.height} loading={n ? 'lazy' : undefined} />
                {spots.map(([key, name], i) => {
                  const [x, y, w, h] = shot.spots[key];
                  return (
                    <button
                      key={key}
                      className="guide-spot"
                      aria-pressed={active === key}
                      aria-label={i + 1 + '. ' + name}
                      style={{ left: x + '%', top: y + '%', width: w + '%', height: h + '%' }}
                      onClick={() => choose((was) => ({ ...was, [c.id]: key }))}
                    >
                      <b>{i + 1}</b>
                    </button>
                  );
                })}
              </div>
              <div className="guide-text">
                <p className="guide-step">Part {n + 1}</p>
                <h2>{c.title}</h2>
                <p>{c.intro}</p>
                <ol>
                  {spots.map(([key, name, text], i) => (
                    <li key={key}>
                      <button aria-pressed={active === key} onClick={() => choose((was) => ({ ...was, [c.id]: key }))}>
                        <b>{i + 1}</b>
                        <span>
                          <strong>{name}</strong>
                          {text}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
                {c.after && (
                  <ul>
                    {c.after.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          );
        })}
        <p className="guide-end">
          <a className="primary" href="/">
            Open kalNahi
          </a>
        </p>
      </main>
    </div>
  );
}
