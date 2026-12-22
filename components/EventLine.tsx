import type { LedgerEvent } from '@/lib/ledger';
import { money } from '@/lib/format';

// Plain-language line for one ledger event.
export default function EventLine({ e, currency }: { e: LedgerEvent; currency: string }) {
  const d = e.data as Record<string, any>;
  let text: React.ReactNode;
  switch (e.type) {
    case 'submitted': text = <>Registered by <b>{d.shop || d.dealer}</b>{d.photos ? ` with ${d.photos} photo${d.photos > 1 ? 's' : ''}` : ''}</>; break;
    case 'approved': text = <>Reviewed and accepted by GALLERY CRYPTO{d.note ? ` — ${d.note}` : ''}</>; break;
    case 'rejected': text = <>Not accepted{d.note ? ` — ${d.note}` : ''}</>; break;
    case 'listed': text = <>Listed for {money(d.price_cents, currency)} by <span className="mono">{d.by}</span></>; break;
    case 'unlisted': text = <>Listing withdrawn by <span className="mono">{d.by}</span></>; break;
    case 'sold': text = <>Sold for <b>{money(d.price_cents, currency)}</b> · <span className="mono">{d.from}</span> → <span className="mono">{d.to}</span></>; break;
    case 'tag_linked': text = <>NFC tag linked <span className="mono">{d.tag_uid}</span></>; break;
    default: text = e.type;
  }
  return <span>{text}</span>;
}
