\set QUIET on
set role authenticated;
set request.jwt.claims = '{"sub":"<id du propriétaire du banc>","role":"authenticated","email":"<e-mail du propriétaire du banc>"}';
\timing on
\o /dev/null
select public.shell_bundle(now() - interval '1 day');
select public.shell_bundle(now() - interval '1 day');
select public.shell_bundle(now() - interval '1 day');
select public.inbox_view('internship', current_date, now() - interval '1 day', 'score', 'tier', null, null, null, null, false, null, null, 0, 40);
select public.inbox_view('internship', current_date, now() - interval '1 day', 'score', 'tier', null, null, null, null, false, null, null, 0, 40);
select public.inbox_view('internship', current_date, now() - interval '1 day', 'score', 'tier', null, null, null, null, false, null, null, 0, 40);
select public.inbox_page('internship', current_date, now() - interval '1 day', 'score', 'tier', null, null, null, null, false, null, null, 40, 40);
select public.inbox_page('internship', current_date, now() - interval '1 day', 'score', 'tier', null, null, null, null, false, null, null, 40, 40);
select public.inbox_page('internship', current_date, now() - interval '1 day', 'score', 'tier', null, null, null, null, false, null, null, 40, 40);
