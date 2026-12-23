import { notFound } from 'next/navigation';
import CaptureClient from '@/components/CaptureClient';
import { requireRole } from '@/lib/auth';
import { one } from '@/lib/db';
import { mayAttach } from '@/lib/models';

export const dynamic = 'force-dynamic';
export const metadata = { title: '3D capture' };

export default async function Capture({ params }: { params: { id: string } }) {
  const user = await requireRole(['dealer', 'admin'], `/capture/${params.id}`);
  if (!(await mayAttach(user, params.id))) notFound();
  const p = await one<{ id: string; title: string; has3d: boolean }>(
    `select id, title, exists (select 1 from models m where m.piece_id = pieces.id and m.kind = 'glb' and m.status = 'ready') as has3d
       from pieces where id = $1`,
    [params.id],
  );
  if (!p) notFound();
  return (
    <section className="section">
      <div className="wrap">
        <CaptureClient piece={p.id} title={p.title} has3d={p.has3d} />
      </div>
    </section>
  );
}
