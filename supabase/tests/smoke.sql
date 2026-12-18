-- Tes skema: aturan tagihan, pembayaran sebagian, hak akses role, dan akses publik.
\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test'),
  ('00000000-0000-0000-0000-0000000000b2', 'bendahara@test');
insert into public.profiles (id, full_name, role_id)
  select '00000000-0000-0000-0000-0000000000a1', 'Admin Uji', id from public.roles where code = 'admin';
insert into public.profiles (id, full_name, role_id)
  select '00000000-0000-0000-0000-0000000000b2', 'Bendahara Uji', id from public.roles where code = 'bendahara';

do $$ begin assert (select amount from public.fee_rules where status = 'tetap') = 15000, 'iuran Tetap bawaan harus 15000'; end $$;
update public.fee_rules set amount = 35000 where status = 'tetap';  -- angka uji

-- ===== Admin menambah warga =====
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
insert into public.houses (block, number, resident_name, phone) values ('G1', '17', 'Suyanto', '628123456789');
insert into public.houses (block, number, resident_name, status) values ('G1', '19', 'Budi', 'visitor');
do $$ begin
  assert (select count(*) from public.invoices) = 12 + 12, 'tagihan tahun berjalan harus dibuat otomatis';
end $$;

-- ===== Bendahara mencatat pembayaran =====
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
insert into public.payments (house_id, amount, paid_at)
  select id, 35000 * (extract(month from current_date)::int - 2), current_date from public.houses where code = 'G1-17';
do $$ declare r record; begin
  select * into r from public.v_house_balance where code = 'G1-17';
  assert r.months_overdue = 2, 'harus kurang 2 bulan, dapat ' || r.months_overdue;
  assert r.outstanding = 70000, 'tunggakan harus 70000';
end $$;
do $$ begin assert (select count(*) from public.v_monthly_dues) = extract(month from current_date)::int, 'rekap bulanan harus satu baris per bulan'; end $$;
-- pembayaran sebagian
insert into public.payments (house_id, amount) select id, 20000 from public.houses where code = 'G1-17';
do $$ declare r record; begin
  select * into r from public.v_house_balance where code = 'G1-17';
  assert r.outstanding = 50000, 'sisa harus 50000';
  assert r.months_overdue = 2, 'masih 2 bulan (satu sebagian)';
  assert (select count(*) from public.v_invoice_status where house_code = 'G1-17' and status = 'sebagian') = 1, 'satu tagihan sebagian';
end $$;
-- pengeluaran
insert into public.expenses (category_id, amount, description) values (1, 300000, 'Kebersihan');

-- ===== Hak akses bendahara dibatasi =====
do $$ begin
  begin insert into public.houses (block, number, resident_name) values ('G9', '1', 'X'); assert false, 'bendahara tidak boleh menambah rumah';
  exception when insufficient_privilege or others then if sqlerrm like 'bendahara%' then raise; end if; end;
  begin perform public.render_billing_message((select id from public.houses limit 1)); assert false, 'bendahara tidak boleh menagih WA';
  exception when others then if sqlerrm like 'bendahara%' then raise; end if; end;
  assert (select count(*) from public.audit_log) = 0, 'bendahara tidak boleh membaca audit';
  delete from public.payments;
  assert (select count(*) from public.payments) > 0, 'bendahara tidak boleh menghapus pembayaran';
end $$;

-- ===== Admin: pesan WhatsApp dan audit =====
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
do $$ declare m text; begin
  m := public.render_billing_message((select id from public.houses where code = 'G1-17'));
  assert m like '%Suyanto%' and m like '%Rp 50.000%' and m like '%G1-17%', 'pesan WA salah: ' || m;
  assert (select count(*) from public.audit_log) >= 4, 'audit harus tercatat';
  assert public.generate_invoices() = 0, 'generate ulang tidak boleh menggandakan';
end $$;
insert into public.billing_reminders (house_id, message, outstanding, months_overdue)
  select id, 'tes', 50000, 2 from public.houses where code = 'G1-17';

-- ===== Admin: ubah nominal iuran lalu terapkan ke semua tagihan =====
insert into public.fee_rules (status, amount, effective_from)
  values ('tetap', 40000, (date_trunc('month', current_date::timestamp))::date)
  on conflict (status, effective_from) do update set amount = excluded.amount;
do $$ declare r jsonb; cur date := (date_trunc('month', current_date::timestamp))::date; begin
  r := public.apply_fee_rules(cur, true);
  assert (r ->> 'updated')::int = 1 and (r ->> 'delta')::numeric = 5000, 'pratinjau salah: ' || r;
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-17' and i.period = cur) = 35000, 'pratinjau tidak boleh mengubah data';
  r := public.apply_fee_rules(cur, false);
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-17' and i.period = cur) = 40000, 'tagihan bulan ini harus jadi 40000';
  assert (public.apply_fee_rules(cur, false) ->> 'updated')::int = 0, 'menerapkan ulang tidak boleh mengubah lagi';
  assert (select count(*) from public.invoices i where i.period < cur and i.amount = 40000) = 0, 'bulan lalu tidak boleh berubah';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
do $$ begin
  begin perform public.apply_fee_rules(); assert false, 'bendahara tidak boleh menerapkan iuran';
  exception when others then if sqlerrm like 'bendahara%' then raise; end if; end;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);

-- ===== Warga (anon): hanya fungsi publik =====
reset role; set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ declare d jsonb; begin
  begin perform 1 from public.houses; assert false, 'anon tidak boleh membaca tabel houses';
  exception when insufficient_privilege then null; end;
  d := public.public_dashboard();
  assert (d ->> 'houses_active')::int = 2, 'dashboard publik salah';
  assert (d ->> 'balance')::numeric = 35000 * (extract(month from current_date)::int - 2) + 20000 - 300000, 'saldo publik salah';
  assert (select months_overdue from public.public_house_status('g1-17')) = 2, 'status rumah publik salah';
  assert (select count(*) from public.public_block_grid()) = 2, 'grid blok salah';
  assert (select count(*) from public.public_monthly(12)) = 12, 'grafik 12 bulan harus 12 baris';
  assert (select count(*) from public.public_monthly(2)) = 2, 'grafik 2 bulan harus 2 baris';
  assert (select sum(income) from public.public_monthly(12)) = 35000 * (extract(month from current_date)::int - 2) + 20000, 'total pemasukan grafik salah';
end $$;
reset role;
\echo 'LULUS: skema, tagihan, pembayaran sebagian, hak akses role, dan akses publik berfungsi.'
