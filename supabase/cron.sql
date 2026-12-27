-- Enable Supabase Cron first, then run as the database owner.
select cron.schedule('kalnahi-review-queue','*/5 * * * *','select public.kn_queue_reviews()');
select cron.schedule('kalnahi-remove-expired-requests','15 2 * * *',
  $$delete from public.kn_requests where expires_ms < (extract(epoch from now() - interval '7 days') * 1000)::bigint$$);
select cron.schedule('kalnahi-trim-usage','30 2 * * *','select public.kn_trim_usage()');
