-- Tes skema: tagihan, mulai ditagih (warga baru), pembayaran sebagian, pemasukan manual,
-- hak akses role, dan akses publik. Tidak bergantung pada bulan berjalan.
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
-- warga lama: ditagih sejak Januari tahun ini
insert into public.houses (block, number, resident_name, phone, billing_start)
  values ('G1', '17', 'Suyanto', '628123456789', (date_trunc('year', current_date::timestamp))::date);
-- visitor dan warga baru bergabung bulan ini: bawaan = bulan berjalan
insert into public.houses (block, number, resident_name, status) values ('G1', '19', 'Budi', 'visitor');
insert into public.houses (block, number, resident_name) values ('G1', '21', 'Warga Baru');
do $$ declare m int := extract(month from current_date)::int; begin
  assert (select count(*) from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-17') = m, 'warga lama: tagihan sejak Januari';
  assert (select count(*) from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-21') = 1, 'warga baru: hanya tagihan bulan berjalan';
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-21') = 35000, 'tagihan warga baru 35000';
end $$;
-- ubah mulai ditagih: lebih akhir menghapus tagihan, kembali lebih awal membuatnya lagi
update public.houses set billing_start = ((date_trunc('month', current_date::timestamp)) + interval '1 month')::date where code = 'G1-21';
do $$ begin assert (select count(*) from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-21') = 0, 'mulai ditagih diundur: tagihan dihapus'; end $$;
update public.houses set billing_start = (date_trunc('month', current_date::timestamp))::date where code = 'G1-21';
do $$ begin assert (select count(*) from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-21') = 1, 'mulai ditagih dimajukan: tagihan dibuat lagi'; end $$;

-- data tetap untuk hitungan: G1-17 punya 5 tagihan 35000 (Jan-Mei 2025)
delete from public.invoices where house_id = (select id from public.houses where code = 'G1-17');
insert into public.invoices (house_id, period, amount)
  select (select id from public.houses where code = 'G1-17'), d::date, 35000
  from generate_series('2025-01-01'::date, '2025-05-01'::date, interval '1 month') d;

-- ===== Bendahara mencatat pembayaran =====
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
insert into public.payments (house_id, amount, paid_at)
  select id, 35000 * 3, current_date from public.houses where code = 'G1-17';
do $$ declare r record; begin
  select * into r from public.v_house_balance where code = 'G1-17';
  assert r.months_overdue = 2, 'harus kurang 2 bulan, dapat ' || r.months_overdue;
  assert r.outstanding = 70000, 'tunggakan harus 70000';
  assert (select count(*) from public.v_monthly_dues) = 6, 'rekap bulanan: 5 bulan 2025 + bulan berjalan';
end $$;
insert into public.payments (house_id, amount) select id, 20000 from public.houses where code = 'G1-17';
do $$ declare r record; begin
  select * into r from public.v_house_balance where code = 'G1-17';
  assert r.outstanding = 50000, 'sisa harus 50000';
  assert r.months_overdue = 2, 'masih 2 bulan (satu sebagian)';
  assert (select count(*) from public.v_invoice_status where house_code = 'G1-17' and status = 'sebagian') = 1, 'satu tagihan sebagian';
end $$;
insert into public.expenses (category_id, amount, description, spent_at) values (1, 300000, 'Kebersihan', current_date - 3);
insert into public.incomes (amount, description) values (100000, 'Donasi warga');
do $$ begin
  assert (select count(*) from public.v_cash_ledger) = 4, 'buku kas: 2 iuran + 1 pemasukan manual + 1 pengeluaran';
  assert (select count(*) from public.v_cash_ledger where source = 'pemasukan' and description = 'Donasi warga' and kind = 'masuk') = 1, 'pemasukan manual berketerangan ada di buku kas';
  assert (select tx_date from public.v_cash_ledger where source = 'pengeluaran') = current_date - 3, 'pengeluaran memakai tanggal yang dipilih';
end $$;

-- ===== Hak akses bendahara dibatasi =====
do $$ begin
  begin insert into public.houses (block, number, resident_name) values ('G9', '1', 'X'); assert false, 'bendahara tidak boleh menambah rumah';
  exception when insufficient_privilege or others then if sqlerrm like 'bendahara%' then raise; end if; end;
  begin perform public.render_billing_message((select id from public.houses limit 1)); assert false, 'bendahara tidak boleh menagih WA';
  exception when others then if sqlerrm like 'bendahara%' then raise; end if; end;
  begin insert into public.incomes (amount, description) values (5000, '   '); assert false, 'keterangan kosong harus ditolak';
  exception when check_violation then null; end;
  assert (select count(*) from public.audit_log) = 0, 'bendahara tidak boleh membaca audit';
  delete from public.payments;
  assert (select count(*) from public.payments) > 0, 'bendahara tidak boleh menghapus pembayaran';
  delete from public.incomes;
  assert (select count(*) from public.incomes) = 1, 'bendahara tidak boleh menghapus pemasukan';
  begin perform public.apply_fee_rules(); assert false, 'bendahara tidak boleh menerapkan iuran';
  exception when others then if sqlerrm like 'bendahara%' then raise; end if; end;
end $$;

-- ===== Admin: pesan WhatsApp, audit, ubah iuran dan terapkan =====
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
do $$ declare m text; begin
  m := public.render_billing_message((select id from public.houses where code = 'G1-17'));
  assert m like '%Suyanto%' and m like '%Rp 50.000%' and m like '%G1-17%' and m like '%Apr 2025%', 'pesan WA salah: ' || m;
  assert (select count(*) from public.audit_log) >= 4, 'audit harus tercatat';
end $$;
insert into public.billing_reminders (house_id, message, outstanding, months_overdue)
  select id, 'tes', 50000, 2 from public.houses where code = 'G1-17';

insert into public.fee_rules (status, amount, effective_from)
  values ('tetap', 40000, (date_trunc('month', current_date::timestamp))::date)
  on conflict (status, effective_from) do update set amount = excluded.amount;
do $$ declare r jsonb; cur date := (date_trunc('month', current_date::timestamp))::date; begin
  r := public.apply_fee_rules(cur, true);
  assert (r ->> 'updated')::int = 1 and (r ->> 'delta')::numeric = 5000, 'pratinjau salah: ' || r;
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-21' and i.period = cur) = 35000, 'pratinjau tidak boleh mengubah data';
  r := public.apply_fee_rules(cur, false);
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-21' and i.period = cur) = 40000, 'tagihan bulan ini harus jadi 40000';
  assert (public.apply_fee_rules(cur, false) ->> 'updated')::int = 0, 'menerapkan ulang tidak boleh mengubah lagi';
  assert (select count(*) from public.invoices where period < cur and amount = 40000) = 0, 'bulan lalu tidak boleh berubah';
end $$;

-- ===== Warga (anon): hanya fungsi publik =====
reset role; set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ declare d jsonb; begin
  begin perform 1 from public.houses; assert false, 'anon tidak boleh membaca tabel houses';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.incomes; assert false, 'anon tidak boleh membaca pemasukan';
  exception when insufficient_privilege then null; end;
  d := public.public_dashboard();
  assert (d ->> 'houses_active')::int = 3, 'dashboard publik: warga aktif';
  assert (d ->> 'balance')::numeric = 125000 + 100000 - 300000, 'saldo publik salah: ' || (d ->> 'balance');
  assert (d ->> 'income_year')::numeric = 225000, 'pemasukan tahun ini salah: ' || (d ->> 'income_year');
  assert (d ->> 'spending_year')::numeric = 300000, 'pengeluaran tahun ini salah';
  -- 2 bulan (Apr, Mei 2025) + tagihan bulan berjalan yang dibuat saat iuran diterapkan
  assert (select months_overdue from public.public_house_status('g1-17')) = 3, 'status rumah publik salah';
  assert (select count(*) from public.public_block_grid()) = 3, 'grid blok salah';
  assert (select count(*) from public.public_monthly(12)) = 12, 'grafik 12 bulan harus 12 baris';
  assert (select count(*) from public.public_monthly(2)) = 2, 'grafik 2 bulan harus 2 baris';
  assert (select sum(income) from public.public_monthly(12)) = 225000, 'total pemasukan grafik salah';
end $$;
reset role;

-- ===== Iuran khusus per rumah =====
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
insert into public.houses (block, number, resident_name, custom_fee) values ('G1', '23', 'Iuran Khusus', 25000);
insert into public.houses (block, number, resident_name, status, custom_fee) values ('G1', '25', 'Visitor Khusus', 'visitor', 5000);
do $$ declare cur date := (date_trunc('month', current_date::timestamp))::date; begin
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-23' and i.period = cur) = 25000, 'tagihan memakai iuran khusus 25000';
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-25' and i.period = cur) = 5000, 'visitor dengan iuran khusus 5000';
  assert (select monthly_fee from public.v_house_balance where code = 'G1-23') = 25000, 'monthly_fee = iuran khusus';
  assert (select monthly_fee from public.v_house_balance where code = 'G1-21') = 40000, 'monthly_fee rumah biasa mengikuti aturan umum';
  assert (select custom_fee from public.v_house_balance where code = 'G1-21') is null, 'rumah biasa tanpa iuran khusus';
  -- penerapan global tidak mengubah rumah berkhusus (sudah sesuai)
  assert (public.apply_fee_rules(cur, true) ->> 'updated')::int = 0, 'iuran khusus tidak tertimpa aturan umum';
  -- ubah iuran khusus lalu terapkan hanya ke rumah itu
  update public.houses set custom_fee = 30000 where code = 'G1-23';
  assert (public.apply_fee_rules(cur, true, (select id from public.houses where code = 'G1-23')) ->> 'updated')::int = 1, 'pratinjau satu rumah';
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-23' and i.period = cur) = 25000, 'pratinjau tidak mengubah data';
  perform public.apply_fee_rules(cur, false, (select id from public.houses where code = 'G1-23'));
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-23' and i.period = cur) = 30000, 'tagihan rumah itu jadi 30000';
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-25' and i.period = cur) = 5000, 'rumah lain tidak berubah';
  -- hapus iuran khusus: kembali ke aturan umum setelah diterapkan
  update public.houses set custom_fee = null where code = 'G1-23';
  perform public.apply_fee_rules(cur, false, (select id from public.houses where code = 'G1-23'));
  assert (select i.amount from public.invoices i join public.houses h on h.id = i.house_id where h.code = 'G1-23' and i.period = cur) = 40000, 'kembali ke aturan umum 40000';
  begin update public.houses set custom_fee = -5 where code = 'G1-23'; assert false, 'iuran negatif harus ditolak';
  exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
do $$ begin
  begin perform public.apply_fee_rules(current_date, true, (select id from public.houses limit 1)); assert false, 'bendahara tidak boleh menerapkan iuran per rumah';
  exception when others then if sqlerrm like 'bendahara%' then raise; end if; end;
  begin update public.houses set custom_fee = 1 where code = 'G1-21'; assert (select custom_fee from public.houses where code = 'G1-21') is null, 'bendahara tidak boleh mengubah iuran khusus';
  exception when others then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- ===== Membuat tagihan ulang aman (tidak ganda) =====
do $$ declare a int; b int; begin
  a := public.generate_invoices(); b := public.generate_invoices();
  assert b = 0, 'generate_invoices kedua kali tidak boleh membuat tagihan baru';
end $$;
\echo 'LULUS: skema, tagihan, iuran khusus per rumah, mulai ditagih, pemasukan manual, pembayaran sebagian, hak akses role, dan akses publik berfungsi.'
