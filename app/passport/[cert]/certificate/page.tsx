import type { Metadata } from 'next';
import QRCode from 'qrcode';
import PrintButton from '@/components/PrintButton';
import { demoPassport, getPassport, parseDemo } from '@/lib/passportPublic';
import { explorerTx, explorerXrplTx, verifyKeyring, verifyLog } from '@/lib/gcpp';
import { siteUrl } from '@/lib/server';
import { getT } from '@/lib/lang';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: { cert: string } }): Promise<Metadata> {
  return { title: `${params.cert.toUpperCase()} — Certificate of provenance — Gallery Crypto`, robots: { index: false } };
}

// 印刷用の来歴証明書。紙そのものは証明ではなく「証明の在りか」と「確かめ方」を100年残すためのもの
export default async function Certificate({ params }: { params: { cert: string } }) {
  const t = getT();
  const cert = params.cert.toUpperCase();
  const dn = parseDemo(cert);
  const b = dn ? await demoPassport(dn) : await getPassport(cert);
  if (!b) return <main className="cert"><p>{t('No sealed record for this piece yet.', 'この作品にはまだ確定した記録がありません。')}</p></main>;
  const site = siteUrl();
  const url = `${site}/passport/${b.cert}`;
  const qr = await QRCode.toString(url, { type: 'svg', margin: 0, color: { dark: '#111111', light: '#00000000' } });
  const ring = verifyKeyring(b.keyring || [], b.issuer);
  const log = verifyLog(b.entries, b.issuer, ring.keys);
  const last = b.entries[b.entries.length - 1];
  const first = b.entries[0];
  const seal = [...b.entries].reverse().find((e) => e.entry.kind === 'seal');
  const day = (s: string) => s.slice(0, 10);
  const printed = new Date().toISOString().slice(0, 10);
  return (
    <main className="cert">
      <header className="cert-head">
        <div>
          <p className="cert-brand">GALLERY CRYPTO</p>
          <h1>{t('Certificate of provenance', '来歴証明書')}</h1>
          <p className="cert-no">{b.cert}{b.demo ? ` · ${t('DEMO', 'デモ')}` : ''}</p>
        </div>
        <div className="cert-qr" dangerouslySetInnerHTML={{ __html: qr }} />
      </header>

      <section className="cert-item">
        <p className="cert-title">{b.item ? `${b.item.band}${b.item.title ? ` — ${b.item.title}` : ''}${b.item.year ? ` · ${b.item.year}` : ''}` : b.cert}</p>
        <p>{t(`${b.entries.length} signed records, ${day(first.entry.at)} to ${day(last.entry.at)}`, `署名つきの記録 ${b.entries.length} 件（${day(first.entry.at)} 〜 ${day(last.entry.at)}）`)}{seal ? t(` · product passport v${(seal.entry.data as { version?: number }).version ?? 1}`, ` · 製品パスポート 第${(seal.entry.data as { version?: number }).version ?? 1}版`) : ''}</p>
        <p>{t('Verified when printed', '印刷時の検証')}: {log.ok && ring.ok ? t('all signatures and the chain hold', 'すべての署名とつながりが有効') : t('PROBLEM — do not rely on this copy', '問題あり — この紙は信用しないでください')}</p>
      </section>

      <section className="cert-grid">
        <div><h2>{t('Latest record', '最新の記録')}</h2><p className="cert-mono">#{last.entry.seq} · {last.hash}</p></div>
        <div><h2>{t('Issuer (Ed25519 / Solana address)', '発行者（Ed25519・Solana のアドレス）')}</h2><p className="cert-mono">{b.issuer}</p></div>
        <div><h2>{t('Founder keyring root', '創業者の鍵の台帳の起点')}</h2><p className="cert-mono">{ring.genesis || '—'}</p></div>
      </section>

      <section>
        <h2>{t('Public timestamps', '公開の時刻の証明')}</h2>
        {b.anchors.length ? (
          <table className="cert-table">
            <thead><tr><th>{t('Anchor', '刻印')}</th><th>Solana</th><th>XRP Ledger</th><th>Bitcoin</th></tr></thead>
            <tbody>
              {b.anchors.map((a) => (
                <tr key={a.id}>
                  <td>#{a.id} · {day(a.created_at)}<br /><span className="cert-mono">{a.root}</span></td>
                  <td><a href={explorerTx(a.tx, a.chain)} className="cert-mono">{a.tx.slice(0, 16)}…</a>{a.chain === 'solana-devnet' ? <><br />{t('test network', 'テスト網')}</> : null}</td>
                  <td>{a.xrpl_tx ? <a href={explorerXrplTx(a.xrpl_tx, a.xrpl_chain || '')} className="cert-mono">{a.xrpl_tx.slice(0, 16)}…</a> : '—'}</td>
                  <td>{a.btc_height ? t(`block ${a.btc_height}`, `ブロック ${a.btc_height}`) : a.ots ? t('waiting', '確定待ち') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p>{b.demo ? t('Demo records are signed but not anchored.', 'デモの記録は署名済みですが、刻印はしていません。') : t('Waiting for the next daily anchor.', '次の毎日の刻印を待っています。')}</p>}
      </section>

      <section className="cert-how">
        <h2>{t('How to check this without Gallery Crypto', 'Gallery Crypto がなくても確かめる方法')}</h2>
        <ol>
          <li>{t('Keep the proof file:', '証明ファイルを保存する：')} <span className="cert-mono">{site.replace(/^https?:\/\//, '')}/api/passport/{b.cert}</span></li>
          <li>{t('Check it with the open-source verifier (Apache-2.0):', 'オープンソースの検証ツール（Apache-2.0）で確かめる：')} <span className="cert-mono">github.com/CryptoAgeDAO/gallery-crypto-site/tree/main/packages/gcpp-verify</span></li>
          <li>{t('Every hash is public on Solana, the XRP Ledger and Bitcoin. Any one of them is enough to show the record existed on that day.', 'すべてのハッシュは Solana・XRP Ledger・Bitcoin に公開されています。どれか1つが残っていれば、記録がその日に存在したことを示せます。')}</li>
          <li>{t('The piece itself is the last key: compare its macro fingerprint photos with the hashes in the record.', '最後の鍵は作品そのものです。記録にある接写の指紋のハッシュと照らし合わせてください。')}</li>
        </ol>
        <p className="cert-fine">{t(`Printed ${printed}. This paper is a pointer, not the proof: the proof is the signatures. Specification: ${site.replace(/^https?:\/\//, '')}/spec`, `${printed} 印刷。この紙は証明そのものではなく、証明の在りかと確かめ方を示すものです。証明は署名です。仕様書：${site.replace(/^https?:\/\//, '')}/spec`)}</p>
      </section>
      <PrintButton label={t('Print', '印刷する')} />
    </main>
  );
}
