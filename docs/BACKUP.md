# Backup data PDA9 CONNECT

## Yang ikut dan tidak ikut dibackup
| Ikut (database) | Tidak ikut (simpan sendiri) |
|---|---|
| Data warga, tagihan, pembayaran, pengeluaran, role dan izin, template WhatsApp, riwayat audit, akun login pengurus | Berkas di Supabase Storage (bukti bayar), pengaturan Auth, Environment Variables Vercel, kata sandi database |

## Pilihan backup
| Pilihan | Biaya | Cara |
|---|---|---|
| **A. Backup otomatis lewat GitHub (disarankan)** | Gratis | Berkas `.github/workflows/backup.yml`, jalan tiap hari 02:00 WIB |
| B. Backup bawaan Supabase | Paket Pro, sekitar US$25 per bulan | Otomatis harian, disimpan 7 hari, ada di Database > Backups. Paket Free tidak punya backup otomatis |
| C. Arsip manual bulanan | Gratis | Simpan Laporan PDF kas dari menu Kas, dan ekspor CSV dari Table Editor Supabase |

Pilihan A dan C bisa dipakai bersamaan. Aturan paket Supabase dapat berubah, jadi cek supabase.com/pricing.

## Pasang pilihan A (sekitar 10 menit)
1. Supabase: tekan **Connect** di bagian atas dashboard, lalu pilih **Session pooler**. Salin alamatnya, bentuknya `postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-0-xxx.pooler.supabase.com:5432/postgres`.
   Jangan pakai alamat Direct connection, karena GitHub hanya mendukung IPv4.
2. Supabase: **Database > Settings > Reset database password**. Buat kata sandi baru, lalu ganti `[YOUR-PASSWORD]` pada alamat tadi dengan kata sandi itu.
3. GitHub: buka repositori, lalu **Settings > Secrets and variables > Actions > New repository secret**. Buat dua secret:
   - `SUPABASE_DB_URL` = alamat Session pooler lengkap dengan kata sandi.
   - `BACKUP_PASSPHRASE` = kata sandi acak panjang buatan Anda untuk mengunci berkas backup.
   **Simpan BACKUP_PASSPHRASE di pengelola kata sandi atau tulis di tempat aman.** Kalau hilang, semua berkas backup tidak bisa dibuka.
4. Uji sekarang: tab **Actions > Backup database > Run workflow**. Tunggu hijau.
5. Buka hasil run tersebut, bagian **Artifacts**, unduh `pda9-backup`. Isinya berkas `pda9-backup-TANGGAL.tar.gz.gpg`.

Jika run gagal, GitHub mengirim email pemberitahuan. Pesan error di log menjelaskan penyebabnya, misalnya secret belum diisi.

**Repositori harus Private.** Berkas backup sudah terenkripsi, tetapi data warga tetap tidak boleh berada di repositori publik.

## Rutinitas
- **Tiap bulan**: unduh berkas backup terbaru dari Artifacts dan salin ke Google Drive atau flashdisk. Artifact di GitHub otomatis terhapus setelah 90 hari.
- **Tiap bulan**: simpan Laporan PDF kas (menu Kas > Pilih semua > Laporan PDF).
- **Tiap 3 bulan**: latihan pemulihan (lihat bawah). Backup yang belum pernah dicoba dipulihkan belum bisa dianggap aman.

## Memulihkan data
1. Buka berkas backup:
```bash
gpg --output backup.tar.gz --decrypt pda9-backup-TANGGAL.tar.gz.gpg   # masukkan BACKUP_PASSPHRASE
mkdir backup && tar xzf backup.tar.gz -C backup
```
2. Buat proyek Supabase baru (atau kosongkan yang lama). Ambil alamat Session pooler proyek baru seperti langkah pasang di atas.
3. Jalankan pemulihan (membutuhkan `psql`):
```bash
cd backup
psql --single-transaction --variable ON_ERROR_STOP=1 \
  --file roles.sql --file schema.sql \
  --command 'SET session_replication_role = replica' \
  --file data.sql \
  --dbname "ALAMAT_SESSION_POOLER_BARU"
```
Jika muncul error `supabase_admin` atau `cli_login_postgres`, ikuti petunjuk resmi Supabase: supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
4. Sesudah pemulihan:
   - Authentication > Providers > Email: matikan pendaftaran publik lagi.
   - Vercel: ganti tiga Environment Variables ke proyek baru, lalu Redeploy.
   - Supabase Authentication > URL Configuration: isi Site URL.
   - Buka aplikasi, login, dan periksa jumlah warga serta saldo kas.
   - Ganti nilai `SUPABASE_DB_URL` di GitHub Secrets ke proyek baru.

## Ganti jadwal
Ubah baris `cron` di `backup.yml`. Contoh mingguan (Minggu 02:00 WIB): `'0 19 * * 6'`.
