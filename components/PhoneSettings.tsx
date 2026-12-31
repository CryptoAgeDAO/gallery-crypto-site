import { t } from '@/lib/i18n';
import { date } from '@/lib/format';
import { passkeysOf } from '@/lib/passkeys';
import { FaceIdSetup, RemoveFaceId } from './FaceId';
import PushToggle from './PushToggle';
import { logout } from '@/app/actions';
import PhoneLink from './PhoneLink';

// "This phone": Face ID sign-in and notifications, shown on the account page.
export default async function PhoneSettings({ userId }: { userId: string }) {
  const keys = await passkeysOf(userId);
  return (
    <section id="phone" className="phone-card stack" style={{ gap: 22 }}>
      <h2 className="h3">{t("This phone")}</h2>
      <div className="stack" style={{ gap: 10 }}>
        <div className="label">{t("Sign in on your phone")}</div>
        <p className="small muted">{t("Using a computer? Show a QR code here and scan it with your iPhone camera. The phone signs in without a password.")}</p>
        <PhoneLink text={{
          button: t("Sign in on your phone"),
          scan: t("Scan with the iPhone camera and tap the link that appears. Valid for 10 minutes, once."),
          orType: t("Or on the iPhone sign-in page, open “Use a code instead” and type:"),
          again: t("Make a new code"),
        }} />
      </div>
      <div className="stack" style={{ gap: 10 }}>
        <div className="label">{t("Sign in with Face ID")}</div>
        <p className="small muted">{t("No password to type. Your face stays on your phone; the site only keeps a key that cannot sign in anywhere else.")}</p>
        {keys.length > 0 && (
          <ul className="keys">
            {keys.map((k) => (
              <li key={k.id} className="row between">
                <span className="small">{k.label || t("Device")} <span className="faint mono">· {t("added")} {date(k.created_at)}{k.last_used_at ? ` · ${t("last used")} ${date(k.last_used_at)}` : ''}</span></span>
                <RemoveFaceId id={k.id} label={t("Remove")} />
              </li>
            ))}
          </ul>
        )}
        <FaceIdSetup text={{
          turnOn: keys.length ? t("Add this device") : t("Turn on Face ID"),
          failed: t("Face ID could not be set up. Try again."),
          already: t("Face ID is already on for this device."),
          unsupported: t("This browser cannot use Face ID. Open the site in Safari on your iPhone."),
        }} />
      </div>
      <div className="stack" style={{ gap: 10 }}>
        <div className="label">{t("Notifications")}</div>
        <p className="small muted">{t("Get a notice on this phone when a piece sells, an offer arrives, a review is done or a 3D model is ready.")}</p>
        <PushToggle text={{
          on: t("Notifications are on for this device."),
          off: t("Notifications are off for this device."),
          turnOn: t("Turn on notifications"),
          turnOff: t("Turn off"),
          test: t("Send a test"),
          sent: t("Sent. It should arrive in a few seconds."),
          homeFirst: t("On iPhone, notifications work once the site is on your Home Screen: tap Share, then Add to Home Screen, open it from there and come back to this page."),
          unsupported: t("This browser cannot show notifications."),
          denied: t("Notifications are blocked. Turn them on in Settings → Notifications → GALLERY CRYPTO."),
        }} />
      </div>
      <form action={logout}><button className="btn ghost">{t("Sign out")}</button></form>
    </section>
  );
}
