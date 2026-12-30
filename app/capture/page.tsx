import { t } from '@/lib/i18n';
import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { kitPieces } from '@/lib/models';
import { capturesFor } from '@/lib/captures';
import { date } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: '3D capture' };

const LABEL: Record<string, string> = { queued: 'Waiting for the Mac', processing: 'Building', done: 'In 3D', failed: 'Failed' };

export default async function CaptureList() {
  const user = await requireRole(['dealer', 'admin'], '/capture');
  const [pieces, recent] = await Promise.all([kitPieces(user), capturesFor(user)]);
  return (
    <section className="section">
      <div className="wrap stack capture" style={{ gap: 24 }}>
        <div className="stack" style={{ gap: 6 }}>
          <h1 className="h2">{t("3D capture")}</h1>
          <p className="muted" style={{ margin: 0 }}>{t(
            "Pick a piece, then walk around it with your iPhone. Tip: in Safari, Share › Add to Home Screen keeps this one tap away."
          )}</p>
        </div>
        {recent.length > 0 && (
          <div className="stack" style={{ gap: 0 }}>
            <h2 className="h3" style={{ paddingBottom: 8 }}>{t("Recent")}</h2>
            {recent.map((c) => (
              <div key={c.id} className="offer-row" style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}>
                <span>{c.title} <span className="faint small mono">{c.piece_id}</span></span>
                <span className="small">{c.status === 'done' ? <Link href={`/p/${c.piece_id}`}>{t("In 3D →")}</Link> : <span className={c.status === 'failed' ? 'down' : 'muted'}>{t(LABEL[c.status])}</span>} <span className="faint">· {date(c.created_at)}</span></span>
              </div>
            ))}
          </div>
        )}
        <div className="stack" style={{ gap: 0 }}>
          <h2 className="h3" style={{ paddingBottom: 8 }}>{t("Your pieces")}</h2>
          {pieces.length === 0 ? <div className="empty">{t("Register a piece first, then come back to shoot it in 3D.")}</div> : pieces.map((p) => (
            <Link key={p.id} href={`/capture/${p.id}`} className="cap-piece">
              <span><strong>{p.title}</strong><br /><span className="faint small mono">{p.id}</span></span>
              <span className="small">{p.has_model ? t("3D ✓ · reshoot") : t("Shoot 3D →")}</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
