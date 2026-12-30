import { t, L } from '@/lib/i18n';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { one } from '@/lib/db';
import { eventsFor, verifyChain } from '@/lib/ledger';
import { date } from '@/lib/format';
import VerifyClient from '@/components/VerifyClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Check the record' };

export default async function Verify({ params }: { params: { id: string } }) {
  const p = await one<{ id: string; title: string; status: string; tag_uid: string | null }>('select id, title, status, tag_uid from pieces where id = $1', [params.id]);
  if (!p || p.status !== 'approved') notFound();
  const events = await eventsFor(p.id);
  const check = verifyChain(events);
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 24, maxWidth: 900 }}>
        <span className="label">{p.id}</span>
        <h1 className="h2"><Link href={`/p/${p.id}`}>{p.title}</Link></h1>
        <p className="lede">{t(
          "Every event in this piece’s life is written once and never edited. Each line carries a fingerprint of the line before it, so changing or removing anything breaks every fingerprint after it."
        )}</p>
        <div className={`notice ${check.ok ? 'ok' : 'err'}`}>
          {check.ok ? L(`Server check: all ${check.count} events link up.`, `サーバーで確認：${check.count}件の出来事がすべてつながっています。`) : L(`Server check failed at event #${check.brokenAt}: ${check.reason}.`, `サーバーで確認：${check.brokenAt}番目の出来事でつながりが切れています（${check.reason}）。`)}
        </div>
        <VerifyClient id={p.id} />
        <p className="small muted">{t("Latest fingerprint ")}<span className="hash">{check.head}</span></p>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>#</th><th>{t("Event")}</th><th>{t("Date")}</th><th>{t("Fingerprint")}</th></tr></thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.seq}>
                  <td className="mono">{e.seq}</td>
                  <td>{e.type}</td>
                  <td className="mono small">{date(e.at)}</td>
                  <td className="hash">{e.hash}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">{t("Raw record: ")}<a href={`/api/record/${p.id}`} className="mono">{t("/api/record/")}{p.id}</a>{t(
          ". Fingerprint = SHA-256 of previous fingerprint | piece id | number | type | data (keys sorted) | time."
        )}</p>
      </div>
    </section>
  );
}
