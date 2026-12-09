import type { Metadata } from 'next';
import QRCode from 'qrcode';
import { CARD, cardText } from '@/lib/precise';
import PrintButton from '@/components/PrintButton';

export const metadata: Metadata = { title: '基準カード — Gallery Crypto', robots: { index: false } };

// 精密撮影の基準カード（A4・実寸）。100%で印刷し、10cmの線を定規で確かめてから使う
function Qr({ k }: { k: 'TL' | 'TR' | 'BL' | 'BR' }) {
  const m = QRCode.create(cardText(k), { errorCorrectionLevel: 'M' }).modules;
  const n = m.size, u = CARD.qr / n, [x0, y0] = CARD.pos[k];
  const rects: JSX.Element[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.get(x, y)) rects.push(<rect key={`${x}-${y}`} x={x0 + x * u} y={y0 + y * u} width={u + 0.02} height={u + 0.02} />);
  return <g fill="#000">{rects}</g>;
}

export default function Card() {
  const [rx, ry, rl] = CARD.ruler;
  const [gx, gy, gw, gh] = CARD.gray, [wx, wy, ww, wh] = CARD.white, [bx, by, bw, bh] = CARD.black;
  return (
    <main className="card-page">
      <div className="card-help">
        <h1>基準カード</h1>
        <ol>
          <li>A4の紙に<b>「実際のサイズ（100%）」</b>で印刷します。「用紙に合わせる」は使いません。</li>
          <li>印刷した10cmの線を定規で測り、ちょうど10cmか確かめます。</li>
          <li>なるべく厚紙に貼り、折れや汚れがないようにします。</li>
          <li>服を平らに置き、カードを服の横、同じ面に置いて撮ります。4つのQRがすべて写るようにします。</li>
        </ol>
        <PrintButton label="印刷する" />
      </div>
      <svg className="card-sheet" viewBox={`0 0 ${CARD.w} ${CARD.h}`} width={`${CARD.w}mm`} height={`${CARD.h}mm`} xmlns="http://www.w3.org/2000/svg">
        <rect width={CARD.w} height={CARD.h} fill="#fff" />
        <Qr k="TL" /><Qr k="TR" /><Qr k="BL" /><Qr k="BR" />
        <g stroke="#000" strokeWidth="0.3">
          <line x1={rx} y1={ry} x2={rx + rl} y2={ry} strokeWidth="0.5" />
          {Array.from({ length: rl / 10 + 1 }, (_, i) => <line key={i} x1={rx + i * 10} y1={ry - (i % 5 ? 2.5 : 4)} x2={rx + i * 10} y2={ry} />)}
        </g>
        <text x={rx + rl / 2} y={ry + 7} fontSize="4.2" textAnchor="middle" fontFamily="sans-serif">10 cm — 定規で確かめてください</text>
        <rect x={gx} y={gy} width={gw} height={gh} fill="#777777" />
        <rect x={wx} y={wy} width={ww} height={wh} fill="#ffffff" stroke="#000" strokeWidth="0.2" />
        <rect x={bx} y={by} width={bw} height={bh} fill="#111111" />
        <text x={gx + gw / 2} y={gy + gh + 6} fontSize="3.6" textAnchor="middle" fontFamily="sans-serif">色合わせ用の灰色（汚さないでください）</text>
        <text x={CARD.w / 2} y={28} fontSize="5.4" textAnchor="middle" fontFamily="sans-serif" letterSpacing="1.2">GALLERY CRYPTO</text>
        <text x={CARD.w / 2} y={36} fontSize="3.8" textAnchor="middle" fontFamily="sans-serif">精密撮影の基準カード v{CARD.version} · A4 · 100%で印刷</text>
        <text x={CARD.w / 2} y={236} fontSize="3.4" textAnchor="middle" fontFamily="sans-serif">服と同じ面に置き、4つのQRがすべて写るように撮る</text>
      </svg>
    </main>
  );
}
