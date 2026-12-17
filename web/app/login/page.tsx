'use client';
import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { sb } from '@/lib/supabase';
import { errMsg } from '@/lib/format';
import { ErrorBox, Field, TopBar } from '@/components/ui';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const s = sb();
      const { data, error } = await s.auth.signInWithPassword({ email: email.trim(), password: pass });
      if (error) throw new Error('Email atau kata sandi salah. Periksa lalu coba lagi.');
      const { data: prof } = await s.from('profiles').select('is_active').eq('id', data.user.id).maybeSingle();
      if (!prof || !prof.is_active) {
        await s.auth.signOut();
        throw new Error('Akun ini belum terdaftar sebagai pengurus atau sudah dinonaktifkan. Hubungi Admin.');
      }
      router.replace('/panel');
    } catch (x) {
      setErr(errMsg(x)); setBusy(false);
    }
  }

  return (
    <div className="w">
      <div className="cr c">
        <div style={{ textAlign: 'center', padding: '6px 0 14px' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-full.png" alt="PDA9 CONNECT" style={{ height: 150, width: 'auto' }} />
          <div><small>One Community, One Platform</small></div>
        </div>
        <h2>Masuk pengurus</h2>
        <p className="mu" style={{ margin: '4px 0' }}>Khusus Admin dan Bendahara. Warga tidak perlu login.</p>
        <form onSubmit={submit}>
          <Field label="Email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></Field>
          <Field label="Kata sandi"><input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" required /></Field>
          <div style={{ height: 10 }} />
          <ErrorBox text={err} />
          <div className="act" style={{ justifyContent: 'space-between' }}>
            <Link className="btn ghost" href="/">Kembali</Link>
            <button className="btn gr" disabled={busy}>{busy ? 'Memeriksa...' : 'Masuk'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
