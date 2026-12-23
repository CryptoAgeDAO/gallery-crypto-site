import { modelFile, publicUrl } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function GET(_: Request, { params }: { params: { id: string } }) {
  if (!/^[0-9a-f-]{36}$/.test(params.id)) return new Response('not found', { status: 404 });
  const m = await modelFile(params.id);
  if (!m) return new Response('not found', { status: 404 });
  if (m.storage === 'supabase') {
    return new Response(null, { status: 302, headers: { Location: publicUrl(m.path), 'Cache-Control': 'public, max-age=31536000, immutable' } });
  }
  return new Response(m.data as unknown as BodyInit, {
    headers: {
      'Content-Type': m.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
