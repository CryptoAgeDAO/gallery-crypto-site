import { t, L } from '@/lib/i18n';
import Link from 'next/link';
import Notices from '@/components/Notices';
import { requireRole } from '@/lib/auth';
import { q, setting } from '@/lib/db';
import { date, money } from '@/lib/format';
import { cookies } from 'next/headers';
import { listKitKeys } from '@/lib/models';
import { clearKitKeyAction, createKitKeyAction, revokeKitKeyAction } from '@/app/actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dealer' };

export default async function Dealer({ searchParams }: { searchParams: { ok?: string } }) {
  const user = await requireRole(['dealer', 'admin'], '/dealer');
  const [pieces, earnings, currency] = await Promise.all([
    q<any>(
      `select p.id, p.title, p.status, p.review_note, p.asking_cents, p.created_at,
              (select count(*) from orders o where o.piece_id = p.id and o.status='paid') as trades,
              exists (select 1 from models m where m.piece_id = p.id and m.kind = 'glb' and m.status = 'ready') as has_3d
         from pieces p where p.dealer_id = $1 order by p.created_at desc`,
      [user.id],
    ),
    q<any>(
      `select kind, status, coalesce(sum(amount_cents),0)::bigint as total from payouts where user_id = $1 group by kind, status`,
      [user.id],
    ),
    setting<string>('currency', 'usd'),
  ]);
  const keys = await listKitKeys(user.id);
  const fresh = cookies().get('kitkey')?.value;
  const sum = (kind: string, status?: string) => earnings.filter((e) => e.kind === kind && (!status || e.status === status)).reduce((s, e) => s + e.total, 0);
  const badge = (s: string) => s === 'approved' ? <span className="badge live">{t("Listed")}</span> : s === 'review' ? <span className="badge warn">{t("In review")}</span> : s === 'draft' ? <span className="badge">{t("Draft")}</span> : <span className="badge bad">{t("Not accepted")}</span>;
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 28 }}>
        <div className="row between">
          <div><span className="label">{t("Dealer")}</span><h1 className="h2">{user.shop || user.name || user.handle}</h1></div>
          <div className="row" style={{ gap: 8 }}>
            <Link href="/capture" className="btn ghost">{t("Shoot 3D with iPhone")}</Link>
            <Link href="/dealer/new" className="btn">{t("Register a piece")}</Link>
          </div>
        </div>
        <Notices ok={searchParams.ok} />
        <div className="stats">
          <div className="stat"><div className="label">{t("Pieces")}</div><div className="v">{pieces.length}</div></div>
          <div className="stat"><div className="label">{t("From first sales")}</div><div className="v">{money(sum('seller'), currency)}</div></div>
          <div className="stat"><div className="label">{t("Resale share earned")}</div><div className="v">{money(sum('royalty'), currency)}</div></div>
          <div className="stat"><div className="label">{t("Waiting to be paid")}</div><div className="v">{money(sum('seller', 'due') + sum('royalty', 'due'), currency)}</div></div>
        </div>
        {pieces.length === 0 ? (
          <div className="empty">{t(
            "No pieces yet. Only exceptional pieces are accepted: register the ones you would show a serious collector first."
          )}</div>
        ) : (
          <div className="scroll">
            <table className="t">
              <thead><tr><th>{t("Piece")}</th><th>{t("Status")}</th><th>3D</th><th className="r">{t("Asking")}</th><th className="r">{t("Trades")}</th><th>{t("Sent")}</th></tr></thead>
              <tbody>
                {pieces.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={p.status === 'draft' || p.status === 'rejected' ? `/edit/${p.id}` : `/p/${p.id}`}>{p.title}</Link><div className="faint small mono">{p.id}</div>{p.review_note && <div className="small muted">{p.review_note}</div>}{(p.status === 'draft' || p.status === 'rejected') && <Link href={`/edit/${p.id}`} className="small">{p.status === 'draft' ? t("Finish and send →") : t("Edit and send again →")}</Link>}</td>
                    <td>{badge(p.status)}</td>
                    <td className="small">{p.has_3d ? '3D ✓' : <span className="faint">—</span>}</td>
                    <td className="r mono">{money(p.asking_cents, currency)}</td>
                    <td className="r mono">{p.trades}</td>
                    <td className="mono small">{date(p.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="stack kit" style={{ gap: 14 }}>
          <h2 className="h3">{t("3D upload kit")}</h2>
          <p className="muted small" style={{ margin: 0, maxWidth: '68ch' }}>{t("Shoot on your iPhone at ")}<Link href="/capture">{t("3D capture")}</Link>{t(
            ": walk around the piece and the pictures send themselves. A Mac running this kit then corrects them, builds the 3D model, cleans it up in Blender and adds it to the piece. No Mac? GALLERY CRYPTO's Mac builds it for you. The kit needs a key to know it is you."
          )}</p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <a className="btn ghost sm" href="/kit/gallery-crypto-3d-kit.zip">{t("Download the kit (Mac)")}</a>
            <form action={createKitKeyAction} className="row" style={{ gap: 6 }}>
              <input id="kit-label" name="label" placeholder={t("Which Mac? e.g. Studio")} style={{ width: 200 }} />
              <button className="btn sm">{t("Make a kit key")}</button>
            </form>
          </div>
          {fresh && (
            <form action={clearKitKeyAction} className="notice ok stack" style={{ gap: 8 }}>
              <span>{t(
                "Your new key. Paste it into the kit when it asks. It is shown only for two minutes and never again."
              )}</span>
              <code className="mono" style={{ wordBreak: 'break-all', userSelect: 'all' }}>{fresh}</code>
              <button className="btn ghost sm" style={{ justifySelf: 'start' }}>{t("I have copied it")}</button>
            </form>
          )}
          {keys.length > 0 && (
            <table className="t">
              <tbody>
                {keys.map((k) => (
                  <tr key={k.id}>
                    <td>{k.label || t("Kit key")}</td>
                    <td className="small muted">{t("made ")}{date(k.created_at)} · {k.last_used_at ? L(`last used ${date(k.last_used_at)}`, `最終使用 ${date(k.last_used_at)}`) : t("not used yet")}</td>
                    <td className="r"><form action={revokeKitKeyAction}><input type="hidden" name="id" value={k.id} /><button className="btn ghost sm">{t("Revoke")}</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}
