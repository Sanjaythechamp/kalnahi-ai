# kalNahi AI pilot

The original local commands and browser storage continue to work when all four cloud variables are blank. Never expose that local server publicly. A cloud account starts with its own empty workspace. There is no automatic upload of existing local tasks.

## Preflight

Use Node 24. Stop any server using .next-pilot before building.

    npm ci
    npm run check
    npm test
    npm run build

Network tests use simulated responses. For a paid check with test data and a configured SARVAM_API_KEY, run the command below. Leave off --live to see the options without making any calls. The document and audio options submit those files to Sarvam.

    node --env-file-if-exists=.env.local scripts/check-sarvam.mts --live --audio sample.wav --document redacted.pdf

Check Bulbul separately via Listen in the app. Settings shows browser and account-specific counts of successful live requests and a manually entered spending total. Check billing directly. These counters exclude scripts, retries within an operation and failed requests. They are separate from the server's usage records described below. The cloud version limits each account's estimated spend per day; nothing limits the total across all accounts.

## Set up the cloud version

In the cloud version anyone who can reach the site can register with their email address, but a new account can do nothing until the owner (you) approves it. Do these steps in this order. Each one ends with how to tell that it worked.

Two words used below: **Supabase** is the hosted service that keeps the accounts and data, and its website has a **dashboard** where you change its settings. An **environment variable** is a named setting, such as `KN_ORIGIN`, that you give to the server when it starts, usually on your hosting provider's settings or secrets page. `.env.example` lists them.

### 1. Create the Supabase project and allow sign-ups

1. Create a dedicated test project. Avoid personal documents and live customer information.
2. In the dashboard, under Authentication, open the sign-in settings. Turn on new sign-ups ("Allow new users to sign up") and make sure the Email provider is enabled. See [general configuration](https://supabase.com/docs/guides/auth/general-configuration).
3. In the Email provider settings, if there is a setting for the length of the email code, set it to **6**. kalNahi accepts only 6-digit codes. The same place sets how long a code stays valid.

It worked if the settings show as saved.

### 2. Connect an email sender (SMTP)

SMTP is the standard way for a program to send email. You need an account with an email sending service, which gives you a server name, port, user name and password. Enter them in the dashboard under Authentication, in the SMTP settings ([instructions](https://supabase.com/docs/guides/auth/auth-smtp)).

Do not rely on Supabase's built-in sender. It is meant for testing: it sends only a few emails an hour and only to members of your Supabase project team. Your own sender also starts with an hourly cap in Supabase, which you can raise in the Authentication rate limit settings.

You will know it worked at step 7, when a code arrives in your inbox.

### 3. Put the code in the email templates

In the dashboard under Authentication, open the email templates. Edit **both** of these so the message contains `{{ .Token }}`, which Supabase replaces with the 6-digit code:

- **Magic link or OTP**, used for people who already have an account.
- **Confirm sign up**, used for people signing in for the first time.

Remove the link from both (`{{ .ConfirmationURL }}`). The app asks for a code; a link alone is no use to it. For example: `Your kalNahi code is {{ .Token }}`.

It worked if, at step 7 and step 8, the email shows a 6-digit number.

### 4. Create the database tables

In the dashboard's SQL editor, as the project owner, paste and run each file from the `supabase` folder, one at a time, in this order:

1. `provider.sql`
2. `workspace.sql`
3. `admin.sql` (accounts and usage records)
4. Turn on [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart), which runs jobs on a timetable.
5. `cron.sql`

`admin.sql` must run before `cron.sql`: one of the daily clean-up jobs in `cron.sql` uses something that `admin.sql` creates. If you set up this project earlier, run `admin.sql` and then run `cron.sql` again.

`cron.sql` queues due reviews every five minutes using Indian dates, even when no browser is open. At the next sign-in or reload the user sees due tasks. No email, push or provider messages are sent by these jobs. It also removes expired cloud provider records after a seven-day grace period and deletes usage records older than 90 days.

It worked if each file runs without an error, `kn_profiles` and `kn_usage` appear in the Table Editor, and `select jobname from cron.job;` in the SQL editor lists `kalnahi-review-queue`, `kalnahi-remove-expired-requests` and `kalnahi-trim-usage`.

### 5. Set the environment variables

Before you fill these in, you need a hosting service that can run the app (step 6) and the `https://` address it will give you. That address goes in `KN_ORIGIN`.

| Variable | What to put in it |
| --- | --- |
| `KN_ORIGIN` | The exact address people will open, starting with `https://`, with no slash at the end. Example: `https://kalnahi.example.com` |
| `SUPABASE_URL` | The exact project address, starting with `https://`, with no slash at the end. |
| `SUPABASE_ANON_KEY` | The project's public [API key](https://supabase.com/docs/guides/getting-started/api-keys), used for sign-in. |
| `SUPABASE_SERVICE_ROLE_KEY` | The project's secret key, used by the server to read and write data. Never put it in a browser, a public file or a message. |
| `SARVAM_API_KEY` | Your Sarvam key. Everyone's AI requests use it and spend your credits. Without it the AI features do not work. |
| `KN_ADMIN_EMAILS` | Your email address, for example `you@example.com`. Separate several owners with commas. |
| `KN_APPROVAL` | Optional. Set it to `on` to make new accounts wait for your approval on `/admin`. Left blank, anyone who verifies their email can use the app straight away, within their daily limit. |
| `KN_REVIEW_EMAIL` and `KN_REVIEW_CODE` | Optional. A shared test account for reviewers: an email address and a 6-digit code that you choose. Whoever enters both on the sign-in screen goes straight in. No email is sent, no name is asked and the account does not wait for approval. Set both or neither, do not use an owner's address, and remove both when the review is over. |
| `KN_CLIENT_IP_HEADER` | Optional. Leave it blank if unsure. See below. |

**Set `KN_ADMIN_EMAILS` before you sign in for the first time.** An account listed there is Active as soon as it registers. If you registered before it was set, your account waits for approval. To recover it, set the variable, restart the server, then sign in again or press **Check again**.

If that does not work, run this in the Supabase SQL editor, with your own address in lower case, then press **Check again**. It should return exactly one row; no rows means the email did not match any account.

    update public.kn_profiles set state = 'active' where email = 'you@example.com' returning email, state;

`KN_CLIENT_IP_HEADER` is optional. Your HTTPS proxy (the hosting component that receives visitors' requests and passes them to kalNahi) can put each visitor's network address in a request header. Naming that header here makes the limits on sign-in codes apply to each visitor separately. To use it:

1. Name a header only if the proxy sets it itself and **overwrites** whatever the visitor sent. A header the visitor can control lets them get around the per-visitor limits.
2. Remember that kalNahi uses the first value in the header. Some proxies add to the end of `x-forwarded-for` and keep what the visitor sent at the start. Do not use it with such a proxy.
3. If unsure, leave the variable blank.

Leaving it blank is safe in that nobody can dodge a limit with a header. The cost is that all visitors share one allowance of 20 sign-in requests a minute, so one visitor can briefly block sign-in for everyone.

### 6. Build and start the server

1. Build the container (a packaged copy of the app) from the project folder:

       docker build -t kalnahi-pilot .

2. Run **one** copy of it behind HTTPS, with the variables from step 5 supplied by the hosting platform. It listens on port 3210 unless `PORT` says otherwise.
3. In the HTTPS proxy, pass on the public `Host` header, limit how often one visitor can send requests, limit request size to 5.5 MB, and do not let the internet reach port 3210 directly.

The server keeps some things only in memory, so run a single copy. Multi-instance and serverless hosting need shared session storage first. A restart keeps people signed in, but disconnects Google, drops documents still being read, resets the sign-in code limits and forgets any usage amounts that could not be saved. After changing a variable, restart the server.

It worked if the server starts (the container refuses to start when a cloud setting is missing or is not a bare `https://` address) and your address shows a screen headed **Create your account or sign in**.

Google sending and calendar are optional. To use them, set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and register your `KN_ORIGIN` followed by `/api/callback` as the redirect address in Google. Use only a dedicated Google test account.

### 7. Sign in as the owner

Open your address, enter an email listed in `KN_ADMIN_EMAILS`, press **Send code**, type the code and press **Verify**. The first time, give a name (a phone number is optional) and press **Finish**.

It worked if the app opens without a waiting screen, the menu button shows **Admin** under **Quick actions**, and `/admin` opens. If you see **Waiting for approval** instead, follow the recovery in step 5.

### 8. Register a second account and approve it

In another browser, sign in with a different email address. It should stop at **Waiting for approval**. On your `/admin` page press **Refresh**, then **Approve** next to that person. In their browser press **Check again**.

It worked if the app opens for them.

## What to tell your users

- Sign-in is by a 6-digit code sent by email. There is no password.
- One code can be requested per email address every 60 seconds, and at most 5 an hour. Supabase has its own limits too (by default also 60 seconds between codes), and may make you wait longer.
- At most 5 attempts at entering a code per email address are allowed in 10 minutes. After that, wait 10 minutes and request a new code.
- The server also limits everyone together: 20 sign-in attempts a minute. With `KN_CLIENT_IP_HEADER` set, each visitor can request 10 codes an hour and make 20 attempts in 10 minutes. With it blank, all visitors together share 20 requests a minute, counting both code requests and attempts.
- The sign-in lasts 30 days on that device. It is renewed while the app is in use, so the 30 days run from the last renewal. **Sign out** ends it at once.
- Google stays connected for about an hour after you connect it, even while you use the app; then connect it again. A server restart also disconnects it.
- A new account waits until the owner approves it. An account that has been turned off shows **This account has been turned off.**

People who had a password account from the earlier invite-only test sign in by code too. They give a name and wait for approval like anyone new, and their saved tasks are kept.

## Running it day to day

### The admin page

Open `/admin` while signed in as an owner, or use **Admin** in the menu. **Users** lists everyone with last seen, app version, AI calls today, estimated rupees today, daily limit and status, with **Approve**, **Disable** and **Enable** buttons. **Usage** shows the last 30 days for everyone or one person. **Errors** lists the 100 most recent failed operations. An owner account cannot be turned off.

### The daily limit

- Every account, including yours, starts at **₹25 a day**. Type a new amount from 0 to 1000 rupees in the **Limit** box and press Enter. 0 stops all paid AI features for that account.
- The day is the Indian calendar day; the count starts again at midnight IST.
- At the limit, a typed request is planned by the basic built-in planner, with a notice. Voice, spoken replies, document reading, calls and the summary are refused with "Today's AI limit is reached. It resets at midnight." Everything that costs nothing keeps working.
- The check happens before a request starts. The request that crosses the limit is still carried out, and several requests sent at the same moment can all pass, so an account can go somewhat over.
- A failed operation is recorded too, and counts the cost of any Sarvam calls that succeeded before it failed. A call that Sarvam rejected or never answered is counted as ₹0.
- The number of pages in a PDF is an estimate made from the file, so a document's cost can be counted too high or too low.
- If a usage record cannot be saved, the server remembers the amount in memory and still counts it towards the limit. A restart forgets it.

### The rupee figures are estimates

The prices in the app were read from [Sarvam's public price page](https://www.sarvam.ai/api-pricing) on 27 December 2026 and are written into the code (`lib/meter.ts`), so they do not update themselves. Chat is charged at Sarvam's separate input and output prices when its reply counts the two apart; it is still slightly overstated, because cached input is charged in full. If a reply gives only a total, every token is charged at the higher output price. Speech-to-text uses the general speech-to-text price, and audio length is estimated from file size. The price page did not say whether tax is included. Treat the admin page's rupee figures as an estimate and **Sarvam's own dashboard as the bill**.

## Acceptance tests

Accounts and limits (A and B are two test accounts that are not owners):

1. A and B register. Both show **Waiting for approval** and cannot use the app. Approve A only. A can use the app; B still waits.
2. A makes some AI requests. On `/admin`, A's **Calls today** and **₹ today** go up. Set A's limit below today's amount (0 is the quickest). A's next voice or spoken-reply request is refused, and A's next typed request is planned by the basic planner with "Today's AI limit is reached, so this plan used the basic planner. It resets at midnight."
3. Press **Disable** for A. A's next request is refused. Press **Enable**; A has access again after a reload.
4. Signed in as A, open `/admin`. It sends A back to the app, and the menu shows no **Admin** link. Requests sent straight to the admin operations by a non-owner are covered by `npm test`.
5. Restart the server and reload as A. A is still signed in.
6. Start the app with the four cloud variables blank (the local commands in `README.md`). It behaves as before: no sign-in, no admin page, no usage records.
7. In the Supabase Table Editor, look through `kn_usage`, and at the **Errors** tab on `/admin`. No row contains any text from a request or a reply.

The rest of the app:

- Sign in as A and save two tasks. Open a second browser as B (approved for this test) and confirm it starts empty. Return as A and verify the tasks survive reload. Edit the same snapshot from two devices. The second save must stop and offer a private backup. Review it before discarding changes.
- Open a provider link on another device. Offer ₹350 and a conflicting time. Ask for a fee waiver. Try a free time that is busy only on Google. Acceptance should fail when Google is connected. Try a free available time and check the booking reference. Publish the event only after its separate approval. Without Google the app checks its own bookings.
- Update the offer while availability is being checked. The owner must refresh before accepting. Confirm a replay of the same Google action returns the previous receipt. A timeout must remain unverified. Check the account manually and avoid creating another draft or event until reconciled.
- Set a task review date, close the app and check the reminder queue after the next job. Verify completion removes it on the following run. Test notifications with a browser that allows them.
- Check expiration, disconnects, a server restart and failed uploads. Provider links contain private access tokens. Do not put them into public demos or logs.

## Boundaries

Cloud workspaces store messages, extracted evidence, approval state, tasks and service links. Original uploads go to Sarvam for extraction. Original file archiving is intentionally disabled.

The server also keeps two records for the admin page. `kn_profiles` holds each account's email, name, optional phone number (not verified), state, daily limit, sign-up time, last-seen time and app version. `kn_usage` holds one row per paid AI operation: which account, when, which kind of operation, whether it worked, Sarvam's error number if it failed, a rough size and an estimated cost. It holds **no content**: no request text, transcripts, audio, documents or replies. Usage rows are deleted after 90 days once `cron.sql` is running. All amounts are estimates.

Other data and action receipts remain until the test account is deleted; deleting a user in Supabase Authentication also deletes that account's profile and usage rows. Browser usage counters remain on the device. Delete test accounts after the trial. Workspace saves use optimistic version checks. External actions and saves are separate operations, so manually reconcile uncertain results. Use synthetic data until the hosting configuration, access controls, privacy and live integrations have been checked.
