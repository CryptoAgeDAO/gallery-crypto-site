import { one } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(_: Request, { params }: { params: { id: string } }) {
  if (!/^[0-9a-f-]{36}$/.test(params.id)) return new Response('not found', { status: 404 });
  const img = await one<{ mime: string; data: Uint8Array }>(
    `select i.mime, i.data from images i join pieces p on p.id = i.piece_id
      where i.id = $1 and (p.status = 'approved' or p.status = 'review')`,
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
