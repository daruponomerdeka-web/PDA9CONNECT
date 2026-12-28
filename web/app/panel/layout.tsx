'use client';
import { ReactNode, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { sb } from '@/lib/supabase';
import { Me, MeContext } from '@/lib/me';
import { errMsg } from '@/lib/format';
import { ErrorBox, TopBar } from '@/components/ui';

const TABS = [
  { href: '/panel', label: 'Dasbor', perm: null },
  { href: '/panel/warga', label: 'Warga', perm: 'houses.read' },
  { href: '/panel/impor', label: 'Impor', perm: 'houses.write' },
  { href: '/panel/tagihan', label: 'Tagihan', perm: 'payments.read' },
  { href: '/panel/kas', label: 'Kas', perm: 'reports.read' },
  { href: '/panel/laporan', label: 'Laporan', perm: 'reports.read' },
  { href: '/panel/tagih-wa', label: 'Tagih WA', perm: 'billing.send' },
  { href: '/panel/iuran', label: 'Iuran', perm: 'fees.manage' },
  { href: '/panel/pengguna', label: 'Pengguna', perm: 'users.manage' },
  { href: '/panel/audit', label: 'Audit', perm: 'audit.read' },
];

export default function PanelLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const s = sb();
        const { data: { session } } = await s.auth.getSession();
        if (!session) { router.replace('/login'); return; }
        const { data, error } = await s.from('profiles')
          .select('full_name,is_active,role:roles(code,name,role_permissions(permission))')
          .eq('id', session.user.id).maybeSingle();
        if (error) throw error;
        const role: any = Array.isArray(data?.role) ? data?.role[0] : data?.role;
        if (!data || !data.is_active || !role) { await s.auth.signOut(); router.replace('/login'); return; }
        setMe({ id: session.user.id, name: data.full_name, roleCode: role.code, roleName: role.name,
                perms: (role.role_permissions ?? []).map((p: any) => p.permission) });
      } catch (e) { setErr(errMsg(e)); }
    })();
  }, [router]);

  async function logout() { await sb().auth.signOut(); router.replace('/'); }

  if (err) return <div className="w"><TopBar /><ErrorBox text={err} /></div>;
  if (!me) return <div className="w"><TopBar /><div className="c mu">Memuat akun...</div></div>;
  const tabs = TABS.filter((t) => !t.perm || me.perms.includes(t.perm));

  return (
    <MeContext.Provider value={me}>
      <div className="w">
        <TopBar right={<><span className="chip t">{me.roleName}</span><button className="btn sm ghost" onClick={logout}>Keluar</button></>} />
        {children}
      </div>
      <nav className="nav">
        {tabs.map((t) => (
          <Link key={t.href} href={t.href} style={{ flex: 1, minWidth: 68, textDecoration: 'none' }}>
            <button className={path === t.href ? 'on' : ''} style={{ width: '100%' }} tabIndex={-1}>{t.label}</button>
          </Link>
        ))}
      </nav>
    </MeContext.Provider>
  );
}
