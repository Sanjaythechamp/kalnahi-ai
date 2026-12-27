// Desktop launcher for local mode: starts the server if needed and opens kalNahi in its own window.
//   node scripts/app.mjs         start (rebuilding when the code changed) and open the window
//   node scripts/app.mjs stop    stop the server this launcher started
//   node scripts/app.mjs server  start the server without opening a window
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const url = 'http://127.0.0.1:3210/';
const next = join('node_modules', 'next', 'dist', 'bin', 'next');
const state = '.kalnahi';
const pidFile = join(state, 'app.pid');
const logFile = join(state, 'app.log');

const up = async () => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
};

function newest(path) {
  if (!existsSync(path)) return 0;
  const s = statSync(path);
  if (!s.isDirectory()) return s.mtimeMs;
  return Math.max(0, ...readdirSync(path).map((f) => newest(join(path, f))));
}

function stale() {
  const build = join('.next-pilot', 'BUILD_ID');
  if (!existsSync(build)) return true;
  const built = statSync(build).mtimeMs;
  return ['app', 'lib', 'public', 'next.config.ts', 'package.json'].some((p) => newest(p) > built);
}

function browser() {
  const { ProgramFiles, LOCALAPPDATA } = process.env;
  const x86 = process.env['ProgramFiles(x86)'];
  // Chrome first: the app window then shares tasks and settings with the Chrome tab used so far.
  return [
    [ProgramFiles, 'Google/Chrome/Application/chrome.exe'],
    [x86, 'Google/Chrome/Application/chrome.exe'],
    [LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'],
    [x86, 'Microsoft/Edge/Application/msedge.exe'],
    [ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'],
  ]
    .filter(([base]) => base)
    .map(([base, rest]) => join(base, rest))
    .find(existsSync);
}

if (process.argv[2] === 'stop') {
  if (!existsSync(pidFile)) {
    console.log('No kalNahi server started by this launcher.');
  } else {
    const pid = Number(readFileSync(pidFile, 'utf8'));
    try {
      process.kill(pid);
      console.log('kalNahi server stopped.');
    } catch {
      console.log('The kalNahi server was not running.');
    }
    rmSync(pidFile);
  }
  process.exit(0);
}

if (await up()) {
  console.log('kalNahi is already running.');
} else {
  if (stale()) {
    console.log('Building kalNahi (about a minute, only after code changes)...');
    if (spawnSync(process.execPath, [next, 'build'], { stdio: 'inherit' }).status !== 0) {
      console.error('The build failed. kalNahi was not started.');
      process.exit(1);
    }
  }
  mkdirSync(state, { recursive: true });
  const log = openSync(logFile, 'w');
  const server = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', '3210'], {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
  });
  server.unref();
  writeFileSync(pidFile, String(server.pid));
  console.log('Starting kalNahi...');
  let ready = false;
  for (let i = 0; i < 60 && !(ready = await up()); i++) await new Promise((r) => setTimeout(r, 500));
  if (!ready) {
    console.error(`kalNahi did not start. See ${join(root, logFile)}`);
    process.exit(1);
  }
}

// Leaving by falling off the end, not process.exit: exiting right after a fetch trips a Node assertion on Windows.
if (process.argv[2] !== 'server') {
  // Once kalNahi is installed from Chrome it has its own taskbar icon, which can show a count of reminders.
  const installed = join(process.env.APPDATA || '', 'Microsoft/Windows/Start Menu/Programs/Chrome Apps/kalNahi AI.lnk');
  const exe = browser();
  if (existsSync(installed)) spawn('cmd', ['/c', 'start', '', installed], { detached: true, stdio: 'ignore' }).unref();
  else if (exe) spawn(exe, [`--app=${url}`], { detached: true, stdio: 'ignore' }).unref();
  else spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
}
