import { t } from '@/lib/i18n';
import PasswordInput from '@/components/PasswordInput';
import Link from 'next/link';
import Notices from '@/components/Notices';
import { resetAction } from '@/app/actions';
import { checkToken } from '@/lib/reset';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Choose a new password', robots: { index: false } };

export default async function Reset({ params, searchParams }: { params: { token: string }; searchParams: { err?: string } }) {
  const who = await checkToken(params.token);
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 480, gap: 24 }}>
        <h1 className="h2">{t("Choose a new password")}</h1>
        {!who ? (
          <>
            <div className="notice err">{t("This link has expired or was already used.")}</div>
            <Link href="/forgot" className="btn" style={{ justifySelf: 'start' }}>{t("Ask for a new link")}</Link>
          </>
        ) : (
          <>
            <p className="muted" style={{ margin: 0 }}>{t("For ")}<span className="mono">{who.email}</span>{t(". Other devices will be signed out.")}</p>
            <Notices err={searchParams.err} />
            <form action={resetAction} className="f">
              <input type="hidden" name="token" value={params.token} />
              <input type="text" name="username" autoComplete="username" value={who.email} readOnly hidden />
              <label className="field"><span>{t("New password")}</span><PasswordInput id="password" name="password" autoComplete="new-password" minLength={10} show={t("Show")} hide={t("Hide")} /><small>{t("At least 10 characters.")}</small></label>
              <label className="field"><span>{t("Same password again")}</span><PasswordInput id="password2" name="password2" autoComplete="new-password" minLength={10} show={t("Show")} hide={t("Hide")} /></label>
              <button className="btn">{t("Save the new password")}</button>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
