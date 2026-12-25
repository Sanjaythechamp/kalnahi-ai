'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReminderStyle } from '../lib/core';
import { api, errorOf } from './inputs';

export function voiceKey(owner: string, style: ReminderStyle) {
  return 'kalnahi:personal-voice:' + owner + ':' + style;
}

export async function personalAudio(sample: string, text: string, language: string) {
  const result = await api<{ audio: string }>('personal-speech', {
    sample, text, language: language === 'Hindi' || (language === 'Hinglish' && /[\u0900-\u097f]/.test(text)) ? 'hi' : 'en',
  });
  return new Audio('data:audio/wav;base64,' + result.audio);
}

async function reference(file: Blob) {
  if (file.size > 5 * 1024 * 1024) throw new Error('Use a clip smaller than 5 MB.');
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    if (decoded.duration < 3 || decoded.duration > 30.1) throw new Error('Choose 3–30 seconds of clear speech.');
    const offline = new OfflineAudioContext(1, Math.min(480000, Math.round(decoded.duration * 16000)), 16000);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const pcm = (await offline.startRendering()).getChannelData(0);
    const bytes = new Uint8Array(44 + pcm.length * 2);
    const view = new DataView(bytes.buffer);
    const label = (at: number, value: string) => bytes.set(new TextEncoder().encode(value), at);
    label(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); label(8, 'WAVE');
    label(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); label(36, 'data');
    view.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
  } finally { await context.close(); }
}

export default function PersonalVoice({ storageKey, style, language, changed }: {
  storageKey: string; style: ReminderStyle; language: string; changed: () => void;
}) {
  const [consent, allow] = useState(false);
  const [clip, choose] = useState<Blob>();
  const [clipUrl, setClipUrl] = useState('');
  useEffect(() => {
    if (!clip) { setClipUrl(''); return; }
    const url = URL.createObjectURL(clip);
    setClipUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [clip]);
  const [candidate, setCandidate] = useState('');
  const [message, status] = useState('');
  const [busy, working] = useState(false);
  const [recording, setRecording] = useState(false);
  const [saved, setSaved] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const sound = useRef<HTMLAudioElement | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    setSaved(!!localStorage.getItem(storageKey));
    return () => {
      mounted.current = false;
      sound.current?.pause();
      if (recorder.current?.state === 'recording') recorder.current.stop();
    };
  }, [storageKey]);
  function select(file?: Blob) {
    sound.current?.pause(); choose(file); setCandidate(''); status('');
  }
  async function record() {
    if (recorder.current?.state === 'recording') { recorder.current.stop(); return; }
    let stream: MediaStream | undefined;
    try {
      working(true);
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { stream.getTracks().forEach(t => t.stop()); return; }
      const rec = new MediaRecorder(stream);
      recorder.current = rec;
      const parts: Blob[] = [];
      rec.ondataavailable = e => parts.push(e.data);
      const timer = window.setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 20000);
      rec.onstop = () => {
        clearTimeout(timer); rec.stream.getTracks().forEach(t => t.stop());
        if (mounted.current) { select(new Blob(parts, { type: rec.mimeType })); setRecording(false); }
      };
      rec.start(); setRecording(true);
    } catch { stream?.getTracks().forEach(t => t.stop()); status('Microphone unavailable. You can upload a clip.'); }
    finally { working(false); }
  }
  async function preview() {
    if (!clip || !consent) return;
    working(true); status('Preparing preview…'); setCandidate('');
    try {
      const sample = await reference(clip);
      const player = await personalAudio(sample, language === 'English' ? 'Hello, this is your Kal Nahi assistant.' : 'नमस्ते, मैं आपकी कल नहीं असिस्टेंट हूँ।', language);
      if (!mounted.current) return;
      sound.current?.pause(); sound.current = player; await player.play();
      setCandidate(sample); status('Listen to the preview before saving.');
    } catch (e) { status(errorOf(e)); } finally { working(false); }
  }
  return <fieldset className="stack"><legend>{style} personal voice</legend>
    <small>Record or upload 3–30 seconds of one person speaking. The saved sample stays in this browser and goes to your Kal Nahi server for synthesis.</small>
    <label><input type="checkbox" checked={consent} disabled={busy || recording} onChange={e => { allow(e.target.checked); select(); }} /> I have the speaker’s permission to create and use this voice.</label>
    <input aria-label="Voice sample" type="file" accept="audio/*" disabled={!consent || busy || recording} onChange={e => select(e.target.files?.[0])} />
    <button type="button" disabled={!consent || busy} onClick={record}>{recording ? 'Stop recording' : 'Record a sample'}</button>
    {clipUrl && <label className="field">Listen to your recording<audio controls src={clipUrl} /></label>}
    <button type="button" disabled={!clip || !consent || busy || recording} onClick={preview}>Preview personal voice</button>
    {candidate && consent && <button type="button" onClick={() => {
      try { localStorage.setItem(storageKey, candidate); setSaved(true); select(); changed(); status('Personal voice enabled.'); }
      catch { status('Browser storage is full. Try a shorter recording.'); }
    }}>Use this voice</button>}
    {saved && <button type="button" disabled={busy || recording} onClick={() => {
      localStorage.removeItem(storageKey); setSaved(false); select(); changed(); status('Voice sample deleted.');
    }}>Delete saved voice</button>}
    {message && <small role="status">{message}</small>}
  </fieldset>;
}
