'use client';
import { useEffect, useState } from 'react';

async function call(step: string, extra: Record<string, unknown> = {}) {
  const r = await fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step, ...extra }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? 'Error');
  return j;
}

function toKey(b64: string) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

type Text = { on: string; off: string; turnOn: string; turnOff: string; test: string; sent: string; homeFirst: string; unsupported: string; denied: string };

// Turn phone notifications on or off for this device.
export default function PushToggle({ text }: { text: Text }) {
  const [state, setState] = useState<'loading' | 'unsupported' | 'home' | 'denied' | 'off' | 'on' | 'busy'>('loading');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      const standalone = (navigator as any).standalone === true || matchMedia('(display-mode: standalone)').matches;
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return setState(ios && !standalone ? 'home' : 'unsupported');
      if (Notification.permission === 'denied') return setState('denied');
      const reg = await navigator.serviceWorker.register('/sw.js');
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? 'on' : 'off');
    })().catch(() => setState('unsupported'));
  }, []);

  if (state === 'loading') return null;
  if (state === 'home') return <p className="small muted">{text.homeFirst}</p>;
  if (state === 'unsupported') return <p className="small muted">{text.unsupported}</p>;
  if (state === 'denied') return <p className="small muted">{text.denied}</p>;

  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="small">{state === 'on' ? text.on : text.off}</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {state !== 'on' ? (
          <button type="button" className="btn" disabled={state === 'busy'} onClick={async () => {
            setState('busy'); setMsg('');
            try {
              const perm = await Notification.requestPermission();
              if (perm !== 'granted') return setState(perm === 'denied' ? 'denied' : 'off');
              const reg = await navigator.serviceWorker.ready;
              const { key } = await call('key');
              const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(key) });
              await call('subscribe', { sub: sub.toJSON() });
              await call('test');
              setState('on');
            } catch (e: any) { setMsg(e?.message ?? ''); setState('off'); }
          }}>{text.turnOn}</button>
        ) : (
          <>
            <button type="button" className="btn ghost" onClick={async () => { await call('test'); setMsg(text.sent); }}>{text.test}</button>
            <button type="button" className="btn ghost" onClick={async () => {
              const reg = await navigator.serviceWorker.ready;
              const sub = await reg.pushManager.getSubscription();
              if (sub) { await call('unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
              setState('off'); setMsg('');
            }}>{text.turnOff}</button>
          </>
        )}
      </div>
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}
