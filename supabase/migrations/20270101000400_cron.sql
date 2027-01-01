-- Times are UTC; Korea is UTC+9 all year.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('drawlog-midnight', '0 15 * * *', 'select app.run_midnight()');
select cron.schedule('drawlog-noon', '0 3 * * *', 'select app.run_noon()');
select cron.schedule('drawlog-night', '0 14 * * *', 'select app.run_night()');

-- Needs two Vault secrets set at deploy time: drawlog_functions_url and drawlog_cron_secret.
select cron.schedule('drawlog-cleanup', '20 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'drawlog_functions_url') || '/cleanup-storage',
    headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'drawlog_cron_secret')),
    body := '{}'::jsonb)
$$);
