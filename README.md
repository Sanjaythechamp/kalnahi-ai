# kalNahi AI

kalNahi can also run as a cloud version for other people. There, each person signs in with a 6-digit code sent to their email (no password) and waits until the owner approves the account. The server records what each account's AI requests are estimated to cost, stops that account's paid AI features at a daily limit, and gives the owner an `/admin` page to approve, turn off and limit accounts. The cloud version also adds scheduled review reminders, durable Google receipts and service links that work across devices. Setup steps are in [Cloud pilot](CLOUD-PILOT.md). The instructions below are for local mode, which applies when the four cloud settings are blank: it has no sign-in, no admin page and no usage records on the server.

A voice and text assistant for coordinating work and household errands. One request can produce several editable actions. Every outgoing email and Google Calendar write has a separate review step.

**Current release** · Private single-user pilot · Next.js App Router, React, TypeScript, Node.js and Zod

[Desktop](preview/App.png) · [Mobile](preview/AppPhone.png) · [Review](preview/Review.png) · [Service conflict](preview/Conflict.png) · [Original offline design](kalNahi.html)

## Start the application

Use Node.js 24 LTS and npm. From the project directory run these commands once for a fresh checkout.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open [kalNahi AI on this computer](http://127.0.0.1:3210/). Use the same hostname for each session. Browser storage is specific to that origin. The original `kalNahi.html` is a separate, scripted layout preview. It cannot connect to this backend.

For development use `npm.cmd run dev` instead of `npm.cmd start`. Both use port 3210. Stop the current process before rebuilding or switching modes. An actively running server has an in-memory connection session. Restarting it clears temporary API credentials.

### Windows desktop app

Double-click `kalNahi.cmd` (or a shortcut to it). It rebuilds when the code changed, starts the server in the background and opens kalNahi in its own window, using Chrome when installed and Edge otherwise. The window shares its saved tasks with that browser's normal tabs on the same address. Closing the window leaves the server running; `kalNahi.cmd stop` stops it. The server log is `.kalnahi/app.log`. Stop `npm.cmd run dev` first if it is running, since both use port 3210.

## First run without credentials

1. Open the menu button and choose **Try an example** under **Quick actions**. Review the wording, then send the request to the local planner. The sample address uses example.com. Leave it as a draft.
2. Review the two actions. Change the date, time or recipient. Approve the plan. Open **Tasks** to see one draft and one local calendar block.
3. Open **Chat → RO service**. Submit the example and approve the service request.
4. Select **Open provider view**. The second tab acts as an independent provider on this computer. Open requests refresh while the owner tab is visible. Pick the same time as the saved focus block and quote ₹350.
5. Return to the first tab and select **Refresh offer**. Check the time conflict and the ₹0 limit. Ask for a free visit at another time. In the provider tab refresh and submit a new offer.
6. Review the date and terms. Approving the ₹0 offer records the visit and shows a reference. In **Calendar**, select the visit date and **Export day** to download an iCalendar file.

The local planner uses rules for common English and Romanized Hindi phrases. It can split requests, create drafts and block time. Review each result, particularly ambiguous dates. The app checks local overlaps and the visit fee. Preferred windows in free text still require your review. The local provider flow demonstrates an agreement between two tabs. It does not contact a repair company.

## Connect Sarvam

Set `SARVAM_API_KEY` in the server environment or the project's private `.env.local` file and restart the app. The server uses this configuration for all users. Built-in reminder voice previews work without a key.

| Feature | Use it | Integration |
| --- | --- | --- |
| Speech input | Microphone button on the home screen (records in place; press it again to stop, then correct the text in the box and send). For a saved recording: **+** → **Upload a voice clip** → **Upload clip** → Check your request | [Saaras v4](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe) with language detection and code mixing. Recording stops at 28 seconds. |
| Structured plan | Submit a request by voice or text | [Sarvam 105B](https://docs.sarvam.ai/api/token-factory/chat-completions) through the v2 API. The server validates the schema before review. |
| Spoken reply | Press Listen on an assistant response | [Bulbul v4 Flash](https://docs.sarvam.ai/api-reference/text-to-speech/convert). Choose English, Hindi or Hinglish in Settings. |
| Service plan | + → Read an agreement or invoice → Extract | [Document AI](https://docs.sarvam.ai/doc-ai/extract/overview) accepts one PDF, JPEG or PNG under 5 MB. Check source wording before relying on the result. |

Example for voice testing

> Priya ko meeting ke liye follow-up bhejo aur kal shaam 3 baje portfolio ke liye 30 minutes block karo.

Check the transcript, fill in the missing address, and correct the time if needed. Try a request with a different name, duration and date to verify live planning. A failed model call should leave the request available for editing. It must never be treated as a successful action.

**Data and cost** · Sarvam calls consume credits. See [current prices](https://www.sarvam.ai/api-pricing). No automatic credit purchases are implemented. ₹500 is the project budget, not a software-enforced spending cap. The cloud version has a daily limit for each account (₹25 unless the owner changes it), worked out from estimated costs, but nothing limits the total across all accounts or days. Local mode has no limit. Each live planning request sends the current instruction, display name, selected language, up to six recent chat messages, available busy-time context and any attached evidence fields. Completed recordings and documents go to Sarvam for processing. For a trial use short clips and a redacted single page. Detach evidence before unrelated requests.

## Optional Gmail and Google Calendar

Open the menu, choose **Draft email** under **Quick actions**, enter the recipient and message, and review the draft. **Open in email app** opens a compose window when Gmail is disconnected. To send directly from kalNahi with a receipt, connect Google using the steps below.

1. Enable Gmail API and Google Calendar API in a Google Cloud project. Configure the [OAuth consent screen](https://developers.google.com/workspace/guides/configure-oauth-consent) with your demo account as a test user.
2. Create a **Web application** client. Add `http://127.0.0.1:3210/api/callback` as an exact authorized redirect URI. Keep Google secrets out of the browser.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.local` and restart the server.
4. In **Settings** connect Google. Check the displayed account. Review a saved draft or local block individually to send or create it. Use an address you control when testing.

The app requests identity, [Gmail send](https://developers.google.com/workspace/gmail/api/auth/scopes), [calendar free/busy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [owned calendar event access](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert). It also requests Gmail read access, used only when you press **Check for reply** on an email sent from kalNahi. The server looks up that one thread from its own send receipt and shows the latest reply on the task. It does not scan the inbox or copy all Google events. When connected, availability is checked before accepting a visit and again before creating an event on Google Calendar. Local blocks and .ics exports work independently. If a write is uncertain, check the account manually before making another request.

## WhatsApp

Open the menu and select **Draft WhatsApp** under **Quick actions**. Enter the full phone number with its country code and the message, then approve the draft. **Open in WhatsApp** opens that conversation with the text filled in. Press **Send** inside WhatsApp. Back in kalNahi, you can mark the message as sent yourself. You can also start from Chat with a request such as “WhatsApp +1 202-555-0142 saying I'll call at six.” Use a number you control for a real test.

## kalNahi calls

Open a task and set its date and time. **Call me if I miss this** is on by default for a task with a time. At that time kalNahi shows a reminder with **Done**, **Snooze 10 min** and **Open**. If you do not respond, kalNahi rings in the open tab after the wait set in **Settings → kalNahi calls** (1 minute by default). It rings for 30 seconds. Unanswered, it calls again 10 minutes later, up to 3 calls in all, then marks the task **No answer**. The ring length, the wait before calling again and the number of calls are set in **Settings → kalNahi calls**. Calendar blocks and messages with a send time get the same call, with the same switch on the item. One call rings at a time: a task that comes due during a call is shown on the call screen, the AI tells you about it, and it rings a minute after you hang up unless you dealt with it in the call.

Answer to talk with the AI by voice. It has no script: it opens the call itself and follows what you say. In a call it can mark a task done, move it, add new tasks and tell you what else is on your list. Emails, WhatsApp messages, calendar blocks and service requests become drafts in the review list and wait for your approval. Nothing is sent or booked from a call.

A call needs Sarvam connected and microphone permission. The browser version only rings while a kalNahi tab is open. During a call the titles, dates and statuses of your items are sent to Sarvam so the AI can answer questions about your day. Contacts, recipients and message text are not.

## Persistence and boundaries

- Browser storage contains chat, settings, saved tasks, pending plans, extracted document fields, service links and receipts on this device. Use a trusted browser profile. **Settings → Clear local workspace** clears these browser records.
- Provider records live in `.kalnahi/requests` on this computer. Access links expire after 48 hours. File contents remain on disk after expiry. Protect this folder. Do not share, commit or publish it. Disconnecting Google or clearing the workspace does not reverse an external action.
- A review date flags the task on Today. Settings can enable browser alerts for the current tab. Sending from WhatsApp and placing a callback are manual actions.
- The server binds to loopback. Do not expose it through a tunnel. A public launch requires per-user authentication, isolated durable storage, HTTPS, secure token handling and retention controls, persistent duplicate protection, usage limits and a scheduled worker. The initial concept and sprint goals are in [BUILD-PLAN.md](BUILD-PLAN.md).

## Verification

```powershell
npm.cmd run check
npm.cmd test
npm.cmd run build
```

The automated suite tests English and Hinglish parsing, time windows, conflict checks, email input validation, provider permissions, stale offer rejection, calendar export and service contracts. Network tests use stubbed responses. No account, paid API call or email is required to run them.

Before showing the live version, run a short recording and check the editable transcript, execute a calendar block, listen to the response and inspect a redacted agreement. Validate any Google integration with a dedicated test account. Keep the local fallback and live results clearly identified in the demo.

### Personal voices

On the app server, install `chatterbox-tts` into a Python 3.11 virtual environment and run `python scripts/voice_server.py` from that environment alongside Next.js. The first launch downloads the Chatterbox Multilingual weights. The engine listens on loopback port 3212.

In Settings, select a reminder style, confirm the speaker's permission, and record or upload 3–30 seconds of clear speech. Preview the generated sentence and choose **Use this voice**. Reminders and Listen use that profile. Each profile is saved in the current browser for the current workspace. **Delete saved voice** removes the stored sample. Select **Off** to stop using a profile while keeping it for later.
