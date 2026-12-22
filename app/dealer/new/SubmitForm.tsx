'use client';
import { useState } from 'react';
import { submitPieceAction } from '@/app/actions';

// Photos are shrunk in the browser (longest side 2000 px, JPEG) before upload.
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.88));
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}

export default function SubmitForm({ currency }: { currency: string }) {
  const [busy, setBusy] = useState(false);
  const [previews, setPreviews] = useState<string[]>([]);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const files = fd.getAll('photos').filter((x): x is File => x instanceof File && x.size > 0);
    fd.delete('photos');
    for (const f of files) fd.append('photos', await shrink(f));
    try {
      await submitPieceAction(fd);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="f" onSubmit={onSubmit}>
      <label className="field">
        <span>Photos</span>
        <input id="photos" name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple required
          onChange={(e) => setPreviews(Array.from(e.target.files ?? []).slice(0, 12).map((f) => URL.createObjectURL(f)))} />
        <small>Front, back, tags, details and any flaws. Up to 12. The first photo is the cover.</small>
      </label>
      {previews.length > 0 && <div className="thumbs">{previews.map((p) => <img key={p} src={p} alt="" />)}</div>}
      <div className="cols">
        <label className="field"><span>Category</span>
          <select id="category" name="category" defaultValue="vintage">
            <option value="vintage">Vintage</option>
            <option value="art">Art</option>
            <option value="collab">Collaboration</option>
          </select>
        </label>
        <label className="field"><span>Asking price ({currency.toUpperCase()})</span><input id="asking" name="asking" inputMode="decimal" required placeholder="2400" /></label>
      </div>
      <label className="field"><span>Title</span><input id="title" name="title" required placeholder="e.g. 1972 hand-painted chore jacket" /></label>
      <div className="cols">
        <label className="field"><span>Maker, brand or artist</span><input id="maker" name="maker" /></label>
        <label className="field"><span>Era</span><input id="era" name="era" placeholder="Early 1970s" /></label>
      </div>
      <div className="cols">
        <label className="field"><span>Year from</span><input id="year_from" name="year_from" inputMode="numeric" /></label>
        <label className="field"><span>Year to</span><input id="year_to" name="year_to" inputMode="numeric" /></label>
      </div>
      <label className="field"><span>Why it is rare</span><textarea id="description" name="description" placeholder="What makes this piece exceptional, how many are known, what to look for." /></label>
      <div className="cols">
        <label className="field"><span>Condition</span><input id="condition" name="condition" /></label>
        <label className="field"><span>Measurements</span><input id="measurements" name="measurements" /></label>
      </div>
      <label className="field"><span>Provenance</span><textarea id="provenance" name="provenance" placeholder="Where and how you found it, previous owners, documents." /><small>This is shown publicly and written into the permanent record.</small></label>
      <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send for review'}</button>
    </form>
  );
}
