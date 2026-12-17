# PDA9 CONNECT
Puri Delta Asri 9 - Smart Community Platform. One Community, One Platform.

Next.js + TypeScript, Supabase (PostgreSQL, Auth, Storage), GitHub, Vercel.

```
web/        Aplikasi Next.js (deploy ke Vercel, Root Directory = web)
supabase/   Skema database, aturan keamanan (RLS), dan tes
docs/       Panduan database
prototype/  Prototipe statis lama (hanya referensi tampilan)
```

## Deploy (urutan wajib)

### 1. Supabase
1. Buat proyek di supabase.com (region Singapore).
2. **SQL Editor**: tempel seluruh isi `supabase/migrations/20260101000000_pda9_schema.sql`, tekan **Run**.
3. **Authentication > Sign In / Providers > Email**: matikan **Allow new users to sign up**.
4. **Authentication > Users > Add user**: buat akun Admin (centang Auto Confirm User).
5. Hubungkan akun itu ke role Admin di SQL Editor (ganti email):
```sql
insert into public.profiles (id, full_name, role_id)
select u.id, 'Nama Admin', r.id from auth.users u, public.roles r
where u.email = 'admin@contoh.com' and r.code = 'admin';
```
6. **Project Settings > API**: catat `Project URL`, `anon public` key, dan `service_role` key.
7. Atur iuran Visitor (awalnya 0) dan buat tagihan, lewat menu **Iuran** di aplikasi setelah login.

> Sudah terlanjur menjalankan skema versi sebelumnya? Jalankan sekali `supabase/patches/20260102_public_monthly.sql` di SQL Editor (menambah fungsi grafik 2-12 bulan). Pemasangan baru tidak perlu.

### 2. GitHub
Unggah semua isi folder ini ke repositori (termasuk `.github`). Tab **Actions** harus hijau (`web` dan `database`).

### 3. Vercel
1. vercel.com > Add New > Project > pilih repositori.
2. **Root Directory: `web`**. Framework: Next.js (terdeteksi otomatis).
3. Environment Variables (ketiganya wajib):

| Nama | Isi |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (rahasia, jangan dibagikan) |

4. Deploy. Selesai: buka alamat Vercel, login sebagai Admin, lalu tambah Bendahara di menu **Pengguna**.

### 4. Supabase: alamat situs
**Authentication > URL Configuration**: isi Site URL dengan alamat Vercel Anda.

## Jika gagal
| Gejala | Penyebab | Solusi |
|---|---|---|
| Build Vercel gagal "Root Directory" / tidak menemukan Next.js | Root Directory belum `web` | Settings > General > Root Directory = `web`, lalu Redeploy |
| Halaman menampilkan "Konfigurasi Supabase belum diisi" | Environment Variables kosong | Isi di Vercel lalu **Redeploy** (perubahan env baru berlaku setelah deploy ulang) |
| Login: "Akun belum terdaftar sebagai pengurus" | Langkah 1.5 belum dijalankan | Jalankan SQL penghubung profil |
| Warga tidak muncul di Home | Data belum diisi, atau SQL skema belum dijalankan | Isi lewat menu Warga, atau ulangi langkah 1.2 |
| "Anda tidak punya izin" | Role tidak punya izin itu | Admin atur di Pengguna > Role dan izin |
| Tambah pengguna gagal "SERVICE_ROLE_KEY belum diisi" | Env ketiga belum ada | Isi `SUPABASE_SERVICE_ROLE_KEY` di Vercel, Redeploy |
| Job `database` merah di GitHub | Skema atau aturan akses rusak | Buka log, perbaiki, jangan di-merge sebelum hijau |

## Pengembangan lokal
```bash
cd web
cp .env.example .env.local   # isi 3 nilai dari Supabase
npm install
npm run dev
```

Detail database dan hak akses: [docs/DATABASE.md](docs/DATABASE.md).
