"""
Archviz Studio Pro — Cross-Python SketchUp (.skp) Bridge Worker
Runs inside a Python 3.11 Blender (4.1–5.0) to decode any .skp via official SketchUpAPI.dll
into a self-contained temporary .blend (with all meshes, UVs, materials & packed textures),
so Blender 5.1 / 5.2+ (Python 3.13+) can import .skp files natively with zero ABI errors!

Usage:
  blender --background --factory-startup --python skp_bridge_worker.py -- <input.skp> <output.blend> [relink_0_or_1] [remove_cams_0_or_1]
"""
import os
import sys
import types
import importlib.util
import bpy


def _relink_sibling_textures(skp_filepath: str) -> int:
    skp_dir = os.path.dirname(os.path.abspath(skp_filepath))
    search_roots = [skp_dir]
    parent_dir = os.path.dirname(skp_dir)
    if parent_dir and parent_dir != skp_dir:
        search_roots.append(parent_dir)

    disk_textures = {}
    valid_exts = (".jpg", ".jpeg", ".png", ".webp", ".tga", ".bmp", ".tif", ".tiff")
    for root_dir in search_roots:
        if not os.path.isdir(root_dir):
            continue
        for r, _dirs, files in os.walk(root_dir):
            if r[len(root_dir):].count(os.sep) > 3:
                continue
            for fn in files:
                if fn.lower().endswith(valid_exts):
                    disk_textures.setdefault(fn.lower(), os.path.join(r, fn))

    relinked = 0
    for img in bpy.data.images:
        if img.packed_file:
            continue
        cur_path = bpy.path.abspath(img.filepath) if img.filepath else ""
        if cur_path and os.path.isfile(cur_path):
            continue
        candidates = [
            os.path.basename(cur_path).lower() if cur_path else "",
            img.name.lower(),
            img.name.split(".")[0].lower(),
        ]
        matched = None
        for c in candidates:
            if not c:
                continue
            if c in disk_textures:
                matched = disk_textures[c]
                break
            for ext in valid_exts:
                if (c + ext) in disk_textures:
                    matched = disk_textures[c + ext]
                    break
            if matched:
                break
        if matched:
            img.filepath = matched
            try:
                img.reload()
                relinked += 1
            except Exception:
                pass
    return relinked


def main():
    argv = sys.argv
    if "--" not in argv:
        print("ERROR: Expected -- <input.skp> <output.blend>", file=sys.stderr)
        sys.exit(1)
    args = argv[argv.index("--") + 1:]
    if len(args) < 2:
        print("ERROR: Missing input/output args", file=sys.stderr)
        sys.exit(1)

    skp_path = os.path.abspath(args[0])
    out_blend = os.path.abspath(args[1])
    do_relink = (args[2] != "0") if len(args) > 2 else True
    remove_cams = (args[3] != "0") if len(args) > 3 else True

    addon_dir = os.path.dirname(os.path.abspath(__file__))
    skp_core_dir = os.path.join(addon_dir, "skp_core")
    if hasattr(os, "add_dll_directory") and os.path.isdir(skp_core_dir):
        os.add_dll_directory(skp_core_dir)
    if skp_core_dir not in sys.path:
        sys.path.insert(0, skp_core_dir)

    bpy.ops.wm.read_factory_settings(use_empty=True)

    init_py = os.path.join(skp_core_dir, "__init__.py")
    spec = importlib.util.spec_from_file_location("archviz_skp_core", init_py, submodule_search_locations=[skp_core_dir])
    skp_mod = importlib.util.module_from_spec(spec)
    sys.modules["archviz_skp_core"] = skp_mod
    spec.loader.exec_module(skp_mod)

    class _FakePrefs:
        camera_far_plane = 250.0
        draw_bounds = 1000

    class _PrefsProxy:
        def __init__(self, real):
            self._real = real
            self.addons = {
                "archviz_skp_core": types.SimpleNamespace(preferences=_FakePrefs()),
                "sketchup_importer": types.SimpleNamespace(preferences=_FakePrefs()),
            }
        def __getattr__(self, k):
            return getattr(self._real, k)

    class _CtxProxy:
        def __init__(self, real):
            self._real = real
            self.preferences = _PrefsProxy(real.preferences)
        def __getattr__(self, k):
            return getattr(self._real, k)

    importer = skp_mod.SceneImporter()
    importer.set_filename(skp_path)
    importer.load(
        _CtxProxy(bpy.context),
        filepath=skp_path,
        import_scene="",
        scenes_as_camera=False,
        import_camera=not remove_cams,
        reuse_material=True,
        dedub_only=False,
        reuse_existing_groups=False,
        max_instance=50,
        dedub_type="VERTEX",
    )

    for obj in list(bpy.data.objects):
        if obj.type == "MESH" and (not obj.data or len(obj.data.polygons) == 0):
            bpy.data.objects.remove(obj, do_unlink=True)
        elif remove_cams and obj.type == "CAMERA":
            bpy.data.objects.remove(obj, do_unlink=True)

    relinked = _relink_sibling_textures(skp_path) if do_relink else 0
    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass

    bpy.ops.wm.save_as_mainfile(filepath=out_blend, compress=False)
    print(f"[SKP_BRIDGE] OK objects={len(bpy.data.objects)} mats={len(bpy.data.materials)} relinked={relinked}")


if __name__ == "__main__":
    main()
