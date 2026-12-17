'use client';
import { useCallback, useEffect, useState } from 'react';
import { errMsg } from './format';

/** Memuat data dan menyediakan reload. Error selalu ditampilkan sebagai teks. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    fn().then((v) => { if (alive) { setData(v); setErr(''); } }).catch((e) => { if (alive) setErr(errMsg(e)); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, err, reload };
}
