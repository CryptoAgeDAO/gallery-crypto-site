import { NextResponse } from 'next/server';
import { demoPassport, getPassport, parseDemo } from '@/lib/passportPublic';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 機械で読める証明一式（これだけ保存しておけば、サイトがなくなっても検証できる）
export async function GET(req: Request, { params }: { params: { cert: string } }) {
  const dn = parseDemo(params.cert);
  const b = dn ? await demoPassport(dn) : await getPassport(params.cert);
  if (!b) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json(
    {
      ...b,
      verify: 'GCPP/2 — see /spec. For each entry: hash = sha256(canonical JSON); sig = Ed25519 by issuer over "GCPP/2:<hash>"; cosig = ECDSA P-256 by entry.signer over the same; signer active in keyring at entry.at; entry.prev = previous hash.',
      timestamps: 'Each anchor root is written as the memo "GCPP/2 root:<root> n:<leaves>" to Solana (tx) and the XRP Ledger (xrpl_tx), and the same memo text is stamped into Bitcoin with OpenTimestamps (ots = base64 .ots proof of sha256(memo)). Any one is enough to show the records existed by then.',
      verifier: 'https://github.com/CryptoAgeDAO/gallery-crypto-site/tree/main/packages/gcpp-verify (Apache-2.0)',
    },
    { headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store', ...(new URL(req.url).searchParams.get('download') ? { 'content-disposition': `attachment; filename="${b.cert}-proof.json"` } : {}) } },
  );
}
