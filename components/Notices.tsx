import { t } from '@/lib/i18n';

export default function Notices({ ok, err }: { ok?: string; err?: string }) {
  return (
    <>
      {ok && <div className="notice ok" role="status">{t(ok)}</div>}
      {err && <div className="notice err" role="alert">{t(err)}</div>}
    </>
  );
}
