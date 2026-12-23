import type { LedgerEvent } from '@/lib/ledger';
import { money } from '@/lib/format';

// Plain-language line for one ledger event.
export default function EventLine({ e, currency }: { e: LedgerEvent; currency: string }) {
  const d = e.data as Record<string, any>;
  let text: React.ReactNode;
  switch (e.type) {
    case 'submitted': text = <>{d.resubmitted ? 'Sent again' : 'Registered'} by <b>{d.shop || d.dealer}</b>{d.photos ? ` with ${d.photos} photo${d.photos > 1 ? 's' : ''}` : ''}</>; break;
    case 'approved': text = <>Reviewed and accepted by GALLERY CRYPTO{d.note ? ` — ${d.note}` : ''}</>; break;
    case 'rejected': text = <>Not accepted{d.note ? ` — ${d.note}` : ''}</>; break;
    case 'listed': text = <>Listed for {money(d.price_cents, currency)} by <span className="mono">{d.by}</span></>; break;
    case 'unlisted': text = <>Listing withdrawn by <span className="mono">{d.by}</span></>; break;
    case 'sold': text = <>Sold for <b>{money(d.price_cents, currency)}</b> · <span className="mono">{d.from}</span> → <span className="mono">{d.to}</span></>; break;
    case 'model_added': text = <>3D model added by <span className="mono">{d.by}</span>{d.method ? ` (${d.method === 'object-capture' ? 'photogrammetry' : d.method === 'ai' ? 'AI from photos' : d.method})` : ''} · <span className="mono faint">{String(d.glb_sha256).slice(0, 12)}</span></>; break;
    case 'edited': {
      const labels: Record<string, string> = { title: 'title', maker: 'maker', era: 'era', year_from: 'year', year_to: 'year', description: 'description', condition: 'condition', measurements: 'measurements', provenance: 'provenance', category: 'category' };
      const parts = [...new Set(Object.keys(d.changes ?? {}).map((k) => labels[k] ?? k))];
      if (d.photos_added) parts.push(`${d.photos_added} photo${d.photos_added > 1 ? 's' : ''} added`);
      if (d.photos_removed) parts.push(`${d.photos_removed} photo${d.photos_removed > 1 ? 's' : ''} removed`);
      if (d.cover_changed) parts.push('new cover photo');
      text = <>Corrected by {d.by}: {parts.join(', ')}</>;
      break;
    }
    case 'tag_linked': text = <>NFC tag {d.replaced ? 'replaced' : 'linked'} <span className="mono">{d.tag_uid}</span></>; break;
    default: text = e.type;
  }
  return <span>{text}</span>;
}
