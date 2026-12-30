'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

// The home page's shop, in 3D: vintage hangs on a rail, art is framed on the wall,
// smaller pieces sit on a white table, each with its price tag. Drag to walk along the shop,
// move the pointer to look around, click a piece to open it. A piece with a 3D scan is shown
// as the scan.

export interface HeroPiece {
  id: string; title: string; price: string; change: string | null; up: boolean | null;
  img: string | null; glb: string | null; category: string;
}

const WALL = 0xf4f1ea;

export default function Gallery3D({ pieces, labels }: {
  pieces: HeroPiece[];
  labels: { drag: string; open: string; forSale: string };
}) {
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [focus, setFocus] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || !pieces.length) return;
    let stop = false;
    let cleanup = () => {};
    (async () => {
      const THREE = await import('three');
      const { RoomEnvironment } = await import('three/examples/jsm/environments/RoomEnvironment.js');
      const { RoundedBoxGeometry } = await import('three/examples/jsm/geometries/RoundedBoxGeometry.js');
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      const { DRACOLoader } = await import('three/examples/jsm/loaders/DRACOLoader.js');
      if (stop) return;
      type Obj = InstanceType<typeof THREE.Object3D>;

      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      } catch {
        setFailed(true);
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setClearColor(WALL, 1);
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(WALL, 7, 16);
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.5;
      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);

      // ---- the room ----------------------------------------------------------
      const vintage = pieces.map((p, i) => ({ p, i })).filter((x) => x.p.category === 'vintage');
      const art = pieces.map((p, i) => ({ p, i })).filter((x) => x.p.category === 'art');
      const table = pieces.map((p, i) => ({ p, i })).filter((x) => x.p.category !== 'vintage' && x.p.category !== 'art');
      const GAP = 1.05;
      const railLen = Math.max(2.4, vintage.length * GAP + 0.6);
      const artLen = art.length * 1.5;
      const tableLen = table.length ? Math.max(1.8, table.length * 1.0 + 0.6) : 0;
      const total = (vintage.length ? railLen + 0.8 : 0) + (art.length ? artLen + 0.8 : 0) + tableLen;
      let x0 = -total / 2;

      const wall = new THREE.Mesh(new THREE.PlaneGeometry(80, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }));
      wall.position.set(0, 6, -1.6);
      wall.receiveShadow = true;
      scene.add(wall);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 30), new THREE.MeshStandardMaterial({ color: 0xe9e3d8, roughness: 0.8 }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.z = 10;
      floor.receiveShadow = true;
      scene.add(floor);
      const skirting = new THREE.Mesh(new THREE.BoxGeometry(80, 0.08, 0.02), new THREE.MeshStandardMaterial({ color: 0xe2dccf, roughness: 0.7 }));
      skirting.position.set(0, 0.04, -1.59);
      scene.add(skirting);

      scene.add(new THREE.HemisphereLight(0xffffff, 0xe8e1d4, 1.25));
      const sun = new THREE.DirectionalLight(0xfff4e4, 1.6);
      sun.position.set(-2.5, 6, 9);
      sun.target.position.set(0, 1, -1.6);
      scene.add(sun.target);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 6, bottom: -2, near: 1, far: 30 });
      sun.shadow.radius = 7;
      sun.shadow.bias = -0.0003;
      sun.shadow.normalBias = 0.02;
      scene.add(sun);

      const chrome = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, metalness: 1, roughness: 0.22 });
      const blackWood = new THREE.MeshStandardMaterial({ color: 0x1c1b19, roughness: 0.5 });
      const white = new THREE.MeshPhysicalMaterial({ color: 0xfbfaf7, roughness: 0.5, clearcoat: 0.3 });

      // Every picture is drawn onto a canvas first (SVG drawings have no pixel size of their own).
      const picture = async (url: string) => {
        const im = new Image();
        im.decoding = 'async';
        im.src = url;
        await im.decode();
        const aspect = (im.naturalWidth || 4) / (im.naturalHeight || 5);
        const c = document.createElement('canvas');
        c.height = 1024; c.width = Math.round(1024 * aspect);
        c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return { tex, aspect };
      };
      // A paper price tag, drawn once.
      const tag = (p: HeroPiece) => {
        const c = document.createElement('canvas');
        c.width = 512; c.height = 300;
        const g = c.getContext('2d')!;
        g.fillStyle = '#fffdf8'; g.fillRect(0, 0, 512, 300);
        g.strokeStyle = '#d9d3c6'; g.lineWidth = 4; g.strokeRect(2, 2, 508, 296);
        g.fillStyle = '#8a857c'; g.font = '500 30px ui-monospace, Menlo, monospace'; g.fillText(p.id, 34, 66);
        g.fillStyle = '#141414'; g.font = '600 38px Inter, system-ui, sans-serif';
        let line = '', y = 128;
        for (const w of p.title.split(' ')) {
          if (g.measureText(line + w).width > 440 && line) { g.fillText(line.trim(), 34, y); line = ''; y += 46; if (y > 180) break; }
          line += w + ' ';
        }
        if (y <= 180) g.fillText(line.trim(), 34, y);
        g.font = '500 48px ui-monospace, Menlo, monospace'; g.fillText(p.price, 34, 262);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
        m.castShadow = true;
        return m;
      };
      const draco = new DRACOLoader().setDecoderPath('/vendor/draco/');
      const gltf = new GLTFLoader().setDRACOLoader(draco);
      const fitScan = (url: string, maxH: number, maxW: number, into: Obj, hit: Obj[], onFail: () => void) =>
        gltf.load(url, (m) => {
          const obj = m.scene;
          const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
          obj.scale.setScalar(Math.min(maxH / Math.max(size.y, 1e-3), maxW / Math.max(size.x, 1e-3)));
          const b = new THREE.Box3().setFromObject(obj);
          const c = b.getCenter(new THREE.Vector3());
          obj.position.set(-c.x, -b.min.y, -c.z);
          obj.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; hit.push(o); } });
          into.add(obj);
        }, undefined, onFail);

      interface Slot { index: number; sway: Obj; hit: Obj[]; x: number; lift: number }
      const slots: Slot[] = [];
      const mark = (o: Obj, i: number) => { o.userData.index = i; };

      // Clothing rail with hangers.
      if (vintage.length) {
        const cx = x0 + railLen / 2;
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, railLen, 24), chrome);
        rail.rotation.z = Math.PI / 2;
        rail.position.set(cx, 2.1, -1.1);
        rail.castShadow = true;
        scene.add(rail);
        for (const s of [-1, 1]) {
          const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 3.2, 16), chrome);
          drop.position.set(cx + s * (railLen / 2 - 0.05), 3.7, -1.1);
          scene.add(drop);
        }
        vintage.forEach(({ p, i }, k) => {
          const x = x0 + 0.3 + GAP / 2 + k * GAP;
          const root = new THREE.Group(); root.position.set(x, 2.1, -1.1); mark(root, i);
          const sway = new THREE.Group(); root.add(sway);
          const hook = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 8, 24, Math.PI * 1.3), chrome);
          hook.rotation.z = -Math.PI * 0.15;
          const bar = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.03, 0.03, 2, 0.012), blackWood);
          bar.position.y = -0.07;
          sway.add(hook, bar);
          const hit: Obj[] = [bar];
          const hang = () => { if (p.img) picture(p.img).then(({ tex, aspect }) => {
            if (stop) return;
            const h = Math.min(1.25, 0.86 / aspect), w = h * aspect;
            const cloth = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
              new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.05, roughness: 0.85, side: THREE.DoubleSide }));
            cloth.position.set(0, -0.08 - h / 2, 0.02);
            cloth.castShadow = true;
            sway.add(cloth); hit.push(cloth);
          }).catch(() => {}); };
          if (p.glb) {
            const holder = new THREE.Group(); holder.position.y = -1.32; sway.add(holder);
            fitScan(p.glb, 1.2, 0.9, holder, hit, hang);
          } else hang();
          const t = tag(p); t.position.set(0.2, -0.42, 0.05); t.rotation.z = -0.05; sway.add(t); hit.push(t);
          scene.add(root);
          slots.push({ index: i, sway, hit, x, lift: 0 });
        });
        x0 += railLen + 0.8;
      }

      // Framed art on the wall.
      art.forEach(({ p, i }, k) => {
        const x = x0 + 0.75 + k * 1.5;
        const root = new THREE.Group(); root.position.set(x, 1.65, -1.56); mark(root, i);
        const sway = new THREE.Group(); root.add(sway);
        const frame = new THREE.Mesh(new RoundedBoxGeometry(1.0, 1.24, 0.05, 2, 0.008), blackWood);
        frame.castShadow = true;
        const mount = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.14), new THREE.MeshStandardMaterial({ color: 0xfbfaf6, roughness: 0.9 }));
        mount.position.z = 0.026;
        sway.add(frame, mount);
        const hit: Obj[] = [frame, mount];
        if (p.img) picture(p.img).then(({ tex, aspect }) => {
          if (stop) return;
          const w = Math.min(0.72, 0.94 * aspect), h = w / aspect;
          const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6 }));
          pic.position.z = 0.027;
          sway.add(pic); hit.push(pic);
        }).catch(() => {});
        const t = tag(p); t.position.set(0.72, -0.5, 0.0); root.add(t); hit.push(t);
        scene.add(root);
        slots.push({ index: i, sway, hit, x, lift: 0 });
      });
      if (art.length) x0 += artLen + 0.8;

      // A white table for everything else.
      if (table.length) {
        const cx = x0 + tableLen / 2;
        const top = new THREE.Mesh(new RoundedBoxGeometry(tableLen, 0.06, 0.9, 3, 0.02), white);
        top.position.set(cx, 0.9, -0.6); top.castShadow = top.receiveShadow = true;
        const base = new THREE.Mesh(new RoundedBoxGeometry(tableLen - 0.3, 0.87, 0.6, 3, 0.02), white);
        base.position.set(cx, 0.435, -0.6); base.castShadow = base.receiveShadow = true;
        scene.add(top, base);
        table.forEach(({ p, i }, k) => {
          const x = x0 + 0.8 + k * 1.0;
          const root = new THREE.Group(); root.position.set(x, 0.93, -0.6); mark(root, i);
          const sway = new THREE.Group(); root.add(sway);
          const hit: Obj[] = [];
          const stand = () => { if (p.img) picture(p.img).then(({ tex, aspect }) => {
            if (stop) return;
            const h = 0.62, w = h * aspect;
            const card = new THREE.Mesh(new RoundedBoxGeometry(w + 0.06, h + 0.06, 0.03, 2, 0.01), white);
            card.position.y = h / 2 + 0.04; card.rotation.x = -0.08; card.castShadow = true;
            const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.55 }));
            pic.position.z = 0.016; card.add(pic);
            sway.add(card); hit.push(card, pic);
          }).catch(() => {}); };
          if (p.glb) fitScan(p.glb, 0.7, 0.8, sway, hit, stand);
          else stand();
          const t = tag(p); t.position.set(0, 0.06, 0.32); t.rotation.x = -1.2; root.add(t); hit.push(t);
          scene.add(root);
          slots.push({ index: i, sway, hit, x, lift: 0 });
        });
      }
      slots.sort((a, b) => a.x - b.x);

      // ---- interaction: walk along the shop ---------------------------------------
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const minX = slots[0].x, maxX = slots[slots.length - 1].x;
      let camX = minX, target = minX, dir = 1;
      let dragging = false, dragPX = 0, dragX = 0, moved = 0, lastMove = performance.now();
      const pointer = new THREE.Vector2(0, 0), ndc = new THREE.Vector2(-9, -9);
      const ray = new THREE.Raycaster();
      const pick = () => {
        ray.setFromCamera(ndc, camera);
        let o: any = ray.intersectObjects(slots.flatMap((s) => s.hit), false)[0]?.object;
        while (o && o.userData.index === undefined) o = o.parent;
        return o ? (o.userData.index as number) : -1;
      };
      const onMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
        ndc.copy(pointer);
        if (dragging) {
          moved = Math.max(moved, Math.abs(e.clientX - dragPX));
          target = Math.min(maxX, Math.max(minX, dragX - ((e.clientX - dragPX) / r.width) * 6));
        }
        lastMove = performance.now();
      };
      const onDown = (e: PointerEvent) => { dragging = true; dragPX = e.clientX; dragX = target; moved = 0; el.setPointerCapture(e.pointerId); };
      const onUp = (e: PointerEvent) => {
        dragging = false;
        el.releasePointerCapture?.(e.pointerId);
        if (moved < 6) {
          const i = pick();
          if (i >= 0) router.push(`/p/${pieces[i].id}`);
        } else {
          target = slots.reduce((b, s) => (Math.abs(s.x - target) < Math.abs(b - target) ? s.x : b), slots[0].x);
        }
        lastMove = performance.now();
      };
      const onLeave = () => { ndc.set(-9, -9); pointer.set(0, 0); };
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointerleave', onLeave);

      let wide = true;
      const resize = () => {
        const w = el.clientWidth, h = el.clientHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        wide = w / h > 1.2;
        camera.fov = wide ? 34 : 50;
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();
      let visible = true;
      const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
      io.observe(el);

      let raf = 0, prev = performance.now(), lastFocus = -1;
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        if (!visible || document.hidden) { prev = now; return; }
        const dt = Math.min(0.05, (now - prev) / 1000);
        prev = now;
        // Browse slowly along the shop by itself when nobody is touching it.
        if (!dragging && !reduced && now - lastMove > 3000 && maxX > minX) {
          target += dir * dt * 0.35;
          if (target > maxX) { target = maxX; dir = -1; }
          if (target < minX) { target = minX; dir = 1; }
        }
        camX += (target - camX) * Math.min(1, dt * 3.5);
        // On wide screens the shop sits right of the headline.
        const off = wide ? -0.95 : 0;
        camera.position.set(camX + off + pointer.x * 0.4, 1.68 + pointer.y * 0.25, wide ? 3.3 : 3.9);
        camera.lookAt(camX + off * 0.3, 1.62, -1.2);

        const hovered = dragging ? -1 : pick();
        el.style.cursor = dragging ? 'grabbing' : hovered >= 0 ? 'pointer' : 'grab';
        slots.forEach((s, k) => {
          const on = s.index === hovered;
          s.lift += ((on ? 1 : 0) - s.lift) * Math.min(1, dt * 7);
          s.sway.rotation.z = Math.sin(now / 1900 + k * 1.7) * 0.012 + s.lift * 0.03 * pointer.x;
          s.sway.rotation.y = s.lift * 0.18 * pointer.x;
          s.sway.position.z = s.lift * 0.08;
        });
        const near = slots.reduce((b, s) => (Math.abs(s.x - camX) < Math.abs(b.x - camX) ? s : b), slots[0]);
        const f = hovered >= 0 ? hovered : near.index;
        if (f !== lastFocus) { lastFocus = f; setFocus(f); }
        renderer.render(scene, camera);
      };
      raf = requestAnimationFrame(tick);
      setReady(true);

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect(); io.disconnect();
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointerleave', onLeave);
        renderer.dispose(); pmrem.dispose(); draco.dispose();
        renderer.domElement.remove();
      };
    })().catch(() => setFailed(true));
    return () => { stop = true; cleanup(); };
  }, [pieces, router]);

  if (failed || !pieces.length) return null;
  const p = pieces[focus] ?? pieces[0];
  return (
    <div className={`g3d${ready ? ' on' : ''}`}>
      <div ref={box} className="g3d-canvas" aria-label={labels.drag} role="img" />
      <a className="g3d-card" href={`/p/${p.id}`}>
        <span className="label">{labels.forSale} · <span className="mono">{p.id}</span></span>
        <span className="g3d-title">{p.title}</span>
        <span className="g3d-price mono">
          {p.price}
          {p.change && <span className={p.up == null ? 'faint' : p.up ? 'up' : 'down'}> {p.change}</span>}
        </span>
        <span className="g3d-open">{labels.open} →</span>
      </a>
      <span className="g3d-hint">{labels.drag}</span>
    </div>
  );
}
