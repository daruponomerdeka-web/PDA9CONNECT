-- Peran koneksi PostgREST (meniru Supabase) dan dua pengguna uji.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator noinherit login password 'testpass';
  end if;
end $$;
grant anon, authenticated to authenticator;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test'),
  ('00000000-0000-0000-0000-0000000000b2', 'bendahara@test');
insert into public.profiles (id, full_name, role_id)
  select '00000000-0000-0000-0000-0000000000a1', 'Admin Uji', id from public.roles where code = 'admin';
insert into public.profiles (id, full_name, role_id)
  select '00000000-0000-0000-0000-0000000000b2', 'Bendahara Uji', id from public.roles where code = 'bendahara';

update public.fee_rules set amount = 35000 where status = 'tetap';  -- angka uji
