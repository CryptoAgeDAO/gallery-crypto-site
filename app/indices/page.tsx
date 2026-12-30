import { t } from '@/lib/i18n';
import LineChart from '@/components/LineChart';
import { marketIndex } from '@/lib/market';
import { pct } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Index' };

export default async function Indices() {
  const [all, vintage, art, collab] = await Promise.all([marketIndex(), marketIndex('vintage'), marketIndex('art'), marketIndex('collab')]);
  const row = (name: string, s: typeof all) => {
    const last = s.at(-1);
    const y = s.at(-13) ?? s[0];
    return (
      <tr key={name}>
        <td>{name}</td>
        <td className="r mono">{last ? last.value.toFixed(1) : '—'}</td>
        <td className={`r mono ${last && y ? (last.value >= y.value ? 'up' : 'down') : 'faint'}`}>{last && y ? pct(last.value / y.value - 1) : '—'}</td>
        <td className="r mono">{s.reduce((n, p) => n + p.pairs, 0)}</td>
      </tr>
    );
  };
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 28 }}>
        <h1 className="h2">{t("GALLERY CRYPTO Index")}</h1>
        <p className="lede">{t(
          "How prices move when the same piece sells again. Base 100 at the first month with a trade."
        )}</p>
        <LineChart ariaLabel={t("GALLERY CRYPTO Index, all pieces")} points={all.map((p) => ({ label: p.month, value: p.value }))} base={100} fmt={(v) => v.toFixed(0)} height={300} />
        <div className="scroll">
          <table className="t">
            <thead><tr><th>{t("Index")}</th><th className="r">{t("Level")}</th><th className="r">{t("12 months")}</th><th className="r">{t("Resale pairs used")}</th></tr></thead>
            <tbody>{[row(t("All pieces"), all), row(t("Vintage"), vintage), row(t("Art"), art), row(t("Collaboration"), collab)]}</tbody>
          </table>
        </div>
        <div className="stack" style={{ maxWidth: '68ch' }}>
          <h2 className="h3">{t("Method")}</h2>
          <p className="muted">{t(
            "Only repeat sales count: every time a piece changes hands again, its price change since its previous sale is spread evenly over the months in between. Each month the index moves by the average of those monthly changes. Comparing a piece only with itself keeps the index from jumping when an unusually expensive piece is listed."
          )}</p>
          <p className="muted">{t(
            "First sales set a starting price but do not move the index. All prices are the prices actually paid, as written in each piece’s public record. The index describes what has happened; it does not predict what will happen."
          )}</p>
        </div>
      </div>
    </section>
  );
}
