'use client';
import { useLang, useT } from '@/components/LangContext';
import { useEffect, useState } from 'react';

// Recomputes every hash in the visitor's own browser from the public JSON record.
function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

export default function VerifyClient({ id }: { id: string }) {
  const t = useT();
  const ja = useLang() === 'ja';
  const [state, setState] = useState<{ ok: boolean; n: number; msg: string } | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`/api/record/${id}`);
        const j = await r.json();
        let prev = '0'.repeat(64);
        for (const [i, e] of j.events.entries()) {
          if (e.seq !== i + 1 || e.prev_hash !== prev) return setState({ ok: false, n: i, msg: ja ? `${e.seq}番目の出来事が、前の出来事とつながっていません。` : `Event #${e.seq} does not link to the one before.` });
          const h = await sha256([e.prev_hash, e.piece_id, String(e.seq), e.type, canonical(e.data), e.at].join('|'));
          if (h !== e.hash) return setState({ ok: false, n: i, msg: ja ? `${e.seq}番目の出来事が、書かれたあとに変更されています。` : `Event #${e.seq} was changed after it was written.` });
          prev = h;
        }
        setState({ ok: true, n: j.events.length, msg: ja ? `あなたのブラウザで確認：${j.events.length}件の出来事はすべて正しくつながっています。` : `All ${j.events.length} events check out in your browser.` });
      } catch {
        setState({ ok: false, n: 0, msg: t("Could not load the record.") });
      }
    })();
  }, [id]);
  if (!state) return <div className="notice">{t("Checking in your browser…")}</div>;
  return <div className={`notice ${state.ok ? 'ok' : 'err'}`}>{state.msg}</div>;
}
