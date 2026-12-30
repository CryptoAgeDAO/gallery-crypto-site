import { t } from '@/lib/i18n';
import Link from 'next/link';
import Notices from '@/components/Notices';
import { forgotAction } from '@/app/actions';

export const metadata = { title: 'Reset your password' };

export default function Forgot({ searchParams }: { searchParams: { ok?: string; err?: string } }) {
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 480, gap: 24 }}>
        <h1 className="h2">{t("Reset your password")}</h1>
        <p className="muted" style={{ margin: 0 }}>{t(
          "Enter the email you sign in with. We send a link to choose a new password."
        )}</p>
        <Notices ok={searchParams.ok} err={searchParams.err} />
        <form action={forgotAction} className="f">
          <label className="field"><span>{t("Email")}</span><input id="email" name="email" type="email" autoComplete="email" required /></label>
          <details>
            <summary className="small muted" style={{ cursor: 'pointer' }}>{t("Administrator without email? Use the recovery code")}</summary>
            <label className="field" style={{ marginTop: 12 }}>
              <span>{t("Recovery code")}</span>
              <input id="code" name="code" type="password" autoComplete="off" />
              <small>{t(
                "The ADMIN_RESET_CODE value set on the server (Vercel › Settings › Environment Variables)."
              )}</small>
            </label>
          </details>
          <button className="btn">{t("Send the link")}</button>
        </form>
        <p className="small muted"><Link href="/login">{t("Back to sign in")}</Link></p>
      </div>
    </section>
  );
}
