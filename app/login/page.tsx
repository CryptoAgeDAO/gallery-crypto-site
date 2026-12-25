import Link from 'next/link';
import Notices from '@/components/Notices';
import { login } from '@/app/actions';

export const metadata = { title: 'Sign in' };

export default function Login({ searchParams }: { searchParams: { next?: string; err?: string } }) {
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 480, gap: 24 }}>
        <h1 className="h2">Sign in</h1>
        <Notices err={searchParams.err} />
        <form action={login} className="f">
          <input type="hidden" name="next" value={searchParams.next ?? ''} />
          <label className="field"><span>Email</span><input id="email" name="email" type="email" autoComplete="email" required /></label>
          <label className="field"><span>Password</span><input id="password" name="password" type="password" autoComplete="current-password" required /></label>
          <button className="btn">Sign in</button>
          <Link href="/forgot" className="small muted">Forgot your password?</Link>
        </form>
        <p className="small muted">New here? <Link href={`/signup${searchParams.next ? `?next=${encodeURIComponent(searchParams.next)}` : ''}`}>Create an account</Link></p>
      </div>
    </section>
  );
}
