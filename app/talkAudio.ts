// Sound for a kalNahi call in the browser: the ringtone, and recording one spoken turn.

type Context = typeof AudioContext;
const audioContext = () =>
  new (window.AudioContext || (window as unknown as { webkitAudioContext: Context }).webkitAudioContext)();

// A repeating two-tone ring made with oscillators, so no audio file is needed. Returns the stop function.
export function ringtone(): () => void {
  try {
    const context = audioContext();
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(context.destination);
    const tones = [440, 480].map((hz) => {
      const tone = context.createOscillator();
      tone.frequency.value = hz;
      tone.connect(gain);
      tone.start();
      return tone;
    });
    const burst = () => {
      const t = context.currentTime;
      for (const at of [0, 0.6]) {
        gain.gain.setValueAtTime(0.16, t + at);
        gain.gain.setValueAtTime(0, t + at + 0.4);
      }
    };
    burst();
    const timer = setInterval(burst, 3000);
    void context.resume().catch(() => {});
    return () => {
      clearInterval(timer);
      tones.forEach((tone) => tone.stop());
      void context.close().catch(() => {});
    };
  } catch {
    return () => {};
  }
}

// A short two-note chime for a reminder. Silent when the browser has not yet allowed sound.
export function chime() {
  try {
    const context = audioContext();
    const t = context.currentTime;
    [880, 1175].forEach((hz, n) => {
      const tone = context.createOscillator();
      const gain = context.createGain();
      const at = t + n * 0.18;
      tone.type = 'sine';
      tone.frequency.value = hz;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.22, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.6);
      tone.connect(gain).connect(context.destination);
      tone.start(at);
      tone.stop(at + 0.65);
    });
    void context.resume().catch(() => {});
    setTimeout(() => void context.close().catch(() => {}), 1500);
  } catch {
    // The reminder still shows without sound.
  }
}

// Records one utterance. Resolves with the clip once the speaker has gone quiet, or with null
// when nobody spoke. Rejects when the microphone cannot be used.
export async function listenOnce(opts: {
  maxMs: number;
  idleMs: number;
  quietMs: number;
  signal: AbortSignal;
  muted: () => boolean;
}): Promise<File | null> {
  if (opts.signal.aborted) return null;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
    throw new Error('This browser cannot record audio.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  // The microphone must never stay open after the call has ended or the recorder failed to start.
  const release = () => stream.getTracks().forEach((t) => t.stop());
  if (opts.signal.aborted) {
    release();
    return null;
  }
  let context: AudioContext, meter: AnalyserNode, recorder: MediaRecorder;
  try {
    context = audioContext();
    meter = context.createAnalyser();
    meter.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(meter);
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  } catch (e) {
    release();
    throw e;
  }
  const samples = new Uint8Array(meter.fftSize);
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size) parts.push(e.data);
  };
  return new Promise((resolve) => {
    let began = performance.now();
    let spoke = 0,
      lastLoud = 0,
      settled = false;
    const finish = (keep: boolean) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      opts.signal.removeEventListener('abort', abort);
      const close = () => {
        release();
        void context.close().catch(() => {});
        resolve(
          keep && parts.length ? new File(parts, 'turn', { type: recorder.mimeType.split(';')[0] }) : null,
        );
      };
      if (recorder.state === 'inactive') close();
      else {
        recorder.onstop = close;
        recorder.stop();
      }
    };
    const abort = () => finish(false);
    opts.signal.addEventListener('abort', abort);
    recorder.start();
    const timer = setInterval(() => {
      meter.getByteTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += ((s - 128) / 128) ** 2;
      const now = performance.now();
      // Time spent muted is not silence: the wait for speech starts when the owner unmutes.
      if (opts.muted() && !spoke) began = now;
      if (!opts.muted() && Math.sqrt(sum / samples.length) > 0.035) {
        if (!spoke) spoke = now;
        lastLoud = now;
      }
      if (!spoke && now - began > opts.idleMs) finish(false);
      else if (spoke && (now - lastLoud > opts.quietMs || now - spoke > opts.maxMs)) finish(true);
    }, 100);
  });
}
