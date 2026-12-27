# Central admin, email registration and usage tracking

Date: 2026-12-27. Status: awaiting the owner's approval.

## Intent

The owner wants to give kalNahi to real users as an installed Windows program and keep cost and control in one place. Every AI request spends the owner's Sarvam credits, so the owner must be able to see who is using the app, how much each person costs, and stop or cap anyone.

This is two projects. This document covers the first.

1. **Central side (this document):** self-registration by email, owner approval, per-user usage and cost tracking, daily limits, and an admin page.
2. **The exe (separate design, later):** a small Windows installer that opens the central site in its own window, starts with Windows, rings for calls when the window is closed, and updates itself. It holds no keys and no server.

Order: central side first, because the exe is only a window onto it.

## What the owner decided

- Users install an exe; the owner monitors from a central admin.
- Monitoring means the Users table shown in the conversation: name, last seen, version, AI calls today, rupees today, daily limit, status, and a Disable button.
- Users register themselves. Sign-in is by **email** for now.

Everything below this line is the designer's call unless marked otherwise.

## Goals

- A new person can register with an email address and a 6-digit code, with no password.
- A new account can do nothing that costs money until the owner approves it.
- The owner sees every user, their activity and their estimated cost on one page, and can approve, disable and set a daily limit.
- A user who reaches their daily limit loses the paid AI features until the next day (IST) and is told why.
- A signed-in user stays signed in on that device for 30 days, including across server restarts.

## Non-goals

- The exe and its updater.
- Phone or SMS sign-in. A phone number is collected as an optional, unverified profile field only.
- Reading users' tasks, chats, contacts or documents from the admin page.
- Payments, plans or billing users.
- Running more than one server instance.
- Keeping Google connections across server restarts (users reconnect, as today).
- Emailing the owner when someone registers. The admin page shows a Pending count.

## Anti-goals

- Request text, transcripts, audio, documents or model replies must never be written to the usage or error records.
- The admin check must never rely on the browser. Every admin request is checked on the server.
- The Supabase service key and the Sarvam key must never reach a browser.
- Local mode (all four cloud variables blank) must keep working exactly as it does today, with no sign-in and no tracking.

## Constraints

- Existing stack: Next.js App Router, React, TypeScript, Zod, Supabase reached with plain `fetch` (no Supabase SDK), one Node container. Add no dependencies unless unavoidable.
- This Next.js version differs from common knowledge. Read `node_modules/next/dist/docs/` before writing code (see `AGENTS.md`).
- All API calls go through `app/api/[action]/route.ts`; sign-in lives in `lib/cloud.ts` and `app/Account.tsx`; Sarvam calls live in `lib/sarvam.ts` and `lib/talkAgent.ts`.
- Tests run with `node --test` and stubbed network responses. No test may need an account or a paid call.
- Days are counted in IST (`dayIST()` in `lib/core.ts`).

## Approaches considered

**Where the admin lives**

1. **Admin page inside the same app, with its own tables (picked).** One thing to host, the same sign-in, and the server already sees every AI call, so it can count and cap them. Trade-off: admin code ships in the same container as the user app.
2. **Use the Supabase dashboard as the admin.** Nothing to build, but it shows raw tables, has no rupee totals, no limits and no Approve or Disable buttons, and gives the owner access to user content.
3. **A separate admin application.** Cleaner separation, but a second deployment and duplicated sign-in for a single-owner pilot.

**How people sign in**

1. **Email code (picked by the owner).** No passwords to forget or leak; nearly free.
2. Email or phone code. Rejected for now: SMS costs per message and needs telecom registration in India.
3. Email and password. Rejected: password resets and weaker accounts for no benefit.

## Design

### Registration and sign-in

Screen (replaces the password form in `app/Account.tsx`):

```
        Welcome to kalNahi
  [ Email                        ]
            [ Continue ]

  We sent a 6-digit code to you@example.com
  [ _ _ _ _ _ _ ]   [ Verify ]     Resend in 30s · Use another email
```

- Supabase email OTP. Send: `POST /auth/v1/otp` with `create_user: true`. Verify: `POST /auth/v1/verify` with `type: "email"`. Confirm both against current Supabase docs before building.
- The first successful verification of a new email asks for a display name (required) and phone number (optional), then creates the profile as **Pending**.
- Stay signed in: the server keeps the Supabase refresh token in an httpOnly, secure cookie (30 days) and uses it to rebuild the in-memory session when it is missing or expired. Refresh tokens rotate, so the cookie is rewritten on each refresh. Sign-out clears it.
- Throttle code requests per email address and per client so the form cannot be used to spam an inbox.

### Account states

| State | What the user sees | Paid AI calls |
| --- | --- | --- |
| Pending | A "waiting for approval" screen with their email and Sign out. Nothing else. | Blocked |
| Active | The app | Allowed up to the daily limit |
| Disabled | "This account has been turned off." and Sign out | Blocked |

- State is checked on the server for every request, so Disable takes effect on the user's next request.
- Owner accounts are listed in a server setting `KN_ADMIN_EMAILS` (comma separated). They are Active on first sign-in and see an **Admin** link.

### Usage and cost records

One row per paid operation, written by the server after the Sarvam call returns:

- user, time, operation (`plan`, `transcribe`, `speak`, `document`, `talk`, `insight`), outcome (ok or failed), the Sarvam HTTP status on failure, a size measure (tokens, characters, seconds or pages) and an estimated cost in paise.
- No content of any kind.
- Cost comes from one price table in the code, filled from Sarvam's published prices at build time. Where Sarvam's response reports usage (for example chat tokens) use it; otherwise use a documented approximation. The admin page labels all amounts as estimates.
- Local-planner results (no Sarvam call) are not recorded.
- The existing browser-side counters in `lib/usage.ts` stay as they are.

### Daily limit

- Each profile has a daily limit in paise. Default ₹25, editable per user by the owner.
- Before a paid operation the server adds up the user's estimated cost for today (IST). At or over the limit:
  - A planning request is answered by the built-in local planner instead of Sarvam (today that planner is only used when the server has no Sarvam key, `app/api/[action]/route.ts` `case 'plan'`). The reply is marked `engine: 'local'` with a reason, and the app shows "Today's AI limit is reached, so this plan used the basic planner. It resets at midnight."
  - Every other paid operation (voice, spoken replies, documents, calls, summary) is refused with "Today's AI limit is reached. It resets at midnight."
  - Everything unpaid keeps working.
- Sarvam failures (for example credits exhausted) behave as they do today. No new fallback is added for them.
- A kalNahi call already in progress is allowed to finish its current turn; the next turn is refused.

### Activity

- The server records each user's last-seen time (written at most once a minute) and the app version the client reports. For now the version is the web build's version; the exe will report its own later.
- "Online" means seen in the last 5 minutes.

### Admin page (`/admin`)

```
kalNahi admin                       3 pending · 12 active · ₹41.30 today (est.)
[ Users ]  Usage  Errors

Name     Email            Last seen    Version  Calls today  ₹ today  Limit    Status
Priya    priya@…          2 min ago ●  1.0.3    14           ₹6.20    [₹25]    Active   [Disable]
Aman     aman@…           never        —        0            ₹0       [₹25]    Pending  [Approve]
Rahul    rahul@…          3 days ago   1.0.1    0            ₹0       [₹25]    Disabled [Enable]
```

- **Users:** the table above. Approve, Disable, Enable, and an editable limit. Pending users sort first.
- **Usage:** per-day totals for the last 30 days, split by operation, for everyone or one chosen user.
- **Errors:** the most recent failed operations: time, user, operation, status. No content.
- Opening `/admin` without an owner account shows the normal app or sign-in, with no hint that the page exists.

### Data

Two new tables in a new `supabase/admin.sql`, following the style of `supabase/workspace.sql` (row level security on, access for the service role only):

- profiles: user, email, name, phone, state, daily limit, created, last seen, app version
- usage: the rows described above

There is no separate errors table. The Errors tab lists usage rows whose outcome is failed. Failed rows carry the cost of the Sarvam calls that completed before the failure, and count towards the limit. They are not counted in "Calls today".

Supabase project settings: "allow new sign-ups" turns on, and the email template must include the code.

Existing invite-only pilot accounts have no profile. When one signs in by email code it is treated like a new registration: it gives a name and waits as Pending until the owner approves it. Its saved workspace is untouched. No migration step is needed.

Throttling code requests: per email address always. Per client uses the caller's IP taken from a forwarded header named in a server setting (for the chosen host's trusted proxy). When that setting is blank, fall back to one shared limiter like the existing `limit()` in the API route. Throttle state stays in memory.

`CLOUD-PILOT.md` gains the setup steps and acceptance tests for all of this.

## Look and home screen of the whole application

The owner first supplied a black and violet sign-up page as the look, then replaced it with a second reference: a phone app for an AI meeting assistant (pale blue-grey background, a soft grainy orange glow, rounded cards in a list, a floating microphone button, and a dark sheet at the bottom holding the text box and the tabs). The second reference wins for the whole application. kalNahi takes its layout ideas and mood only: its own name, mark, copy and artwork stay, and nothing of the reference's brand is reproduced.

The owner's stated purpose: the user creates a task by voice or by text, and that is what the home screen is for.

Designer's calls within that direction:

**Colour**

| Name | Value | Used for |
| --- | --- | --- |
| Mist | `#cfdde3` | page background |
| Frost | `#eaf3f7` | cards, inputs |
| Ink | `#11131a` | text, main buttons (white label), the bottom dock |
| Slate | `#55616f` | secondary text |
| Rule | `#b7c8d0` | borders and dividers |
| Ember | `#ff5a36` | the glow, the microphone, anything live or recording |

- Light is the default for every user. The dark option stays in Settings: Ink background, the same Ember glow, Frost text.
- Every blue in `app/globals.css` goes: actions become Ink, live and selected states become Ember.
- Status colours (green, amber, pink) keep their meaning and are retuned for Mist and Frost.

**The one bold element** is the ember glow: two or three large, blurred orange shapes with fine film grain, sitting behind the content. It appears behind the home screen, in the sign-in panel and on the kalNahi call screen. Cards, dialogs, settings and the admin page are flat.

**Type:** Anek Latin with Anek Devanagari, one family designed across both scripts, because the app speaks Hinglish and Hindi and the two scripts sit in the same sentence. Loaded at build time. If loading it at build proves unreliable, fall back to the current system font stack and say so.

**Home screen** (replaces today's "Create a task" panel)

```
┌──────────────────────────┐
│ ☰  kalNahi            (S)│
│ [ Search tasks         ] │
│                          │
│ ┌──────────────────────┐ │
│ │ Pay electricity bill │ │
│ │ kalNahi will call    │ │
│ │ 6:00 PM       Today  │ │
│ └──────────────────────┘ │
│ ┌──────────────────────┐ │
│ │ Email Priya          │ │
│ │ Draft · priya@…      │ │
│ │ 3:00 PM    Tomorrow  │ │
│ └──────────────────────┘ │
│          [ 🎤 ]          │
│ ┌──────────────────────┐ │
│ │ What do you want to  │ │
│ │ do?              [↑] │ │
│ │ Today Tasks Chat Cal │ │
│ └──────────────────────┘ │
└──────────────────────────┘
```

- The list shows every task that is not done, soonest first, undated last. Each card has the title, the one-line summary the app already writes for a task, the time and the day. Tapping a card opens the task as it does today.
- Search filters the list by title as the user types.
- With no tasks: "Nothing to do yet. Tap the microphone and say what you need, or type it below."
- The microphone button (Ink rounded square, Ember icon) floats above the dock and opens voice capture. While recording, the capture sheet shows an Ember strip reading "Listening…" with a running timer.
- The dock is fixed to the bottom on every page: the text box ("What do you want to do?") with a send button, and the four tabs beneath it. On a wide screen the list and dock sit in one centred column 560px wide.
- The shortcuts that sit on today's home screen (Draft email, Draft WhatsApp, Block time, Send a reel, Contacts, Try an example) move into the menu drawer's existing Quick actions section. The pending and completed counters go; the Tasks tab already has those filters.
- "Nothing is sent without your approval" stays, as small text under the list.
- The task's own screen keeps today's contents and actions, restyled as a stack of full-width buttons. A conversation inside a single task is not part of this work.

**Sign-in layout**

```
┌───────────────────────────┬──────────────────────────────┐
│  mist with ember glow     │                              │
│                           │  Create your account or      │
│        ◯ kalNahi          │  sign in                     │
│   Kal nahi. Aaj.          │  We'll email you a code.     │
│  Three steps to start.    │                              │
│                           │  Email                       │
│  [1  Enter your email   ] │  [ you@example.com         ] │
│  [2  Enter the code     ] │                              │
│  [3  Get approved       ] │  [       Send code         ] │
└───────────────────────────┴──────────────────────────────┘
```

- The three steps are the real sequence, and the current one is the Ink row with white text. Step 2 shows the code box; step 3 is the waiting-for-approval screen, so a Pending user sees this same layout.
- Below 800px wide the panel becomes a short glowing band above the form and the steps collapse to "Step 1 of 3".
- The provider page and `/admin` use the same colours, type, Frost inputs and Ink main button.

## What the owner must provide before go-live

- An email sending account (SMTP) connected to Supabase. Supabase's built-in sender is limited to a few emails an hour and is not enough for registration.
- The owner's own email address for `KN_ADMIN_EMAILS`.
- A shared `SARVAM_API_KEY` on the server.
- Somewhere to host the container behind HTTPS (already a requirement of cloud mode).

## Left to the builder

- Table and column names, index choices, and how admin requests are routed (new actions in the existing route or a separate route).
- The exact approximation for audio and document cost.
- Throttle numbers for code requests.
- Layout and styling of `/admin`, using the existing styles in `app/globals.css` and `app/ui.tsx`.
- How long usage rows are kept (suggest 90 days).

## Checks that must pass

- A and B register; both are Pending and cannot make a paid call. The owner approves A only; A works, B still waits.
- A makes paid calls; the owner sees the count and estimated rupees rise. Lowering A's limit below today's total refuses A's next voice or speech request, and A's next plan comes from the basic planner with the limit notice.
- Disabling A stops A's next request. Enabling restores access.
- A non-owner calling any admin operation directly gets nothing.
- After a server restart A is still signed in.
- With the cloud variables blank, the app behaves as it does today.
- No usage or error row contains request or response text.
