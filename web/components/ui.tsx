'use client';
import { ReactNode } from 'react';

export function Logo({ height = 38 }: { height?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo-mark.png" alt="Logo PDA9 CONNECT" height={height} style={{ height, width: 'auto' }} />;
}

export function TopBar({ right }: { right?: ReactNode }) {
  return (
    <div className="top">
      <Logo />
      <div><b>PDA<span style={{ color: 'var(--gr)' }}>9</span> CONNECT</b><br /><small>One Community, One Platform</small></div>
      <div className="sp" />
      {right}
    </div>
  );
}

export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="ov" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="m">{children}</div>
    </div>
  );
}

export const ErrorBox = ({ text }: { text: string }) => (text ? <div className="err" role="alert">{text}</div> : null);

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (<><label>{label}</label>{children}</>);
}

export function Confirm({ title, text, onYes, onNo }: { title: string; text?: string; onYes: () => void; onNo: () => void }) {
  return (
    <Modal onClose={onNo}>
      <h2>{title}</h2>
      {text && <p className="mu">{text}</p>}
      <div className="act" style={{ justifyContent: 'space-between' }}>
        <button className="btn ghost" onClick={onNo}>Batal</button>
        <button className="btn red" onClick={onYes}>Ya, lanjutkan</button>
      </div>
    </Modal>
  );
}
