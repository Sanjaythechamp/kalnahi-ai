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

Check Bulbul separately via Listen in the app. Settings shows browser and account-specific counts of successful live requests and a manually entered spending total. Check billing directly. These counters exclude scripts, retries within an operation and failed requests. There is no enforced spending ceiling.

## Invite-only cloud test

1. Choose a dedicated test project. [Disable new sign-ups](https://supabase.com/docs/guides/auth/general-configuration) and provision confirmed password accounts for testers. Avoid personal documents and live customer information.
2. Apply supabase/provider.sql then supabase/workspace.sql as the project owner. Enable [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) before running supabase/cron.sql. This queues due reviews every five minutes using Indian dates, even when no browser is open. At the next sign-in or reload the user sees due tasks. No email, push or provider messages are sent by the worker. Expired cloud provider records are purged after a seven-day grace period.
3. Run one persistent Node container behind HTTPS. Forward the public Host header, apply request throttling and a 5.5 MB body limit at the ingress, and restrict access to the backend port. Set KN_ORIGIN to the exact HTTPS website origin and SUPABASE_URL to the exact project origin, both without trailing slashes. Supply SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY via runtime secrets. Use the project [API keys](https://supabase.com/docs/guides/getting-started/api-keys) for client sign-in and server data access respectively. Never expose the service secret to a browser. The container refuses to start with missing cloud settings.
4. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET and register the exact HTTPS origin followed by /api/callback as the redirect. Use only a dedicated Google test account. Leave the shared Sarvam key blank to require each tester to connect individually.
5. Build the container from the project root with docker build -t kalnahi-pilot . and supply the environment through the hosting platform. Use a single instance. Sessions, linked account tokens and document job IDs are in memory. Signing in again is required within one hour or after a restart. Multi-instance and serverless hosting need shared session storage first.

## Acceptance tests

- Sign in as A and save two tasks. Open a second browser as B and confirm it starts empty. Return as A and verify the tasks survive reload. Edit the same snapshot from two devices. The second save must stop and offer a private backup. Review it before discarding changes.
- Open a provider link on another device. Offer ₹350 and a conflicting time. Ask for a fee waiver. Try a free time that is busy only on Google. Acceptance should fail when Google is connected. Try a free available time and check the booking reference. Publish the event only after its separate approval. Without Google the app checks its own bookings.
- Update the offer while availability is being checked. The owner must refresh before accepting. Confirm a replay of the same Google action returns the previous receipt. A timeout must remain unverified. Check the account manually and avoid creating another draft or event until reconciled.
- Set a task review date, close the app and check the reminder queue after the next job. Verify completion removes it on the following run. Test notifications with a browser that allows them.
- Check expiration, disconnects, a server restart and failed uploads. Provider links contain private access tokens. Do not put them into public demos or logs.

## Boundaries

Cloud workspaces store messages, extracted evidence, approval state, tasks and service links. Original uploads go to Sarvam for extraction. Original file archiving is intentionally disabled. Data and action receipts remain until the test account is deleted. Browser usage counters remain on the device. Delete test accounts after the trial. Workspace saves use optimistic version checks. External actions and saves are separate operations, so manually reconcile uncertain results. Use synthetic data until the hosting configuration, access controls, privacy and live integrations have been checked.
