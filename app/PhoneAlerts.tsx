'use client';

import { useEffect, useState } from 'react';
import { inShell, openPhoneSetting, phoneStatus, testCall, type PhoneStatus } from './native';

// Only in the Android app: shows whether this phone lets kalNahi remind and ring while the app is closed,
// leads to the phone setting behind each problem, and runs a test call.
const checks: { key: 'notifications' | 'callChannel' | 'battery' | 'fullScreen' | 'exact'; ok: string; bad: string; open: Parameters<typeof openPhoneSetting>[0] }[] = [
  { key: 'notifications', ok: 'Notifications are allowed', bad: 'Notifications are blocked, so nothing can show', open: 'notifications' },
  { key: 'callChannel', ok: 'Calls may ring and pop up', bad: 'The “kalNahi calls” notification type is silenced', open: 'notifications' },
  { key: 'battery', ok: 'Battery saving does not hold kalNahi back', bad: 'Battery saving can stop reminders while the app is closed', open: 'battery' },
  { key: 'fullScreen', ok: 'The call may show over the lock screen', bad: 'The call may not show over the lock screen', open: 'fullScreen' },
  { key: 'exact', ok: 'Alarms fire on time', bad: 'Alarms may fire late', open: 'exact' },
];
// These makers also stop a closed app unless it is allowed to start by itself. Android gives no way to read that.
const strict = /xiaomi|redmi|poco|oppo|realme|vivo|iqoo|oneplus|huawei|honor|tecno|infinix/i;

export function PhoneAlerts() {
  const [status, setStatus] = useState<PhoneStatus>();
  const [note, setNote] = useState('');
  const [showLog, setShowLog] = useState(false);
  const load = () => void phoneStatus().then(setStatus, () => {});
  useEffect(() => {
    if (!inShell()) return;
    load();
    // Coming back from the phone's settings shows the new state.
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  if (!inShell()) return null;
  if (!status)
    return (
      <section className="stack phone-alerts">
        <h3>Phone alerts</h3>
        <small>This copy of the app is older than the check. Install the newest kalNahi app to see it.</small>
      </section>
    );
  const time = (ms: number) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return (
    <section className="stack phone-alerts">
      <h3>Phone alerts</h3>
      <small>Reminders and calls while kalNahi is closed or the phone is locked.</small>
      <ul>
        {checks.map((c) => (
          <li key={c.key} className={status[c.key] ? 'ok' : 'bad'}>
            <span>{status[c.key] ? '✓ ' + c.ok : '✕ ' + c.bad}</span>
            {!status[c.key] && (
              <button type="button" className="link" onClick={() => void openPhoneSetting(c.open)}>
                Fix
              </button>
            )}
          </li>
        ))}
        {strict.test(status.maker) && (
          <li className="warn">
            <span>
              {status.maker} phones also need Autostart turned on for kalNahi, and battery set to “No restrictions”. Swiping the app
              away from recent apps can cancel its alarms on these phones.
            </span>
            <button type="button" className="link" onClick={() => void openPhoneSetting('app')}>
              Open
            </button>
          </li>
        )}
      </ul>
      <small>
        {status.alarms
          ? status.alarms + (status.alarms === 1 ? ' reminder is' : ' reminders are') + ' set on this phone' + (status.next ? ', the next at ' + time(status.next) : '') + '.'
          : 'No reminder is set on this phone. Add a date and a time to a task and keep “Call me if I miss this” on.'}
      </small>
      <button
        type="button"
        className="secondary"
        onClick={() =>
          void testCall()?.then(
            () => {
              setNote('Test set. Close the app and lock the phone now: a reminder comes in 15 seconds and a call in 30.');
              load();
            },
            () => setNote('The test could not be set.'),
          )
        }
      >
        Test a call
      </button>
      {note && (
        <p className="info status" role="status">
          {note}
        </p>
      )}
      <button type="button" className="link" onClick={() => (setShowLog(!showLog), load())}>
        {showLog ? 'Hide' : 'Show'} what the phone did
      </button>
      {showLog && <pre className="phone-log">{status.log.length ? status.log.slice().reverse().join('\n') : 'Nothing yet.'}</pre>}
    </section>
  );
}
