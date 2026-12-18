-- Tambahan untuk database yang SUDAH terpasang: rekap iuran per bulan.
-- Jalankan sekali di Supabase > SQL Editor. Tidak perlu pada pemasangan baru.
create view public.v_monthly_dues as
  select s.period, count(*)::int as houses, sum(s.amount) as billed,
         sum(s.amount - s.outstanding) as paid, sum(s.outstanding) as outstanding
  from private.invoice_status s join public.houses h on h.id = s.house_id
  where h.is_active and public.has_permission('payments.read')
  group by s.period;

grant select on public.v_monthly_dues to authenticated;

-- Opsional: ubah iuran Tetap menjadi Rp 15.000 mulai awal tahun lalu terapkan ke semua tagihan.
-- (Lebih mudah lewat aplikasi: menu Iuran > Simpan dan terapkan.)
