import { spawn } from 'node:child_process';
const { KN_ORIGIN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, PORT = '3210' } = process.env;
const origin = (s) => s && s.startsWith('https://') && new URL(s).origin === s;
if (!origin(KN_ORIGIN) || !origin(SUPABASE_URL) || !SUPABASE_SERVICE_ROLE_KEY || !SUPABASE_ANON_KEY) {
  throw Error('Configure the HTTPS origin and all Supabase variables before starting the cloud pilot.');
}
const next = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '-H', '0.0.0.0', '-p', PORT],
  { stdio: 'inherit' },
);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => next.kill(sig));
next.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
