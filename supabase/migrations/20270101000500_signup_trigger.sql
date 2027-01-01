-- Supabase Auth inserts the user first and writes app_metadata in a following update, so watch both.
create or replace function app.on_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare n text := left(trim(coalesce(new.raw_user_meta_data ->> 'nickname', '')), 40);
begin
  insert into app.profiles (id, nickname) values (new.id, case when char_length(n) >= 2 then n else '새 친구' end)
    on conflict (id) do nothing;
  return new;
end $$;
drop trigger drawlog_signup on auth.users;
create trigger drawlog_signup after insert or update of raw_app_meta_data on auth.users for each row
  when (new.raw_app_meta_data ->> 'app' = 'drawlog') execute function app.on_signup();
