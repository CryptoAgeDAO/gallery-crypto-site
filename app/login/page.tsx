import { t } from '@/lib/i18n';
import PasswordInput from '@/components/PasswordInput';
import Link from 'next/link';
import Notices from '@/components/Notices';
import { login, loginWithCode } from '@/app/actions';
import { FaceIdLogin } from '@/components/FaceId';
import { googleOn } from '@/lib/google';

export const metadata = { title: 'Sign in' };

export default function Login({ searchParams }: { searchParams: { next?: string; err?: string } }) {
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 480, gap: 24 }}>
        <h1 className="h2">{t("Sign in")}</h1>
        <Notices err={searchParams.err} />
        {googleOn() && (
          <a className="btn ghost google" href={`/api/auth/google/start${searchParams.next ? `?next=${encodeURIComponent(searchParams.next)}` : ''}`}>
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 2.9-2.2 5.4-4.7 7.1l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.5z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.8-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
            {t("Sign in with Google")}
          </a>
        )}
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
