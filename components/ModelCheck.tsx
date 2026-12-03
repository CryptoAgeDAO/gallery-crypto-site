'use client';
// 公開前の自動チェック：選んだ .glb（または公開中のモデル）を点検して、直す所を教える
import { useEffect, useState } from 'react';
import { checkModel, type CheckReport } from '@/lib/modelCheck';
import { tt } from './Lang';

export default function ModelCheck({ src, onReport }: { src: File | string; onReport?: (r: CheckReport) => void }) {
  const [r, setR] = useState<CheckReport | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    setR(null); setErr('');
    checkModel(src).then((x) => { if (alive) { setR(x); onReport?.(x); } }).catch((e) => alive && setErr((e as Error).message));
    return () => { alive = false; };
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <p className="note">{tt('Quality check could not run: ', '品質チェックができませんでした：')}{err}</p>;
  if (!r) return <p className="note">{tt('Checking the model…', 'モデルを点検中…')}</p>;
  const bad = r.items.filter((i) => i.level === 'bad').length, warn = r.items.filter((i) => i.level === 'warn').length;
  return (
    <div className={'mc ' + (bad ? 'is-bad' : warn ? 'is-warn' : 'is-ok')}>
      <p className="mc-head">
        <b>{tt('Quality check', '品質チェック')} · {r.score}</b>
        <span>{bad ? tt(`${bad} must be fixed before publishing`, `公開前に直す所が ${bad} つあります`) : warn ? tt(`${warn} thing(s) worth improving`, `直すと良くなる所が ${warn} つあります`) : tt('Ready to publish', 'このまま公開できます')}</span>
      </p>
      <ul>
        {r.items.map((i) => (
          <li key={i.key} className={'mc-' + i.level}>
            <i aria-hidden>{i.level === 'ok' ? '✓' : i.level === 'warn' ? '!' : '×'}</i>
            <span><b>{tt(...i.label)}</b> {tt(...i.detail)}{i.fix && i.level !== 'ok' && <small>{tt(...i.fix)}</small>}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
