import { CITY_NAMES } from '@/lib/cities';
import { notFound } from 'next/navigation';
import Notices from '@/components/Notices';
import { one } from '@/lib/db';
import { acceptInvite } from '@/app/actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dealer invitation' };

export default async function Invite({ params, searchParams }: { params: { code: string }; searchParams: { err?: string } }) {
  const inv = await one<{ email: string; used_at: Date | null }>('select email, used_at from invites where code = $1', [params.code]);
  if (!inv) notFound();
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 560, gap: 24 }}>
        <span className="label">Dealer invitation</span>
        <h1 className="h2">Register rare pieces with GALLERY CRYPTO</h1>
        <p className="muted">Your shop name is written into the permanent record of every piece you register, and you earn a share each time it is resold.</p>
        {inv.used_at ? <div className="notice err">This invitation was already used. Sign in instead.</div> : (
          <>
            <Notices err={searchParams.err} />
            <form action={acceptInvite} className="f">
              <input type="hidden" name="code" value={params.code} />
              <label className="field"><span>Email</span><input value={inv.email} disabled /></label>
              <div className="cols">
                <label className="field"><span>Your name</span><input id="name" name="name" autoComplete="name" /></label>
                <label className="field"><span>Shop or dealer name</span><input id="shop" name="shop" required /></label>
              </div>
              <div className="cols">
                <label className="field"><span>City</span><input id="city" name="city" defaultValue="Los Angeles" list="city-list" autoComplete="off" />
                  <datalist id="city-list">{CITY_NAMES.map((c) => <option key={c} value={c} />)}</datalist>
                  <small>Pick from the list so your shop appears on the world map.</small></label>
                <label className="field"><span>Instagram</span><input id="instagram" name="instagram" placeholder="@" /></label>
              </div>
              <label className="field"><span>About your shop</span><textarea id="bio" name="bio" /></label>
              <label className="field"><span>Password</span><input id="password" name="password" type="password" minLength={10} autoComplete="new-password" required /></label>
              <button className="btn">Create dealer account</button>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
