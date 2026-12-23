export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
export const denied = () => json({ error: 'Kit key missing, wrong or revoked. Make a new one on your dealer page.' }, 401);
