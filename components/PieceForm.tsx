'use client';
import { useT } from '@/components/LangContext';
import { imgUrl } from '@/lib/format';
import { useRef, useState } from 'react';

// Shrink photos in the browser (longest side 2000 px, JPEG ~0.88) so uploads stay fast on a phone.
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.88));
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export interface PieceValues {
  id?: string; category?: string; title?: string; maker?: string; era?: string; year_from?: number | null; year_to?: number | null;
  description?: string; condition?: string; measurements?: string; provenance?: string; asking?: string; status?: string;
}

export default function PieceForm({
  action, values = {}, images = [], currency, canSubmit, priceLocked = false,
}: {
  action: (fd: FormData) => Promise<void>;
  values?: PieceValues;
  images?: { id: string }[];
  currency: string;
  canSubmit: boolean; // draft/rejected/new: show "Send for review"
  priceLocked?: boolean;
}) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [added, setAdded] = useState<{ file: File; url: string }[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [cover, setCover] = useState<string | undefined>(images[0]?.id);
  const pick = useRef<HTMLInputElement>(null);
  const kept = images.filter((i) => !removed.includes(i.id));
  const total = kept.length + added.length;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const intent = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value || 'save';
    setBusy(intent);
    const fd = new FormData(e.currentTarget);
    fd.delete('pick');
    fd.set('intent', intent);
    for (const r of removed) fd.append('remove', r);
    if (cover) fd.set('cover', cover);
    for (const a of added) fd.append('photos', await shrink(a.file));
    try {
      await action(fd);
    } finally {
      setBusy(null);
    }
  }

  return (
    <form className="f piece-form" onSubmit={onSubmit}>
      {values.id && <input type="hidden" name="id" value={values.id} />}
      <div className="field">
        <span>{t("Photos · ")}{total}/12</span>
        <div className="photo-grid">
          {kept.map((i) => (
            <div key={i.id} className={`ph ${cover === i.id ? 'cover' : ''}`}>
              <img src={imgUrl(i.id)} alt="" />
              <div className="ph-actions">
                {cover !== i.id && <button type="button" onClick={() => setCover(i.id)}>{t("Cover")}</button>}
                <button type="button" onClick={() => setRemoved((r) => [...r, i.id])}>{t("Remove")}</button>
              </div>
            </div>
          ))}
          {added.map((a, k) => (
            <div key={a.url} className={`ph ${!kept.length && k === 0 ? 'cover' : ''}`}>
              <img src={a.url} alt="" />
              <div className="ph-actions"><button type="button" onClick={() => setAdded((x) => x.filter((y) => y !== a))}>{t("Remove")}</button></div>
            </div>
          ))}
          {total < 12 && (
            <button type="button" className="ph add" onClick={() => pick.current?.click()}>
              <span>+</span><small>{t("Take or add photos")}</small>
            </button>
          )}
        </div>
        <input ref={pick} name="pick" type="file" accept="image/*" multiple hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []).slice(0, 12 - total);
            setAdded((x) => [...x, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
            e.target.value = '';
          }} />
        <small>{t("Front, back, tags, details and any flaws. The cover is shown first.")}</small>
      </div>
      <div className="cols">
        <label className="field"><span>{t("Category")}</span>
          <select id="category" name="category" defaultValue={values.category ?? 'vintage'}>
            <option value="vintage">{t("Vintage")}</option>
            <option value="art">{t("Art")}</option>
            <option value="collab">{t("Collaboration")}</option>
          </select>
        </label>
        <label className="field"><span>{t("Asking price (")}{currency.toUpperCase()})</span>
          <input id="asking" name="asking" inputMode="decimal" placeholder="2400" defaultValue={values.asking} disabled={priceLocked} />
          {priceLocked && <small>{t("On sale: the owner sets the price on the piece page.")}</small>}
        </label>
      </div>
      <label className="field"><span>{t("Title")}</span><input id="title" name="title" required defaultValue={values.title} placeholder={t("e.g. 1972 hand-painted chore jacket")} /></label>
      <div className="cols">
        <label className="field"><span>{t("Maker, brand or artist")}</span><input id="maker" name="maker" defaultValue={values.maker} /></label>
        <label className="field"><span>{t("Era")}</span><input id="era" name="era" defaultValue={values.era} placeholder={t("Early 1970s")} /></label>
      </div>
      <div className="cols">
        <label className="field"><span>{t("Year from")}</span><input id="year_from" name="year_from" inputMode="numeric" defaultValue={values.year_from ?? ''} /></label>
        <label className="field"><span>{t("Year to")}</span><input id="year_to" name="year_to" inputMode="numeric" defaultValue={values.year_to ?? ''} /></label>
      </div>
      <label className="field"><span>{t("Why it is rare")}</span><textarea id="description" name="description" defaultValue={values.description} placeholder={t("What makes this piece exceptional, how many are known, what to look for.")} /></label>
      <div className="cols">
        <label className="field"><span>{t("Condition")}</span><input id="condition" name="condition" defaultValue={values.condition} /></label>
        <label className="field"><span>{t("Measurements")}</span><input id="measurements" name="measurements" defaultValue={values.measurements} /></label>
      </div>
      <label className="field"><span>{t("Provenance")}</span><textarea id="provenance" name="provenance" defaultValue={values.provenance} placeholder="Where and how you found it, previous owners, documents." /><small>{t("Shown publicly and written into the permanent record.")}</small></label>
      <div className="form-bar">
        {canSubmit ? (
          <>
            <button className="btn ghost" value="draft" disabled={!!busy}>{busy === 'draft' ? t("Saving…") : t("Save draft")}</button>
            <button className="btn" value="submit" disabled={!!busy || total === 0}>{busy === 'submit' ? t("Sending…") : t("Send for review")}</button>
          </>
        ) : (
          <button className="btn" value="save" disabled={!!busy || total === 0}>{busy ? t("Saving…") : t("Save changes")}</button>
        )}
      </div>
    </form>
  );
}
