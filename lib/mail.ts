import 'server-only';
import { q } from './db';
import { siteUrl } from './pay';

// Sends through Resend when RESEND_API_KEY is set; otherwise the message is only
// written to the outbox table (shown in the admin page) so nothing is lost while testing.
export async function sendMail(to: string | string[], subject: string, lines: string[], opts: { secret?: boolean } = {}) {
  const list = (Array.isArray(to) ? to : [to]).filter((x) => x && !x.endsWith('.invalid'));
  if (!list.length) return;
  const body = [...lines, '', `— GALLERY CRYPTO · ${siteUrl()}`].join('\n');
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM || 'GALLERY CRYPTO <onboarding@resend.dev>';
  for (const addr of list) {
    let status = 'logged';
    let error: string | null = null;
    if (key) {
      try {
        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to: addr, subject, text: body }),
        });
        status = r.ok ? 'sent' : 'failed';
        if (!r.ok) error = (await r.text()).slice(0, 500);
      } catch (e) {
        status = 'failed';
        error = String(e).slice(0, 500);
      }
    }
    // Messages carrying a secret link (password reset) are never stored in readable form.
    await q('insert into outbox(to_email, subject, body, status, error) values ($1,$2,$3,$4,$5)',
      [addr, subject, opts.secret ? '[contains a one-time link; not stored]' : body, status, error]);
  }
}

export async function adminEmails(): Promise<string[]> {
  const rows = await q<{ email: string }>("select email from users where role = 'admin'");
  return rows.map((r) => r.email);
}
