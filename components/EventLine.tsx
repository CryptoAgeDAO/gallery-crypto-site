import { lang } from '@/lib/i18n';
import type { LedgerEvent } from '@/lib/ledger';
import { money } from '@/lib/format';

// Plain-language line for one ledger event, in the visitor's language.
export default function EventLine({ e, currency }: { e: LedgerEvent; currency: string }) {
  const d = e.data as Record<string, any>;
  const ja = lang() === 'ja';
  const who = (h: string) => <span className="mono">{h}</span>;
  let text: React.ReactNode;
  switch (e.type) {
    case 'submitted':
      text = ja
        ? <><b>{d.shop || d.dealer}</b> が{d.resubmitted ? '再送' : '登録'}{d.photos ? `（写真${d.photos}枚）` : ''}</>
        : <>{d.resubmitted ? 'Sent again' : 'Registered'} by <b>{d.shop || d.dealer}</b>{d.photos ? ` with ${d.photos} photo${d.photos > 1 ? 's' : ''}` : ''}</>;
      break;
    case 'approved': text = <>{ja ? 'GALLERY CRYPTO が審査し、承認' : 'Reviewed and accepted by GALLERY CRYPTO'}{d.note ? ` — ${d.note}` : ''}</>; break;
    case 'rejected': text = <>{ja ? '受け入れられませんでした' : 'Not accepted'}{d.note ? ` — ${d.note}` : ''}</>; break;
    case 'listed': text = ja ? <>{who(d.by)} が {money(d.price_cents, currency)} で出品</> : <>Listed for {money(d.price_cents, currency)} by {who(d.by)}</>; break;
    case 'unlisted': text = ja ? <>{who(d.by)} が出品を取り下げ</> : <>Listing withdrawn by {who(d.by)}</>; break;
    case 'sold': text = <>{ja ? '売却 ' : 'Sold for '}<b>{money(d.price_cents, currency)}</b> · {who(d.from)} → {who(d.to)}</>; break;
    case 'model_added': {
      const m = d.method === 'object-capture' ? (ja ? '写真測量' : 'photogrammetry') : d.method === 'ai' ? (ja ? '写真からAI' : 'AI from photos') : d.method;
      text = <>{ja ? <>{who(d.by)} が3Dモデルを追加</> : <>3D model added by {who(d.by)}</>}{m ? ` (${m})` : ''} · <span className="mono faint">{String(d.glb_sha256).slice(0, 12)}</span></>;
      break;
    }
    case 'edited': {
      const en: Record<string, string> = { title: 'title', maker: 'maker', era: 'era', year_from: 'year', year_to: 'year', description: 'description', condition: 'condition', measurements: 'measurements', provenance: 'provenance', category: 'category' };
      const jp: Record<string, string> = { title: '作品名', maker: '作り手', era: '年代', year_from: '年', year_to: '年', description: '希少な理由', condition: '状態', measurements: '寸法', provenance: '来歴', category: 'カテゴリー' };
      const labels = ja ? jp : en;
      const parts = [...new Set(Object.keys(d.changes ?? {}).map((k) => labels[k] ?? k))];
      if (d.photos_added) parts.push(ja ? `写真${d.photos_added}枚を追加` : `${d.photos_added} photo${d.photos_added > 1 ? 's' : ''} added`);
      if (d.photos_removed) parts.push(ja ? `写真${d.photos_removed}枚を削除` : `${d.photos_removed} photo${d.photos_removed > 1 ? 's' : ''} removed`);
      if (d.cover_changed) parts.push(ja ? '表紙の写真を変更' : 'new cover photo');
      text = ja ? <>{d.by} が修正：{parts.join('、')}</> : <>Corrected by {d.by}: {parts.join(', ')}</>;
      break;
    }
    case 'tag_linked':
      text = ja ? <>NFCタグを{d.replaced ? '交換' : '登録'} <span className="mono">{d.tag_uid}</span></> : <>NFC tag {d.replaced ? 'replaced' : 'linked'} <span className="mono">{d.tag_uid}</span></>;
      break;
    default: text = e.type;
  }
  return <span>{text}</span>;
}
