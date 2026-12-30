import { t } from '@/lib/i18n';
import PasswordInput from '@/components/PasswordInput';
import Link from 'next/link';
import Notices from '@/components/Notices';
import { signup } from '@/app/actions';

export const metadata = { title: 'Join' };

export default function Signup({ searchParams }: { searchParams: { next?: string; err?: string } }) {
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 480, gap: 24 }}>
        <h1 className="h2">{t("Join as a collector")}</h1>
        <p className="muted">{t(
          "You get a collection page, a private handle shown in the public record instead of your name, and you can resell what you own."
        )}</p>
        <Notices err={searchParams.err} />
        <form action={signup} className="f">
          <input type="hidden" name="next" value={searchParams.next ?? ''} />
          <label className="field"><span>{t("Name")}</span><input id="name" name="name" autoComplete="name" /></label>
          <label className="field"><span>{t("Email")}</span><input id="email" name="email" type="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="email" required /></label>
          <label className="field"><span>{t("Password")}</span><PasswordInput id="password" name="password" autoComplete="new-password" minLength={10} show={t("Show")} hide={t("Hide")} /><small>{t("At least 10 characters.")}</small></label>
          <button className="btn">{t("Create account")}</button>
        </form>
        <p className="small muted">{t("Already a member? ")}<Link href="/login">{t("Sign in")}</Link>{t(". Dealers join by invitation.")}</p>
      </div>
    </section>
  );
}
