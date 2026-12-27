# Central Admin, Email Registration and Restyle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Users register by email code and wait for the owner's approval; the server records and caps each user's paid AI use; the owner manages everyone at `/admin`; the whole app takes the mist and ember look, with a home screen built around the task list, a microphone button and a bottom dock.

**Architecture:** Everything stays in the one Next.js app. Supabase (reached with plain `fetch`) holds accounts plus two new tables, profiles and usage. Every paid Sarvam call already passes through `sarvam()` in `lib/sarvam.ts`, so a per-request tally there feeds one usage row per operation, written by the API route, which also enforces account state and the daily limit. The restyle is a token change in `app/globals.css`, a rebuilt home screen and a new split sign-in screen.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Zod 4, Supabase REST and Auth over `fetch`, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-27-central-admin-registration-design.md`

## Global Constraints

- Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code (`AGENTS.md`). Fonts: `app/getting-started/fonts.md`.
- No new dependencies.
- Local mode (the four cloud variables blank) must behave exactly as today: no sign-in, no profile lookups, no usage rows.
- Usage rows never contain request text, transcripts, audio, documents or model replies.
- Every admin operation is authorised on the server. The Supabase service key and the Sarvam key never reach the browser.
- Days are IST: use `dayIST()` from `lib/core.ts`.
- Money is stored in paise (integers). Default daily limit `2500`.
- Email addresses are trimmed and lower-cased before any comparison, throttle key or lookup.
- Tests: `node --test tests/*.test.mts` with `t.mock.method(globalThis, 'fetch', …)`, in the style of `tests/cloud.test.mts`. No test may reach the network.
- After every task: `npm.cmd run check` and `npm.cmd test` pass.
- The working tree already holds the owner's uncommitted changes in `README.md`, `app/api/[action]/route.ts`, `app/globals.css` and `app/page.tsx`. Do not revert them. Commit only if the owner has said to; otherwise leave the commit steps unticked.
- Exact user-facing copy is given in the tasks. Use it verbatim.

## Review Focus

1. A wrong or expired code: the user sees "That code is wrong or has expired. Request a new one." and can resend; nothing locks. (Task 3)
2. A stored sign-in that Supabase no longer accepts (revoked or already rotated in another tab): the user lands on the email step with the cookie cleared, not an error loop. (Task 4)
3. Supabase unreachable when checking today's spend: the paid call is refused with 503 "Usage could not be checked. Try again shortly."; when only the usage write fails after a successful call, the user still gets their result. (Task 5)
4. A signed-in user who closed the app before giving a name (account exists, no profile): the next sign-in resumes at the name step. (Tasks 4, 6)
5. Owner mistakes in admin: a limit below 0, above 100000 paise or not a whole number is rejected; an owner account cannot be disabled. (Task 7)

## File Structure

| File | Responsibility |
| --- | --- |
| `app/globals.css` (modify) | Colour tokens, ember glow, home, dock, sign-in and admin styles |
| `app/layout.tsx` (modify) | Font loading |
| `app/Home.tsx`, `lib/home.ts` (create) | Home screen list and its ordering and search |
| `lib/throttle.ts` (create) | In-memory sliding-window limiter |
| `lib/tally.ts` (create) | Per-request collector of Sarvam call sizes. No imports from this project |
| `lib/meter.ts` (create) | Price table, cost, usage rows, today's spend |
| `lib/profile.ts` (create) | Profiles: read, create, state, limit, last seen, owner check |
| `lib/cloud.ts` (modify) | Email code send/verify, session refresh; password sign-in removed |
| `lib/admin.ts` (create) | Admin operations and their input schema |
| `app/api/[action]/route.ts` (modify) | New actions, refresh cookie, account gate, metering, limit |
| `app/SignIn.tsx` (create) | The split sign-in screen, driven only by props |
| `app/Account.tsx` (modify) | Sign-in flow state, uses `SignIn` |
| `app/admin/page.tsx` (create) | Admin page |
| `supabase/admin.sql` (create), `supabase/cron.sql` (modify) | Tables and 90-day usage trim |
| `CLOUD-PILOT.md`, `.env.example`, `README.md` (modify) | Setup and acceptance steps |

---

### Task 1: Mist and ember look across the existing app

**Files:**
- Modify: `app/globals.css`, `app/layout.tsx`, `app/page.tsx` (lines 123 and 181 only: default theme)

**Interfaces:**
- Produces: CSS custom properties `--ember: #ff5a36`, `--accent` (the action colour, replacing blue), and the class `.glow` (the grainy ember surface). Later tasks use `.glow`, `.primary`, `.secondary`, `.field`, `.card`, `.tag`.

- [ ] **Step 1: Replace the light `:root` tokens** with: `--bg: #cfdde3`, `--bar: #cfdde3e6`, `--card: #eaf3f7`, `--ink: #11131a`, `--muted: #55616f`, `--line: #b7c8d0`, `--soft: #dde9ee`, `--active: #c3d3da`, `--blue: #11131a`, `--bluebg: #dde9ee`, `--btn: #11131a`, `--btnink: #ffffff`, `--ember: #ff5a36`, `--accent: #11131a`. Dark `:root.dark`: `--bg: #11131a`, `--bar: #11131ae6`, `--card: #1c1f29`, `--ink: #eaf3f7`, `--muted: #a4b0ba`, `--line: #2d323f`, `--soft: #1c1f29`, `--active: #2d323f`, `--blue: #eaf3f7`, `--bluebg: #2d323f`, `--btn: #eaf3f7`, `--btnink: #11131a`. Retune the mint, orange and pink pairs so each text-on-background pair reaches 4.5:1 on its theme's card colour. Ember is never used for body text on Mist (it fails contrast): it is for fills, icons and the recording strip, with Ink or white text on top.
- [ ] **Step 2: Replace hard-coded blues** (`#2663e8`, `#2764e8`, `#2864e824`, `#6e95ff`, `#749dfe4f`, `#2463de`, `#1a2f7a`). `.bluebtn`, `.bubble.mine` and the selected date become `var(--btn)` with `var(--btnink)` text; focus rings become `var(--ember)`; the meter fill and the "kalNahi will call" bar use `var(--ember)`.
- [ ] **Step 3: Add `.glow`:** a positioned layer with two or three large radial gradients of `var(--ember)` fading to transparent (for example `radial-gradient(42% 38% at 30% 22%, #ff5a36cc, transparent 70%)`), `filter: blur(40px)`, and a `::after` grain layer (inline SVG `feTurbulence` data URI, `opacity: .25`, `mix-blend-mode: overlay`, `pointer-events: none`). Give `dialog.talk` an Ink background with the glow and grain. Remove `--glass` and `.hero:before`. Nothing else gets the glow in this task.
- [ ] **Step 4: Light by default.** `app/page.tsx`: initial `cfg.dark` stays `false` at line 123, and line 181 stops reading `prefers-color-scheme` (a saved choice still wins).
- [ ] **Step 5: Type.** Load `Anek_Latin` and `Anek_Devanagari` with `next/font/google` in `app/layout.tsx` (variable, `display: 'swap'`), expose as `--font-latin` and `--font-deva`, and set `body` to `var(--font-latin), var(--font-deva), 'Segoe UI', Arial, sans-serif`. If `npm.cmd run build` cannot fetch them, remove the font loading, keep the current stack, and report it.
- [ ] **Step 6: Verify.** `npm.cmd run check`, `npm.cmd test`, `npm.cmd run build` pass. Start the app, screenshot Tasks, Chat, Calendar, Settings, a dialog and the call screen at 1280px and 390px in light, and Tasks in dark. Fix any unreadable text, any leftover blue, and any element that vanishes on its background.
- [ ] **Step 7: Commit** `app/globals.css app/layout.tsx app/page.tsx` — "Restyle kalNahi in mist and ember".

---

### Task 1B: Home screen: task list, microphone and dock

**Files:**
- Create: `app/Home.tsx`, `lib/home.ts`
- Modify: `app/page.tsx` (the `home` element near line 1035, `composer` near line 940, the header `nav` near line 2272, `menu()` Quick actions), `app/globals.css`, `app/inputs.tsx` (`Voice`: recording strip only)
- Test: `tests/home.test.mts`

**Interfaces:**
- Consumes: `Item` and `dayIST`, `pretty`, `clock` from `lib/core.ts`; `summary(i: Item)` from `app/ui.tsx`; `.glow` (Task 1).
- Produces:
  - `lib/home.ts`: `homeList(items: Item[], search: string): Item[]` — items whose status is not `done`, filtered by a case-insensitive match of `search.trim()` in the title, ordered by `date` then `time` ascending with undated items last (stable for ties).
  - `lib/home.ts`: `dayLabel(date: string, today: string): string` — `'Today'`, `'Tomorrow'`, `'Yesterday'`, otherwise `pretty(date)`; `''` for an empty date.
  - `app/Home.tsx`: `Home(props: { items: Item[]; today: string; open(i: Item): void; onVoice(): void })` — the search field, the list and the microphone button. It owns the search text and nothing else.
  - The dock is rendered by `app/page.tsx` on every page: the existing `composer()` form followed by the existing tab buttons, inside `<div className="dock">`.

- [ ] **Step 1: Write failing tests.**

```ts
test('homeList hides done tasks and puts dated ones first, soonest first', () => {
  // items: A done; B date 2026-12-29 time 09:00; C no date; D date 2026-12-28 time 18:00; E date 2026-12-28 time ''
  // homeList(items, '') ids → ['E', 'D', 'B', 'C']
});
test('homeList matches the title without regard to case or outer spaces', …   // '  PRIYA ' finds 'Email Priya'
test('dayLabel names today, tomorrow and yesterday and is empty without a date', …
```

- [ ] **Step 2: Run** `npm.cmd test` — fail.
- [ ] **Step 3: Implement `lib/home.ts`.** Run — pass.
- [ ] **Step 4: Build `app/Home.tsx`.**
  - Search: `<input type="search" aria-label="Search tasks" placeholder="Search tasks">`.
  - Each task is a `<button className="taskcard">` with the title (`h3`), `summary(i)` on one line, and a bottom row with `clock(i.time)` on the left (blank when there is no time) and `dayLabel(i.date, today)` on the right.
  - Empty list with no search: "Nothing to do yet. Tap the microphone and say what you need, or type it below." Empty with a search: "No task matches “{search}”."
  - Under the list, small: "Nothing is sent without your approval".
  - Microphone: `<button className="micfab" aria-label="Speak a task">`, 64px, Ink rounded square (radius 20px), Ember `Mic` icon, fixed above the dock, centred.
  - The page background behind Home carries `.glow`.
- [ ] **Step 5: Rework `app/page.tsx`.**
  - `home` becomes `<Home items={items} today={today} open={details} onVoice={voice} />`. Delete the old hero, modes, chips and checks markup and their now-unused imports.
  - Add the six shortcuts that were on the home screen to the top of the Quick actions section in `menu()` if they are not already there.
  - Move the tab buttons out of `<header>` into the dock. The dock is fixed to the bottom, Ink background, radius 26px 26px 0 0, with the composer on top and the tabs beneath; at 760px and wider it is 560px wide, centred, radius 26px, 16px above the bottom edge. `main` gets bottom padding so the last card clears the dock and the microphone. The composer's placeholder is "What do you want to do?" on every page; its text and icons are light on the Ink dock.
  - Remove the theme toggle from the header (it stays in Settings) so the header is: menu, brand, avatar.
- [ ] **Step 6: Recording strip.** In `Voice` (`app/inputs.tsx`), while recording show an Ember strip at the top of the capture sheet: "Listening…" on the left and the elapsed time as `m:ss` on the right, `role="status"`. Style the capture dialog as a bottom sheet (Ink, radius 26px 26px 0 0, 560px wide centred on wide screens). Its behaviour does not change.
- [ ] **Step 7: Remove dead styles** from `app/globals.css` (`.hero`, `.orb` on home, `.modes`, `.mode`, `.checks`, `.check`) once nothing uses them; keep any still used by other views.
- [ ] **Step 8: Verify.** `npm.cmd run check`, `npm.cmd test`, `npm.cmd run build`. Start the app. At 390px and 1280px: add two tasks by typing, confirm they appear as cards in order, search for one, open one, open voice capture and see the strip, switch every tab from the dock, open the menu drawer and use a shortcut. Screenshot each. Check keyboard focus is visible on the dock and the microphone, and that no card is hidden behind the dock.
- [ ] **Step 9: Commit** — "Rebuild the home screen around the task list, microphone and dock".

---

### Task 1C: Microphone records in place

Added at the owner's request after Task 1B: tapping the microphone must animate and record right there. It must not open another screen with a different icon.

**Files:**
- Create: `app/useRecorder.ts`
- Modify: `app/Home.tsx`, `app/page.tsx`, `app/inputs.tsx` (`Voice` uses the hook), `app/globals.css`, `lib/home.ts`
- Test: `tests/home.test.mts`

**Interfaces:**
- Consumes: `api`, `errorOf` from `app/inputs.tsx`; the dock and `.micfab` from Task 1B; `.livestrip` styles.
- Produces:
  - `lib/home.ts`: `clockOf(seconds: number): string` — `0` → `'0:00'`, `7` → `'0:07'`, `75` → `'1:15'`.
  - `lib/home.ts`: `joinSpoken(existing: string, heard: string): string` — trims both, joins with one space when both are non-empty, and cuts the result to 1600 characters.
  - `app/useRecorder.ts`: `useRecorder(onText: (text: string) => void): { state: 'idle' | 'requesting' | 'live' | 'loading'; elapsed: number; error: string; start(): void; stop(): void; cancel(): void; upload(file: File): void }`. It holds the recording logic that is in `Voice` today (microphone request, `MediaRecorder`, the 28 second stop, the `transcribe` call, releasing the microphone on unmount). `stop` ends the clip and transcribes it; `cancel` discards it.

- [ ] **Step 1: Write failing tests** for `clockOf` (the three values above) and `joinSpoken`: `('', '  hello ')` → `'hello'`; `('Call mum', 'at 6')` → `'Call mum at 6'`; `('x'.repeat(1599), 'yz')` has length 1600; `('Call mum', '   ')` → `'Call mum'`.
- [ ] **Step 2: Run** — fail. **Implement** both in `lib/home.ts`. Run — pass.
- [ ] **Step 3: Move the recording logic into `useRecorder`** and make `Voice` use it, with no change to what the `Voice` dialog shows or does.
- [ ] **Step 4: Record in place.** `app/page.tsx` owns one `useRecorder` whose `onText` sets the composer text to `joinSpoken(current, heard)` and focuses the text box. `Home` gets `recording: 'idle' | 'requesting' | 'live' | 'loading'` and `onVoice` toggles it:
  - idle → tap starts. When Sarvam is not connected, do not record: show the notice "Voice needs Sarvam connected. Type your task below." and focus the text box.
  - requesting → the button is disabled, label "Waiting for microphone".
  - live → the button is Ember with a white microphone and two rings that expand and fade outward from it, repeating; `aria-pressed="true"`, label "Stop recording". The dock shows the Ember strip above the text box: "Listening…" and `clockOf(elapsed)`. Tapping the button, or 28 seconds, stops and transcribes. Escape cancels and discards the clip.
  - loading → the button shows a spinner and is disabled; the strip reads "Transcribing…".
  - then → the heard words are in the text box, focused, for the user to correct and send. Nothing is sent automatically.
  - An error shows in the dock where the busy line goes, `role="alert"`: the hook's message. For a missing microphone use "Microphone unavailable. Type your task below."
  - Leaving the Home page while recording cancels it.
  - With `prefers-reduced-motion: reduce` the rings do not animate: the button keeps a still Ember ring.
- [ ] **Step 5: The other voice entry points.** Submitting the empty text box and the composer's voice button also start recording in place (go to Home first if on another page). The old `Voice` dialog stays only for uploading a clip: reach it from the add sheet (`view('add')`) as a row "Upload a voice clip". Remove its Record button and Orb so it no longer shows a second microphone screen; keep upload, transcript review and "Type instead".
- [ ] **Step 6: Verify.** `npm.cmd run check`, `npm.cmd test`, the build check. On the preview at 390px and 1280px, light and dark, with `/api/transcribe` stubbed and the microphone faked: tap, see the rings and the strip count up, tap to stop, see the words land in the text box; cancel with Escape; deny the microphone and read the error; turn on reduced motion and see no animation. Check keyboard: the button is reachable and its state is announced.
- [ ] **Step 7: Commit** — "Record from the microphone button in place".

---

### Task 2: Limiter, profiles and schema

**Files:**
- Create: `lib/throttle.ts`, `lib/profile.ts`, `supabase/admin.sql`
- Modify: `lib/cloud.ts` (`database()` table union gains `'kn_profiles' | 'kn_usage'`)
- Test: `tests/throttle.test.mts`, `tests/profile.test.mts`

**Interfaces:**
- Produces:
  - `allow(key: string, max: number, windowMs: number, now?: number): boolean`
  - `type State = 'pending' | 'active' | 'disabled'`
  - `type Profile = { user_id: string; email: string; name: string; phone: string; state: State; daily_limit_paise: number; created_at: string; last_seen: string | null; app_version: string | null }`
  - `isAdmin(email: string): boolean` — reads `KN_ADMIN_EMAILS` (comma separated)
  - `getProfile(userId: string): Promise<Profile | undefined>`
  - `createProfile(user: { id: string; email: string }, input: unknown): Promise<Profile>` — input `{ name: 1–60 chars trimmed, phone: '' or 7–20 chars of digits, spaces, + and - }`
  - `listProfiles(): Promise<Profile[]>`
  - `setState(userId: string, state: State): Promise<void>`
  - `setLimit(userId: string, paise: number): Promise<void>`
  - `touch(userId: string, version: string | null, now?: number): Promise<void>`

- [ ] **Step 1: Write failing tests.**

```ts
test('allow permits max calls per window per key', () => {
  assert.equal(allow('a', 2, 1000, 0), true);
  assert.equal(allow('a', 2, 1000, 10), true);
  assert.equal(allow('a', 2, 1000, 20), false);
  assert.equal(allow('b', 2, 1000, 20), true);
  assert.equal(allow('a', 2, 1000, 1001), true);
});
test('isAdmin ignores case and spaces and is false when unset', …
  // KN_ADMIN_EMAILS=' Owner@Example.org , two@example.org' → isAdmin('owner@example.org') true, isAdmin('x@example.org') false; unset → false
test('createProfile makes an owner active and anyone else pending with a 2500 limit', …
  // assert the POST body to /rest/v1/kn_profiles: state 'active' for an owner email, 'pending' otherwise, daily_limit_paise 2500, email lower-cased
test('createProfile rejects an empty name and a phone with letters', …
test('touch writes last_seen at most once a minute per user', …
  // two calls at now=0 and now=30000 → one PATCH; a third at 61000 → second PATCH
```

- [ ] **Step 2: Run** `npm.cmd test` — the new tests fail (modules missing).
- [ ] **Step 3: Write `supabase/admin.sql`** in the style of `supabase/workspace.sql`: `kn_profiles` (`user_id uuid primary key references auth.users on delete cascade`, `email text not null`, `name text not null`, `phone text not null default ''`, `state text not null check (state in ('pending','active','disabled'))`, `daily_limit_paise integer not null default 2500 check (daily_limit_paise between 0 and 100000)`, `created_at timestamptz not null default now()`, `last_seen timestamptz`, `app_version text`) and `kn_usage` (`id bigint generated always as identity primary key`, `user_id uuid not null references auth.users on delete cascade`, `at timestamptz not null default now()`, `op text not null`, `ok boolean not null`, `status integer`, `units integer not null default 0`, `cost_paise integer not null default 0`, index on `(user_id, at)`). Row level security on, all access revoked from `public, anon, authenticated`, granted to `service_role`. Add `kn_trim_usage()` deleting rows older than 90 days, and schedule it daily in `supabase/cron.sql` following the existing job there.
- [ ] **Step 4: Implement** `lib/throttle.ts` and `lib/profile.ts` to the signatures above, using `database()` from `lib/cloud.ts`.
- [ ] **Step 5: Run** `npm.cmd test` and `npm.cmd run check` — pass.
- [ ] **Step 6: Commit** — "Add profiles, usage tables and a request limiter".

---

### Task 3: Email code sign-in in `lib/cloud.ts`

**Files:**
- Modify: `lib/cloud.ts`, `tests/cloud.test.mts`

**Interfaces:**
- Produces:
  - `type Signed = { id: string; email: string; expires: number; refresh: string }`
  - `sendCode(body: unknown): Promise<void>` — body `{ email }`
  - `verifyCode(body: unknown): Promise<Signed>` — body `{ email, token }`, token exactly 6 digits
  - `refreshSession(refreshToken: string): Promise<Signed>`
  - `signIn` (password) is deleted with its test.

Confirm against current Supabase Auth docs before coding: send is `POST {SUPABASE_URL}/auth/v1/otp` with `{ email, create_user: true }`; verify is `POST /auth/v1/verify` with `{ type: 'email', email, token }`; refresh is `POST /auth/v1/token?grant_type=refresh_token` with `{ refresh_token }`. All use the `apikey: SUPABASE_ANON_KEY` header, `redirect: 'error'`, `cache: 'no-store'` and a 12 s timeout like the existing `signIn`.

- [ ] **Step 1: Write failing tests** (stubbed `fetch`):

```ts
test('sendCode posts a lower-cased email with create_user', …
  // body of the call equals { email: 'priya@example.org', create_user: true } for input ' Priya@Example.org '
test('sendCode surfaces a Supabase rate limit as a 429 with the wait message', …
  // upstream 429 → DisplayError status 429, message 'Too many codes requested. Wait a minute and try again.'
test('verifyCode returns the user, a capped expiry and the refresh token', …
  // expires_in 7200 → expires within Date.now()+3600000; refresh === 'r1'
test('verifyCode rejects a wrong code with the retry message', …
  // upstream 403 → DisplayError 401 'That code is wrong or has expired. Request a new one.'
test('verifyCode refuses a token that is not six digits without calling Supabase', …
test('refreshSession returns the rotated refresh token and fails closed', …
  // upstream 400 → DisplayError 401
```

- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement** the three functions; delete `signIn`.
- [ ] **Step 4: Run** `npm.cmd test`, `npm.cmd run check` — `check` fails only in `route.ts` (still importing `signIn`); that is fixed in Task 4, so do Tasks 3 and 4 back to back.
- [ ] **Step 5: Commit** with Task 4.

---

### Task 4: Route: sign-in actions, stay signed in, account gate

**Files:**
- Modify: `app/api/[action]/route.ts`, `next.config.ts` (expose `NEXT_PUBLIC_KN_VERSION` from `package.json` `version` through `env`), `app/inputs.tsx` (send header `x-kn-app` with that version)
- Create: `lib/gate.ts`
- Test: `tests/gate.test.mts`

**Interfaces:**
- Consumes: `sendCode`, `verifyCode`, `refreshSession`, `Signed` (Task 3); `getProfile`, `createProfile`, `touch`, `isAdmin`, `Profile` (Task 2); `allow` (Task 2).
- Produces:
  - `gate(action: string, profile: Profile | undefined): void` in `lib/gate.ts` — throws `DisplayError`:
    - always allowed: `bootstrap`, `code`, `login`, `logout`, `register`, `service`
    - no profile → 403 `'Finish creating your account.'`
    - pending → 403 `'Your account is waiting for approval.'`
    - disabled → 403 `'This account has been turned off.'`
  - `clientKey(headers: Headers): string | undefined` in `lib/gate.ts` — the first address in the header named by `KN_CLIENT_IP_HEADER`, or `undefined` when that variable is blank or the header is absent.
  - `bootstrap` response in cloud mode: `{ cloud: true, user?: { id, email }, profile?: { state: State; name: string; admin: boolean } }`.
  - `Session.user` gains nothing; `Session` gains `profile?: Profile` set per request.
  - Cookie `knrt`: the refresh token, `httpOnly`, `secure`, `sameSite: 'lax'`, `path: '/api'`, `maxAge: 2592000`.

- [ ] **Step 1: Write failing tests** for `gate` (each row above, plus an active profile passing `plan`) and `clientKey` (`KN_CLIENT_IP_HEADER='x-forwarded-for'`, header `'203.0.113.9, 10.0.0.1'` → `'203.0.113.9'`; variable blank → `undefined`).
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement `lib/gate.ts`.**
- [ ] **Step 4: Change the route (cloud mode only):**
  - `code`: throttle with `allow('code:' + email, 1, 30000)`, `allow('codes:' + email, 5, 3600000)`, and `allow('ip:' + clientKey, 10, 3600000)` when `clientKey` exists, otherwise the existing `limit(logins, 20)`; refusal is 429 `'Too many codes requested. Wait a minute and try again.'`. Then `sendCode`. Returns `{ ok: true }`.
  - `login`: `verifyCode`, set `s.user`, set `knrt`.
  - Before `handle()`: when there is no live `s.user` and a `knrt` cookie exists, call `refreshSession`; on success build the session and rewrite `knrt`; on failure clear `knrt` and continue signed out (Review Focus 2).
  - The existing `x-kn-user` check stays. After it, for a signed-in user: `s.profile = await getProfile(id)`, `gate(action, s.profile)`, then `touch(id, version)` where version is the `x-kn-app` header if it matches `/^[\w.-]{1,20}$/`, else `null`.
  - `register`: only when signed in with no profile; `createProfile(s.user, body)`; returns the bootstrap `profile` shape.
  - `bootstrap` returns the shape above.
  - `logout` also clears `knrt`.
- [ ] **Step 5: Run** `npm.cmd test`, `npm.cmd run check` — pass.
- [ ] **Step 6: Commit** Tasks 3 and 4 — "Sign in by email code, stay signed in, and gate accounts by state".

---

### Task 5: Usage records and the daily limit

**Files:**
- Create: `lib/tally.ts`, `lib/meter.ts`
- Modify: `lib/sarvam.ts` (`sarvam()` only), `app/api/[action]/route.ts`, `app/page.tsx` (show the limit notice on a limited plan)
- Test: `tests/meter.test.mts`

**Interfaces:**
- Consumes: `database()`, `Profile`, `dayIST()`.
- Produces:
  - `lib/tally.ts`: `type Call = { path: string; tokens?: number; chars?: number; bytes?: number }`; `collect<T>(run: () => Promise<T>): Promise<{ result?: T; error?: unknown; calls: Call[] }>` (never throws: a failure from `run` comes back as `error`, so `metered` can record it and rethrow); `report(call: Call): void` (no-op outside `collect`). Built on `AsyncLocalStorage`. Imports nothing from this project.
  - `lib/meter.ts`:
    - `const paidOps = ['plan', 'transcribe', 'speak', 'document', 'talk', 'insight'] as const`
    - `costPaise(calls: Call[]): number`
    - `metered<T>(userId: string | undefined, op: (typeof paidOps)[number], run: () => Promise<T>): Promise<T>`
    - `spentToday(userId: string): Promise<number>`
    - `overLimit(profile: Profile): Promise<boolean>`
  - `plan` response gains optional `limited: true`.

- [ ] **Step 1: Fill the price table.** Read https://www.sarvam.ai/api-pricing and write `rates` in `lib/meter.ts` with a comment giving the date read: chat per 1000 tokens (`v2/chat/completions`), speech-to-text per second (`speech-to-text`), text-to-speech per 1000 characters (`text-to-speech`), document extraction per page (`doc-ai/v1/job/extract`). Status and result polling paths cost nothing. Approximations, documented beside the table: audio seconds = `bytes / 4000`, at most 30; a PDF is charged per page using `pagesOf` (an estimate; images are 1 page).
- [ ] **Step 2: Write failing tests:**

```ts
test('costPaise adds each call at its rate and rounds up to a whole paisa', …
test('costPaise charges nothing for polling paths', …
test('metered writes one row with the summed cost and no content', …
  // run() reports two calls; assert one POST to /rest/v1/kn_usage whose body keys are exactly
  // user_id, op, ok, status, units, cost_paise and ok === true
test('metered writes a failed row with the Sarvam status and rethrows', …
  // run() throws a DisplayError with upstream 402 → row ok false, status 402, cost_paise 0; the same error is rethrown
test('metered writes nothing when no Sarvam call was made', …   // local planner
test('metered without a user just runs', …                       // local mode: no fetch at all
test('a failed usage write does not fail the request', …         // POST rejects → result still returned
test('spentToday sums all rows since IST midnight', …             // assert the query filters at >= <today>T00:00:00+05:30, failed rows included
test('overLimit is true at or above the limit', …
test('a failed spend lookup refuses the call', …                 // GET rejects → DisplayError 503 'Usage could not be checked. Try again shortly.'
```

- [ ] **Step 3: Run** — fail.
- [ ] **Step 4: Implement** `lib/tally.ts` and `lib/meter.ts`. In `sarvam()`, after a successful response, call `report({ path, tokens: json.usage?.total_tokens, chars: <payload.text length for text-to-speech>, bytes: <file size for speech-to-text> })`.
- [ ] **Step 5: Wire the route (cloud, signed-in users only).** For `talk`, `transcribe`, `document`, `plan`, `insight`, `speak`:
  - if `await overLimit(s.profile)`: `plan` returns `{ ...localPlan(data.text), engine: 'local', limited: true }`; the others throw `DisplayError("Today's AI limit is reached. It resets at midnight.", 429)`.
  - otherwise run the existing code inside `metered(s.user.id, op, …)`.
- [ ] **Step 6: Client.** In `app/page.tsx` where a plan result is turned into a chat message (near line 671), when `result.limited` use the reply text `"Today's AI limit is reached, so this plan used the basic planner. It resets at midnight."` followed by the plan's own reply.
- [ ] **Step 7: Run** `npm.cmd test`, `npm.cmd run check` — pass.
- [ ] **Step 8: Commit** — "Record paid AI use per user and enforce a daily limit".

---

### Task 6: Sign-in screen

**Files:**
- Create: `app/SignIn.tsx`
- Modify: `app/Account.tsx`, `app/globals.css`

**Interfaces:**
- Consumes: actions `bootstrap`, `code`, `login`, `register`, `logout` (Task 4); `.glow`, `.primary`, `.field` (Task 1).
- Produces: `SignIn(props: { step: 'email' | 'code' | 'name' | 'pending' | 'disabled'; email: string; busy: boolean; error: string; onEmail(email: string): void; onCode(token: string): void; onResend(): void; onName(name: string, phone: string): void; onRestart(): void; onSignOut(): void })`. It holds no network code.

Layout and copy (verbatim):

- Left panel (Mist with the `.glow` layer, rounded 28px, fills the left half with a 12px margin): brand mark and "kalNahi", headline "Kal nahi. Aaj.", line "Three steps to start.", then three rows: "Enter your email", "Enter the code", "Get approved". The current row is Ink with white text; the others Frost. `email` → row 1; `code` → row 2; `name`, `pending` → row 3. Mark the current row with `aria-current="step"`. Hide the rows for `disabled`.
- Right side, centred, max width 380px:
  - `email`: heading "Create your account or sign in", line "We'll email you a 6-digit code. No password.", field "Email" (placeholder "you@example.com"), button "Send code".
  - `code`: heading "Enter the code", line "Sent to {email}.", one input (`inputMode="numeric"`, `autoComplete="one-time-code"`, `maxLength={6}`, wide letter spacing), button "Verify". Below: "Send a new code" (disabled with "Send a new code in {n}s" for 30 s after each send) and "Use another email".
  - `name`: heading "What should we call you?", fields "Name" (required) and "Phone number (optional)", button "Finish".
  - `pending`: heading "Waiting for approval", line "Your account for {email} is with the kalNahi team. You'll be able to use the app as soon as it's approved.", buttons "Check again" (calls `onRestart`) and "Sign out".
  - `disabled`: heading "This account has been turned off.", line "Contact the person who gave you kalNahi.", button "Sign out".
  - Errors render in the existing `.error` style with `role="alert"` above the button.
- Below 800px: the panel becomes a 150px band above the form showing only the brand and "Step {n} of 3".
- Keyboard: each step's first input takes focus when the step appears; Enter submits.

- [ ] **Step 1: Build `SignIn`** and its styles to the description above.
- [ ] **Step 2: Rework `Access` in `app/Account.tsx`:** states `loading | email | code | name | pending | disabled | open | failed`. After `bootstrap`: no user → `email`; user without profile → `name`; `profile.state` `pending`/`disabled` → that step; `active` → load the workspace and open as today. "Check again" re-runs `bootstrap`. Local mode and provider links are unchanged.
- [ ] **Step 3: Verify.** `npm.cmd run check`, `npm.cmd run build`. Render each of the five steps (a temporary page that mounts `SignIn` with fixed props; delete it afterwards) and screenshot at 1280px and 390px. Check focus rings are visible on Mist and the current row is Ink with white text.
- [ ] **Step 4: Commit** — "Add the split sign-in screen with email code, name and approval steps".

---

### Task 7: Admin operations and page

**Files:**
- Create: `lib/admin.ts`, `app/admin/page.tsx`
- Modify: `app/api/[action]/route.ts`, `app/globals.css`, `app/page.tsx` (an "Admin" link in the menu drawer when `profile.admin`)
- Test: `tests/admin.test.mts`

**Interfaces:**
- Consumes: `listProfiles`, `setState`, `setLimit`, `isAdmin`, `Profile`; `database()`; `dayIST()`.
- Produces: `admin(body: unknown): Promise<unknown>` with `body.op`:
  - `users` → `{ users: Array<Profile & { admin: boolean; online: boolean; callsToday: number; paiseToday: number }>, pending: number, active: number, paiseToday: number }` — `online` = seen within 5 minutes; `callsToday` counts ok rows today (IST); `paiseToday` sums every row today, failed ones included, so it matches what the limit counts; pending first, then most recently seen.
  - `usage` `{ user?: uuid }` → `{ days: Array<{ day: string; paise: number; calls: number; byOp: Record<string, { calls: number; paise: number }> }> }` for the last 30 IST days, newest first; `calls` counts ok rows, `paise` sums every row including failed ones.
  - `errors` → `{ errors: Array<{ at: string; email: string; op: string; status: number | null }> }`, the latest 100 failed rows.
  - `approve` / `enable` `{ user }` → state `active`; `disable` `{ user }` → state `disabled`, refused with 400 `'An owner account cannot be turned off.'` when that profile's email is an owner.
  - `limit` `{ user, paise }` → integer 0–100000, else 400 `'Enter a limit between ₹0 and ₹1,000.'`.
- Route: action `admin`, cloud only; when `!s.user || !isAdmin(s.user.email)` throw `DisplayError('No such action.', 404)` (identical to an unknown action).

- [ ] **Step 1: Write failing tests** with stubbed `fetch`: `users` totals and ordering from fixture rows; `usage` groups a row at `2026-12-26T19:00:00Z` under `2026-12-27` (IST); `errors` returns only failed rows without any field other than the four listed; `disable` on an owner email is refused; `limit` rejects `-1`, `100001` and `12.5` and accepts `0`.
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement `lib/admin.ts`** and the route action.
- [ ] **Step 4: Build `app/admin/page.tsx`** (client component, uses `api('admin', …)` from `app/inputs.tsx`). On load call `bootstrap`; without `profile.admin` do `location.replace('/')`. Header line: "{pending} pending · {active} active · ₹{total} today (estimate)". Tabs "Users", "Usage", "Errors" (`role="tablist"`).
  - Users: a table with columns Name, Email, Last seen, Version, Calls today, ₹ today, Limit, Status, and one action button per row ("Approve", "Disable" or "Enable"). Limit is a number input in rupees saved on blur or Enter, showing "Saved" in place for 2 s. An online user has a green dot with the text "online". Empty state: "No one has registered yet. Share the app and new accounts will appear here."
  - Usage: a user picker ("Everyone" first) and a table of day, calls, ₹, and per-operation counts. Empty: "No AI use in the last 30 days."
  - Errors: time, user, operation, status. Empty: "No failed requests."
  - A note under each money column: "Estimated from Sarvam's published prices."
  - Below 760px the Users table becomes one card per user.
  - Styles reuse `.card`, `.tag`, `.primary`, `.secondary`, `.field`; numbers use `font-variant-numeric: tabular-nums`.
- [ ] **Step 5: Verify.** `npm.cmd test`, `npm.cmd run check`, `npm.cmd run build`. Screenshot the three tabs with fixture data at 1280px and 390px.
- [ ] **Step 6: Commit** — "Add the admin page: users, usage and errors".

---

### Task 8: Setup and acceptance documentation

**Files:**
- Modify: `CLOUD-PILOT.md`, `.env.example`, `README.md`

- [ ] **Step 1: `.env.example`:** add `KN_ADMIN_EMAILS=` ("Comma-separated owner emails. These accounts can open /admin.") and `KN_CLIENT_IP_HEADER=` ("Header your HTTPS proxy sets with the caller's address, for example x-forwarded-for. Leave blank if unsure.").
- [ ] **Step 2: `CLOUD-PILOT.md`:** replace "Disable new sign-ups… provision confirmed password accounts" with: enable sign-ups; connect an SMTP sender (the built-in one sends only a few emails an hour); put `{{ .Token }}` in the Magic Link email template; apply `supabase/admin.sql` after `supabase/workspace.sql`; set `KN_ADMIN_EMAILS` and a shared `SARVAM_API_KEY`. Add the seven checks from the spec's "Checks that must pass" to Acceptance tests. In Boundaries, state what the usage table stores and that it holds no content, and that amounts are estimates.
- [ ] **Step 3: `README.md`:** update the first paragraph's description of cloud mode (email code sign-in, approval, admin page) and the "Data and cost" paragraph (per-user daily limit in cloud mode; ₹500 is still not an enforced total).
- [ ] **Step 4: Commit** — "Document registration, approval and the admin page".
