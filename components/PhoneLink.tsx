'use client';
import { useState } from 'react';

// On the computer: show a QR code that signs the phone in.
export default function PhoneLink({ text }: { text: { button: string; scan: string; orType: string; again: string } }) {
  const [d, setD] = useState<{ code: string; svg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/phonelink', { method: 'POST' });
      if (r.ok) setD(await r.json());
    } finally { setBusy(false); }
  };
  if (!d) return <button type="button" className="btn ghost" disabled={busy} onClick={make}>{text.button}</button>;
  return (
    <div className="qrbox">
      <div className="qr" dangerouslySetInnerHTML={{ __html: d.svg }} />
      <div className="stack" style={{ gap: 8, minWidth: 0 }}>
        <p className="small">{text.scan}</p>
        <p className="small muted">{text.orType}</p>
        <div className="mono code">{d.code}</div>
        <button type="button" className="linkbtn small" onClick={make}>{text.again}</button>
      </div>
    </div>
  );
}
