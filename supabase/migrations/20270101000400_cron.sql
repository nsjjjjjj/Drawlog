-- Times are UTC; Korea is UTC+9 all year. File cleanup runs from Vercel Cron because it needs the Storage API.
create extension if not exists pg_cron;
select cron.schedule('drawlog-midnight', '0 15 * * *', 'select app.run_midnight()');
select cron.schedule('drawlog-noon', '0 3 * * *', 'select app.run_noon()');
select cron.schedule('drawlog-night', '0 14 * * *', 'select app.run_night()');
