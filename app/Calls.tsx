'use client';
import { useState } from 'react';
import { readCallBackup } from '../lib/calls';
export { isCallReviewRequest } from '../lib/calls';

type Snapshot = ReturnType<typeof readCallBackup> & { filename: string };

export function useCallReview() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [handled, setHandled] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);

  async function importFile(file: File) {
    setError('');
    setReading(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Choose a calls XML file up to 5 MB.');
      const summary = readCallBackup(await file.text());
      setSnapshot({ ...summary, filename: file.name });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read this file.');
    } finally {
      setReading(false);
    }
  }
  function markCalled(number: string, time: number) {
    setHandled((old) => ({ ...old, [number]: time }));
  }
  return { snapshot, handled, error, reading, importFile, markCalled };
}

const localTime = (time: number) =>
  new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function Calls({ review }: { review: ReturnType<typeof useCallReview> }) {
  const { snapshot, handled, error, reading } = review;
  const pending = snapshot?.callbacks.filter((call) => (handled[call.number] || 0) < call.time) || [];
  const [limit, setLimit] = useState(25);
  return (
    <div className="stack">
      <p>
        Choose an Android call-history XML file from SMS Backup &amp; Restore. Your call history stays in this
        tab until you reload.
      </p>
      <label className="field">
        {snapshot ? 'Check a newer call history' : 'Choose call history'}
        <input
          type="file"
          accept=".xml,text/xml,application/xml"
          disabled={reading}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) {
              setLimit(25);
              void review.importFile(file);
            }
          }}
        />
      </label>
      {reading && <p role="status">Reading call history…</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {snapshot && (
        <>
          <p className="note">
            Showing {snapshot.filename}
            {snapshot.backupTime
              ? ' · Backup from ' + localTime(snapshot.backupTime)
              : snapshot.latest
                ? ' · Latest call ' + localTime(snapshot.latest)
                : ''}
          </p>
          <h3 aria-live="polite">
            {pending.length
              ? pending.length + (pending.length === 1 ? ' number to call back' : ' numbers to call back')
              : 'No known numbers left to call back in this file'}
          </h3>
          {snapshot.unidentified > 0 && (
            <p>
              {snapshot.unidentified} missed {snapshot.unidentified === 1 ? 'call had' : 'calls had'} no
              available callback number.
            </p>
          )}
          {pending.slice(0, limit).map((call) => (
            <div key={call.number} className="card pad stack">
              <strong>{call.name || call.number}</strong>
              {call.name && <span>{call.number}</span>}
              <small>
                {call.count} missed {call.count === 1 ? 'call' : 'calls'} · Last missed {localTime(call.time)}
              </small>
              <div className="actions">
                <a className="bluebtn" href={'tel:' + call.number}>
                  Call back
                </a>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => review.markCalled(call.number, call.time)}
                >
                  Mark called back
                </button>
              </div>
            </div>
          ))}
          {pending.length > limit && (
            <button type="button" className="secondary" onClick={() => setLimit(limit + 25)}>
              Show more numbers
            </button>
          )}
        </>
      )}
    </div>
  );
}
