// Run with node --env-file-if-exists=.env.local scripts/check-sarvam.mts --live
import { parseArgs } from 'node:util';
import { readFile, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { DisplayError, reason, transcribe, startExtract, pollExtract } from '../lib/sarvam.ts';

async function sample(path: string, types: Record<string, string>) {
  const extension = extname(path).toLowerCase();
  const type = types[extension];
  const info = await stat(path).catch(() => undefined);
  if (!type || !info?.isFile() || !info.size || info.size > 5 * 1024 * 1024) {
    throw new DisplayError('Use a supported local sample file up to 5 MB.');
  }
  return new File([new Uint8Array(await readFile(path))], 'sample' + extension, { type });
}

async function check() {
  const { values } = parseArgs({
    options: { live: { type: 'boolean' }, audio: { type: 'string' }, document: { type: 'string' } },
  });
  if (!values.live) {
    console.log(
      'No requests sent. Use --live for a paid planning check. Optional --audio clip.wav (under 30s) and --document redacted.pdf upload the selected files to Sarvam.',
    );
    return;
  }
  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) throw new DisplayError('Set SARVAM_API_KEY in the environment or .env.local first.');
  const audio =
    values.audio !== undefined &&
    (await sample(values.audio, {
      '.wav': 'audio/wav',
      '.webm': 'audio/webm',
      '.ogg': 'audio/ogg',
      '.m4a': 'audio/mp4',
      '.mp3': 'audio/mpeg',
    }));
  const document =
    values.document !== undefined &&
    (await sample(values.document, {
      '.pdf': 'application/pdf',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
    }));
  const plan = await reason(key, 'priya@example.com ko meeting ka follow-up email draft karo.', [], {
    name: 'Test',
    language: 'Hinglish',
  });
  const draft = plan.actions[0];
  if (
    plan.actions.length !== 1 ||
    draft?.kind !== 'email' ||
    draft.recipient !== 'priya@example.com' ||
    !draft.details.trim()
  ) {
    throw new DisplayError('The live planner did not return the expected draft.');
  }
  console.log('PASS · Sarvam 105B returned an email draft. No email was sent.');
  if (audio) {
    await transcribe(key, audio);
    console.log('PASS · Saaras returned a non-empty transcript.');
  }
  if (document) {
    const id = await startExtract(key, document);
    for (let attempt = 0; attempt < 24; attempt++) {
      await delay(5000);
      const result = await pollExtract(key, id);
      if (result.fields?.length) {
        if (result.partial) throw new DisplayError('Document AI returned a partial result.');
        console.log('PASS · Document AI extracted fields.');
        return;
      }
    }
    throw new DisplayError('Document AI is still processing. Check the job before submitting again.');
  }
}

check().catch((error: unknown) => {
  console.error(
    error instanceof DisplayError
      ? error.message
      : 'Check arguments, sample access and network connectivity.',
  );
  process.exitCode = 1;
});
