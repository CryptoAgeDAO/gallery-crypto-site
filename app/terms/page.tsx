import { t } from '@/lib/i18n';
export const metadata = { title: 'Terms' };

export default function Terms() {
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 760, gap: 16 }}>
        <h1 className="h2">{t("Terms")}</h1>
        <div className="notice">{t("Draft — to be completed with a lawyer before launch.")}</div>
        <p className="muted">{t(
          "Pieces are sold whole, to one owner at a time. Prices shown in the record and the index are past prices actually paid; they are not a promise or forecast of future value, and nothing on this site is an offer of securities or investment advice."
        )}</p>
        <p className="muted">{t(
          "Sellers are responsible for describing pieces accurately. GALLERY CRYPTO reviews pieces before listing them but does not guarantee future resale prices."
        )}</p>
      </div>
    </section>
  );
}
