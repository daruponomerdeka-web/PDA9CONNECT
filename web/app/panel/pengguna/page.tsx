'use client';
import { FormEvent, useState } from 'react';
import { sb } from '@/lib/supabase';
import { Row, errMsg } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useMe } from '@/lib/me';
import { Confirm, ErrorBox, Field, Modal } from '@/components/ui';

function UserForm({ roles, onDone, onClose }: { roles: Row[]; onDone: () => void; onClose: () => void }) {
  const [f, setF] = useState({ email: '', password: '', full_name: '', role_id: roles[0]?.id ?? '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('');
    if (f.password.length < 8) return setErr('Kata sandi minimal 8 karakter.');
    setBusy(true);
    try {
      const res = await fetch('/api/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Gagal membuat akun.');
      onDone();
    } catch (x) { setErr(errMsg(x)); setBusy(false); }
  }
  return (
    <Modal onClose={onClose}>
      <h2>Tambah pengguna</h2>
      <form onSubmit={submit}>
        <Field label="Nama lengkap"><input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} required /></Field>
        <Field label="Email"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></Field>
        <Field label="Kata sandi (minimal 8 karakter)"><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" required /></Field>
        <Field label="Role"><select value={f.role_id} onChange={(e) => setF({ ...f, role_id: e.target.value })}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        <div style={{ height: 10 }} /><ErrorBox text={err} />
        <div className="act" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn ghost" onClick={onClose}>Batal</button>
          <button className="btn gr" disabled={busy}>{busy ? 'Membuat...' : 'Buat akun'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Pengguna() {
  const me = useMe();
  const [add, setAdd] = useState(false);
  const [del, setDel] = useState<Row | null>(null);
  const [newRole, setNewRole] = useState('');
  const [msg, setMsg] = useState('');
  const { data, err, reload } = useLoad(async () => {
    const [u, r, p, rp] = await Promise.all([
      sb().from('profiles').select('id,full_name,is_active,role_id').order('full_name'),
      sb().from('roles').select('*').order('created_at'),
      sb().from('permissions').select('*').order('code'),
      sb().from('role_permissions').select('*'),
    ]);
    for (const x of [u, r, p, rp]) if (x.error) throw x.error;
    return { users: u.data as Row[], roles: r.data as Row[], perms: p.data as Row[], rperms: rp.data as Row[] };
  });
  const run = async (q: PromiseLike<{ error: unknown }>) => { const { error } = await q; if (error) setMsg(errMsg(error)); else { setMsg(''); reload(); } };

  async function removeUser() {
    if (!del) return;
    const res = await fetch('/api/admin/users', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: del.id }) });
    const j = await res.json().catch(() => ({}));
    setDel(null);
    if (!res.ok) setMsg(j.error || 'Gagal menghapus.'); else { setMsg(''); reload(); }
  }
  const has = (rid: string, p: string) => !!data?.rperms.some((x) => x.role_id === rid && x.permission === p);

  return (
    <>
      <div className="c">
        <div className="act" style={{ justifyContent: 'space-between' }}>
          <h2>Pengguna</h2>
          <button className="btn sm gr" onClick={() => setAdd(true)}>Tambah pengguna</button>
        </div>
        <ErrorBox text={err || msg} />
        {data?.users.map((u) => (
          <div className="row" key={u.id}>
            <div><b>{u.full_name}</b> {!u.is_active && <span className="chip x">Nonaktif</span>}<br />
              <select value={u.role_id} disabled={u.id === me.id} style={{ minHeight: 34, marginTop: 4 }}
                onChange={(e) => run(sb().from('profiles').update({ role_id: e.target.value }).eq('id', u.id))}>
                {data.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select></div>
            {u.id !== me.id && (
              <div className="act">
                <button className="btn sm ghost" onClick={() => run(sb().from('profiles').update({ is_active: !u.is_active }).eq('id', u.id))}>{u.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
                <button className="btn sm red" onClick={() => setDel(u)}>Hapus</button>
              </div>
            )}
          </div>
        ))}
      </div>
      {me.can('roles.manage') && data && (
        <div className="c">
          <h2>Role dan izin</h2>
          <small>Centang izin untuk tiap role. Role Admin dikunci agar tidak terkunci dari sistem.</small>
          {data.roles.map((r) => (
            <div key={r.id} style={{ marginTop: 12 }}>
              <div className="act" style={{ justifyContent: 'space-between' }}>
                <b>{r.name}</b>
                {!r.is_system && <button className="btn sm red" onClick={() => run(sb().from('roles').delete().eq('id', r.id))}>Hapus role</button>}
              </div>
              {data.perms.map((p) => (
                <label className="perm" key={p.code} style={{ color: 'var(--tx)', margin: '2px 0' }}>
                  <input type="checkbox" checked={has(r.id, p.code)} disabled={r.code === 'admin'}
                    onChange={(e) => run(e.target.checked
                      ? sb().from('role_permissions').insert({ role_id: r.id, permission: p.code })
                      : sb().from('role_permissions').delete().eq('role_id', r.id).eq('permission', p.code))} />
                  {p.description}
                </label>
              ))}
            </div>
          ))}
          <div className="act" style={{ marginTop: 14 }}>
            <input value={newRole} onChange={(e) => setNewRole(e.target.value)} placeholder="Nama role baru, contoh Sekretaris" style={{ flex: 1 }} />
            <button className="btn gr" onClick={() => {
              const name = newRole.trim(); if (!name) return;
              const code = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'role';
              setNewRole(''); run(sb().from('roles').insert({ name, code }));
            }}>Tambah role</button>
          </div>
        </div>
      )}
      {add && data && <UserForm roles={data.roles} onClose={() => setAdd(false)} onDone={() => { setAdd(false); reload(); }} />}
      {del && <Confirm title={`Hapus akun ${del.full_name}?`} text="Akun tidak bisa login lagi. Riwayat audit tetap tersimpan." onYes={removeUser} onNo={() => setDel(null)} />}
    </>
  );
}
