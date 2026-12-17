'use client';
import { createContext, useContext } from 'react';

export type Me = { id: string; name: string; roleCode: string; roleName: string; perms: string[] };
export const MeContext = createContext<Me | null>(null);

export function useMe() {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe harus dipakai di dalam /panel');
  return { ...me, can: (p: string) => me.perms.includes(p) };
}
