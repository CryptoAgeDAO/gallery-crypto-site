'use client';
import { useEffect, useState } from 'react';
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';

async function call(step: string, extra: Record<string, unknown> = {}) {
  const r = await fetch('/api/passkey', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step, ...extra }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? 'Error');
  return j;
}

function cancelled(e: any) {
  return e?.name === 'NotAllowedError' || e?.name === 'AbortError';
}

// "Sign in with Face ID" on the sign-in page.
export function FaceIdLogin({ next, label, failed, or }: { next: string; label: string; failed: string; or: string }) {
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => setOk(browserSupportsWebAuthn()), []);
  if (!ok) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <button type="button" className="btn faceid" disabled={busy} onClick={async () => {
        setBusy(true); setErr('');
        try {
          const opts = await call('login-options');
          const response = await startAuthentication(opts);
          await call('login', { response });
          location.href = next || '/me';
        } catch (e: any) {
          if (!cancelled(e)) setErr(e?.message || failed);
          setBusy(false);
        }
      }}>
        <FaceGlyph /> {label}
      </button>
      {err && <p className="small" style={{ color: 'var(--bad, #b3261e)' }}>{err}</p>}
      <div className="or small faint">{or}</div>
    </div>
  );
}

// "Turn on Face ID" on the account page.
export function FaceIdSetup({ text }: { text: Record<string, string> }) {
  const [ok, setOk] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [err, setErr] = useState('');
  useEffect(() => setOk(browserSupportsWebAuthn()), []);
  if (!ok) return <p className="small muted">{text.unsupported}</p>;
  const device = typeof navigator !== 'undefined' && /iPhone/.test(navigator.userAgent) ? 'iPhone'
    : typeof navigator !== 'undefined' && /iPad/.test(navigator.userAgent) ? 'iPad'
    : typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent) ? 'Mac' : 'Device';
  return (
    <div className="stack" style={{ gap: 8 }}>
      <button type="button" className="btn faceid" disabled={state === 'busy'} onClick={async () => {
        setState('busy'); setErr('');
        try {
          const opts = await call('register-options');
          const response = await startRegistration(opts);
          await call('register', { response, label: device });
          setState('done');
          location.reload();
        } catch (e: any) {
          if (e?.name === 'InvalidStateError') setErr(text.already);
          else if (!cancelled(e)) setErr(e?.message || text.failed);
          setState('idle');
        }
      }}>
        <FaceGlyph /> {text.turnOn}
      </button>
      {err && <p className="small" style={{ color: 'var(--bad, #b3261e)' }}>{err}</p>}
    </div>
  );
}

export function RemoveFaceId({ id, label }: { id: string; label: string }) {
  return (
    <button type="button" className="linkbtn small" onClick={async () => { await call('remove', { id }); location.reload(); }}>{label}</button>
  );
}

function FaceGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" />
      <path d="M9 9v1.5M15 9v1.5M12 9v4h-1M9 16c1.7 1.2 4.3 1.2 6 0" />
    </svg>
  );
}
