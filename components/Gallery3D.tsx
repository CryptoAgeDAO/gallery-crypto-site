'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

// The home page's exhibition room: the pieces for sale stand on white plinths in a slow ring.
// Drag to turn the ring, move the pointer to look around, click a piece to open it.
// A piece with a 3D scan is shown as the scan; otherwise its photograph is mounted as a print.

export interface HeroPiece {
  id: string; title: string; price: string; change: string | null; up: boolean | null;
  img: string | null; glb: string | null;
}

const BG = 0xf5f3ee;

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
      renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setClearColor(BG, 1);
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(BG, 11, 24);
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.55;

      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
      const look = new THREE.Vector3(0, 1.05, 0);

      // Floor that fades into the wall colour, and soft daylight from the upper left.
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0xefebe3, roughness: 0.95 }));
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      scene.add(floor);
      scene.add(new THREE.HemisphereLight(0xffffff, 0xe6dfd2, 0.9));
      const sun = new THREE.DirectionalLight(0xfff6ea, 2.2);
      sun.position.set(-4, 8, 6);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -7; sun.shadow.camera.right = 7;
      sun.shadow.camera.top = 7; sun.shadow.camera.bottom = -7;
      sun.shadow.radius = 6;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.03;
      scene.add(sun);

      const n = pieces.length;
      const R = Math.max(2.6, n * 0.62);
      const step = (Math.PI * 2) / n;
      const ring = new THREE.Group();
      scene.add(ring);

      const plinthMat = new THREE.MeshPhysicalMaterial({ color: 0xfbfaf7, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.6 });
      const slabMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12 });
      const plinthGeo = new RoundedBoxGeometry(1.0, 0.72, 0.62, 4, 0.03);
      const slabGeo = new RoundedBoxGeometry(1.06, 1.32, 0.07, 4, 0.025);
      // Draw every picture (SVG drawings have no pixel size of their own) onto a 1024 px canvas first.
      const picture = async (url: string) => {
        const im = new Image();
        im.decoding = 'async';
        im.src = url;
        await im.decode();
        const aspect = (im.naturalWidth || 4) / (im.naturalHeight || 5);
        const c = document.createElement('canvas');
        c.height = 1024; c.width = Math.round(1024 * aspect);
        c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
        return { tex: new THREE.CanvasTexture(c), aspect };
      };
      const draco = new DRACOLoader().setDecoderPath('/vendor/draco/');
      const gltf = new GLTFLoader().setDRACOLoader(draco);

      interface Slot { group: InstanceType<typeof THREE.Group>; lift: number; hit: InstanceType<typeof THREE.Object3D>[] }
      const slots: Slot[] = [];
      pieces.forEach((p, i) => {
        const g = new THREE.Group();
        const a = i * step;
        g.position.set(Math.sin(a) * R, 0, Math.cos(a) * R);
        g.rotation.y = a;
        g.userData.index = i;
        const plinth = new THREE.Mesh(plinthGeo, plinthMat);
        plinth.position.y = 0.36;
        plinth.castShadow = plinth.receiveShadow = true;
        g.add(plinth);
        const item = new THREE.Group();
        item.position.y = 0.72;
        g.add(item);
        const hit: InstanceType<typeof THREE.Object3D>[] = [plinth];

        const mountPrint = () => {
          const slab = new THREE.Mesh(slabGeo, slabMat);
          slab.position.y = 0.68;
          slab.castShadow = true;
          item.add(slab);
          hit.push(slab);
          if (p.img) {
            picture(p.img).then(({ tex, aspect }) => {
              if (stop) return;
              tex.colorSpace = THREE.SRGBColorSpace;
              tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
              const w = Math.min(0.94, 1.2 * aspect), h = w / aspect;
              const plane = new THREE.Mesh(
                new THREE.PlaneGeometry(w, h),
                new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, alphaTest: 0.02, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
              );
              plane.position.set(0, 0.68, 0.0365);
              item.add(plane);
              hit.push(plane);
            }).catch(() => {});
          }
        };
        if (p.glb) {
          gltf.load(p.glb, (m) => {
            const obj = m.scene;
            const b = new THREE.Box3().setFromObject(obj);
            const size = b.getSize(new THREE.Vector3());
            const s = 1.35 / Math.max(size.y, size.x * 0.8, 0.001);
            obj.scale.setScalar(s);
            const b2 = new THREE.Box3().setFromObject(obj);
            const c = b2.getCenter(new THREE.Vector3());
            obj.position.set(-c.x, -b2.min.y, -c.z);
            obj.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; hit.push(o); } });
            item.add(obj);
          }, undefined, mountPrint);
        } else {
          mountPrint();
        }
        ring.add(g);
        slots.push({ group: g, lift: 0, hit });
      });

      // ---- interaction ---------------------------------------------------------
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      let angle = 0, target = 0, vel = 0;
      let dragging = false, dragX = 0, dragA = 0, moved = 0, lastMove = performance.now();
      const pointer = new THREE.Vector2(0, 0), ndc = new THREE.Vector2(-9, -9);
      const ray = new THREE.Raycaster();
      let hovered = -1;

      const pick = () => {
        ray.setFromCamera(ndc, camera);
        const all = slots.flatMap((s) => s.hit);
        const hitObj = ray.intersectObjects(all, false)[0]?.object;
        if (!hitObj) return -1;
        let o: any = hitObj;
        while (o && o.userData.index === undefined) o = o.parent;
        return o ? (o.userData.index as number) : -1;
      };
      const onMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
        ndc.copy(pointer);
        if (dragging) {
          const dx = (e.clientX - dragX) / r.width;
          moved = Math.max(moved, Math.abs(e.clientX - dragX));
          target = dragA - dx * Math.PI * 1.4;
        }
        lastMove = performance.now();
      };
      const onDown = (e: PointerEvent) => {
        dragging = true; dragX = e.clientX; dragA = target; moved = 0;
        el.setPointerCapture(e.pointerId);
      };
      const onUp = (e: PointerEvent) => {
        dragging = false;
        el.releasePointerCapture?.(e.pointerId);
        if (moved < 6) {
          const i = pick();
          if (i >= 0) router.push(`/p/${pieces[i].id}`);
        } else {
          target = Math.round(target / step) * step; // settle on the nearest piece
        }
        lastMove = performance.now();
      };
      const onLeave = () => { ndc.set(-9, -9); pointer.set(0, 0); };
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointerleave', onLeave);

      const resize = () => {
        const w = el.clientWidth, h = el.clientHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Phones are tall: step back so the front piece still fits.
        const dist = R + (w / h < 0.9 ? 9.5 : 6.8);
        camera.userData.dist = dist;
        // Wide screens: the ring sits to the right of the headline.
        ring.position.x = w / h > 1.3 ? Math.min(3.6, R * 0.7) : 0;
        look.x = ring.position.x * 0.45;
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
        // Turn slowly by itself when nobody is touching it.
        if (!dragging && !reduced && now - lastMove > 2500) target += dt * 0.12;
        vel = (target - angle) * Math.min(1, dt * 6);
        angle += vel;
        ring.rotation.y = -angle;

        const d = camera.userData.dist as number;
        const cx = look.x + pointer.x * 0.9, cy = 1.9 + pointer.y * 0.4;
        camera.position.x += (cx - camera.position.x) * Math.min(1, dt * 3);
        camera.position.y += (cy - camera.position.y) * Math.min(1, dt * 3);
        camera.position.z = d;
        camera.lookAt(look);

        hovered = dragging ? -1 : pick();
        el.style.cursor = dragging ? 'grabbing' : hovered >= 0 ? 'pointer' : 'grab';
        slots.forEach((s, i) => {
          const want = i === hovered ? 0.1 : 0;
          s.lift += (want - s.lift) * Math.min(1, dt * 8);
          s.group.children[1].position.y = 0.72 + s.lift;
          s.group.children[1].rotation.y = Math.sin(now / 1600 + i) * 0.06 + (i === hovered ? pointer.x * 0.25 : 0);
        });
        const f = ((Math.round(angle / step) % n) + n) % n;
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
