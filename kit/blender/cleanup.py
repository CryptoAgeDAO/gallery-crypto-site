"""GALLERY CRYPTO 3D kit: automatic clean-up in Blender.

Run headless:
  blender -b --factory-startup -P cleanup.py -- --in model.usdz --out out_dir [--height-cm 72] [--faces 150000]

What it does, in order:
  1. Imports a .usdz / .usd / .glb / .obj from photogrammetry or an AI service.
  2. Joins everything into one mesh and deletes stray fragments (bits of table, floor, noise),
     keeping the main object and any part at least 2% of its size (buttons, straps).
  3. Merges duplicate vertices, fixes normals.
  4. Stands the object on the floor at the centre, facing the camera.
  5. Scales it to real size if --height-cm is given (AI models have no real scale).
  6. Reduces it to a web-friendly number of faces, keeping the texture.
  7. Exports model.glb (compressed, for the website) and model.usdz (for iPhone AR),
     and renders poster.jpg on the gallery's bone-coloured background.
Prints one JSON line starting with GC_RESULT so the kit can read what happened.
"""
import argparse
import json
import math
import os
import sys

import bpy
import bmesh
from mathutils import Vector

PLINTH = (0.913, 0.896, 0.855)  # #f5f3ee (the site's tile colour) in linear light, as Blender expects


def args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument('--in', dest='src', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--height-cm', type=float, default=0)
    p.add_argument('--faces', type=int, default=150_000)
    p.add_argument('--texture-px', type=int, default=2048)
    p.add_argument('--max-mb', type=float, default=45)
    p.add_argument('--keep-ratio', type=float, default=0.02)
    p.add_argument('--poster-size', default='1600x2000')
    p.add_argument('--samples', type=int, default=48)
    p.add_argument('--no-usdz', action='store_true')
    p.add_argument('--no-poster', action='store_true')
    return p.parse_args(argv)


def call(op, **kw):
    """Run an operator, dropping options this Blender version doesn't have (names change between releases)."""
    known = {p.identifier for p in op.get_rna_type().properties}
    return op(**{k: v for k, v in kw.items() if k in known})


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_any(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in ('.usdz', '.usd', '.usda', '.usdc'):
        bpy.ops.wm.usd_import(filepath=path)
    elif ext in ('.glb', '.gltf'):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == '.obj':
        bpy.ops.wm.obj_import(filepath=path)
    elif ext == '.ply':
        bpy.ops.wm.ply_import(filepath=path)
    else:
        raise SystemExit(f'Unsupported model type: {ext}')
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if not meshes:
        raise SystemExit('The file has no mesh in it.')
    return meshes


def join(meshes):
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    # Bake every parent transform (USD files nest the mesh under scaled/rotated groups).
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    for o in list(bpy.context.scene.objects):
        if o is not obj:
            bpy.data.objects.remove(o, do_unlink=True)
    obj.name = 'piece'
    return obj


def remove_fragments(obj, keep_ratio):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    # Exporters split vertices along texture seams; weld them first or every face looks like its own island.
    lo = Vector((min(v.co.x for v in bm.verts), min(v.co.y for v in bm.verts), min(v.co.z for v in bm.verts)))
    hi = Vector((max(v.co.x for v in bm.verts), max(v.co.y for v in bm.verts), max(v.co.z for v in bm.verts)))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=max((hi - lo).length * 1e-5, 1e-7))
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    seen, islands = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, island = [v], []
        seen.add(v.index)
        while stack:
            x = stack.pop()
            island.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y.index not in seen:
                    seen.add(y.index)
                    stack.append(y)
        islands.append(island)
    islands.sort(key=len, reverse=True)
    biggest = len(islands[0])
    drop = [v for isl in islands[1:] if len(isl) < biggest * keep_ratio for v in isl]
    bmesh.ops.delete(bm, geom=drop, context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    bpy.context.view_layer.update()
    return len(islands), len(islands) - 1 - sum(1 for isl in islands[1:] if len(isl) >= biggest * keep_ratio)


def bounds(obj):
    bpy.context.view_layer.update()
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def stand_on_floor(obj, height_cm):
    lo, hi = bounds(obj)
    size = hi - lo
    if height_cm > 0 and size.z > 0:
        s = (height_cm / 100.0) / size.z
        obj.scale = (s, s, s)
        bpy.ops.object.transform_apply(scale=True)
        lo, hi = bounds(obj)
    centre = (lo + hi) / 2
    obj.location -= Vector((centre.x, centre.y, lo.z))
    bpy.ops.object.transform_apply(location=True)
    lo, hi = bounds(obj)
    return hi - lo


def tris(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def decimate(obj, target):
    """Target is in triangles, which is what the browser draws."""
    faces = tris(obj)
    if faces <= target:
        return faces
    m = obj.modifiers.new('web', 'DECIMATE')
    m.decimate_type = 'COLLAPSE'
    m.ratio = max(0.01, target / faces)
    m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=m.name)
    return tris(obj)


def shrink_textures(max_px):
    """Scans come with 8K textures; 2K looks the same on a phone and keeps the file small (free storage tiers)."""
    n = 0
    for img in bpy.data.images:
        w, h = img.size
        if max(w, h) > max_px:
            k = max_px / max(w, h)
            img.scale(max(1, int(w * k)), max(1, int(h * k)))
            n += 1
    return n


def ensure_material(obj):
    if not obj.data.materials:
        mat = bpy.data.materials.new('piece')
        mat.use_nodes = True
        obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True


def export(obj, out, usdz):
    os.makedirs(out, exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    glb = os.path.join(out, 'model.glb')
    call(bpy.ops.export_scene.gltf, filepath=glb, export_format='GLB', use_selection=True, export_apply=True,
         export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
         export_image_format='JPEG', export_jpeg_quality=88, export_image_quality=88)
    paths = {'glb': glb}
    if usdz:
        path = os.path.join(out, 'model.usdz')
        try:
            call(bpy.ops.wm.usd_export, filepath=path, selected_objects_only=True, export_textures=True,
                 export_textures_mode='NEW', export_materials=True, generate_preview_surface=True)
            paths['usdz'] = path
        except Exception as e:  # older Blender without .usdz export: the site still works without AR
            print(f'usdz export skipped: {e}')
    return paths


def poster(obj, size, out, samples):
    scene = bpy.context.scene
    w, h = (int(x) for x in size.lower().split('x'))
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.image_settings.file_format = 'JPEG'
    scene.render.image_settings.quality = 90
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    try:  # Apple GPU on a Mac, CPU elsewhere
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        scene.cycles.device = 'GPU'
    except Exception:
        scene.cycles.device = 'CPU'
    scene.view_settings.view_transform = 'Standard'

    world = bpy.data.worlds.new('plinth')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*PLINTH, 1)
    bg.inputs['Strength'].default_value = 1.0
    scene.world = world

    lo, hi = bounds(obj)
    size_v = hi - lo
    radius = max(size_v.length / 2, 0.01)
    # Soft key light and a floor that only catches shadow, so the object sits on the plinth colour.
    bpy.ops.mesh.primitive_plane_add(size=radius * 20, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.is_shadow_catcher = True
    scene.render.film_transparent = False
    bpy.ops.object.light_add(type='AREA', location=(radius * 2.2, -radius * 2.6, radius * 3.4))
    key = bpy.context.active_object
    key.data.energy = 900 * radius ** 2
    key.data.size = radius * 3
    key.rotation_euler = (math.radians(50), 0, math.radians(40))

    bpy.ops.object.camera_add()
    cam = bpy.context.active_object
    scene.camera = cam
    cam.data.lens = 70
    target = Vector((0, 0, size_v.z / 2))
    fov = 2 * math.atan(cam.data.sensor_width / (2 * cam.data.lens))
    if h > w:
        fov = fov * w / h
    dist = radius / math.sin(fov / 2) * 1.08
    direction = Vector((0.35, -1, 0.28)).normalized()
    cam.location = target + direction * dist
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    path = os.path.join(out, 'poster.jpg')
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def main():
    a = args()
    reset()
    obj = join(import_any(os.path.abspath(a.src)))
    faces_in = tris(obj)
    islands, removed = remove_fragments(obj, a.keep_ratio)
    dims = stand_on_floor(obj, a.height_cm)
    faces_out = decimate(obj, a.faces)
    shrink_textures(a.texture_px)
    ensure_material(obj)
    files = export(obj, a.out, not a.no_usdz)
    # Stay under the storage limit (Supabase's free plan takes files up to 50 MB): halve and retry if needed.
    for _ in range(3):
        if os.path.getsize(files['glb']) <= a.max_mb * 2 ** 20:
            break
        faces_out = decimate(obj, faces_out // 2)
        shrink_textures(a.texture_px // 2)
        a.texture_px //= 2
        files = export(obj, a.out, not a.no_usdz)
    if not a.no_poster:
        files['poster'] = poster(obj, a.poster_size, a.out, a.samples)
    print('GC_RESULT ' + json.dumps({
        'faces_in': faces_in, 'faces_out': faces_out, 'parts': islands, 'removed_fragments': removed,
        'size_cm': [round(d * 100, 1) for d in dims], 'files': files,
        'glb_mb': round(os.path.getsize(files['glb']) / 2 ** 20, 1),
    }))


if __name__ == '__main__':
    main()
