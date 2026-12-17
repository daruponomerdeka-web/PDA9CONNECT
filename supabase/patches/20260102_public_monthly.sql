-- Tambahan untuk database yang SUDAH terpasang (jika Anda sudah menjalankan skema utama sebelum fitur grafik 2-12 bulan).
-- Jalankan sekali di Supabase > SQL Editor. Tidak perlu dijalankan pada pemasangan baru.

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

grant execute on function public.public_monthly(integer) to anon, authenticated;
