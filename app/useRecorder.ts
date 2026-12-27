import { useEffect, useRef, useState } from 'react';
import { clipProblem } from '../lib/home';
import { api, errorOf } from './inputs';

export type RecorderState = 'idle' | 'requesting' | 'live' | 'loading';

/** Records one short clip, or takes a file, and hands the transcript to `onText`. */
export function useRecorder(onText: (text: string) => void) {
  const [state, setState] = useState<RecorderState>('idle'),
    [elapsed, setElapsed] = useState(0),
    [error, setError] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  // State updates arrive a render late, so this is what stops a fast second tap.
  const active = useRef(false);
  // Goes up with every clip and every cancel, so a late microphone or transcript is recognised as stale.
  const clip = useRef(0);
  const heard = useRef(onText);
  useEffect(() => {
    heard.current = onText;
  });
  function release() {
    clip.current++;
    active.current = false;
    const old = recorder.current;
    recorder.current = null;
    if (!old) return;
    old.onstop = null;
    old.stream.getTracks().forEach((t) => t.stop());
  }
  useEffect(() => release, []);
  useEffect(() => {
    if (state !== 'live') return;
    const timer = setInterval(() => setElapsed((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);
  useEffect(() => {
    if (elapsed >= 28) stop();
  }, [elapsed]);
  function finish(message = '') {
    active.current = false;
    setState('idle');
    setError(message);
  }
  async function transcribe(file: File, recorded: boolean) {
    const mine = ++clip.current;
    setError('');
    setState('loading');
    try {
      const issue = clipProblem(file.size, recorded);
      if (issue) throw Error(issue);
      const form = new FormData();
      form.append('file', file);
      const { text } = await api<{ text: string }>('transcribe', form);
      if (mine !== clip.current) return;
      finish();
      heard.current(text);
    } catch (e) {
      if (mine === clip.current) finish(errorOf(e));
    }
  }
  async function start() {
    if (active.current) return;
    active.current = true;
    const mine = ++clip.current;
    setError('');
    setElapsed(0);
    setState('requesting');
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (mine !== clip.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) =>
        MediaRecorder.isTypeSupported(t),
      );
      const current = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const parts: Blob[] = [];
      current.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      current.onstop = () => {
        current.stream.getTracks().forEach((t) => t.stop());
        recorder.current = null;
        void transcribe(new File(parts, 'audio', { type: current.mimeType.split(';')[0] }), true);
      };
      current.start();
      recorder.current = current;
      setState('live');
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (mine === clip.current) finish('Microphone unavailable. Type your task below.');
    }
  }
  function stop() {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }
  function cancel() {
    release();
    finish();
  }
  function upload(file: File) {
    if (active.current) return;
    active.current = true;
    void transcribe(file, false);
  }
  return { state, elapsed, error, start: () => void start(), stop, cancel, upload };
}
