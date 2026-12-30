'use client';
import { useT } from '@/components/LangContext';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

// iPhone capture: walk around the piece and the page keeps a sharp picture every few steps,
// uploading as it goes. A Mac running the kit turns the pictures into the 3D model.

const PER_LAP = 36;
const TARGET = PER_LAP * 2;
const MIN = 20;
const TICK_MS = 380;

type Phase = 'intro' | 'camera' | 'reading' | 'sending' | 'sent' | 'error';
type Status = { status: string; frames: number; message: string; url: string | null };

function sharpAndThumb(c: HTMLCanvasElement, v: CanvasImageSource, w: number, h: number) {
  // 96 px grey thumbnail: Laplacian variance for sharpness, raw pixels for "did we move?"
  const tw = 96, th = Math.max(1, Math.round((96 * h) / w));
  c.width = tw; c.height = th;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(v, 0, 0, tw, th);
  const d = x.getImageData(0, 0, tw, th).data;
  const g = new Float32Array(tw * th);
  for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
  let sum = 0, sum2 = 0, n = 0;
  for (let y = 1; y < th - 1; y++) for (let xx = 1; xx < tw - 1; xx++) {
    const i = y * tw + xx;
    const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - tw] - g[i + tw];
    sum += l; sum2 += l * l; n++;
  }
  const mean = sum / n;
  return { sharp: sum2 / n - mean * mean, thumb: g };
}

function diff(a: Float32Array, b: Float32Array) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

function toJpeg(src: CanvasImageSource, w: number, h: number, canvas: HTMLCanvasElement, maxSide = 1920): Promise<Blob> {
  const k = Math.min(1, maxSide / Math.max(w, h));
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  canvas.getContext('2d')!.drawImage(src, 0, 0, canvas.width, canvas.height);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not save the picture.'))), 'image/jpeg', 0.88));
}

export default function CaptureClient({ piece, title, has3d }: { piece: string; title: string; has3d: boolean }) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>('intro');
  const [height, setHeight] = useState('');
  const [count, setCount] = useState(0);
  const [sent, setSent] = useState(0);
  const [paused, setPaused] = useState(false);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState<Status | null>(null);
  const [readN, setReadN] = useState({ done: 0, of: 0 });

  const video = useRef<HTMLVideoElement>(null);
  const big = useRef<HTMLCanvasElement | null>(null);
  const small = useRef<HTMLCanvasElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const job = useRef<string | null>(null);
  const queue = useRef<{ n: number; blob: Blob }[]>([]);
  const inflight = useRef(0);
  const total = useRef(0);
  const last = useRef<Float32Array | null>(null);
  const sharps = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const wake = useRef<{ release: () => Promise<void> } | null>(null);
  const pausedRef = useRef(false);

  useEffect(() => { big.current = document.createElement('canvas'); small.current = document.createElement('canvas'); }, []);

  const pump = useCallback(() => {
    while (inflight.current < 3 && queue.current.length) {
      const item = queue.current.shift()!;
      inflight.current++;
      const send = async (tries: number): Promise<void> => {
        const r = await fetch(`/api/capture/${job.current}/frames/${item.n}`, { method: 'PUT', body: item.blob, headers: { 'Content-Type': 'image/jpeg' } });
        if (!r.ok) {
          if (tries > 0 && r.status >= 500) { await new Promise((z) => setTimeout(z, 1200)); return send(tries - 1); }
          throw new Error((await r.json().catch(() => ({}))).error || `Upload failed (${r.status}).`);
        }
      };
      send(3)
        .then(() => setSent((s) => s + 1))
        .catch((e) => { setErr(e.message); setPhase('error'); })
        .finally(() => { inflight.current--; pump(); });
    }
  }, []);

  const enqueue = useCallback((blob: Blob) => {
    const n = total.current++;
    setCount(total.current);
    queue.current.push({ n, blob });
    pump();
  }, [pump]);

  async function start(source: 'camera' | 'video' | 'photos') {
    setErr('');
    const r = await fetch('/api/capture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ piece, height_cm: Number(height) || null, source }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || t("Could not start."));
    job.current = j.id;
    total.current = 0; setCount(0); setSent(0); last.current = null; sharps.current = [];
  }

  async function openCamera() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      });
      await start('camera');
      stream.current = s;
      setPhase('camera');
      try { wake.current = await (navigator as any).wakeLock?.request('screen'); } catch { /* screen may dim */ }
    } catch (e) {
      setErr((e as Error).name === 'NotAllowedError'
        ? t(
        "The camera is blocked. In Settings › Safari › Camera, choose Allow, then try again."
      )
        : (e as Error).message);
    }
  }

  // Attach the stream once the camera view is on screen, then start the shutter.
  useEffect(() => {
    if (phase !== 'camera' || !video.current || !stream.current) return;
    const v = video.current;
    v.srcObject = stream.current;
    v.play().catch(() => {});
    timer.current = setInterval(async () => {
      if (pausedRef.current || !v.videoWidth || total.current >= TARGET) return;
      const { sharp, thumb } = sharpAndThumb(small.current!, v, v.videoWidth, v.videoHeight);
      const moved = last.current ? diff(thumb, last.current) : 99;
      sharps.current.push(sharp);
      const sorted = [...sharps.current].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      if (moved < 5 || (sharps.current.length > 6 && sharp < median * 0.5)) return; // standing still, or blurred
      last.current = thumb;
      enqueue(await toJpeg(v, v.videoWidth, v.videoHeight, big.current!));
    }, TICK_MS);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [phase, enqueue]);

  function stopCamera() {
    if (timer.current) clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    wake.current?.release().catch(() => {});
  }

  async function finish() {
    stopCamera();
    setPhase('sending');
    while (queue.current.length || inflight.current) await new Promise((z) => setTimeout(z, 300));
    const r = await fetch(`/api/capture/${job.current}/submit`, { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.error || t("Could not send.")); setPhase('error'); return; }
    setPhase('sent');
  }

  async function fromVideo(file: File) {
    try {
      await start('video');
      setPhase('reading');
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.src = URL.createObjectURL(file);
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('This video cannot be read here.')); });
      const n = Math.max(MIN + 4, Math.min(TARGET, Math.round(v.duration * 2.4)));
      setReadN({ done: 0, of: n });
      for (let i = 0; i < n; i++) {
        v.currentTime = ((i + 0.5) * v.duration) / n;
        await new Promise((res) => { v.onseeked = res; });
        enqueue(await toJpeg(v, v.videoWidth, v.videoHeight, big.current!));
        setReadN({ done: i + 1, of: n });
      }
      URL.revokeObjectURL(v.src);
      await finish();
    } catch (e) { setErr((e as Error).message); setPhase('error'); }
  }

  async function fromPhotos(files: FileList) {
    try {
      if (files.length < MIN) throw new Error(`Choose at least ${MIN} photos taken all around the piece (you chose ${files.length}).`);
      await start('photos');
      setPhase('reading');
      const list = Array.from(files).slice(0, 160);
      setReadN({ done: 0, of: list.length });
      for (let i = 0; i < list.length; i++) {
        const bmp = await createImageBitmap(list[i]);
        enqueue(await toJpeg(bmp, bmp.width, bmp.height, big.current!, 2000));
        bmp.close();
        setReadN({ done: i + 1, of: list.length });
      }
      await finish();
    } catch (e) { setErr((e as Error).message); setPhase('error'); }
  }

  // After sending: follow the job until the Mac reports back.
  useEffect(() => {
    if (phase !== 'sent' || !job.current) return;
    let stop = false;
    const tick = async () => {
      const r = await fetch(`/api/capture/${job.current}`, { cache: 'no-store' }).catch(() => null);
      if (r?.ok) setStatus(await r.json());
      if (!stop) setTimeout(tick, 5000);
    };
    tick();
    return () => { stop = true; };
  }, [phase]);

  useEffect(() => () => stopCamera(), []);

  const lap = count < PER_LAP ? 1 : 2;
  const inLap = count < PER_LAP ? count : count - PER_LAP;

  if (phase === 'camera') {
    return (
      <div className="cam">
        <video ref={video} playsInline muted autoPlay className="cam-video" />
        <div className="cam-top">
          <span>{title}</span>
          <button className="cam-x" onClick={() => { stopCamera(); setPhase('intro'); }} aria-label={t("Stop")}>✕</button>
        </div>
        <svg className="cam-ring" viewBox="0 0 120 120" aria-hidden="true">
          {Array.from({ length: PER_LAP }).map((_, i) => {
            const a = (i / PER_LAP) * 2 * Math.PI - Math.PI / 2;
            const on = lap === 2 ? true : i < inLap;
            const on2 = lap === 2 && i < inLap;
            return <line key={i} x1={60 + 50 * Math.cos(a)} y1={60 + 50 * Math.sin(a)} x2={60 + 57 * Math.cos(a)} y2={60 + 57 * Math.sin(a)}
              stroke={on2 ? '#7fe0b0' : on ? '#ffffff' : 'rgba(255,255,255,.28)'} strokeWidth="2.4" strokeLinecap="round" />;
          })}
        </svg>
        <div className="cam-bottom">
          <p className="cam-tip">
            {count >= TARGET ? t("Done. Tap Finish.")
              : paused ? t("Paused.")
              : lap === 1 ? t("Lap 1: walk slowly around the piece, clockwise, phone at chest height.")
              : t("Lap 2: raise the phone a little and tilt it down, walk around once more.")}
          </p>
          <div className="cam-row">
            <button className="cam-btn ghost" onClick={() => { pausedRef.current = !pausedRef.current; setPaused(pausedRef.current); }}>{paused ? t("Resume") : t("Pause")}</button>
            <span className="cam-count">{count}<small> / {TARGET}</small></span>
            <button className="cam-btn" disabled={count < MIN} onClick={finish}>{t("Finish")}</button>
          </div>
          <span className="cam-sub">{sent}{t(" sent")}{count < MIN ? ` · at least ${MIN} pictures` : ''}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="capture stack">
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">{t("3D capture · ")}{piece}</span>
        <h1 className="h2">{title}</h1>
        {has3d && <span className="small muted">{t("This piece already has a 3D model. A new capture replaces it.")}</span>}
      </div>

      {phase === 'intro' && (
        <>
          <ol className="steps">
            <li><strong>{t("Set it up.")}</strong>{t(
              " The piece on a plain table or a form, good even light, nothing else near it."
            )}</li>
            <li><strong>{t("Walk around it twice.")}</strong>{t(
              " Slowly, clockwise. The page takes the pictures by itself while you move."
            )}</li>
            <li><strong>{t("Tap Finish.")}</strong>{t(
              " The pictures go to GALLERY CRYPTO and the 3D model appears on the piece, usually within the hour."
            )}</li>
          </ol>
          <label className="field">
            <span>{t("Height in cm (optional, for true size in AR)")}</span>
            <input id="cap-height" inputMode="decimal" placeholder="e.g. 72" value={height} onChange={(e) => setHeight(e.target.value.replace(/[^0-9.]/g, ''))} />
          </label>
          {err && <div className="notice err">{err}</div>}
          <button className="btn cap-main" onClick={openCamera}>{t("Start the camera")}</button>
          <div className="cap-alt">
            <label className="btn ghost">{t("Use a video from Photos")}<input type="file" accept="video/*" hidden onChange={(e) => e.target.files?.[0] && fromVideo(e.target.files[0])} />
            </label>
            <label className="btn ghost">{t("Use photos (")}{MIN}+)
              <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && fromPhotos(e.target.files)} />
            </label>
          </div>
        </>
      )}

      {phase === 'reading' && (
        <div className="cap-progress">
          <p>{t("Preparing pictures… ")}{readN.done} / {readN.of}</p>
          <progress max={readN.of || 1} value={readN.done} />
          <p className="small muted">{sent}{t(" sent")}</p>
        </div>
      )}

      {phase === 'sending' && (
        <div className="cap-progress">
          <p>{t("Sending pictures… ")}{sent} / {count}</p>
          <progress max={count || 1} value={sent} />
        </div>
      )}

      {phase === 'sent' && (
        <div className="cap-progress">
          {!status || status.status === 'queued' ? (
            <>
              <p><strong>{t("Sent: ")}{count}{t(" pictures.")}</strong></p>
              <p className="muted">{t(
                "Waiting for the Mac to start the 3D model. You can close this page; it keeps going."
              )}</p>
            </>
          ) : status.status === 'processing' ? (
            <>
              <p><strong>{t("Building the 3D model…")}</strong></p>
              <p className="muted">{status.message}{t(". This takes 10 to 40 minutes.")}</p>
            </>
          ) : status.status === 'done' ? (
            <>
              <p><strong>{t("The 3D model is on the piece.")}</strong></p>
              <Link className="btn" href={`/p/${piece}`}>{t("See it in 3D")}</Link>
            </>
          ) : (
            <>
              <p><strong>{t("The 3D model could not be built.")}</strong></p>
              <p className="muted">{status.message}</p>
              <button className="btn" onClick={() => { setStatus(null); setPhase('intro'); }}>{t("Shoot again")}</button>
            </>
          )}
        </div>
      )}

      {phase === 'error' && (
        <div className="cap-progress">
          <div className="notice err">{err}</div>
          <button className="btn" onClick={() => setPhase('intro')}>{t("Try again")}</button>
        </div>
      )}
    </div>
  );
}
