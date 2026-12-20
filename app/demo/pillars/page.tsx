import type { Metadata } from 'next';
import Hub from '@/components/Hub';

export const metadata: Metadata = {
  title: 'Gallery Crypto — four pillars (demo)',
  description: 'RWA vintage & collabs, a simple vintage shop, art projects, and fair event lotteries — one demo. All samples are fictional.',
};

// 4本柱のデモ（以前のトップ）
export default function Page() {
  return <Hub />;
}
