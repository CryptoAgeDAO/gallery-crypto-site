import { t } from '@/lib/i18n';
import PasswordInput from '@/components/PasswordInput';
import Link from 'next/link';
import Notices from '@/components/Notices';
import { login, loginWithCode } from '@/app/actions';
import { FaceIdLogin } from '@/components/FaceId';

export const metadata = { title: 'Sign in' };

export default function Login({ searchParams }: { searchParams: { next?: string; err?: string } }) {
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 480, gap: 24 }}>
        <h1 className="h2">{t("Sign in")}</h1>
        <Notices err={searchParams.err} />
        <FaceIdLogin next={searchParams.next ?? ''} label={t("Sign in with Face ID")} failed={t("Face ID sign-in failed. Use your password.")} or={t("or with your password")} />
        <form action={login} className="f">
          <input type="hidden" name="next" value={searchParams.next ?? ''} />
          <label className="field"><span>{t("Email")}</span><input id="email" name="email" type="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="email" required /></label>
          <label className="field"><span>{t("Password")}</span><PasswordInput id="password" name="password" autoComplete="current-password" show={t("Show")} hide={t("Hide")} /></label>
          <button className="btn">{t("Sign in")}</button>
          <Link href="/forgot" className="small muted">{t("Forgot your password?")}</Link>
        </form>
        <details className="codein">
          <summary className="small">{t("Signed in on your computer? Use a code instead")}</summary>
          <p className="small muted">{t("On the computer, open Account and press “Sign in on your phone”. Scan the QR code with the iPhone camera, or type the code here.")}</p>
          <form action={loginWithCode} className="row" style={{ gap: 8 }}>
            <input name="code" placeholder="ABCD-EFGH" autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="one-time-code" required style={{ flex: 1, minWidth: 0 }} className="mono" />
            <button className="btn">{t("Sign in")}</button>
          </form>
        </details>
        <p className="small muted">{t("New here? ")}<Link href={`/signup${searchParams.next ? `?next=${encodeURIComponent(searchParams.next)}` : ''}`}>{t("Create an account")}</Link></p>
      </div>
    </section>
  );
}
