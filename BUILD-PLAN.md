# kalNahi AI

**Resolution 05 · Stop Procrastinating**  
Solo build · 25–29 December 2026 · ₹500 ceiling · Target submission readiness on the 29th

A person gives a household errand and a work commitment to one assistant in their own language. The assistant checks a document, coordinates a visit, protects the meeting, and shows what actually happened.

## Try the design

Open [kalNahi.html](kalNahi.html) directly in a browser. No setup, network, account or key is required. The demo clock is fixed to Thursday, 24 December 2026 in India. The sample week runs from 21 to 27 December.

- On **Today**, open **RO service plan.pdf**. Read the highlighted clause. Review the ₹350 charge and request a waiver. The sample provider proposes 11 AM, which conflicts with the client demo. Verify the alternative and approve a free visit at noon.
- Open **Calendar** on Saturday, 26 December. The original meeting and the new visit must both appear. **Export day** downloads a real .ics file with preview labels. Only import it if you want sample events on a calendar.
- Open **Voice** through the waveform or orb. Switch between Hinglish and English, try the scripted request, and inspect the proposed message to Priya and the portfolio block before approval. The email action can finish while the meeting remains pending.
- Open **Chat** to review the result. Use **+** to add a personal task, then mark it complete in **Tasks**. Select the moon or sun for the other theme. **Reset preview** clears local sample progress and any personal tasks entered here after confirmation.

Personal tasks, theme, chat and approvals use browser storage when available. Use fictional information. The preview uses an illustrative agreement, scripted replies and simulated service, voice and email actions. The microphone stays off. No live AI, provider, background job, account connection or cloud event is involved.

[Desktop](preview/Today.png) · [Dark mode](preview/Dark.png) · [Mobile](preview/Mobile.png) · [Voice](preview/Voice.png)

## Product and design decisions

**Primary user** — A busy professional coordinating household appointments around work. The first test is whether they can confidently delegate one real errand without repeatedly checking two conversations and a calendar.

**Visual language** — System typography, quiet surfaces, one blue action per decision, generous spacing and a custom violet and blue voice orb. The dashboard keeps conflicts and costs visible. Voice mode expands the orb and hides navigation while the person speaks. Keep approvals readable with motion disabled and preserve the same task state across every interface.

**Product boundary** — A provider can propose times and prices. Only the user can grant permission. A sent request means waiting. A confirmed visit requires provider evidence. Mark the appliance repair itself complete only after the user verifies it.

## Live implementation after kickoff

Use a single Next.js and TypeScript application with server routes, Supabase Auth, private document storage and PostgreSQL. A scheduled worker resumes pending jobs. Reuse the design, replace the scripted data source, and keep demo sessions isolated from live accounts.

| Component | Implementation | Acceptance test |
| --- | --- | --- |
| Capture | Voice notes to [Saaras v4](https://docs.sarvam.ai/api/api-guides-tutorials/models/saaras) in code-mixed mode. Text input remains available. | User corrects names and dates in the transcript before sending. |
| Plan | [Sarvam 105B](https://docs.sarvam.ai/api/token-factory/chat-completions) returns structured tasks. Validate the arguments on the server. | One utterance produces two independently tracked actions with explicit recipients and times. |
| Evidence | [Document AI Extract](https://docs.sarvam.ai/doc-ai/extract/overview) returns coverage, expiry, exclusions and page references. | Missing terms remain unknown. Show the original clause when a fee is disputed. |
| Coordinate | A consenting test provider opens an expiring, single-request link and proposes a slot and fee. Recheck availability immediately before booking. | A different person can reject the first proposal or enter an unplanned price. No scripted answer in live mode. |
| Schedule | Use [Calendar free/busy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) and [event creation](https://developers.google.com/workspace/calendar/api/guides/create-events) with an authorized test calendar. | One confirmed appointment creates one event. Repeated callbacks produce zero duplicates. |
| Communicate | Use [Gmail send-only access](https://developers.google.com/workspace/gmail/api/auth/scopes) on an allowlisted demo account. Capture provider replies through the link. | User sees the recipient and exact message before sending. A send receipt never counts as a reply. |
| Report | Read the result aloud with [Bulbul v4 Flash](https://docs.sarvam.ai/api/api-guides-tutorials/models/bulbul) and show the evidence in text. | Missing confirmation means a visible pending state, even if a draft or calendar hold exists. |

### State and recovery

Store requests, tasks, approvals, provider offers, scheduled actions and receipts separately. Each record belongs to a user. Expose only the specific request to the provider. Each approval binds to an exact version of the recipient, terms, price and requested time. Invalidate it if any of those change.

1. Capture the instruction, time zone and limits. Ask about ambiguous dates or missing recipients.
2. Show a reviewable plan. Reject writes that lack matching approval.
3. Execute approved actions once. Track a unique action ID. Reconcile any ambiguous timeout with the provider before retrying.
4. On a reply, compare fee, duration and times with the approved constraints. Offer alternatives without revealing private calendar titles.
5. Record provider confirmation and calendar sync independently. If calendar creation fails, retry that step alone. Keep the confirmed visit visible.
6. Store keys and OAuth tokens on the server. Keep sample files fictional, redact logs, expire uploads and never include credentials in public commits. Treat incoming text and documents as data.

## Solo sprint

| Day | Build first | End-of-day proof |
| --- | --- | --- |
| 25 Dec | Start the public project, connect speech and planning, add server-side validation. | A new Hinglish request produces two editable tasks. |
| 26 Dec | Persist tasks, approvals and service plan extraction. | Reload without losing the proposal or evidence. |
| 27 Dec | Connect an independent test provider and calendar. | A live counteroffer changes the outcome. |
| 28 Dec | Add approved follow-up, voice response, duplicate prevention and failure tests. | Reject a ₹350 fee and a conflicting time. Demonstrate recovery after a refresh. |
| 29 Dec | Freeze the demo, record the video, publish setup instructions and verify the submission path. | A new tester can reproduce the core flow without personal credentials. |

Keep a standalone demo if account access is delayed. Defer paid telephone calling, live WhatsApp, unrestricted inbox access and payments. Use WhatsApp-style chat inside the app. Label every simulated action in the submission.

### Budget and launch

Use free development tiers where eligible. Start with existing [Sarvam credits and pay-as-you-go rates](https://www.sarvam.ai/api-pricing). Plan up to ₹300 for additional usage and reserve ₹200 for contingencies, taxes included. Check the minimum top-up before buying, disable automatic purchases, and rate-limit anonymous demos. No purchase is required to view this design.

Check the [official event page](https://www.sarvam.ai/year-end-hackathon) and [organizer Discord](https://discord.com/invite/5rAsykttcs) for current rules and the exact cutoff. Keep the pre-kickoff design separate from sprint work and disclose it accurately. Commit meaningful changes each build day. Log progress separately from the final submission.

### 90-second demo

- **0–15 s** — Speak the errand in Hinglish. Name the protected meeting and zero-fee limit.
- **15–30 s** — Show the transcript, agreement clause and authorized request.
- **30–55 s** — Let a second person choose a conflicting time or unexpected charge in the provider view.
- **55–75 s** — Resolve the conflict, approve the changed offer and show the receipt and calendar event.
- **75–90 s** — Return to chat and show the same decision history. Contrast a confirmed visit with a meeting still awaiting a reply.

Before expanding, test with five people. Record how many complete the booking unaided, how many understand what was authorized, and whether anyone mistakes a pending request for a confirmed visit. Count duplicate events and unauthorized sends separately. Both should be zero.

