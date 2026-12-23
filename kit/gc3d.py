#!/usr/bin/env python3
"""GALLERY CRYPTO 3D upload kit.

Drop iPhone photos or a walk-around video of a piece into a folder named after the piece
(e.g. ~/GalleryCrypto3D/inbox/GC-000012/) and the kit does the rest:

  1. pulls the sharpest frames out of videos, drops blurred photos
  2. corrects colour and exposure the same way across every picture
  3. builds the 3D model: Apple Object Capture on this Mac (20+ pictures, real detail),
     (free). Tripo AI from a few photos is an opt-in paid extra, off unless you turn it on
  4. cleans the model up in Blender (stray bits removed, on the floor, web size, poster render)
  5. makes listing photos: Adobe Photoshop if installed (auto tone, remove background),
     otherwise Apple's cut-out, on the gallery's bone colour
  6. uploads the model to the piece on GALLERY CRYPTO, where it is written into the piece's record

Commands:
  gc3d setup                         connect the kit to the site (asks for the kit key)
  gc3d run <folder> [options]        process one folder now
  gc3d watch                         process finished inbox folders and iPhone captures from the site (background agent)
  gc3d jobs                          process iPhone captures waiting on the site, now
  gc3d doctor                        check that every tool is installed

Options for run:
  --piece GC-000012   which piece (default: read from the folder name)
  --mode auto|quality|quick          (default auto: the free on-Mac method; quick = Tripo AI, paid, opt-in)
  --height-cm 72      real height, for AI models that have no real scale (or put "72cm" in the folder name)
  --detail medium     Object Capture detail: reduced, medium, full
  --no-upload         build everything but don't send it
  --no-photos         skip listing photos
  --no-adobe          use Apple's cut-out even if Photoshop is installed
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

KIT = Path(__file__).resolve().parent
ICLOUD = Path.home() / 'Library/Mobile Documents/com~apple~CloudDocs'
# The inbox lives in iCloud Drive when there is one, so the iPhone's Files app can save straight into it.
HOME = Path(os.environ.get('GC3D_HOME') or (ICLOUD / 'GalleryCrypto3D' if ICLOUD.exists() else Path.home() / 'GalleryCrypto3D'))
INBOX, DONE, FAILED = HOME / 'inbox', HOME / 'done', HOME / 'failed'
CONF_DIR = Path(os.environ.get('GC3D_CONF', Path.home() / 'Library/Application Support/GalleryCrypto3D'))
CONF = CONF_DIR / 'config.json'
IS_MAC = platform.system() == 'Darwin'
PHOTO_EXT = {'.jpg', '.jpeg', '.heic', '.heif', '.png', '.dng', '.tif', '.tiff'}
VIDEO_EXT = {'.mov', '.mp4', '.m4v'}
MODEL_EXT = {'.usdz', '.glb', '.gltf', '.obj', '.ply'}  # a scan made by an iPhone app can be dropped in as is
PLINTH_BGR = (238, 243, 245)  # #f5f3ee
TRIPO_BASES = ['https://openapi.tripo3d.ai/v3', 'https://openapi.tripo3d.com/v3']
TRIPO_MODEL = 'v3.5-20261108'

LOG: list[str] = []


def say(msg: str):
    line = f'{time.strftime("%H:%M:%S")}  {msg}'
    LOG.append(line)
    print(line, flush=True)


def notify(title: str, msg: str):
    if IS_MAC:
        subprocess.run(['osascript', '-e', f'display notification {json.dumps(msg)} with title {json.dumps(title)}'], check=False)


class KitError(Exception):
    pass


# ---- settings & secrets ---------------------------------------------------------

def load_conf() -> dict:
    try:
        return json.loads(CONF.read_text())
    except Exception:
        return {}


def save_conf(c: dict):
    CONF_DIR.mkdir(parents=True, exist_ok=True)
    CONF.write_text(json.dumps(c, indent=2))
    os.chmod(CONF, 0o600)


def secret(name: str) -> str | None:
    """Keys live in the macOS Keychain; environment variables work too (GC_KIT_KEY, TRIPO_API_KEY)."""
    env = {'kit': 'GC_KIT_KEY', 'tripo': 'TRIPO_API_KEY'}[name]
    if os.environ.get(env):
        return os.environ[env]
    if IS_MAC:
        r = subprocess.run(['security', 'find-generic-password', '-s', f'gallery-crypto-{name}', '-w'], capture_output=True, text=True)
        if r.returncode == 0 and r.stdout.strip():
            return r.stdout.strip()
    return None


def store_secret(name: str, value: str):
    if not IS_MAC:
        raise KitError('Saving keys needs the macOS Keychain. Set the environment variable instead.')
    subprocess.run(['security', 'add-generic-password', '-U', '-a', os.environ.get('USER', 'kit'),
                    '-s', f'gallery-crypto-{name}', '-w', value], check=True, capture_output=True)


# ---- tools --------------------------------------------------------------------

def which_blender() -> str | None:
    for c in [os.environ.get('BLENDER'), '/Applications/Blender.app/Contents/MacOS/Blender', shutil.which('blender')]:
        if c and Path(c).exists():
            return c
    return None


def capture_bin() -> Path | None:
    p = KIT / 'bin' / 'gc-capture'
    return p if p.exists() else None


def photoshop_installed() -> bool:
    if not IS_MAC:
        return False
    r = subprocess.run(['mdfind', 'kMDItemCFBundleIdentifier == "com.adobe.Photoshop"'], capture_output=True, text=True)
    return bool(r.stdout.strip())


def doctor() -> bool:
    ok = True
    def line(good, what, fix=''):
        nonlocal ok
        ok &= bool(good)
        print(f'  {"✓" if good else "✗"} {what}' + ('' if good else f'  → {fix}'))
    print('GALLERY CRYPTO 3D kit — check')
    line(IS_MAC and platform.machine() == 'arm64', 'Mac with Apple silicon', 'Object Capture needs an M1 or later Mac')
    line(shutil.which('ffmpeg'), 'ffmpeg (video frames)', 'run install.command again')
    line(which_blender(), 'Blender (clean-up)', 'install Blender from blender.org or run install.command again')
    line(capture_bin(), 'Apple Object Capture helper', 'run install.command again (needs Xcode command line tools)')
    try:
        import cv2, numpy  # noqa: F401
        line(True, 'OpenCV (photo correction)')
    except Exception:
        line(False, 'OpenCV (photo correction)', 'run install.command again')
    c = load_conf()
    line(c.get('site') and secret('kit'), 'connected to the site', 'run: gc3d setup')
    print(f'  {"✓" if photoshop_installed() else "·"} Adobe Photoshop (optional: listing photos)')
    print(f'  {"✓" if secret("tripo") else "·"} Tripo key (optional: quick 3D from a few photos)')
    return ok


# ---- site API -------------------------------------------------------------------

def api(method: str, path: str, body=None, raw: bytes | None = None, headers: dict | None = None, url: str | None = None):
    c = load_conf()
    key = secret('kit')
    if not (c.get('site') and key):
        raise KitError('The kit is not connected yet. Run: gc3d setup')
    target = url or c['site'].rstrip('/') + path
    h = {'Authorization': f'Bearer {key}'} if not url or url.startswith(c['site']) else {}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h['Content-Type'] = 'application/json'
    if raw is not None:
        data = raw
    h.update(headers or {})
    req = urllib.request.Request(target, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            text = r.read().decode() or '{}'
            return json.loads(text) if text.strip().startswith('{') else {}
    except urllib.error.HTTPError as e:
        msg = e.read().decode()
        try:
            msg = json.loads(msg).get('error', msg)
        except Exception:
            pass
        raise KitError(f'Site said: {msg} ({e.code})')


def setup():
    c = load_conf()
    site = input(f'Site address [{c.get("site", "https://")}]: ').strip() or c.get('site', '')
    if not site.startswith('http'):
        raise KitError('Enter the full address, starting with https://')
    c['site'] = site.rstrip('/')
    save_conf(c)
    key = input('Kit key (from your dealer page, starts with gck_): ').strip()
    if not key.startswith('gck_'):
        raise KitError('That is not a kit key. Make one on your dealer page under "3D upload kit".')
    store_secret('kit', key)
    me = api('GET', '/api/kit/me')
    print(f'Connected as {me.get("shop") or me["handle"]} ({me["role"]}). {len(me["pieces"])} pieces you can add 3D to.')
    print('The kit uses only free tools: Object Capture on this Mac, Blender, ffmpeg, and Photoshop only if you already have it.')
    t = input('Optional, paid: Tripo API key for 3D from just a few photos (Enter to skip and stay free): ').strip()
    if t:
        store_secret('tripo', t)
        c['allow_paid'] = True
        save_conf(c)
        print('Tripo key saved. It is used only when a folder has fewer than 20 usable pictures.')


# ---- pictures -------------------------------------------------------------------

def run(cmd: list[str], **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        raise KitError(f'{Path(cmd[0]).name} failed: {(r.stderr or r.stdout).strip()[-600:]}')
    return r


def to_jpeg(src: Path, dst: Path) -> Path:
    if src.suffix.lower() in {'.jpg', '.jpeg'}:
        shutil.copy2(src, dst)
    elif IS_MAC:
        run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '95', str(src), '--out', str(dst)])
    else:
        import cv2
        im = cv2.imread(str(src))
        if im is None:
            raise KitError(f'Cannot read {src.name} on this computer.')
        cv2.imwrite(str(dst), im, [cv2.IMWRITE_JPEG_QUALITY, 95])
    return dst


def sharpness(path: Path) -> float:
    import cv2
    im = cv2.imread(str(path), cv2.IMREAD_REDUCED_GRAYSCALE_4)
    return float(cv2.Laplacian(im, cv2.CV_64F).var()) if im is not None else 0.0


def video_frames(video: Path, out: Path, want: int) -> list[Path]:
    """Sample the video, then keep the sharpest frame in each slice so the frames cover the whole walk-around."""
    tmp = out / f'_{video.stem}'
    tmp.mkdir(parents=True, exist_ok=True)
    run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', str(video), '-vf', "fps=4,scale='min(2400,iw)':-2",
         '-q:v', '2', str(tmp / 'f_%05d.jpg')])
    frames = sorted(tmp.glob('f_*.jpg'))
    if not frames:
        raise KitError(f'No frames in {video.name}.')
    slices = max(1, min(want, len(frames)))
    keep = []
    for i in range(slices):
        part = frames[i * len(frames) // slices:(i + 1) * len(frames) // slices] or [frames[-1]]
        best = max(part, key=sharpness)
        dst = out / f'{video.stem}_{len(keep):04d}.jpg'
        shutil.move(str(best), dst)
        keep.append(dst)
    shutil.rmtree(tmp, ignore_errors=True)
    return keep


def drop_blurred(paths: list[Path], floor: int = 20) -> tuple[list[Path], int]:
    if len(paths) <= floor:
        return paths, 0
    scores = {p: sharpness(p) for p in paths}
    med = sorted(scores.values())[len(scores) // 2]
    good = [p for p in paths if scores[p] >= med * 0.35]
    if len(good) < floor:
        good = sorted(paths, key=lambda p: -scores[p])[:floor]
        good.sort()
    return good, len(paths) - len(good)


def correct_all(paths: list[Path], out: Path) -> list[Path]:
    """One white balance and one exposure for the whole set, so the 3D texture has no patchwork."""
    import cv2
    import numpy as np
    samples = []
    for p in paths[:: max(1, len(paths) // 24)]:
        im = cv2.imread(str(p), cv2.IMREAD_REDUCED_COLOR_4)
        if im is None:
            continue
        px = im.reshape(-1, 3).astype(np.float32)
        lum = px.mean(axis=1)
        px = px[(lum > 25) & (lum < 235)]  # ignore clipped highlights and deep shadow
        if len(px):
            samples.append(px)
    if not samples:
        return paths
    px = np.concatenate(samples)
    means = px.mean(axis=0)
    gains = means.mean() / np.maximum(means, 1)
    gains = np.clip(gains, 0.8, 1.25)           # gentle: fix a colour cast, never repaint the piece
    lum = float(np.median(px.mean(axis=1)))
    expo = float(np.clip(118.0 / max(lum, 1), 0.8, 1.45))
    luts = []
    x = np.arange(256, dtype=np.float32) / 255.0
    for g in gains:
        y = np.clip(x * g * expo, 0, 1)
        y = y / (1 + 0.12 * np.maximum(y - 0.85, 0) / 0.15)  # soft shoulder so whites don't clip
        luts.append(np.clip(y * 255, 0, 255).astype(np.uint8))
    lut = np.dstack(luts).reshape(256, 1, 3)
    out.mkdir(parents=True, exist_ok=True)
    res = []
    for p in paths:
        im = cv2.imread(str(p))
        if im is None:
            continue
        dst = out / (p.stem + '.jpg')
        cv2.imwrite(str(dst), cv2.LUT(im, lut), [cv2.IMWRITE_JPEG_QUALITY, 95])
        res.append(dst)
    say(f'Colour corrected {len(res)} pictures (white balance ×{[round(float(g), 2) for g in gains]}, exposure ×{expo:.2f}).')
    return res


# ---- 3D -------------------------------------------------------------------------

def object_capture(images: Path, out: Path, detail: str, sequential: bool) -> Path:
    b = capture_bin()
    if not b:
        raise KitError('The Object Capture helper is missing. Run install.command again.')
    cmd = [str(b), 'model', str(images), str(out), '--detail', detail] + (['--sequential'] if sequential else [])
    say(f'Building the 3D model on this Mac (Object Capture, {detail} detail)…')
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    last = -1
    for line in p.stdout:  # type: ignore[union-attr]
        line = line.strip()
        if line.startswith('GC_PROGRESS'):
            pct = int(float(line.split()[1]) * 100)
            if pct >= last + 10:
                last = pct
                say(f'  3D model {pct}%')
        elif line.startswith('GC_WARN'):
            LOG.append(line)
        elif line.startswith('GC_ERROR'):
            raise KitError(line[9:])
    if p.wait() != 0 or not out.exists():
        raise KitError('Object Capture did not produce a model. Try more photos with more overlap.')
    return out


def tripo_request(method: str, path: str, body=None, files=None, base_i=0):
    key = secret('tripo')
    if not key:
        raise KitError('Quick 3D needs a Tripo API key. Add it with: gc3d setup (or use 20+ photos for the on-Mac method).')
    base = TRIPO_BASES[base_i]
    headers = {'Authorization': f'Bearer {key}'}
    data = None
    if files:
        boundary = uuid.uuid4().hex
        name, content = files
        data = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\n'
                f'Content-Type: image/jpeg\r\n\r\n').encode() + content + f'\r\n--{boundary}--\r\n'.encode()
        headers['Content-Type'] = f'multipart/form-data; boundary={boundary}'
    elif body is not None:
        data = json.dumps(body).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(base + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            j = json.loads(r.read().decode())
    except urllib.error.URLError as e:
        if isinstance(e, urllib.error.HTTPError):
            raise KitError(f'Tripo said: {e.read().decode()[:400]} ({e.code})')
        if base_i + 1 < len(TRIPO_BASES):
            return tripo_request(method, path, body, files, base_i + 1)
        raise KitError(f'Cannot reach Tripo: {e}')
    if j.get('code') not in (0, None):
        raise KitError(f'Tripo said: {j.get("message") or j}')
    return j.get('data', j)


def quick_ai(pictures: list[Path], out: Path) -> Path:
    """Tripo: 2–4 views (front, right, back, left from a clockwise walk-around) or one photo."""
    def token(p: Path):
        return tripo_request('POST', '/files', files=(p.name, p.read_bytes()))['file_token']
    say('Building the 3D model with Tripo AI…')
    if len(pictures) >= 4:
        n = len(pictures)
        views = {'front': pictures[0], 'right': pictures[n // 4], 'back': pictures[n // 2], 'left': pictures[3 * n // 4]}
        body = {'inputs': [{k: token(v)} for k, v in views.items()], 'model': TRIPO_MODEL, 'texture': True, 'pbr': True,
                'texture_quality': 'detailed'}
        task = tripo_request('POST', '/generation/multiview-to-model', body)
    else:
        best = max(pictures, key=sharpness)
        task = tripo_request('POST', '/generation/image-to-model', {'input': token(best), 'model': TRIPO_MODEL, 'texture': True,
                                                                    'pbr': True, 'texture_quality': 'detailed',
                                                                    'enable_image_autofix': True})
    tid = task['task_id']
    deadline = time.time() + 15 * 60
    last = -1
    while time.time() < deadline:
        t = tripo_request('GET', f'/tasks/{tid}')
        st = t.get('status')
        if st == 'success':
            url = (t.get('output') or {}).get('model_url')
            if not url:
                raise KitError('Tripo finished without a model.')
            with urllib.request.urlopen(url, timeout=300) as r:  # links expire in minutes: fetch at once
                out.write_bytes(r.read())
            return out
        if st in ('failed', 'cancelled', 'banned', 'expired'):
            raise KitError(f'Tripo could not build it: {t.get("error_message") or st}')
        pr = t.get('progress')
        if isinstance(pr, int) and pr >= last + 20:
            last = pr
            say(f'  3D model {pr}%')
        time.sleep(6)
    raise KitError('Tripo took more than 15 minutes. Try again later.')


def blender_cleanup(src: Path, out: Path, height_cm: float) -> dict:
    b = which_blender()
    if not b:
        raise KitError('Blender is not installed. Run install.command again.')
    say('Cleaning up in Blender (stray bits, floor, web size, poster)…')
    cmd = [b, '-b', '--factory-startup', '-P', str(KIT / 'blender' / 'cleanup.py'), '--', '--in', str(src), '--out', str(out)]
    if height_cm:
        cmd += ['--height-cm', str(height_cm)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    res = next((json.loads(l[10:]) for l in r.stdout.splitlines() if l.startswith('GC_RESULT ')), None)
    if r.returncode != 0 or not res:
        raise KitError('Blender clean-up failed: ' + (r.stderr or r.stdout)[-800:])
    say(f'  {res["faces_in"]:,} → {res["faces_out"]:,} triangles, {res["removed_fragments"]} stray bits removed, '
        f'size {" × ".join(str(x) for x in res["size_cm"])} cm')
    return res


# ---- listing photos ---------------------------------------------------------------

def listing_photos(pictures: list[Path], out: Path, use_adobe: bool) -> list[Path]:
    import cv2
    out.mkdir(parents=True, exist_ok=True)
    n = len(pictures)
    picks = sorted({pictures[min(n - 1, round(i * n / 4))] for i in range(4)}) if n >= 4 else pictures[:4]
    if use_adobe and photoshop_installed():
        say('Listing photos: Adobe Photoshop (auto tone, remove background)…')
        job = {'photos': [str(p) for p in picks], 'outDir': str(out), 'log': str(out / 'photoshop.log')}
        jsx = (KIT / 'photoshop' / 'hero.jsx').read_text()
        jsx = re.sub(r'/\*JOB\*/.*?/\*END\*/', '/*JOB*/' + json.dumps(job) + '/*END*/', jsx, flags=re.S)
        f = out / '_job.jsx'
        f.write_text(jsx)
        r = subprocess.run(['osascript', '-e', f'tell application id "com.adobe.Photoshop" to do javascript file (POSIX file "{f}")'],
                           capture_output=True, text=True, timeout=900)
        f.unlink(missing_ok=True)
        made = sorted(out.glob('*.jpg'))
        if made:
            return made
        say(f'  Photoshop did not finish ({(r.stderr or "").strip()[:200]}); using Apple cut-out instead.')
    say('Listing photos: Apple cut-out on the gallery background…')
    res = []
    b = capture_bin()
    for p in picks:
        dst = out / (p.stem + '.jpg')
        cut = out / (p.stem + '_cut.png')
        if b and subprocess.run([str(b), 'cutout', str(p), str(cut)], capture_output=True).returncode == 0:
            rgba = cv2.imread(str(cut), cv2.IMREAD_UNCHANGED)
            cut.unlink(missing_ok=True)
            ys, xs = (rgba[:, :, 3] > 8).nonzero()
            if len(xs):
                rgba = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
            h, w = rgba.shape[:2]
            pad = int(max(h, w) * 0.12)
            canvas = __import__('numpy').full((h + 2 * pad, w + 2 * pad, 3), PLINTH_BGR, dtype='uint8')
            a = rgba[:, :, 3:4].astype('float32') / 255
            roi = canvas[pad:pad + h, pad:pad + w]
            canvas[pad:pad + h, pad:pad + w] = (rgba[:, :, :3] * a + roi * (1 - a)).astype('uint8')
            im = canvas
        else:
            im = cv2.imread(str(p))
        s = 2400 / max(im.shape[:2])
        if s < 1:
            im = cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(dst), im, [cv2.IMWRITE_JPEG_QUALITY, 90])
        res.append(dst)
    return res


# ---- upload ---------------------------------------------------------------------

def sha(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def upload(piece: str, files: dict, method: str, photos: list[Path]) -> str:
    say('Uploading to GALLERY CRYPTO…')
    me = api('GET', '/api/kit/me')
    mine = {p['id']: p for p in me['pieces']}
    if piece not in mine:
        raise KitError(f'{piece} is not one of your pieces (or the id is wrong).')
    specs = [{'kind': k, 'bytes': Path(v).stat().st_size, 'sha256': sha(Path(v))} for k, v in files.items()]
    start = api('POST', '/api/kit/uploads', {'piece': piece, 'method': method, 'files': specs})
    for f in start['files']:
        path = Path(files[f['kind']])
        say(f'  sending {f["kind"]} ({path.stat().st_size / 2**20:.1f} MB)')
        api('PUT', '', raw=path.read_bytes(), headers=f['headers'], url=f['url'])
    done = api('POST', '/api/kit/finish', {'ids': [f['id'] for f in start['files']]})
    if photos:
        if mine[piece]['status'] in ('draft', 'review') or me['role'] == 'admin':
            for p in photos:
                api('POST', f'/api/kit/photos?piece={piece}', raw=p.read_bytes(), headers={'Content-Type': 'image/jpeg'})
            say(f'  added {len(photos)} listing photos to {piece}')
        else:
            say('  listing photos kept on this Mac (a piece already on the market keeps its reviewed photos)')
    return done['url']


# ---- one folder -------------------------------------------------------------------

def process(folder: Path, a) -> str | None:
    LOG.clear()
    folder = folder.resolve()
    piece = a.piece or (re.search(r'GC-\d{6}', folder.name, re.I) or [None])[0]
    if not piece and not a.no_upload:
        raise KitError('Name the folder after the piece, e.g. "GC-000012", or pass --piece.')
    piece = piece.upper() if piece else None
    height = a.height_cm or float((re.search(r'(\d+(?:\.\d+)?)\s*cm', folder.name, re.I) or [0, 0])[1])
    work = folder / '_work'
    shutil.rmtree(work, ignore_errors=True)
    raw_dir, cap_dir, out = work / 'pictures', work / 'capture', work / 'out'
    raw_dir.mkdir(parents=True)
    files = sorted(p for p in folder.iterdir() if p.is_file() and not p.name.startswith('.'))
    photos = [p for p in files if p.suffix.lower() in PHOTO_EXT]
    videos = [p for p in files if p.suffix.lower() in VIDEO_EXT]
    given = a.model and Path(a.model).expanduser() or next((p for p in files if p.suffix.lower() in MODEL_EXT), None)
    if not photos and not videos and not given:
        raise KitError('No photos, videos or 3D file in the folder.')
    say(f'{folder.name}: {len(photos)} photos, {len(videos)} videos' + (f', height {height:g} cm' if height else ''))

    pictures = [to_jpeg(p, raw_dir / f'{p.stem}.jpg') for p in photos]
    for v in videos:
        got = video_frames(v, raw_dir, want=max(30, 110 // len(videos)))
        say(f'  {len(got)} sharp frames from {v.name}')
        pictures += got
    corrected = []
    if pictures:
        pictures, dropped = drop_blurred(sorted(pictures))
        if dropped:
            say(f'  dropped {dropped} blurred pictures')
        corrected = correct_all(pictures, cap_dir)

    mode = 'given' if given else a.mode
    if mode == 'auto':
        paid_ok = load_conf().get('allow_paid') and secret('tripo')
        if len(corrected) >= 20 or not paid_ok:
            if len(corrected) < 20:
                raise KitError(f'Only {len(corrected)} sharp pictures; the free on-Mac method needs at least 20. '
                               'Shoot another slow lap around the piece (or a 30-second video) and add it to the folder.')
            mode = 'quality'
        else:
            mode = 'quick'
            say('  Fewer than 20 pictures: using Tripo AI (paid, turned on in setup).')
    out.mkdir(parents=True, exist_ok=True)
    if mode == 'given':
        say(f'Using the 3D file {given.name}')
        model, method = given, 'scan'
    elif mode == 'quality':
        # iPhone HEIC photos carry depth and gravity: give Object Capture the originals for true scale.
        heic_only = photos and not videos and all(p.suffix.lower() in {'.heic', '.heif'} for p in photos)
        src_dir = cap_dir
        if heic_only:
            src_dir = work / 'originals'
            src_dir.mkdir()
            for p in photos:
                os.link(p, src_dir / p.name) if hasattr(os, 'link') else shutil.copy2(p, src_dir / p.name)
        model = object_capture(src_dir, work / 'raw.usdz', a.detail, sequential=bool(videos) or (folder / '.sequential').exists())
        method = 'object-capture'
        if heic_only and not height:
            height = 0  # Object Capture already gives real size from the iPhone's depth data
    else:
        model = quick_ai(corrected, work / 'raw.glb')
        method = 'ai'
        if not height:
            say('  Note: AI models have no real size. Put the height in the folder name (e.g. "GC-000012 72cm") for AR at true size.')
    res = blender_cleanup(model, out, height)
    shots = [] if a.no_photos or not corrected else listing_photos(corrected, out / 'photos', not a.no_adobe)
    url = None
    if not a.no_upload:
        url = upload(piece, res['files'], method, shots)
        say(f'Done: {url}')
    else:
        say(f'Done (not uploaded): {out}')
    (work / 'log.txt').write_text('\n'.join(LOG))
    return url


def settled(folder: Path, quiet_s: int = 45) -> bool:
    """Copies from the iPhone take a while: wait until every file is here and nothing has changed for a bit."""
    placeholders = list(folder.rglob('.*.icloud'))
    if placeholders:  # iCloud has not downloaded these yet: ask for them and look again next round
        if IS_MAC:
            subprocess.run(['brctl', 'download', str(folder)], capture_output=True)
        return False
    newest = max((p.stat().st_mtime for p in folder.rglob('*') if p.is_file()), default=0)
    return newest and time.time() - newest > quiet_s


def site_jobs(a):
    """Captures shot on the iPhone page wait on the site; take them one by one, build, and report back."""
    if not (load_conf().get('site') and secret('kit')):
        return
    try:
        jobs = api('GET', '/api/kit/jobs')['jobs']
    except Exception as e:
        say(f'Could not check the site for iPhone captures: {e}')
        return
    for j in jobs:
        try:
            got = api('POST', f'/api/kit/jobs/{j["id"]}/claim')
        except KitError:
            continue  # another Mac took it
        name = f'{got["piece"]}' + (f' {got["height_cm"]:g}cm' if got.get('height_cm') else '') + f' iphone-{j["id"][:8]}'
        folder = INBOX / '_site' / name
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True)
        if got.get('source') in ('camera', 'video'):
            (folder / '.sequential').write_text('frames in walk-around order')
        say(f'iPhone capture from {j["by"]}: {j["title"]} ({len(got["frames"])} pictures)')
        c = load_conf()
        for n in got['frames']:
            req = urllib.request.Request(f'{c["site"]}/api/kit/jobs/{j["id"]}/frames/{n}', headers={'Authorization': f'Bearer {secret("kit")}'})
            with urllib.request.urlopen(req, timeout=120) as r:
                (folder / f'frame_{n:04d}.jpg').write_bytes(r.read())
        stamp = time.strftime('%Y%m%d-%H%M')
        a2 = argparse.Namespace(**{**vars(a), 'piece': got['piece'], 'height_cm': got.get('height_cm') or 0})
        try:
            url = process(folder, a2)
            api('POST', f'/api/kit/jobs/{j["id"]}/report', {'ok': True, 'message': '3D model added', 'url': url})
            notify('GALLERY CRYPTO 3D', f'{j["title"]} is live in 3D')
            shutil.move(str(folder), DONE / f'{name} {stamp}')
        except Exception as e:
            say(f'Stopped: {e}')
            (folder / 'ERROR.txt').write_text(f'{e}\n\n' + '\n'.join(LOG))
            try:
                api('POST', f'/api/kit/jobs/{j["id"]}/report', {'ok': False, 'message': str(e)[:400]})
            except Exception:
                pass
            notify('GALLERY CRYPTO 3D', f'{j["title"]}: {e}'[:200])
            shutil.move(str(folder), FAILED / f'{name} {stamp}')


def watch(a):
    lock = HOME / '.running'
    if lock.exists() and time.time() - lock.stat().st_mtime < 3 * 3600:
        return
    lock.write_text(str(os.getpid()))
    try:
        for d in sorted(p for p in INBOX.iterdir() if p.is_dir() and not p.name.startswith(('.', '_'))):
            if not settled(d):
                continue
            stamp = time.strftime('%Y%m%d-%H%M')
            try:
                url = process(d, a)
                notify('GALLERY CRYPTO 3D', f'{d.name} is live in 3D' if url else f'{d.name} is ready')
                shutil.move(str(d), DONE / f'{d.name} {stamp}')
            except Exception as e:
                say(f'Stopped: {e}')
                (d / 'ERROR.txt').write_text(f'{e}\n\n' + '\n'.join(LOG))
                notify('GALLERY CRYPTO 3D', f'{d.name}: {e}'[:200])
                shutil.move(str(d), FAILED / f'{d.name} {stamp}')
        site_jobs(a)
    finally:
        lock.unlink(missing_ok=True)


def main():
    p = argparse.ArgumentParser(prog='gc3d', description='GALLERY CRYPTO 3D upload kit')
    sub = p.add_subparsers(dest='cmd', required=True)
    sub.add_parser('setup')
    sub.add_parser('doctor')
    for name in ('run', 'watch', 'jobs'):
        s = sub.add_parser(name)
        if name == 'run':
            s.add_argument('folder')
        s.add_argument('--piece')
        s.add_argument('--mode', choices=['auto', 'quality', 'quick'], default='auto')
        s.add_argument('--height-cm', type=float, default=0)
        s.add_argument('--detail', choices=['reduced', 'medium', 'full'], default='medium')
        s.add_argument('--no-upload', action='store_true')
        s.add_argument('--no-photos', action='store_true')
        s.add_argument('--no-adobe', action='store_true')
        s.add_argument('--model', help='use this 3D file instead of building one')
    a = p.parse_args()
    for d in (INBOX, DONE, FAILED):
        d.mkdir(parents=True, exist_ok=True)
    try:
        if a.cmd == 'setup':
            setup()
        elif a.cmd == 'doctor':
            sys.exit(0 if doctor() else 1)
        elif a.cmd == 'run':
            process(Path(a.folder).expanduser(), a)
        elif a.cmd == 'jobs':
            site_jobs(a)
        else:
            watch(a)
    except KitError as e:
        print(f'\n✗ {e}', file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
