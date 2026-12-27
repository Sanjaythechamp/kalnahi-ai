# kalNahi AI · First deployment checklist

**Proposed release** · A pilot for managing household appointments around work commitments. Anyone can register with their email address, and the owner approves each account before it can be used. A user can describe several tasks in one request, review each proposed action, negotiate a visit and see exactly what happened.

**Baseline** · The local build, TypeScript check and 21 tests passed. The local booking flow ran in Chrome. Cloud screens were tested with simulated responses and the database scripts ran in embedded PostgreSQL. Live credentials, a hosted scheduler and a remote provider still need testing.

## 1. Features to keep working

These features are in the local app. Recheck them after connecting the live services.

- [x] **Today, Chat, Tasks and Calendar** across mobile and desktop, with light and dark themes, display name and language preferences.
- [x] **Text planning** for common English and Hinglish requests, with editable task, email, event and service actions. Correct missing recipients and unclear times before approval.
- [x] **Plan review** with add, edit, remove and discard. Saving a plan leaves emails as drafts and time blocks in the app.
- [x] **Task management** with review dates, filters, completion and reopening. A visit booking and the actual repair have separate completion steps.
- [x] **Local scheduling** in India time with overlap checks, day views and calendar export as .ics. Save email drafts as .eml.
- [x] **Provider negotiation** in two tabs with a 48-hour request link, price, time, duration, note, counteroffer, rejection and booking reference. The pilot only accepts ₹0 visits.
- [x] **Activity and reminders** with recent task updates in Chat, due reviews on Today, optional alerts while the tab is open and automatic offer refresh while the tab is visible. Manual refresh remains available.
- [x] **Recovery and cost visibility** with saved task state, duplicate checks for the same Google action ID, an unverified status after ambiguous results, request counts and manual spending entry against ₹500. The tracker does not enforce a billing limit.

## 2. Integrations to prove with test accounts

The code exists. Mark each item complete only after observing the expected result with the live service. Use a private test environment for checks requiring HTTPS.

| Feature | What must work before inviting testers |
| --- | --- |
| Saaras v4 | Record or upload a short Hindi, English or Hinglish clip. Correct names and dates in the transcript before planning. |
| Sarvam 105B | Turn a new mixed-language request into independently tracked actions. Confirm private calendar details stay out of email drafts. Invalid output must leave the request editable. |
| Document AI | Read a redacted PDF, JPEG or PNG up to 5 MB. Compare the quoted coverage, exclusions, expiration and page reference with the source. Show uncertainty when a term is missing. Detach evidence before unrelated requests. |
| Bulbul v4 Flash | Play and stop a spoken response in the selected language. Compare it with the approved and pending actions on screen. |
| Google Calendar | Check availability before accepting a visit when connected. Check again before creating a separately approved event. Verify that a busy slot is rejected and that repeating the same action creates no duplicate. |
| Gmail | Show the account, recipient, subject and exact body. Send only with approval to a controlled address. Show the receipt and keep the reply pending. |
| Supabase Auth and PostgreSQL | Test two registered accounts that the owner has approved, sign-out, session expiry, reload, cross-device saves, conflicting edits and recovery from interrupted saves. Confirm each account sees only its own workspace. |
| Remote provider | Have a second person open the link on another device. They can propose a price and time or decline. Verify they cannot approve, see unrelated tasks or use an expired link. |
| Scheduled reviews | Close the browser, run the hosted job and return. A due review appears once. Completed or rescheduled tasks leave the queue. This job does not send messages. |

## 3. Remaining product work

These are proposed priorities for the first pilot. The current app still relies on manual checks in these areas.

- [ ] **Appointment preferences.** Capture an explicit date, time window and duration. Flag offers outside that window and suggest available alternatives. Require a fresh decision if the user wants to make an exception.
- [ ] **Evidence for each service request.** Keep the relevant excerpt, page and source name with that request. Switching the active attachment must never replace evidence on an older task. Keep original files out of the app's archive.
- [ ] **Approval history.** Tie each approval to the exact terms, recipient, account and time reviewed. Reconfirm changed terms. Keep receipts and approvals accessible after older messages leave the recent Chat history.
- [ ] **Follow-up and recovery.** Let a user turn a due review into an editable follow-up draft. Keep sending manual. Preserve a confirmed visit if calendar creation fails and allow a retry of only the failed step after checking the previous outcome.
- [ ] **Result summary.** Show the confirmed visit, event sync, sent email and pending reply separately. Make that same summary available through Listen.

## 4. Release checks

- [ ] Prepare a clean Git commit and review the files for credentials, provider links, personal data and test artifacts.
- [ ] Follow the [cloud setup guide](CLOUD-PILOT.md). Build the container, configure one HTTPS host, approve only the accounts that should have access, set request limits and register the Google callback. Keep secrets on the server.
- [ ] Verify the reminder schedule, provider-link expiry and expired-record cleanup. Document how to remove test accounts and their data. Check that logs do not expose keys, links or document contents.
- [ ] Repeat the automated tests, type check and production build. Test a restart, a timeout and a simultaneous offer change. Confirm zero duplicate events and zero unauthorized sends.
- [ ] Rehearse the scenario below on desktop and phone. Keep the [offline preview](kalNahi.html) clearly marked as simulated. Record the short demo and verify the submission instructions separately.

## 5. End-to-end demo

> Saturday ko 10 se 1 ke beech RO service book karo. 11 baje client meeting hai. AMC mein visit free hai, koi charge approve mat karna. Priya ke liye follow-up email bhi draft karo.

1. Start with an 11 AM meeting already on the test calendar. Review the transcript, the maintenance clause and the two proposed actions.
2. Have a second person offer 11 AM for ₹350. Show both the fee and time conflict. Ask for a free visit at a different time.
3. Review a revised noon offer at ₹0, confirm it and approve the Google Calendar event separately. Keep the 11 AM meeting intact.
4. Leave Priya's email as a draft. Reload and verify one visit reference, one new calendar event and one unsent draft. The repair stays open until the user verifies completion.

## Later releases

Live WhatsApp, telephone calls, payments, inbox monitoring, unattended outgoing messages, browser-closed push alerts, paid visit approvals and registration without owner approval are outside the proposed pilot. Review the results from five testers before expanding access.

See the [original build plan](BUILD-PLAN.md) for the demo goals and [local instructions](README.md) for the current app.
