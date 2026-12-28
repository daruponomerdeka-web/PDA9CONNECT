-- =====================================================================
-- PDA9 CONNECT - Peningkatan database yang SUDAH terpasang ke versi terbaru
-- Aman dijalankan berulang kali. Data TIDAK dihapus.
-- Menambah: grafik 2-12 bulan, terapkan iuran ke semua warga, rekap iuran per bulan,
--           mulai ditagih (warga baru di tengah tahun), pemasukan manual, dasbor tahun berjalan,
--           iuran khusus per rumah.
-- Cara: Supabase > SQL Editor > New query > tempel seluruh isi > Run.
-- =====================================================================

-- A. Kolom dan tabel
-- 1. Mulai ditagih. Warga yang sudah ada tetap ditagih sejak awal tahun (perilaku lama dipertahankan).
alter table public.houses add column if not exists billing_start date;
update public.houses set billing_start = (date_trunc('year', created_at))::date where billing_start is null;
alter table public.houses alter column billing_start set not null;
alter table public.houses alter column billing_start set default (date_trunc('month', current_date::timestamp))::date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'houses_billing_start_check') then
    alter table public.houses add constraint houses_billing_start_check
      check (billing_start = (date_trunc('month', billing_start::timestamp))::date);
  end if;
end $$;

alter table public.houses add column if not exists custom_fee numeric(12,0);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'houses_custom_fee_check') then
    alter table public.houses add constraint houses_custom_fee_check check (custom_fee is null or custom_fee >= 0);
  end if;
end $$;

-- 2. Pemasukan manual
create table if not exists public.incomes (
  id          uuid primary key default gen_random_uuid(),
  amount      numeric(12,0) not null check (amount > 0),
  received_at date not null default current_date,
  description text not null check (length(trim(description)) > 0),
  recorded_by uuid not null default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now()
);
create index if not exists incomes_date_idx on public.incomes(received_at);
drop trigger if exists audit_incomes on public.incomes;
create trigger audit_incomes after insert or update or delete on public.incomes for each row execute function private.audit();
alter table public.incomes enable row level security;
grant select, insert, update, delete on public.incomes to authenticated;
drop policy if exists incomes_read   on public.incomes;
drop policy if exists incomes_insert on public.incomes;
drop policy if exists incomes_update on public.incomes;
drop policy if exists incomes_delete on public.incomes;
create policy incomes_read   on public.incomes for select to authenticated using (public.has_permission('payments.read'));
create policy incomes_insert on public.incomes for insert to authenticated
  with check (public.has_permission('payments.write') and recorded_by = (select auth.uid()));
create policy incomes_update on public.incomes for update to authenticated
  using (public.has_permission('payments.write')) with check (public.has_permission('payments.write'));
create policy incomes_delete on public.incomes for delete to authenticated using (public.has_permission('finance.delete'));

-- B. Fungsi
create or replace function private.backfill_house() returns trigger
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

drop trigger if exists houses_backfill on public.houses;
create trigger houses_backfill after insert or update of is_active, billing_start on public.houses
  for each row execute function private.backfill_house();

create or replace function public.generate_invoices(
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

drop function if exists public.apply_fee_rules(date, boolean);
create or replace function public.apply_fee_rules(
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

create or replace function public.public_monthly(p_months integer default 6)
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

create or replace function public.public_dashboard() returns jsonb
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

-- C. Tampilan
create or replace view private.house_balance as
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

create or replace view private.cash_ledger as
select p.id, 'masuk'::text as kind, p.paid_at as tx_date, p.amount,
       'Iuran ' || h.code as description, h.code as house_code, null::text as category, 'iuran'::text as source
from public.payments p join public.houses h on h.id = p.house_id
union all
select i.id, 'masuk', i.received_at, i.amount, i.description, null, 'Pemasukan manual', 'pemasukan'
from public.incomes i
union all
select e.id, 'keluar', e.spent_at, e.amount, e.description, null, c.name, 'pengeluaran'
from public.expenses e left join public.expense_categories c on c.id = e.category_id;

create or replace view public.v_house_balance as
  select * from private.house_balance where public.has_permission('houses.read');

create or replace view public.v_cash_ledger as
  select * from private.cash_ledger where public.has_permission('reports.read');

create or replace view public.v_monthly_dues as
  select s.period, count(*)::int as houses, sum(s.amount) as billed,
         sum(s.amount - s.outstanding) as paid, sum(s.outstanding) as outstanding
  from private.invoice_status s join public.houses h on h.id = s.house_id
  where h.is_active and public.has_permission('payments.read')
  group by s.period;

-- D. Hak akses
grant select, insert, update, delete on public.incomes to authenticated;
grant select on public.v_house_balance, public.v_cash_ledger, public.v_monthly_dues to authenticated;
grant execute on function public.generate_invoices(date, date), public.apply_fee_rules(date, boolean, uuid) to authenticated;
grant execute on function public.public_dashboard(), public.public_monthly(integer) to anon, authenticated;
