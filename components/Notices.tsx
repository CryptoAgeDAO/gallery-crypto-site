export default function Notices({ ok, err }: { ok?: string; err?: string }) {
  return (
    <>
      {ok && <div className="notice ok" role="status">{ok}</div>}
      {err && <div className="notice err" role="alert">{err}</div>}
    </>
  );
}
