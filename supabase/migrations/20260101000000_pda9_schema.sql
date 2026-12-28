-- =====================================================================
-- PDA9 CONNECT - Skema database (Supabase / PostgreSQL 15+)
-- Prinsip: aman (RLS di semua tabel), transparan (laporan publik tanpa
-- membuka data pribadi), teraudit (semua perubahan tercatat), fleksibel
-- (role dan izin bisa diatur admin).
-- =====================================================================

-- Pengaman: skema ini hanya untuk database kosong.
do $$ begin
  if exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
             where n.nspname = 'public' and t.typname = 'resident_status') then
    raise exception 'Skema PDA9 sudah terpasang. Untuk memperbarui tanpa menghapus data, jalankan pda9-upgrade.sql. Untuk mulai dari nol, jalankan pda9-reset.sql lebih dulu.';
  end if;
end $$;

create schema if not exists private;

-- ---------- 1. Tipe data -------------------------------------------
create type public.resident_status as enum ('tetap', 'visitor');
create type public.payment_method  as enum ('tunai', 'transfer');

-- ---------- 2. Role dan izin (fleksibel, bisa di-CRUD admin) ---------
create table public.permissions (
  code        text primary key,
  description text not null
);

create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[a-z][a-z0-9_]*$'),
  name        text not null,
  is_system   boolean not null default false,   -- role bawaan tidak boleh dihapus
  created_at  timestamptz not null default now()
);

create table public.role_permissions (
  role_id    uuid not null references public.roles(id) on delete cascade,
  permission text not null references public.permissions(code) on delete cascade,
  primary key (role_id, permission)
);

-- Pengguna aplikasi (hanya pengurus: Admin, Bendahara, dst). Warga tidak login.
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null,
  role_id     uuid not null references public.roles(id),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index profiles_role_idx on public.profiles(role_id);

-- ---------- 3. Data rumah / warga ------------------------------------
create table public.houses (
  id            uuid primary key default gen_random_uuid(),
  block         text not null check (block ~ '^[A-Z0-9]{1,4}$'),
  number        text not null check (number ~ '^[0-9]{1,4}[A-Z]?$'),
  code          text generated always as (block || '-' || number) stored,   -- contoh: G1-17
  resident_name text not null check (length(trim(resident_name)) > 0),
  phone         text check (phone is null or phone ~ '^62[0-9]{8,13}$'),   -- format WhatsApp: 62812...
  status        public.resident_status not null default 'tetap',
  is_active     boolean not null default true,                              -- nonaktif = tidak ditagih, riwayat tetap ada
  billing_start date not null default (date_trunc('month', current_date::timestamp))::date
                check (billing_start = (date_trunc('month', billing_start::timestamp))::date),  -- mulai ditagih (warga baru di tengah tahun)
  custom_fee    numeric(12,0) check (custom_fee is null or custom_fee >= 0),  -- iuran khusus per bulan; kosong = ikut aturan umum (fee_rules)
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (block, number)
);
create unique index houses_code_key on public.houses(code);
create index houses_status_idx on public.houses(status) where is_active;

-- ---------- 4. Aturan iuran (bisa diatur admin, berversi per tanggal) -
create table public.fee_rules (
  id             uuid primary key default gen_random_uuid(),
  status         public.resident_status not null,
  amount         numeric(12,0) not null check (amount >= 0),     -- rupiah per bulan
  effective_from date not null default (date_trunc('month', current_date::timestamp))::date
                 check (effective_from = (date_trunc('month', effective_from::timestamp))::date),
  created_by     uuid default auth.uid() references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (status, effective_from)
);

-- ---------- 5. Tagihan bulanan dan pembayaran ------------------------
create table public.invoices (
  id         uuid primary key default gen_random_uuid(),
  house_id   uuid not null references public.houses(id) on delete cascade,
  period     date not null check (period = (date_trunc('month', period::timestamp))::date),
  amount     numeric(12,0) not null check (amount >= 0),
  created_at timestamptz not null default now(),
  unique (house_id, period)
);

-- Pembayaran boleh sebagian. Pembayaran otomatis menutup tagihan tertua lebih dulu.
create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  house_id     uuid not null references public.houses(id) on delete restrict,
  amount       numeric(12,0) not null check (amount > 0),
  paid_at      date not null default current_date,
  method       public.payment_method not null default 'tunai',
  receipt_path text,                                  -- berkas di Storage bucket "receipts"
  note         text,
  recorded_by  uuid not null default auth.uid() references auth.users(id),
  created_at   timestamptz not null default now()
);
create index payments_house_idx on public.payments(house_id, paid_at);

-- ---------- 6. Pengeluaran kas ---------------------------------------
create table public.expense_categories (
  id   smallint generated always as identity primary key,
  name text not null unique
);

create table public.expenses (
  id           uuid primary key default gen_random_uuid(),
  category_id  smallint references public.expense_categories(id),
  amount       numeric(12,0) not null check (amount > 0),
  spent_at     date not null default current_date,
  description  text not null check (length(trim(description)) > 0),
  receipt_path text,
  recorded_by  uuid not null default auth.uid() references auth.users(id),
  created_at   timestamptz not null default now()
);
create index expenses_date_idx on public.expenses(spent_at);

-- Pemasukan manual di luar iuran (donasi, sewa fasilitas, dan lain-lain), wajib berketerangan.
create table public.incomes (
  id          uuid primary key default gen_random_uuid(),
  amount      numeric(12,0) not null check (amount > 0),
  received_at date not null default current_date,
  description text not null check (length(trim(description)) > 0),
  recorded_by uuid not null default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now()
);
create index incomes_date_idx on public.incomes(received_at);

-- ---------- 7. Penagihan WhatsApp ------------------------------------
create table public.message_templates (
  code       text primary key,
  body       text not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.billing_reminders (
  id            uuid primary key default gen_random_uuid(),
  house_id      uuid not null references public.houses(id) on delete cascade,
  channel       text not null default 'whatsapp' check (channel in ('whatsapp')),
  message       text not null,
  outstanding   numeric(12,0) not null,
  months_overdue integer not null,
  sent_by       uuid not null default auth.uid() references auth.users(id),
  sent_at       timestamptz not null default now()
);
create index billing_reminders_house_idx on public.billing_reminders(house_id, sent_at desc);

-- ---------- 8. Riwayat audit -----------------------------------------
create table public.audit_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  record_id  text,
  action     text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data   jsonb,
  new_data   jsonb,
  actor      uuid,
  created_at timestamptz not null default now()
);
create index audit_log_time_idx on public.audit_log(created_at desc);
create index audit_log_table_idx on public.audit_log(table_name, record_id);

-- =====================================================================
-- Fungsi bantu
-- =====================================================================

-- Apakah pengguna login adalah pengurus aktif?
create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active)
$$;

-- Apakah pengguna login punya izin tertentu lewat role-nya?
create function public.has_permission(p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles pr
    join public.role_permissions rp on rp.role_id = pr.role_id
    where pr.id = (select auth.uid()) and pr.is_active and rp.permission = p_permission
  )
$$;

-- Nominal iuran per bulan untuk status dan periode tertentu.
create function public.fee_for(p_status public.resident_status, p_period date) returns numeric
language sql stable security definer set search_path = '' as $$
  select amount from public.fee_rules
  where status = p_status and effective_from <= p_period
  order by effective_from desc limit 1
$$;

-- Buat tagihan bulanan untuk semua rumah aktif (aman dijalankan berulang).
create function public.generate_invoices(
  p_from date default (date_trunc('year',  current_date::timestamp))::date,
  p_to   date default (date_trunc('month', current_date::timestamp))::date
) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if (select auth.uid()) is not null and not public.has_permission('fees.manage') then
    raise exception 'Tidak berwenang membuat tagihan' using errcode = '42501';
  end if;
  insert into public.invoices (house_id, period, amount)
  select h.id, g::date, coalesce(h.custom_fee, public.fee_for(h.status, g::date))
  from public.houses h
  cross join generate_series(date_trunc('month', p_from::timestamp),
                             date_trunc('month', p_to::timestamp), interval '1 month') g
  where h.is_active and g::date >= h.billing_start and coalesce(h.custom_fee, public.fee_for(h.status, g::date)) is not null
  on conflict (house_id, period) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Terapkan aturan iuran terbaru ke SEMUA tagihan rumah aktif mulai bulan tertentu.
-- p_dry_run = true hanya menghitung dampak (pratinjau), tidak mengubah data.
create function public.apply_fee_rules(
  p_from    date    default (date_trunc('month', current_date::timestamp))::date,
  p_dry_run boolean default false,
  p_house   uuid    default null          -- isi untuk menerapkan ke satu rumah saja (iuran khusus)
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_from date := (date_trunc('month', p_from::timestamp))::date;
  v_to   date := (date_trunc('month', current_date::timestamp))::date;
  v_updated integer; v_created integer; v_delta numeric;
begin
  if not public.has_permission('fees.manage') then
    raise exception 'Tidak berwenang mengubah tagihan' using errcode = '42501';
  end if;

  select count(*), coalesce(sum(coalesce(h.custom_fee, public.fee_for(h.status, i.period)) - i.amount), 0)
    into v_updated, v_delta
  from public.invoices i join public.houses h on h.id = i.house_id
  where h.is_active and i.period >= v_from and (p_house is null or h.id = p_house)
    and coalesce(h.custom_fee, public.fee_for(h.status, i.period)) is not null
    and i.amount <> coalesce(h.custom_fee, public.fee_for(h.status, i.period));

  select count(*) into v_created
  from public.houses h
  cross join generate_series(v_from::timestamp, v_to::timestamp, interval '1 month') g
  where h.is_active and (p_house is null or h.id = p_house) and g::date >= h.billing_start
    and coalesce(h.custom_fee, public.fee_for(h.status, g::date)) is not null
    and not exists (select 1 from public.invoices i where i.house_id = h.id and i.period = g::date);

  if not p_dry_run then
    update public.invoices i set amount = coalesce(h.custom_fee, public.fee_for(h.status, i.period))
    from public.houses h
    where h.id = i.house_id and h.is_active and i.period >= v_from and (p_house is null or h.id = p_house)
      and coalesce(h.custom_fee, public.fee_for(h.status, i.period)) is not null
      and i.amount <> coalesce(h.custom_fee, public.fee_for(h.status, i.period));

    insert into public.invoices (house_id, period, amount)
    select h.id, g::date, coalesce(h.custom_fee, public.fee_for(h.status, g::date))
    from public.houses h
    cross join generate_series(v_from::timestamp, v_to::timestamp, interval '1 month') g
    where h.is_active and (p_house is null or h.id = p_house) and g::date >= h.billing_start
      and coalesce(h.custom_fee, public.fee_for(h.status, g::date)) is not null
    on conflict (house_id, period) do nothing;

    insert into public.audit_log (table_name, record_id, action, new_data, actor)
    values ('invoices', p_house::text, 'UPDATE',
            jsonb_build_object('from', v_from, 'updated', v_updated, 'created', v_created, 'delta', v_delta, 'house', p_house),
            (select auth.uid()));
  end if;

  return jsonb_build_object('from', v_from, 'updated', v_updated, 'created', v_created,
                            'delta', v_delta, 'dry_run', p_dry_run);
end $$;

-- Isi kata-kata pesan WhatsApp dari template.
create function public.render_billing_message(p_house_id uuid, p_template text default null) returns text
language plpgsql stable security definer set search_path = '' as $$
declare b record; tpl text; months text;
begin
  if not public.has_permission('billing.send') then
    raise exception 'Tidak berwenang' using errcode = '42501';
  end if;
  select * into b from private.house_balance where house_id = p_house_id;
  if not found then return null; end if;
  select coalesce(p_template, body) into tpl from public.message_templates where code = 'wa_tagihan';
  select string_agg((array['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'])[extract(month from per)::int]
                    || ' ' || extract(year from per)::int, ', ' order by per) into months
  from unnest(b.overdue_periods) per;
  return replace(replace(replace(replace(replace(tpl,
    '{nama}', b.resident_name), '{rumah}', b.code), '{bulan}', coalesce(months, '-')),
    '{jumlah_bulan}', b.months_overdue::text),
    '{jumlah}', 'Rp ' || replace(to_char(b.outstanding, 'FM999,999,999,999'), ',', '.'));
end $$;

-- Pemicu: perbarui kolom updated_at
create function private.touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- Pemicu: catat semua perubahan ke audit_log
create function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (table_name, record_id, action, old_data, new_data, actor)
  values (tg_table_name,
          coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id'),
          tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end,
          (select auth.uid()));
  return null;
end $$;

-- Pemicu: rumah baru, diaktifkan kembali, atau mulai-ditagih diubah -> tagihan disesuaikan.
-- Tagihan dibuat mulai bulan bergabung (bukan Januari) sampai bulan berjalan.
create function private.backfill_house() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    delete from public.invoices where house_id = new.id and period < new.billing_start;
  end if;
  if new.is_active then
    insert into public.invoices (house_id, period, amount)
    select new.id, g::date, coalesce(new.custom_fee, public.fee_for(new.status, g::date))
    from generate_series(greatest(date_trunc('year', current_date::timestamp), date_trunc('month', new.billing_start::timestamp)),
                         date_trunc('month', current_date::timestamp), interval '1 month') g
    where coalesce(new.custom_fee, public.fee_for(new.status, g::date)) is not null
    on conflict (house_id, period) do nothing;
  end if;
  return null;
end $$;

create trigger houses_touch    before update on public.houses   for each row execute function private.touch();
create trigger profiles_touch  before update on public.profiles for each row execute function private.touch();
create trigger houses_backfill after insert or update of is_active, billing_start on public.houses
  for each row execute function private.backfill_house();

create trigger audit_houses    after insert or update or delete on public.houses     for each row execute function private.audit();
create trigger audit_payments  after insert or update or delete on public.payments   for each row execute function private.audit();
create trigger audit_expenses  after insert or update or delete on public.expenses   for each row execute function private.audit();
create trigger audit_incomes   after insert or update or delete on public.incomes     for each row execute function private.audit();
create trigger audit_fee_rules after insert or update or delete on public.fee_rules  for each row execute function private.audit();
create trigger audit_profiles  after insert or update or delete on public.profiles   for each row execute function private.audit();
create trigger audit_roles     after insert or update or delete on public.roles      for each row execute function private.audit();
create trigger audit_reminders after insert on public.billing_reminders              for each row execute function private.audit();

-- =====================================================================
-- Tampilan internal (schema private, tidak terbuka ke API)
-- =====================================================================

-- Status tiap tagihan, pembayaran menutup tagihan tertua lebih dulu (FIFO).
create view private.invoice_status as
select i.id, i.house_id, i.period, i.amount,
       case when sum(i.amount) over w <= coalesce(p.paid, 0) then 'lunas'
            when sum(i.amount) over w - i.amount < coalesce(p.paid, 0) then 'sebagian'
            else 'belum' end as status,
       least(i.amount, greatest(0, sum(i.amount) over w - coalesce(p.paid, 0))) as outstanding
from public.invoices i
left join (select house_id, sum(amount) as paid from public.payments group by house_id) p
       on p.house_id = i.house_id
window w as (partition by i.house_id order by i.period);

-- Ringkasan tagihan, pembayaran, dan tunggakan per rumah.
create view private.house_balance as
select h.id as house_id, h.code, h.block, h.number, h.resident_name, h.phone, h.status, h.is_active,
       coalesce(b.billed, 0)                                  as billed,
       coalesce(p.paid, 0)                                    as paid,
       greatest(coalesce(b.billed, 0) - coalesce(p.paid, 0), 0) as outstanding,
       coalesce(o.months_overdue, 0)                          as months_overdue,
       coalesce(o.overdue_periods, '{}'::date[])              as overdue_periods,
       h.billing_start,
       h.custom_fee,
       coalesce(h.custom_fee, public.fee_for(h.status, (date_trunc('month', current_date::timestamp))::date)) as monthly_fee
from public.houses h
left join (select house_id, sum(amount) as billed from public.invoices group by house_id) b on b.house_id = h.id
left join (select house_id, sum(amount) as paid   from public.payments group by house_id) p on p.house_id = h.id
left join (select house_id,
                  count(*) filter (where outstanding > 0) as months_overdue,
                  array_agg(period order by period) filter (where outstanding > 0) as overdue_periods
           from private.invoice_status group by house_id) o on o.house_id = h.id;

-- Buku kas gabungan: iuran, pemasukan manual, dan pengeluaran. Kolom source menunjukkan tabel asalnya.
create view private.cash_ledger as
select p.id, 'masuk'::text as kind, p.paid_at as tx_date, p.amount,
       'Iuran ' || h.code as description, h.code as house_code, null::text as category, 'iuran'::text as source
from public.payments p join public.houses h on h.id = p.house_id
union all
select i.id, 'masuk', i.received_at, i.amount, i.description, null, 'Pemasukan manual', 'pemasukan'
from public.incomes i
union all
select e.id, 'keluar', e.spent_at, e.amount, e.description, null, c.name, 'pengeluaran'
from public.expenses e left join public.expense_categories c on c.id = e.category_id;

-- Tampilan untuk pengurus (dibatasi izin lewat has_permission)
create view public.v_house_balance as
  select * from private.house_balance where public.has_permission('houses.read');
create view public.v_cash_ledger as
  select * from private.cash_ledger where public.has_permission('reports.read');
create view public.v_invoice_status as
  select s.*, h.code as house_code from private.invoice_status s
  join public.houses h on h.id = s.house_id where public.has_permission('payments.read');

-- Rekap iuran per bulan (jumlah rumah, tagihan, terbayar, kurang).
create view public.v_monthly_dues as
  select s.period, count(*)::int as houses, sum(s.amount) as billed,
         sum(s.amount - s.outstanding) as paid, sum(s.outstanding) as outstanding
  from private.invoice_status s join public.houses h on h.id = s.house_id
  where h.is_active and public.has_permission('payments.read')
  group by s.period;

-- =====================================================================
-- Fungsi publik untuk warga (tanpa login, tanpa data pribadi seperti HP)
-- =====================================================================

create function public.public_dashboard() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'balance',            (select coalesce(sum(case when kind = 'masuk' then amount else -amount end), 0) from private.cash_ledger),
    'income_year',        (select coalesce(sum(amount), 0) from private.cash_ledger
                           where kind = 'masuk' and tx_date >= (date_trunc('year', current_date::timestamp))::date),
    'spending_year',      (select coalesce(sum(amount), 0) from private.cash_ledger
                           where kind = 'keluar' and tx_date >= (date_trunc('year', current_date::timestamp))::date),
    'income_this_month',  (select coalesce(sum(amount), 0) from private.cash_ledger
                           where kind = 'masuk' and tx_date >= (date_trunc('month', current_date::timestamp))::date),
    'outstanding_total',  (select coalesce(sum(outstanding), 0) from private.house_balance where is_active),
    'houses_active',      (select count(*) from private.house_balance where is_active),
    'houses_paid',        (select count(*) from private.house_balance where is_active and outstanding = 0),
    'by_status',          (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
                           from (select status, count(*) n from private.house_balance where is_active group by status) s),
    'monthly',            (select coalesce(jsonb_agg(to_jsonb(m) order by m.month), '[]'::jsonb) from (
                             select (date_trunc('month', tx_date::timestamp))::date as month,
                                    coalesce(sum(amount) filter (where kind = 'masuk'), 0)  as income,
                                    coalesce(sum(amount) filter (where kind = 'keluar'), 0) as spending
                             from private.cash_ledger
                             where tx_date >= (date_trunc('month', current_date::timestamp) - interval '5 months')::date
                             group by 1) m)
  )
$$;

create function public.public_block_grid()
returns table (block text, code text, resident_name text, status public.resident_status,
               months_overdue integer, overdue_periods date[], outstanding numeric)
language sql stable security definer set search_path = '' as $$
  select b.block, b.code, b.resident_name, b.status, b.months_overdue, b.overdue_periods, b.outstanding
  from private.house_balance b where b.is_active
  order by b.block, nullif(regexp_replace(b.number, '\D', '', 'g'), '')::int, b.number
$$;

create function public.public_house_status(p_code text)
returns table (code text, resident_name text, status public.resident_status,
               months_overdue integer, overdue_periods date[], outstanding numeric)
language sql stable security definer set search_path = '' as $$
  select b.code, b.resident_name, b.status, b.months_overdue, b.overdue_periods, b.outstanding
  from private.house_balance b where b.is_active and b.code = upper(trim(p_code))
$$;

-- Grafik pemasukan dan pengeluaran: 1 sampai 24 bulan terakhir, bulan kosong tetap tampil (nilai 0).
create function public.public_monthly(p_months integer default 6)
returns table (month date, income numeric, spending numeric)
language sql stable security definer set search_path = '' as $$
  select g::date,
         coalesce(sum(l.amount) filter (where l.kind = 'masuk'), 0),
         coalesce(sum(l.amount) filter (where l.kind = 'keluar'), 0)
  from generate_series(
         date_trunc('month', current_date::timestamp) - make_interval(months => greatest(least(coalesce(p_months, 6), 24), 1) - 1),
         date_trunc('month', current_date::timestamp), interval '1 month') g
  left join private.cash_ledger l on date_trunc('month', l.tx_date::timestamp) = g
  group by g order by g
$$;

-- =====================================================================
-- Data awal: izin, role bawaan, aturan iuran, kategori, template WA
-- =====================================================================
insert into public.permissions (code, description) values
  ('houses.read',    'Melihat data rumah dan warga'),
  ('houses.write',   'Menambah, mengubah, menghapus data rumah dan warga'),
  ('payments.read',  'Melihat tagihan dan pembayaran iuran'),
  ('payments.write', 'Mencatat pembayaran iuran'),
  ('expenses.read',  'Melihat pengeluaran kas'),
  ('expenses.write', 'Mencatat pengeluaran kas'),
  ('finance.delete', 'Menghapus pembayaran atau pengeluaran'),
  ('reports.read',   'Melihat buku kas dan laporan'),
  ('fees.manage',    'Mengatur aturan iuran dan membuat tagihan'),
  ('users.manage',   'Mengelola akun pengguna'),
  ('roles.manage',   'Mengelola role dan izin'),
  ('billing.send',   'Mengirim tagihan lewat WhatsApp'),
  ('audit.read',     'Melihat riwayat audit');

insert into public.roles (code, name, is_system) values
  ('admin', 'Admin', true), ('bendahara', 'Bendahara', true);

insert into public.role_permissions (role_id, permission)
  select r.id, p.code from public.roles r cross join public.permissions p where r.code = 'admin';
insert into public.role_permissions (role_id, permission)
  select r.id, p from public.roles r,
    unnest(array['houses.read','payments.read','payments.write','expenses.read','expenses.write','reports.read']) p
  where r.code = 'bendahara';

-- Tetap Rp 15.000 per bulan. Visitor diisi 0 sampai admin menetapkan nominalnya (menu Iuran).
insert into public.fee_rules (status, amount, effective_from) values
  ('tetap', 15000, (date_trunc('year', current_date::timestamp))::date),
  ('visitor', 0,   (date_trunc('year', current_date::timestamp))::date);

insert into public.expense_categories (name) values
  ('Kebersihan dan sampah'), ('Keamanan'), ('Listrik lampu jalan'), ('Perbaikan fasilitas'), ('Kegiatan warga'), ('Lain-lain');

insert into public.message_templates (code, body) values ('wa_tagihan',
E'Assalamualaikum Bapak/Ibu {nama} (rumah {rumah}).\n\nKami dari pengurus PDA9 CONNECT menginformasikan iuran lingkungan yang belum terbayar: {bulan} ({jumlah_bulan} bulan) sebesar {jumlah}.\n\nMohon dapat dilunasi melalui Bendahara. Abaikan pesan ini jika sudah membayar.\n\nTerima kasih.');

-- =====================================================================
-- Keamanan: Row Level Security
-- =====================================================================
alter table public.permissions        enable row level security;
alter table public.roles              enable row level security;
alter table public.role_permissions   enable row level security;
alter table public.profiles           enable row level security;
alter table public.houses             enable row level security;
alter table public.fee_rules          enable row level security;
alter table public.invoices           enable row level security;
alter table public.payments           enable row level security;
alter table public.expense_categories enable row level security;
alter table public.expenses           enable row level security;
alter table public.incomes            enable row level security;
alter table public.message_templates  enable row level security;
alter table public.billing_reminders  enable row level security;
alter table public.audit_log          enable row level security;

-- Cabut semua akses bawaan, lalu beri hanya yang perlu.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on
  public.roles, public.role_permissions, public.profiles, public.houses, public.fee_rules,
  public.invoices, public.payments, public.expense_categories, public.expenses, public.incomes,
  public.message_templates, public.billing_reminders to authenticated;
grant select on public.permissions, public.audit_log to authenticated;
grant select on public.v_house_balance, public.v_cash_ledger, public.v_invoice_status, public.v_monthly_dues to authenticated;

grant execute on function public.is_staff(), public.has_permission(text), public.fee_for(public.resident_status, date),
  public.generate_invoices(date, date), public.apply_fee_rules(date, boolean, uuid),
  public.render_billing_message(uuid, text) to authenticated;
grant execute on function public.public_dashboard(), public.public_block_grid(),
  public.public_house_status(text), public.public_monthly(integer) to anon, authenticated;

-- Kebijakan per tabel
create policy permissions_read on public.permissions for select to authenticated using (public.is_staff());

create policy roles_read   on public.roles for select to authenticated using (public.is_staff());
create policy roles_write  on public.roles for all    to authenticated
  using (public.has_permission('roles.manage')) with check (public.has_permission('roles.manage'));
create policy role_perm_read  on public.role_permissions for select to authenticated using (public.is_staff());
create policy role_perm_write on public.role_permissions for all to authenticated
  using (public.has_permission('roles.manage')) with check (public.has_permission('roles.manage'));

create policy profiles_read_own on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_read_all on public.profiles for select to authenticated using (public.has_permission('users.manage'));
create policy profiles_write    on public.profiles for all to authenticated
  using (public.has_permission('users.manage')) with check (public.has_permission('users.manage'));

create policy houses_read  on public.houses for select to authenticated using (public.has_permission('houses.read'));
create policy houses_write on public.houses for all    to authenticated
  using (public.has_permission('houses.write')) with check (public.has_permission('houses.write'));

create policy fee_rules_read  on public.fee_rules for select to authenticated using (public.is_staff());
create policy fee_rules_write on public.fee_rules for all    to authenticated
  using (public.has_permission('fees.manage')) with check (public.has_permission('fees.manage'));

create policy invoices_read  on public.invoices for select to authenticated using (public.has_permission('payments.read'));
create policy invoices_write on public.invoices for all    to authenticated
  using (public.has_permission('fees.manage')) with check (public.has_permission('fees.manage'));

create policy payments_read   on public.payments for select to authenticated using (public.has_permission('payments.read'));
create policy payments_insert on public.payments for insert to authenticated
  with check (public.has_permission('payments.write') and recorded_by = (select auth.uid()));
create policy payments_update on public.payments for update to authenticated
  using (public.has_permission('payments.write')) with check (public.has_permission('payments.write'));
create policy payments_delete on public.payments for delete to authenticated using (public.has_permission('finance.delete'));

create policy expcat_read  on public.expense_categories for select to authenticated using (public.is_staff());
create policy expcat_write on public.expense_categories for all    to authenticated
  using (public.has_permission('expenses.write')) with check (public.has_permission('expenses.write'));

create policy expenses_read   on public.expenses for select to authenticated using (public.has_permission('expenses.read'));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (public.has_permission('expenses.write') and recorded_by = (select auth.uid()));
create policy expenses_update on public.expenses for update to authenticated
  using (public.has_permission('expenses.write')) with check (public.has_permission('expenses.write'));
create policy expenses_delete on public.expenses for delete to authenticated using (public.has_permission('finance.delete'));

create policy incomes_read   on public.incomes for select to authenticated using (public.has_permission('payments.read'));
create policy incomes_insert on public.incomes for insert to authenticated
  with check (public.has_permission('payments.write') and recorded_by = (select auth.uid()));
create policy incomes_update on public.incomes for update to authenticated
  using (public.has_permission('payments.write')) with check (public.has_permission('payments.write'));
create policy incomes_delete on public.incomes for delete to authenticated using (public.has_permission('finance.delete'));

create policy templates_all on public.message_templates for all to authenticated
  using (public.has_permission('billing.send')) with check (public.has_permission('billing.send'));
create policy reminders_read   on public.billing_reminders for select to authenticated using (public.has_permission('billing.send'));
create policy reminders_insert on public.billing_reminders for insert to authenticated
  with check (public.has_permission('billing.send') and sent_by = (select auth.uid()));

create policy audit_read on public.audit_log for select to authenticated using (public.has_permission('audit.read'));

-- =====================================================================
-- Storage: bukti bayar dan nota (bucket privat)
-- =====================================================================
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false)
on conflict (id) do nothing;

create policy receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (public.has_permission('payments.read') or public.has_permission('expenses.read')));
create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (public.has_permission('payments.write') or public.has_permission('expenses.write')));
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and public.has_permission('finance.delete'));

-- Opsional (aktifkan pg_cron di Supabase > Database > Extensions), tagihan otomatis tiap tanggal 1:
-- select cron.schedule('tagihan-bulanan', '0 1 1 * *', $$select public.generate_invoices()$$);
