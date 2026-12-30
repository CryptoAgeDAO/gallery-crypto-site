import { t } from '@/lib/i18n';
export const metadata = { title: 'How it works' };

const STEPS = [
  ['Selected dealers register', 'Invited dealers in Los Angeles register only exceptional pieces, with photos, the story of where each was found and an asking price. Their shop name stays in the record for good.'],
  ['GALLERY CRYPTO reviews', 'Every piece is checked before it goes on sale. Accepted pieces get a permanent number and a public record.'],
  ['One owner at a time', 'You buy by card or Apple Pay. The moment payment clears, the record names your handle as the owner.'],
  ['Resell whenever you like', 'Owners can list a piece at their own price. The dealer who found it earns a share of every resale.'],
  ['Every price is public', 'Each sale is written into the piece’s record. The prices form a history for the piece and an index for the whole market.'],
];

export default function How() {
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 32, maxWidth: 860 }}>
        <h1 className="display" style={{ fontSize: 'clamp(36px,5vw,60px)' }}>{t("How it works")}</h1>
        <ol className="stack" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 0 }}>
          {STEPS.map(([h, d], i) => (
            <li key={h} style={{ display: 'grid', gridTemplateColumns: '56px 1fr', gap: 16, padding: '22px 0', borderTop: '1px solid var(--line)' }}>
              <span className="mono faint">0{i + 1}</span>
              <div><div style={{ font: '400 24px/1.2 var(--serif)' }}>{t(h)}</div><p className="muted" style={{ margin: '6px 0 0' }}>{t(d)}</p></div>
            </li>
          ))}
        </ol>
        <p className="small faint">{t("Whole pieces only: GALLERY CRYPTO does not split pieces into shares.")}</p>
      </div>
    </section>
  );
}
