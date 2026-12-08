import type { Metadata, Viewport } from 'next';
import FieldApp from '@/components/FieldApp';

export const metadata: Metadata = { title: '仮登録 — Gallery Crypto', robots: { index: false, follow: false }, manifest: '/field.webmanifest', appleWebApp: { capable: true, title: '仮登録', statusBarStyle: 'default' } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#f3efe6' };

export default function Field({ searchParams }: { searchParams: { demo?: string } }) {
  return <FieldApp demo={searchParams.demo === '1'} />;
}
