'use client';
// 2点の実寸合わせ：3Dの上で2点をタップ（例：身幅の左右、肩先から肩先、袖の付け根から袖口）し、実物を測った長さ（cm）を入れる。
// 何組か入れると、方向ごとの倍率を計算して、より正確な大きさにそろえる。
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { tt } from './Lang';
import { solvePairs, toObject, type Pair, type Scan } from '@/lib/scanClean';

type V3 = [number, number, number];
type Row = { label: string; a: V3; b: V3; cm: number };
const LABELS: [string, string][] = [['Chest width', '身幅'], ['Shoulder width', '肩幅'], ['Sleeve length', '袖丈'], ['Total length', '着丈'], ['Hem width', '裾幅'], ['Other', 'その他']];

export default function MeasureView({ scan, version, preset, onApply }: {
  scan: Scan; version: number; preset?: { chest?: number; shoulder?: number; sleeve?: number; length?: number };
  onApply: (sx: number, sy: number, sz: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ pick: (x: number, y: number) => V3 | null; draw: (rows: Row[], pending: V3 | null) => void } | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [pending, setPending] = useState<V3 | null>(null);
  const [label, setLabel] = useState(0);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const el = host.current; if (!el) return;
    const W = () => el.clientWidth || 600, H = () => Math.round(W() * 0.75);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); renderer.setSize(W(), H());
    el.innerHTML = ''; el.appendChild(renderer.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x15151a);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 2.2));
    const dl = new THREE.DirectionalLight(0xffffff, 1.4); dl.position.set(1, 2, 2); scene.add(dl);
    const obj = toObject(scan); scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj); const c = box.getCenter(new THREE.Vector3()); const r = box.getSize(new THREE.Vector3()).length() / 2 || 1;
    const cam = new THREE.PerspectiveCamera(40, W() / H(), r / 100, r * 50); cam.position.set(c.x, c.y + r * 0.2, c.z + r * 2.4);
    const ctl = new OrbitControls(cam, renderer.domElement); ctl.target.copy(c); ctl.update();
    const marks = new THREE.Group(); scene.add(marks);
    const dot = (p: V3, col: number) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r * 0.012, 16, 12), new THREE.MeshBasicMaterial({ color: col, depthTest: false })); m.position.set(...p); m.renderOrder = 9; return m; };
    const ray = new THREE.Raycaster();
    api.current = {
      pick: (x, y) => {
        const b = renderer.domElement.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1), cam);
        const hit = ray.intersectObject(obj, true)[0];
        return hit ? [hit.point.x, hit.point.y, hit.point.z] : null;
      },
      draw: (rs, pend) => {
        marks.clear();
        rs.forEach((q, i) => {
          const col = [0xc9a84c, 0x00e5ff, 0xff6b9a, 0x9be15d, 0xffffff, 0xff9f43][i % 6];
          marks.add(dot(q.a, col), dot(q.b, col));
          const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...q.a), new THREE.Vector3(...q.b)]), new THREE.LineBasicMaterial({ color: col, depthTest: false }));
          l.renderOrder = 9; marks.add(l);
        });
        if (pend) marks.add(dot(pend, 0xffffff));
      },
    };
    let raf = 0; const loop = () => { raf = requestAnimationFrame(loop); renderer.render(scene, cam); }; loop();
    // ドラッグ（回す）とタップ（点を置く）を分ける
    let down: [number, number] | null = null;
    const pd = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
    const pu = (e: PointerEvent) => {
      if (!down) return; const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]); down = null;
      if (moved > 6) return;
      const p = api.current?.pick(e.clientX, e.clientY); if (!p) return;
      el.dispatchEvent(new CustomEvent('gcpick', { detail: p }));
    };
    renderer.domElement.addEventListener('pointerdown', pd); renderer.domElement.addEventListener('pointerup', pu);
    const ro = new ResizeObserver(() => { renderer.setSize(W(), H()); cam.aspect = W() / H(); cam.updateProjectionMatrix(); }); ro.observe(el);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); ctl.dispose(); renderer.dispose(); obj.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); };
  }, [scan, version]);

  useEffect(() => { setRows([]); setPending(null); }, [version]);

  useEffect(() => {
    const el = host.current; if (!el) return;
    const on = (e: Event) => {
      const p = (e as CustomEvent<V3>).detail;
      if (!pending) { setPending(p); return; }
      const lab = LABELS[label];
      const key = (['chest', 'shoulder', 'sleeve', 'length'] as const)[label];
      setRows((rs) => [...rs, { label: tt(...lab), a: pending, b: p, cm: (key && preset?.[key]) || 0 }]);
      setPending(null);
      setLabel((l) => Math.min(l + 1, LABELS.length - 1));
    };
    el.addEventListener('gcpick', on); return () => el.removeEventListener('gcpick', on);
  }, [pending, label, preset]);

  useEffect(() => { api.current?.draw(rows, pending); }, [rows, pending]);

  const now = (q: Row) => Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1], q.b[2] - q.a[2]) * 100;
  const apply = () => {
    const ps: Pair[] = rows.filter((q) => q.cm > 0).map((q) => ({ a: q.a, b: q.b, cm: q.cm }));
    if (!ps.length) { setMsg(tt('Enter the real length (cm) for at least one pair.', '少なくとも1組、実物の長さ（cm）を入れてください。')); return; }
    const s = solvePairs(ps);
    const worst = Math.max(...s.err.map(Math.abs));
    setMsg((s.uniform ? tt('Scaled evenly', '全体を同じ比率で') : tt('Scaled per direction', '方向ごとに')) + tt(` ×${s.sx.toFixed(3)} / ×${s.sy.toFixed(3)} / ×${s.sz.toFixed(3)} — largest gap after fitting ${worst.toFixed(1)} cm`, `合わせました（横 ×${s.sx.toFixed(3)}・高さ ×${s.sy.toFixed(3)}・奥行 ×${s.sz.toFixed(3)}）。合わせた後のずれは最大 ${worst.toFixed(1)} cm`));
    onApply(s.sx, s.sy, s.sz);
  };

  return (
    <div className="gmv">
      <p className="note">{tt('Choose what you measure, then tap two points on the 3D (drag to turn). Enter the length you measured on the real piece. Three or more pairs in different directions (chest, shoulder, sleeve, length) fix width, height and depth separately.', '測る場所を選び、3Dの上で2点をタップします（ドラッグで回せます）。実物を測った長さを入れてください。向きの違う3組以上（身幅・肩幅・袖丈・着丈など）を入れると、横・高さ・奥行を別々に合わせます。')}</p>
      <div className="row" style={{ justifyContent: 'flex-start', flexWrap: 'wrap', gap: 6 }}>
        {LABELS.map((l, i) => <button key={i} type="button" className="chip" aria-pressed={label === i} onClick={() => setLabel(i)}>{tt(...l)}</button>)}
        {pending && <span className="note">{tt('Tap the second point', '2点目をタップ')}</span>}
      </div>
      <div ref={host} className="gmv-canvas" style={{ width: '100%', touchAction: 'none', borderRadius: 8, overflow: 'hidden' }} />
      {rows.length > 0 && (
        <table className="gmv-tab"><thead><tr><th>{tt('Measure', '場所')}</th><th>{tt('On the 3D', '3Dの上')}</th><th>{tt('Real (cm)', '実物（cm）')}</th><th /></tr></thead>
          <tbody>{rows.map((q, i) => (
            <tr key={i}>
              <td>{q.label}</td><td>{now(q).toFixed(1)} cm</td>
              <td><input type="number" step={0.1} min={0} value={q.cm || ''} onChange={(e) => { const v = Number(e.target.value) || 0; setRows((rs) => rs.map((x, j) => (j === i ? { ...x, cm: v } : x))); }} style={{ width: 90 }} /></td>
              <td><button type="button" className="chip" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>×</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <div className="row" style={{ justifyContent: 'flex-start' }}>
        <button type="button" className="btn primary" disabled={!rows.length} onClick={apply}>{tt('Fit to these lengths', 'この長さに合わせる')}</button>
        {rows.length > 0 && <button type="button" className="btn" onClick={() => { setRows([]); setPending(null); }}>{tt('Clear', 'やり直す')}</button>}
      </div>
      {msg && <p className="note">{msg}</p>}
    </div>
  );
}
