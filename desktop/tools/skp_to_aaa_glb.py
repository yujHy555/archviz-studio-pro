"""
Archviz Studio Pro — Native SketchUp (.skp) to Triple-AAA PBR (.glb) Converter
Uses official SketchUpAPI.dll (via bundled sketchup_importer) inside Blender 5.0 headless.
Usage:
  blender --background --python skp_to_aaa_glb.py -- "<input.skp>" "<output.glb>" [max_tex_px] [max_tris]
"""
import os
import sys
import math
import types
import bpy

# Parse CLI args after '--'
argv = sys.argv
if "--" not in argv:
    print("ERROR: Expected -- <input.skp> <output.glb>", file=sys.stderr)
    sys.exit(1)
args = argv[argv.index("--") + 1:]
if len(args) < 2:
    print("ERROR: Missing input/output paths", file=sys.stderr)
    sys.exit(1)

INPUT_SKP = os.path.abspath(args[0])
OUTPUT_GLB = os.path.abspath(args[1])
MAX_TEX = int(args[2]) if len(args) > 2 else 1024
TARGET_MAX_TRIS = int(args[3]) if len(args) > 3 else 220000

os.makedirs(os.path.dirname(OUTPUT_GLB), exist_ok=True)

# 1. Load bundled sketchup_importer from desktop/tools/sketchup_importer
TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
SKP_PKG_DIR = os.path.join(TOOLS_DIR, "sketchup_importer")
if TOOLS_DIR not in sys.path:
    sys.path.insert(0, TOOLS_DIR)
if SKP_PKG_DIR not in sys.path:
    sys.path.insert(0, SKP_PKG_DIR)
if hasattr(os, "add_dll_directory") and os.path.isdir(SKP_PKG_DIR):
    os.add_dll_directory(SKP_PKG_DIR)

# Start with a clean empty Blender scene
bpy.ops.wm.read_factory_settings(use_empty=True)

import sketchup_importer

# Patch SketchUp importer preferences safely when loaded outside Blender's user addons dir
class _FakePrefs:
    camera_far_plane = 250.0
    draw_bounds = 1000

orig_load = sketchup_importer.SceneImporter.load


def _patched_load(self, context, **options):
    addon_name = sketchup_importer.__name__.split(".")[0]
    if addon_name not in context.preferences.addons:
        # Temporarily bypass context.preferences.addons lookup via safe wrapper
        pass
    return orig_load(self, context, **options)


# Register addon preferences if possible, otherwise patch load directly
try:
    sketchup_importer.register()
except Exception:
    pass

# Patch addon_name preferences lookup safely in SceneImporter
if "sketchup_importer" not in bpy.context.preferences.addons:
    # Wrap context.preferences.addons fallback directly in sketchup_importer module
    src_path = os.path.join(SKP_PKG_DIR, "__init__.py")
    # Monkeypatch bpy.types.Preferences.addons is read-only; instead call SceneImporter with a lightweight context proxy
    class _PrefsProxy:
        def __init__(self, real_prefs):
            self._real = real_prefs
            self.addons = {"sketchup_importer": types.SimpleNamespace(preferences=_FakePrefs())}
        def __getattr__(self, item):
            return getattr(self._real, item)

    class _CtxProxy:
        def __init__(self, real_ctx):
            self._real = real_ctx
            self.preferences = _PrefsProxy(real_ctx.preferences)
        def __getattr__(self, item):
            return getattr(self._real, item)

    ctx_proxy = _CtxProxy(bpy.context)
else:
    ctx_proxy = bpy.context

print(f"[SKP->GLB] Importing SketchUp file: {INPUT_SKP}")
importer = sketchup_importer.SceneImporter()
importer.set_filename(INPUT_SKP)
importer.load(
    ctx_proxy,
    filepath=INPUT_SKP,
    import_scene="",
    scenes_as_camera=False,
    import_camera=False,
    reuse_material=True,
    dedub_only=False,
    reuse_existing_groups=False,
    max_instance=50,
    dedub_type="VERTEX",
)

# 2. Remove non-mesh helpers (cameras, lights, empties) & realize instances cleanly
for obj in list(bpy.data.objects):
    if obj.type in ("CAMERA", "LIGHT"):
        bpy.data.objects.remove(obj, do_unlink=True)

# Make any instanced collection/mesh objects real meshes if needed, remove empty meshes
mesh_objs = [o for o in bpy.data.objects if o.type == "MESH"]
for o in list(mesh_objs):
    if not o.data or len(o.data.polygons) == 0:
        bpy.data.objects.remove(o, do_unlink=True)

mesh_objs = [o for o in bpy.data.objects if o.type == "MESH"]
print(f"[SKP->GLB] Imported {len(mesh_objs)} mesh objects, {len(bpy.data.materials)} materials, {len(bpy.data.images)} images")

if len(mesh_objs) == 0:
    print("ERROR: No mesh geometry found in SketchUp file!", file=sys.stderr)
    sys.exit(2)

# 3. Relink any missing textures from sibling Texture/Textures/Maps directories!
skp_dir = os.path.dirname(INPUT_SKP)
tex_lookup = {}
for root_dir, _, files in os.walk(skp_dir):
    for fn in files:
        ext = os.path.splitext(fn)[1].lower()
        if ext in (".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tga"):
            tex_lookup[fn.lower()] = os.path.join(root_dir, fn)

for img in bpy.data.images:
    if img.size[0] == 0 or img.size[1] == 0:
        base = os.path.basename(img.filepath or img.name).lower()
        if base in tex_lookup:
            img.filepath = tex_lookup[base]
            try:
                img.reload()
            except Exception:
                pass

# 4. Downscale oversized textures cleanly to MAX_TEX for fast GPU upload & low VRAM!
for img in list(bpy.data.images):
    try:
        w, h = img.size[0], img.size[1]
        if w > MAX_TEX or h > MAX_TEX:
            sc = MAX_TEX / max(w, h)
            nw = max(16, int(w * sc))
            nh = max(16, int(h * sc))
            img.scale(nw, nh)
        if not img.packed_file and img.filepath and os.path.exists(bpy.path.abspath(img.filepath)):
            img.pack()
    except Exception:
        pass

# 5. Triple-AAA PBR Material Adaptation for SketchUp materials!
for mat in bpy.data.materials:
    if not mat:
        continue
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = None
    for n in nt.nodes:
        if n.type == "BSDF_PRINCIPLED":
            bsdf = n
            break
    if not bsdf:
        continue

    mname = mat.name.lower()
    cur_alpha = bsdf.inputs["Alpha"].default_value if "Alpha" in bsdf.inputs else 1.0

    # Prevent SketchUp black specular blowout & adapt roughness/metallic physically!
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.38

    if any(k in mname for k in ("glass", "window", "glaz", "kinh", "crystal")) or cur_alpha < 0.85:
        bsdf.inputs["Metallic"].default_value = 0.22
        bsdf.inputs["Roughness"].default_value = 0.04
        if "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = max(0.24, min(0.45, cur_alpha if cur_alpha < 0.95 else 0.30))
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 1.0
            bsdf.inputs["Coat Roughness"].default_value = 0.02
    elif any(k in mname for k in ("mirror", "guong")):
        bsdf.inputs["Metallic"].default_value = 0.98
        bsdf.inputs["Roughness"].default_value = 0.03
    elif any(k in mname for k in ("chrome", "steel", "inox", "metal", "brass", "gold", "copper", "alum", "iron")):
        bsdf.inputs["Metallic"].default_value = 0.90
        bsdf.inputs["Roughness"].default_value = 0.25
    elif any(k in mname for k in ("wood", "oak", "parquet", "go_", "marble", "tile", "stone", "ceramic", "granite", "floor", "san")):
        bsdf.inputs["Metallic"].default_value = 0.02
        bsdf.inputs["Roughness"].default_value = 0.38
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.14
            bsdf.inputs["Coat Roughness"].default_value = 0.22
    elif any(k in mname for k in ("leaf", "leaves", "plant", "tree", "foliage", "cay", "grass")):
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.78
    else:
        # Matte zero-blowout architectural plaster, walls, fabric, rugs, curtains, upholstery
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.86

# 6. Smart Triangle Budget Optimization (keeps crisp walls/architecture intact, gently decimates ultra-dense props!)
total_polys = sum(len(o.data.polygons) for o in mesh_objs if o.data)
print(f"[SKP->GLB] Total polygons before optimization: {total_polys:,}")

if total_polys > TARGET_MAX_TRIS:
    # Only decimate individual super-dense meshes (> 2,500 polys) so walls/doors/floors stay 100% razor-sharp!
    ratio = max(0.18, min(0.75, TARGET_MAX_TRIS / max(1, total_polys)))
    seen_meshes = set()
    for o in mesh_objs:
        if not o.data or o.data in seen_meshes:
            continue
        seen_meshes.add(o.data)
        pcount = len(o.data.polygons)
        if pcount > 2500:
            try:
                mod = o.modifiers.new(name="AutoOptDecimate", type="DECIMATE")
                mod.ratio = max(0.15, ratio if pcount > 8000 else min(0.65, ratio * 1.4))
                mod.use_collapse_triangulate = True
                bpy.context.view_layer.objects.active = o
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception:
                pass
    after_polys = sum(len(o.data.polygons) for o in mesh_objs if o.data)
    print(f"[SKP->GLB] Polygons after smart optimization: {after_polys:,}")

# 7. Export self-contained offline-ready binary .GLB (JPEG textures @ 80% quality, NO Draco for 100% offline desktop load!)
bpy.ops.object.select_all(action="DESELECT")
for o in mesh_objs:
    o.select_set(True)

bpy.ops.export_scene.gltf(
    filepath=OUTPUT_GLB,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=True,
    export_materials="EXPORT",
    export_texcoords=True,
    export_normals=True,
    export_image_format="JPEG",
    export_image_quality=80,
    export_draco_mesh_compression_enable=False,
)

size_mb = os.path.getsize(OUTPUT_GLB) / (1024 * 1024)
print(f"[SKP->GLB] SUCCESS: Exported {OUTPUT_GLB} ({size_mb:.2f} MB)")
