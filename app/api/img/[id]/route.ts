import { one } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(_: Request, { params }: { params: { id: string } }) {
  if (!/^[0-9a-f-]{36}$/.test(params.id)) return new Response('not found', { status: 404 });
  const img = await one<{ mime: string; data: Uint8Array }>(
    // Image ids are random UUIDs, so a draft's photos are only reachable by whoever was given the page.
    'select mime, data from images where id = $1',
    [params.id],
  );
  if (!img) return new Response('not found', { status: 404 });
  return new Response(img.data as unknown as BodyInit, {
    headers: {
      'Content-Type': img.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
