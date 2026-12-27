import { addDays, pretty, type Item } from './core.ts';

const when = (i: Item) => (i.date || '9999') + ' ' + i.time;

/** Open tasks whose title contains the search, soonest first and undated last. */
export function homeList(items: Item[], search: string): Item[] {
  const words = search.trim().toLowerCase();
  return items
    .filter((i) => i.status !== 'done' && i.title.toLowerCase().includes(words))
    .sort((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0));
}

export function dayLabel(date: string, today: string): string {
  if (!date) return '';
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  if (date === addDays(today, -1)) return 'Yesterday';
  return pretty(date);
}

/** Recording time as minutes and seconds. */
export function clockOf(seconds: number): string {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

/** Why a clip cannot be sent, or an empty string. */
export function clipProblem(size: number, recorded: boolean): string {
  if (!size && recorded) return 'That was too short. Tap the microphone and speak.';
  return size && size <= 5242880 ? '' : 'Choose a nonempty clip under 5 MB.';
}

/** Adds what was heard to what is already typed, within the text box's limit. */
export function joinSpoken(existing: string, heard: string): string {
  return [existing.trim(), heard.trim()].filter(Boolean).join(' ').slice(0, 1600);
}
