import Link from 'next/link';
export default function NotFound() {
  return <section className="section"><div className="wrap stack"><h1 className="h2">Not found</h1><Link href="/market" className="muted">Back to the market →</Link></div></section>;
}
