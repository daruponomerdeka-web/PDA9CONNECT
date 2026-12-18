-- Tambahan untuk database yang SUDAH terpasang: fitur "Terapkan aturan iuran ke semua warga".
-- Jalankan sekali di Supabase > SQL Editor. Tidak perlu pada pemasangan baru.

-- Terapkan aturan iuran terbaru ke SEMUA tagihan rumah aktif mulai bulan tertentu.
-- p_dry_run = true hanya menghitung dampak (pratinjau), tidak mengubah data.
create function public.apply_fee_rules(
  p_from    date    default (date_trunc('month', current_date::timestamp))::date,
  p_dry_run boolean default false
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

  select count(*), coalesce(sum(public.fee_for(h.status, i.period) - i.amount), 0)
    into v_updated, v_delta
  from public.invoices i join public.houses h on h.id = i.house_id
  where h.is_active and i.period >= v_from
    and public.fee_for(h.status, i.period) is not null
    and i.amount <> public.fee_for(h.status, i.period);

  select count(*) into v_created
  from public.houses h
  cross join generate_series(v_from::timestamp, v_to::timestamp, interval '1 month') g
  where h.is_active and public.fee_for(h.status, g::date) is not null
    and not exists (select 1 from public.invoices i where i.house_id = h.id and i.period = g::date);

  if not p_dry_run then
    update public.invoices i set amount = public.fee_for(h.status, i.period)
    from public.houses h
    where h.id = i.house_id and h.is_active and i.period >= v_from
      and public.fee_for(h.status, i.period) is not null
      and i.amount <> public.fee_for(h.status, i.period);

    insert into public.invoices (house_id, period, amount)
    select h.id, g::date, public.fee_for(h.status, g::date)
    from public.houses h
    cross join generate_series(v_from::timestamp, v_to::timestamp, interval '1 month') g
    where h.is_active and public.fee_for(h.status, g::date) is not null
    on conflict (house_id, period) do nothing;

    insert into public.audit_log (table_name, record_id, action, new_data, actor)
    values ('invoices', null, 'UPDATE',
            jsonb_build_object('from', v_from, 'updated', v_updated, 'created', v_created, 'delta', v_delta),
            (select auth.uid()));
  end if;

  return jsonb_build_object('from', v_from, 'updated', v_updated, 'created', v_created,
                            'delta', v_delta, 'dry_run', p_dry_run);
end $$;

grant execute on function public.apply_fee_rules(date, boolean) to authenticated;
