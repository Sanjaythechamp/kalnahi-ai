type HistoryRow = {
  number: string;
  name: string;
  date: string;
  type: string;
  duration: string;
  presentation?: string;
};

export function isCallReviewRequest(text: string) {
  const query = text.trim().toLowerCase();
  if (/\b(whatsapp|e-?mail|text|message|draft|forward|send)\b/.test(query)) return false;
  const question =
    /\b(miss(?:ed)?\s*calls?|mis\s*calls?|calls?\s+(?:left|pending)|pending\s+calls?|who\s+called(?:\s+me)?|(?:anyone|someone)\s+call(?:ed)?\s+me|who\s+(?:do|should)\s+i\s+call\s+back)\b/;
  return (
    /^(?:(?:hey|please|can you|could you)[, ]+)*(?:check|show|list|review|any|is|are|do|did|what|which|who|tell|my|miss(?:ed)?\s*calls?|mis\s*calls?|pending\s+calls?)\b/.test(
      query,
    ) && question.test(query)
  );
}

export type Callback = { number: string; name: string; time: number; count: number };
export type CallSummary = {
  callbacks: Callback[];
  unidentified: number;
  latest: number;
};

function epoch(value: string) {
  const time = Number(value);
  return Number.isSafeInteger(time) && time > 0 && Number.isFinite(new Date(time).getTime()) ? time : 0;
}

// The export's dial strings may use different punctuation for the same number.
// Keep country codes as written, since inferring one could merge two callers.
function dialString(value: string) {
  const number = value.trim().replace(/[\s().-]/g, '');
  if (/^-[123]$/.test(value.trim()) || !/^\+?\d{2,15}$/.test(number)) return '';
  return number;
}

export function summarizeCalls(rows: HistoryRow[]): CallSummary {
  const ordered = rows.map((row) => ({ ...row, time: epoch(row.date) })).sort((a, b) => a.time - b.time);
  const pending = new Map<string, Callback>();
  let unidentified = 0;
  for (const row of ordered) {
    if (!row.time || !/^\d+$/.test(row.type)) {
      throw new Error('A call is missing a valid date or type. Choose a complete call-history export.');
    }
    const number = !row.presentation || row.presentation === '1' ? dialString(row.number) : '';
    if (row.type === '3') {
      if (!number) {
        unidentified++;
        continue;
      }
      const previous = pending.get(number);
      const name = ['(unknown)', 'null', 'unknown'].includes(row.name.trim().toLowerCase())
        ? ''
        : row.name.trim();
      pending.set(number, {
        number,
        name: name || previous?.name || '',
        time: row.time,
        count: (previous?.count || 0) + 1,
      });
    } else if (['1', '2'].includes(row.type) && Number(row.duration) > 0) {
      const missed = pending.get(number);
      if (missed && row.time > missed.time) pending.delete(number);
    }
  }
  return {
    callbacks: [...pending.values()].sort((a, b) => b.time - a.time),
    unidentified,
    latest: ordered.at(-1)?.time || 0,
  };
}

export function readCallBackup(text: string) {
  if (/<!DOCTYPE/i.test(text)) throw new Error('Choose a plain XML call-history export.');
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  const root = xml.documentElement;
  if (root.tagName !== 'calls' || xml.getElementsByTagName('parsererror').length) {
    throw new Error('Choose the calls XML file from SMS Backup & Restore.');
  }
  const rows = Array.from(root.children, (node) => {
    if (node.tagName !== 'call')
      throw new Error('This file contains an unexpected record. Choose a calls XML export.');
    const attr = (key: string) => node.getAttribute(key) || '';
    return {
      number: attr('number'),
      name: attr('contact_name') || attr('cached_name') || attr('name'),
      date: attr('date'),
      type: attr('type'),
      duration: attr('duration'),
      presentation: attr('presentation'),
    };
  });
  if (root.hasAttribute('count') && Number(root.getAttribute('count')) !== rows.length) {
    throw new Error('The number of calls in this file is incomplete. Choose a fresh backup.');
  }
  return { ...summarizeCalls(rows), backupTime: epoch(root.getAttribute('backup_date') || '') };
}
