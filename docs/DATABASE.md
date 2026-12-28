# Database PDA9 CONNECT (Supabase / PostgreSQL)

Berkas skema: `supabase/migrations/20260101000000_pda9_schema.sql`. Skema diuji otomatis di GitHub Actions: tagihan, pembayaran sebagian, hak akses role, akses publik, dan 40 query yang sama dengan aplikasi (lewat PostgREST).

## Peta tabel
```mermaid
erDiagram
  roles ||--o{ role_permissions : punya
  permissions ||--o{ role_permissions : daftar
  roles ||--o{ profiles : dipakai
  houses ||--o{ invoices : ditagih
  houses ||--o{ payments : membayar
  houses ||--o{ billing_reminders : ditagih_WA
  expense_categories ||--o{ expenses : kategori
```

| Tabel | Fungsi |
|---|---|
| `houses` | Data rumah dan warga: blok, nomor, kode otomatis (G1-17), nama, nomor WhatsApp, status Tetap/Visitor, aktif atau tidak |
| `houses.custom_fee` | Iuran khusus per rumah (kosong = ikut `fee_rules`). `apply_fee_rules(bulan, pratinjau, rumah)` menyesuaikan tagihan yang sudah ada |
| `fee_rules` | Nominal iuran per status, berversi per tanggal berlaku. Diatur Admin |
| `invoices` | Tagihan per rumah per bulan (dibuat otomatis) |
| `payments` | Pembayaran iuran. Boleh sebagian, otomatis menutup tagihan tertua lebih dulu |
| `expenses`, `expense_categories` | Pengeluaran kas dan kategorinya |
| `roles`, `permissions`, `role_permissions` | Role fleksibel: Admin dapat membuat role baru dan mengatur izinnya |
| `profiles` | Akun pengurus (Admin, Bendahara, dst) yang tertaut ke Supabase Auth. Warga tidak login |
| `message_templates`, `billing_reminders` | Template pesan WhatsApp dan catatan penagihan |
| `audit_log` | Riwayat semua perubahan data (siapa, kapan, sebelum dan sesudah) |

Tampilan dan fungsi yang dipakai aplikasi:
- Pengurus: `v_house_balance` (tunggakan per rumah), `v_invoice_status`, `v_cash_ledger` (buku kas), `render_billing_message(house_id)`, `generate_invoices()`, `apply_fee_rules(mulai_bulan, pratinjau)` (terapkan iuran terbaru ke semua tagihan), dan `v_monthly_dues` (rekap iuran per bulan).
- Warga tanpa login (tanpa data pribadi): `public_dashboard()`, `public_block_grid()`, `public_house_status('G1-17')`, `public_monthly(bulan)` (grafik 1-24 bulan).

## Keamanan
- Row Level Security aktif di semua tabel. Akses dikunci per izin, bukan per nama role.
- Warga (anon) tidak bisa membaca tabel apa pun. Mereka hanya memanggil 3 fungsi publik, yang tidak membuka nomor HP.
- Bendahara: lihat rumah, catat pembayaran dan pengeluaran, lihat laporan. Tidak bisa mengubah data warga, tidak bisa menagih lewat WhatsApp, tidak bisa menghapus transaksi.
- Admin: semua izin, termasuk `billing.send` (tagih WhatsApp) dan `finance.delete`.
- Bukti bayar disimpan di bucket privat `receipts`.
- Rumah yang pindah sebaiknya dinonaktifkan (`is_active = false`), bukan dihapus, supaya riwayat pembayaran tetap utuh.

## Pemasangan
Langkah lengkap (Supabase, GitHub, Vercel) ada di README. Ringkasnya:
1. Buat proyek di supabase.com (pilih region Singapore).
2. Buka **SQL Editor**, tempel seluruh isi `supabase/migrations/20260101000000_pda9_schema.sql`, tekan **Run**.
3. Buka **Authentication > Users > Add user**, buat akun untuk Admin dan Bendahara (email + kata sandi).
4. Hubungkan akun ke role di SQL Editor (ganti email):
```sql
insert into public.profiles (id, full_name, role_id)
select u.id, 'Nama Admin', r.id from auth.users u, public.roles r
where u.email = 'admin@contoh.com' and r.code = 'admin';
```
Ulangi untuk Bendahara dengan `r.code = 'bendahara'`.
5. Atur nominal iuran Visitor (awalnya 0) lalu buat tagihan:
```sql
insert into public.fee_rules (status, amount, effective_from)
values ('visitor', 20000, date_trunc('year', current_date)::date)
on conflict (status, effective_from) do update set amount = excluded.amount;
select public.generate_invoices();
```
6. Opsional: aktifkan ekstensi `pg_cron`, lalu jalankan baris `cron.schedule` di bagian bawah skema agar tagihan dibuat otomatis tiap tanggal 1.

## Alur penagihan WhatsApp
1. Admin membuka menu **Tagih WA**: daftar warga yang menunggak dan template pesan.
2. Tombol **Tagih** membuka pesan yang sudah terisi (nama, rumah, bulan, jumlah). Pesan boleh diubah.
3. **Buka WhatsApp** membuka chat ke nomor warga. Admin menekan kirim sendiri.
4. Setiap penagihan dicatat di `billing_reminders` dan `audit_log`.

Pengiriman massal otomatis memerlukan WhatsApp Business API atau layanan pihak ketiga (misalnya Fonnte), yang dipanggil dari Supabase Edge Function. Itu bisa ditambahkan nanti tanpa mengubah skema.
