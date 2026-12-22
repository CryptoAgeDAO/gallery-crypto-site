// CLO 3D から書き出したファイル（glTF/GLB・OBJ＋MTL＋画像・FBX）を、サイト用の .glb 1つにまとめる。
// 素材と画像はそのまま。単位（mm・cm・m）を見分けて m にそろえ、床に立つ向き（下端が y=0、中心が x=z=0）に置く。
// CLO の書き出しの初期値：glTF は m、OBJ・FBX は mm のことが多い（書き出し時の設定による）。
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';

export type Unit = 'auto' | 'mm' | 'cm' | 'm';
export const CLO_ACCEPT = '.glb,.gltf,.bin,.obj,.mtl,.fbx,.png,.jpg,.jpeg,.webp,.tga,.bmp';
export type CloResult = { file: File; unit: Exclude<Unit, 'auto'>; sizeCm: [number, number, number]; tris: number; textures: number };

const ext = (n: string) => n.toLowerCase().split('.').pop() || '';
const base = (u: string) => decodeURIComponent(u.split(/[\\/]/).pop() || u).split('?')[0].toLowerCase();

async function loadAny(files: File[]): Promise<THREE.Object3D> {
  const urls = new Map<string, string>();
  for (const f of files) urls.set(f.name.toLowerCase(), URL.createObjectURL(f));
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier((u) => urls.get(base(u)) || u); // 書き出したフォルダの中の画像などを、選んだファイルから探す
  const main = files.find((f) => ['glb', 'gltf'].includes(ext(f.name))) || files.find((f) => ext(f.name) === 'fbx') || files.find((f) => ext(f.name) === 'obj');
  if (!main) throw new Error('NO_MAIN');
  const url = urls.get(main.name.toLowerCase())!;
  try {
    const e = ext(main.name);
    if (e === 'glb' || e === 'gltf') return (await new GLTFLoader(mgr).loadAsync(url)).scene;
    if (e === 'fbx') return await new FBXLoader(mgr).loadAsync(url);
    const mtlF = files.find((f) => ext(f.name) === 'mtl');
    const obj = new OBJLoader(mgr);
    if (mtlF) { const m = await new MTLLoader(mgr).loadAsync(urls.get(mtlF.name.toLowerCase())!); m.preload(); obj.setMaterials(m); }
    return await obj.loadAsync(url);
  } finally {
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 60000);
  }
}

function guessUnit(h: number): Exclude<Unit, 'auto'> {
  if (h >= 200) return 'mm'; // 服やトルソーの高さが 200 以上なら mm
  if (h >= 3) return 'cm';
  return 'm';
}

// heightCm を入れると、その高さにぴったり合わせる（単位の見分けより優先）
export async function cloToGlb(files: File[], opts: { unit?: Unit; heightCm?: number } = {}): Promise<CloResult> {
  const root = await loadAny(files);
  root.updateMatrixWorld(true);
  let tris = 0; const tex = new Set<THREE.Texture>();
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const g = m.geometry as THREE.BufferGeometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
    for (const mm of mats) { if (mm.map) tex.add(mm.map); if (mm.normalMap) tex.add(mm.normalMap); mm.side = THREE.DoubleSide; } // 服は裏も見えるので両面
  });
  if (!tris) throw new Error('NO_MESH');
  const bx = new THREE.Box3().setFromObject(root), sz = bx.getSize(new THREE.Vector3()), c = bx.getCenter(new THREE.Vector3());
  const unit = opts.unit && opts.unit !== 'auto' ? opts.unit : guessUnit(sz.y);
  let k = unit === 'mm' ? 0.001 : unit === 'cm' ? 0.01 : 1;
  if (opts.heightCm && opts.heightCm > 1) k = opts.heightCm / 100 / Math.max(1e-6, sz.y);
  const wrap = new THREE.Group(); wrap.name = 'GalleryCrypto_CLO';
  root.position.set(-c.x, -bx.min.y, -c.z); // 中心を x=z=0、下端を床に
  const s = new THREE.Group(); s.scale.setScalar(k); s.add(root); wrap.add(s);
  wrap.updateMatrixWorld(true);
  const buf = await new Promise<ArrayBuffer>((res, rej) => new GLTFExporter().parse(wrap, (r) => res(r as ArrayBuffer), rej, { binary: true, maxTextureSize: 2048 }));
  const name = (files.find((f) => /\.(glb|gltf|fbx|obj)$/i.test(f.name))?.name || 'clo3d').replace(/\.[^.]+$/, '') + '.glb';
  return { file: new File([buf], name, { type: 'model/gltf-binary' }), unit, sizeCm: [sz.x * k * 100, sz.y * k * 100, sz.z * k * 100], tris: Math.round(tris), textures: tex.size };
}

// CLO で読み込むための書き出し（OBJ・mm）。CLO では「Import ▶ OBJ」でアバター／トリムとして開ける
export async function glbToObj(url: string): Promise<Blob> {
  const g = (await new GLTFLoader().loadAsync(url)).scene;
  const s = new THREE.Group(); s.scale.setScalar(1000); s.add(g); s.updateMatrixWorld(true);
  return new Blob([new OBJExporter().parse(s)], { type: 'text/plain' });
}
