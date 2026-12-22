import Link from 'next/link';
import Notices from '@/components/Notices';
import { signup } from '@/app/actions';

export const metadata = { title: 'Join' };

export default function Signup({ searchParams }: { searchParams: { next?: string; err?: string } }) {
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 480, gap: 24 }}>
        <h1 className="h2">Join as a collector</h1>
        <p className="muted">You get a collection page, a private handle shown in the public record instead of your name, and you can resell what you own.</p>
        <Notices err={searchParams.err} />
        <form action={signup} className="f">
          <input type="hidden" name="next" value={searchParams.next ?? ''} />
          <label className="field"><span>Name</span><input id="name" name="name" autoComplete="name" /></label>
          <label className="field"><span>Email</span><input id="email" name="email" type="email" autoComplete="email" required /></label>
          <label className="field"><span>Password</span><input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required /><small>At least 10 characters.</small></label>
          <button className="btn">Create account</button>
        </form>
        <p className="small muted">Already a member? <Link href="/login">Sign in</Link>. Dealers join by invitation.</p>
      </div>
    </section>
  );
}
