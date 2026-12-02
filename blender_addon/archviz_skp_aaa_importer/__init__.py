bl_info = {
    "name": "Archviz Studio Pro — SketchUp (.skp) AAA PBR Importer",
    "author": "Archviz Studio Pro",
    "version": (1, 1, 0),
    "blender": (4, 1, 0),
    "location": "File > Import > SketchUp AAA PBR (.skp)  |  View3D > Sidebar (N) > Archviz SKP",
    "description": "Directly imports SketchUp (.skp) files, auto-relinks textures, upgrades all materials to Triple-AAA Principled PBR node trees, sets up Archviz studio lighting, and sends scenes directly to Archviz Studio Pro.",
    "category": "Import-Export",
}

import os
import sys
import json
import types
import tempfile
import subprocess
import urllib.request
import urllib.parse
import bpy
from bpy_extras.io_utils import ImportHelper, ExportHelper
from mathutils import Vector

from . import pbr_upgrader


# ---------------------------------------------------------------------------
# Bundled Native SketchUpAPI Loader (Direct on Py3.11 + Auto Bridge on Py3.12/3.13+)
# ---------------------------------------------------------------------------

_DLL_DIR_HANDLE = None
_SKP_MODULE = None


def _has_matching_native_pyd() -> bool:
    addon_dir = os.path.dirname(os.path.abspath(__file__))
    skp_core_dir = os.path.join(addon_dir, "skp_core")
    py_tag = f"cp{sys.version_info.major}{sys.version_info.minor}"
    if not os.path.isdir(skp_core_dir):
        return False
    for fn in os.listdir(skp_core_dir):
        low = fn.lower()
        if low.startswith("sketchup.") and py_tag in low and low.endswith(".pyd"):
            return True
    return False


def _find_py311_blender_exe(custom_path: str = "") -> str | None:
    """Locate an installed Blender 4.1–5.0 (Python 3.11) executable for seamless SketchUpAPI bridging on Blender 5.1/5.2+."""
    candidates = []
    if custom_path and os.path.isfile(custom_path):
        candidates.append(custom_path)

    env_exe = os.environ.get("ARCHVIZ_SKP_BLENDER_EXE", "")
    if env_exe and os.path.isfile(env_exe):
        candidates.append(env_exe)

    # Scan standard Windows Blender Foundation install directories (prefer newest Py3.11: 5.0 -> 4.4 -> 4.3 -> 4.2 -> 4.1)
    bf_root = r"C:\Program Files\Blender Foundation"
    for ver in ("Blender 5.0", "Blender 4.4", "Blender 4.3", "Blender 4.2", "Blender 4.1"):
        exe = os.path.join(bf_root, ver, "blender.exe")
        if os.path.isfile(exe):
            candidates.append(exe)

    # Also check sibling folders next to current Blender executable
    cur_exe = bpy.app.binary_path
    if cur_exe:
        parent_root = os.path.dirname(os.path.dirname(cur_exe))
        if os.path.isdir(parent_root):
            for ver in ("Blender 5.0", "Blender 4.4", "Blender 4.3", "Blender 4.2", "Blender 4.1"):
                exe = os.path.join(parent_root, ver, "blender.exe")
                if os.path.isfile(exe) and exe not in candidates:
                    candidates.append(exe)

    return candidates[0] if candidates else None


def _import_skp_via_py311_bridge(
    context,
    skp_filepath: str,
    relink_textures: bool,
    remove_skp_cameras: bool,
    custom_helper_exe: str = "",
):
    """Decodes .skp via bundled SketchUpAPI.dll in a background Py3.11 Blender worker and appends cleanly into Blender 5.2+."""
    helper_exe = _find_py311_blender_exe(custom_helper_exe)
    if not helper_exe:
        py_ver = f"{sys.version_info.major}.{sys.version_info.minor}"
        raise RuntimeError(
            f"Blender {bpy.app.version_string} uses Python {py_ver}, while Trimble's SketchUpAPI binary is built for Python 3.11. "
            f"Please keep Blender 5.0 (or 4.2–4.4) installed at C:\\Program Files\\Blender Foundation\\Blender 5.0\\blender.exe "
            f"or set Helper Blender Path in the Archviz SKP panel."
        )

    addon_dir = os.path.dirname(os.path.abspath(__file__))
    worker_py = os.path.join(addon_dir, "skp_bridge_worker.py")
    if not os.path.isfile(worker_py):
        raise RuntimeError(f"Bridge worker script missing: {worker_py}")

    tmp_fd, tmp_blend = tempfile.mkstemp(suffix=".blend", prefix="archviz_skp_bridge_")
    os.close(tmp_fd)
    try:
        cmd = [
            helper_exe,
            "--background",
            "--factory-startup",
            "--python",
            worker_py,
            "--",
            skp_filepath,
            tmp_blend,
            "1" if relink_textures else "0",
            "1" if remove_skp_cameras else "0",
        ]
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=240,
            creationflags=creationflags,
        )
        if proc.returncode != 0 or not os.path.isfile(tmp_blend) or os.path.getsize(tmp_blend) < 1024:
            tail = (proc.stderr or proc.stdout or "").strip()[-400:]
            raise RuntimeError(f"SketchUp bridge worker failed (exit {proc.returncode}): {tail}")

        # Append all objects cleanly into a new Collection in the active Blender 5.2 scene!
        base_name = os.path.splitext(os.path.basename(skp_filepath))[0]
        target_col = bpy.data.collections.new(f"SKP_{base_name}")
        context.scene.collection.children.link(target_col)

        before_objs = set(bpy.data.objects)
        before_mats = set(bpy.data.materials)

        with bpy.data.libraries.load(tmp_blend, link=False) as (data_from, data_to):
            data_to.objects = list(data_from.objects)

        appended_objs = []
        for obj in data_to.objects:
            if obj is not None:
                target_col.objects.link(obj)
                appended_objs.append(obj)

        new_objs = [o for o in bpy.data.objects if o not in before_objs] or appended_objs
        new_mats = [m for m in bpy.data.materials if m not in before_mats]
        return new_objs, new_mats
    finally:
        if os.path.exists(tmp_blend):
            try:
                os.remove(tmp_blend)
            except Exception:
                pass


def _load_skp_core():
    """Safely load the bundled official SketchUpAPI importer module (direct in-process on Python 3.11)."""
    global _DLL_DIR_HANDLE, _SKP_MODULE
    if _SKP_MODULE is not None:
        return _SKP_MODULE

    addon_dir = os.path.dirname(os.path.abspath(__file__))
    skp_core_dir = os.path.join(addon_dir, "skp_core")
    if not os.path.isdir(skp_core_dir):
        raise RuntimeError(f"Bundled skp_core folder missing at: {skp_core_dir}")

    if hasattr(os, "add_dll_directory") and _DLL_DIR_HANDLE is None:
        _DLL_DIR_HANDLE = os.add_dll_directory(skp_core_dir)

    if skp_core_dir not in sys.path:
        sys.path.insert(0, skp_core_dir)

    import importlib.util

    init_py = os.path.join(skp_core_dir, "__init__.py")
    spec = importlib.util.spec_from_file_location("archviz_skp_core", init_py, submodule_search_locations=[skp_core_dir])
    if spec is None or spec.loader is None:
        raise RuntimeError("Could not create module spec for bundled skp_core")
    mod = importlib.util.module_from_spec(spec)
    sys.modules["archviz_skp_core"] = mod
    spec.loader.exec_module(mod)
    _SKP_MODULE = mod
    return mod


class _FakeSkpPrefs:
    camera_far_plane = 250.0
    draw_bounds = 1000


class _PrefsProxy:
    def __init__(self, real_prefs):
        self._real = real_prefs
        self.addons = {
            "archviz_skp_core": types.SimpleNamespace(preferences=_FakeSkpPrefs()),
            "sketchup_importer": types.SimpleNamespace(preferences=_FakeSkpPrefs()),
        }

    def __getattr__(self, item):
        return getattr(self._real, item)


class _ContextProxy:
    def __init__(self, real_ctx):
        self._real = real_ctx
        self.preferences = _PrefsProxy(real_ctx.preferences)

    def __getattr__(self, item):
        return getattr(self._real, item)


# ---------------------------------------------------------------------------
# Geometry Grounding & Normal Cleanup Helpers
# ---------------------------------------------------------------------------

def _ground_and_center_objects(objs):
    """Centers the imported building's vertex-weighted core at XY=(0,0) and rests floor bottom at Z=0."""
    mesh_objs = [o for o in objs if o.type == "MESH" and o.data and len(o.data.polygons) > 0]
    if not mesh_objs:
        return

    samples = []
    min_z = float("inf")
    total_w = 0.0
    for obj in mesh_objs:
        verts = len(obj.data.vertices)
        if verts < 4:
            continue
        corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        xs = [c.x for c in corners]
        ys = [c.y for c in corners]
        zs = [c.z for c in corners]
        span_xy = max(max(xs) - min(xs), max(ys) - min(ys))
        span_z = max(zs) - min(zs)
        min_z = min(min_z, min(zs))
        if span_xy > 45.0 and span_z < 3.5:
            continue
        w = float(min(verts, 25000))
        samples.append(((min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, w))
        total_w += w

    if not samples or not (min_z < float("inf")):
        return

    def w_median(pairs):
        pairs.sort(key=lambda t: t[0])
        acc = 0.0
        half = total_w * 0.5
        for val, w in pairs:
            acc += w
            if acc >= half:
                return val
        return pairs[len(pairs) // 2][0]

    cx = w_median([(s[0], s[2]) for s in samples])
    cy = w_median([(s[1], s[2]) for s in samples])
    offset = Vector((-cx, -cy, -min_z))

    # Move only top-level objects so parent/child hierarchies stay intact
    obj_set = set(objs)
    for obj in objs:
        if obj.parent is None or obj.parent not in obj_set:
            obj.location = obj.location + offset


def _clean_base_url(url: str) -> str:
    return (url or "http://127.0.0.1:5182").strip().rstrip("/")


def _export_archviz_glb(filepath: str, use_selection: bool, apply_modifiers: bool):
    """Exports a clean offline-ready GLB with all Principled PBR maps for Archviz Studio Pro."""
    kwargs = {
        "filepath": filepath,
        "export_format": "GLB",
        "use_selection": use_selection,
        "use_visible": not use_selection,
        "export_apply": apply_modifiers,
        "export_yup": True,
        "export_texcoords": True,
        "export_normals": True,
        "export_tangents": True,
        "export_materials": "EXPORT",
        "export_image_format": "JPEG",
        "export_image_quality": 85,
        "export_cameras": False,
        "export_lights": False,
        "export_draco_mesh_compression_enable": False,
    }
    op_rna = bpy.ops.export_scene.gltf.get_rna_type()
    valid_keys = {p.identifier for p in op_rna.properties}
    filtered = {k: v for k, v in kwargs.items() if k in valid_keys}
    bpy.ops.export_scene.gltf(**filtered)


def _send_glb_to_studio(base_url: str, mode: str, name: str, glb_path: str, category: str = "Shop Fitting", save_to_library: bool = True):
    with open(glb_path, "rb") as f:
        data = f.read()
    params = {"mode": mode, "name": name}
    if mode == "mesh":
        params["category"] = category or "Imported"
        params["saveToLibrary"] = "1" if save_to_library else "0"
    qs = urllib.parse.urlencode(params)
    endpoint = f"{base_url}/api/blender-bridge/upload?{qs}"
    req = urllib.request.Request(
        endpoint,
        data=data,
        headers={"Content-Type": "model/gltf-binary"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


# ---------------------------------------------------------------------------
# Scene Properties
# ---------------------------------------------------------------------------

class ArchvizSkpProps(bpy.types.PropertyGroup):
    server_url: bpy.props.StringProperty(
        name="Studio URL",
        description="Running Archviz Studio Pro URL (default http://127.0.0.1:5182)",
        default="http://127.0.0.1:5182",
    )
    asset_name: bpy.props.StringProperty(
        name="Asset Name",
        description="Custom name when sending to Archviz Studio Pro (leave blank to auto-name)",
        default="",
    )
    library_category: bpy.props.EnumProperty(
        name="Library Category",
        description="Category in Archviz Studio Pro Model Library where this object will be saved",
        items=[
            ("Shop Fitting", "Shop Fitting", "Retail displays, counters, shelving & shop fitting fixtures"),
            ("Living", "Living", "Living room & lounge furniture"),
            ("Bedroom", "Bedroom", "Beds & bedroom furniture"),
            ("Appliances", "Appliances", "Kitchen & home appliances"),
            ("Plants", "Plants", "Indoor & outdoor plants"),
            ("Trees", "Trees", "Landscape trees"),
            ("Rocks", "Rocks", "Landscape rocks & boulders"),
            ("Tech", "Screens / Tech", "TVs, monitors & electronics"),
            ("Office", "Office", "Desks, office chairs & workspace"),
            ("Corporate", "Corporate", "Commercial & reception fixtures"),
            ("Windows", "Windows", "Architectural windows"),
            ("Doors", "Doors", "Architectural doors"),
            ("Imported", "Imported", "General imported models"),
        ],
        default="Shop Fitting",
    )
    save_to_library: bpy.props.BoolProperty(
        name="Save Permanently in App Library",
        description="Keep this object permanently in Archviz Studio Pro's Model Library across restarts",
        default=True,
    )
    add_micro_bump: bpy.props.BoolProperty(
        name="Generate PBR Micro-Bump & Roughness",
        description="Derive realistic surface roughness maps & micro-bump relief from diffuse textures",
        default=True,
    )
    setup_lighting: bpy.props.BoolProperty(
        name="Apply Archviz Nishita Sky + AgX",
        description="Automatically configure physical sun sky, AgX Filmic tone mapping & viewport shadows",
        default=True,
    )
    center_on_ground: bpy.props.BoolProperty(
        name="Center & Ground on Z = 0",
        description="Center the building core at XY=(0,0) and snap the lowest floor cleanly to Z=0",
        default=True,
    )
    max_texture_size: bpy.props.EnumProperty(
        name="Max Texture Size",
        description="Cap huge SketchUp textures for fast viewport & GLB export",
        items=[
            ("0", "Original (No Resize)", "Keep original image dimensions"),
            ("2048", "2048 px (High — Recommended)", "Ideal balance of crisp detail & fast GLB export"),
            ("1024", "1024 px (Lightweight)", "Compact GLB size for fast Archviz Studio Pro loading"),
        ],
        default="2048",
    )
    apply_modifiers: bpy.props.BoolProperty(
        name="Apply Modifiers on Export",
        description="Bake modifiers when sending/exporting to Archviz Studio Pro",
        default=True,
    )
    helper_blender_exe: bpy.props.StringProperty(
        name="Py3.11 Helper Blender",
        description="Auto-detected Blender 5.0/4.x executable used automatically on Blender 5.1/5.2+ (Python 3.13)",
        subtype="FILE_PATH",
        default="",
    )
    status_text: bpy.props.StringProperty(
        name="Status",
        default="Ready — Import any .SKP or upgrade materials to AAA PBR!",
    )


# ---------------------------------------------------------------------------
# Operators
# ---------------------------------------------------------------------------

class IMPORT_SCENE_OT_archviz_skp_aaa(bpy.types.Operator, ImportHelper):
    bl_idname = "import_scene.archviz_skp_aaa"
    bl_label = "Import SketchUp AAA PBR (.skp)"
    bl_description = "Import a SketchUp (.skp) file, relink textures, and automatically upgrade all materials to Triple-AAA PBR"
    bl_options = {"REGISTER", "UNDO"}

    filename_ext = ".skp"
    filter_glob: bpy.props.StringProperty(default="*.skp", options={"HIDDEN"})

    relink_textures: bpy.props.BoolProperty(
        name="Auto-Relink Sibling Texture Folders",
        description="Automatically search Texture/ folders beside the .skp file and relink missing maps",
        default=True,
    )
    upgrade_pbr: bpy.props.BoolProperty(
        name="Upgrade All Materials to Triple-AAA PBR",
        description="Build full Principled BSDF node trees with roughness, bump, glass transmission, metals & sheen",
        default=True,
    )
    add_micro_bump: bpy.props.BoolProperty(
        name="Derive Roughness & Micro-Bump Relief",
        description="Generate realistic specular roughness variation and bump detail from diffuse maps",
        default=True,
    )
    setup_lighting: bpy.props.BoolProperty(
        name="Setup Archviz Nishita Sky + AgX Lighting",
        description="Configure Nishita daylight sky, sun key light, and AgX Filmic color management",
        default=True,
    )
    center_on_ground: bpy.props.BoolProperty(
        name="Center Building & Ground at Z = 0",
        description="Snap imported building core to world origin & Z = 0",
        default=True,
    )
    remove_skp_cameras: bpy.props.BoolProperty(
        name="Clean SketchUp Helper Cameras",
        description="Remove imported SketchUp viewport cameras so Blender stays clean",
        default=True,
    )
    max_texture_size: bpy.props.EnumProperty(
        name="Max Texture Size",
        items=[
            ("0", "Original", "Keep full resolution"),
            ("2048", "2048 px (Recommended)", "Crisp 2K textures"),
            ("1024", "1024 px (Fast / Compact)", "Fast viewport & small GLB"),
        ],
        default="2048",
    )

    def execute(self, context):
        filepath = bpy.path.abspath(self.filepath)
        if not os.path.isfile(filepath):
            self.report({"ERROR"}, f"SketchUp file not found: {filepath}")
            return {"CANCELLED"}

        props = getattr(context.scene, "archviz_skp", None)
        used_bridge = False
        relinked = 0

        if _has_matching_native_pyd():
            try:
                skp_mod = _load_skp_core()
            except Exception as exc:
                self.report({"ERROR"}, f"Could not load bundled SketchUpAPI: {exc}")
                return {"CANCELLED"}

            before_objs = set(bpy.data.objects)
            before_mats = set(bpy.data.materials)

            try:
                importer = skp_mod.SceneImporter()
                importer.set_filename(filepath)
                ctx_proxy = _ContextProxy(context)
                importer.load(
                    ctx_proxy,
                    filepath=filepath,
                    import_scene="",
                    scenes_as_camera=False,
                    import_camera=not self.remove_skp_cameras,
                    reuse_material=True,
                    dedub_only=False,
                    reuse_existing_groups=False,
                    max_instance=50,
                    dedub_type="VERTEX",
                )
            except Exception as exc:
                self.report({"ERROR"}, f"SketchUp import failed: {exc}")
                return {"CANCELLED"}

            new_objs = [o for o in bpy.data.objects if o not in before_objs]
            new_mats = [m for m in bpy.data.materials if m not in before_mats]

            # Remove empty meshes or unwanted cameras
            for obj in list(new_objs):
                if obj.type == "MESH" and (not obj.data or len(obj.data.polygons) == 0):
                    bpy.data.objects.remove(obj, do_unlink=True)
                    new_objs.remove(obj)
                elif self.remove_skp_cameras and obj.type == "CAMERA":
                    bpy.data.objects.remove(obj, do_unlink=True)
                    new_objs.remove(obj)

            # Relink sibling Texture folders
            relinked = pbr_upgrader.relink_sibling_textures(filepath) if self.relink_textures else 0
        else:
            # Automatic Cross-Python Bridge for Blender 5.1 / 5.2+ (Python 3.13+)!
            used_bridge = True
            try:
                custom_exe = props.helper_blender_exe if props else ""
                new_objs, new_mats = _import_skp_via_py311_bridge(
                    context,
                    filepath,
                    relink_textures=self.relink_textures,
                    remove_skp_cameras=self.remove_skp_cameras,
                    custom_helper_exe=custom_exe,
                )
            except Exception as exc:
                self.report({"ERROR"}, f"SketchUp import failed: {exc}")
                return {"CANCELLED"}

        # Optimize oversized textures
        max_px = int(self.max_texture_size)
        resized = pbr_upgrader.optimize_scene_textures(max_px) if max_px > 0 else 0

        # Upgrade all imported materials to Triple-AAA Principled BSDF PBR!
        mat_counts = {}
        if self.upgrade_pbr:
            mats_to_upgrade = new_mats if new_mats else list(bpy.data.materials)
            mat_counts = pbr_upgrader.upgrade_materials_collection(mats_to_upgrade, add_micro_bump=self.add_micro_bump)

        # Center & ground cleanly on Z = 0
        if self.center_on_ground and new_objs:
            _ground_and_center_objects(new_objs)

        # Apply Archviz Studio Lighting (Nishita Sky + AgX)
        if self.setup_lighting:
            pbr_upgrader.setup_archviz_studio_lighting(context.scene)

        # Switch viewport to Material Preview so the user immediately sees their AAA PBR scene!
        if context.screen:
            for area in context.screen.areas:
                if area.type == "VIEW_3D":
                    for space in area.spaces:
                        if space.type == "VIEW_3D" and space.shading.type == "SOLID":
                            space.shading.type = "MATERIAL"
                            if hasattr(space.shading, "use_scene_lights"):
                                space.shading.use_scene_lights = True
                            if hasattr(space.shading, "use_scene_world"):
                                space.shading.use_scene_world = True

        # Store nice default asset name
        base_name = os.path.splitext(os.path.basename(filepath))[0]
        total_mats = sum(mat_counts.values())
        msg = (
            f"Imported '{base_name}' ({len(new_objs)} objects, {total_mats} AAA PBR mats"
            f"{', Py3.11 bridge' if used_bridge else ''}"
            f"{f', {relinked} relinked' if relinked else ''}"
            f"{f', {resized} optimized' if resized else ''})"
        )
        if props:
            props.asset_name = base_name
            props.status_text = msg

        self.report({"INFO"}, msg)
        return {"FINISHED"}


class ARCHVIZ_SKP_OT_upgrade_materials(bpy.types.Operator):
    bl_idname = "archviz_skp.upgrade_materials"
    bl_label = "Upgrade Materials to Triple-AAA PBR"
    bl_description = "Convert SketchUp materials into fully functional Principled BSDF PBR node trees"
    bl_options = {"REGISTER", "UNDO"}

    selected_only: bpy.props.BoolProperty(name="Selected Objects Only", default=False)

    def execute(self, context):
        props = context.scene.archviz_skp
        if self.selected_only:
            mats = []
            for o in context.selected_objects:
                if o.type == "MESH" and o.data:
                    mats.extend([m for m in o.data.materials if m])
        else:
            mats = list(bpy.data.materials)

        if not mats:
            self.report({"WARNING"}, "No materials found to upgrade.")
            return {"CANCELLED"}

        counts = pbr_upgrader.upgrade_materials_collection(mats, add_micro_bump=props.add_micro_bump)
        total = sum(counts.values())
        summary = ", ".join(f"{k}:{v}" for k, v in sorted(counts.items(), key=lambda x: -x[1])[:5])
        props.status_text = f"Upgraded {total} PBR materials ({summary})"
        self.report({"INFO"}, props.status_text)
        return {"FINISHED"}


class ARCHVIZ_SKP_OT_setup_lighting(bpy.types.Operator):
    bl_idname = "archviz_skp.setup_lighting"
    bl_label = "Apply Archviz Studio Lighting (Nishita + AgX)"
    bl_description = "Configure physical Nishita sun sky, AgX Filmic color management, and EEVEE raytracing"
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context):
        pbr_upgrader.setup_archviz_studio_lighting(context.scene)
        context.scene.archviz_skp.status_text = "Applied Archviz Nishita Sky + AgX Studio Lighting!"
        self.report({"INFO"}, context.scene.archviz_skp.status_text)
        return {"FINISHED"}


class ARCHVIZ_SKP_OT_ground_and_normals(bpy.types.Operator):
    bl_idname = "archviz_skp.ground_and_normals"
    bl_label = "Center on Ground (Z=0) & Fix Double-Sided"
    bl_description = "Center building core on XY=(0,0), ground at Z=0, and ensure SketchUp materials render cleanly on both sides"
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context):
        objs = list(context.selected_objects) if context.selected_objects else list(context.scene.objects)
        _ground_and_center_objects(objs)
        for mat in bpy.data.materials:
            if hasattr(mat, "use_backface_culling"):
                mat.use_backface_culling = False
        context.scene.archviz_skp.status_text = "Grounded scene cleanly at Z = 0!"
        self.report({"INFO"}, context.scene.archviz_skp.status_text)
        return {"FINISHED"}


class ARCHVIZ_SKP_OT_ping_studio(bpy.types.Operator):
    bl_idname = "archviz_skp.ping_studio"
    bl_label = "Test Archviz Studio Pro Connection"
    bl_description = "Check if Archviz Studio Pro is listening on localhost:5182"

    def execute(self, context):
        props = context.scene.archviz_skp
        base = _clean_base_url(props.server_url)
        try:
            with urllib.request.urlopen(f"{base}/api/blender-bridge/ping", timeout=5) as resp:
                info = json.loads(resp.read().decode("utf-8"))
                props.status_text = f"Connected to Archviz Studio Pro ({info.get('clients', 0)} active)"
                self.report({"INFO"}, props.status_text)
        except Exception as exc:
            props.status_text = f"Studio offline at {base}"
            self.report({"ERROR"}, f"Could not reach Archviz Studio Pro at {base}: {exc}")
        return {"FINISHED"}


class ARCHVIZ_SKP_OT_send_to_studio(bpy.types.Operator):
    bl_idname = "archviz_skp.send_to_studio"
    bl_label = "Send to Archviz Studio Pro"
    bl_description = "Export as Triple-AAA PBR .GLB and push live into Archviz Studio Pro"

    mode: bpy.props.EnumProperty(
        items=[
            ("building", "Full Building", "Send all visible objects as a Building"),
            ("mesh", "Selected Mesh(es)", "Send selected object(s) to the Model Library"),
        ],
        default="building",
    )

    def execute(self, context):
        props = context.scene.archviz_skp
        use_sel = self.mode == "mesh"
        if use_sel and not [o for o in context.selected_objects if o.type in {"MESH", "EMPTY", "CURVE"}]:
            self.report({"WARNING"}, "Select at least one mesh to send to the Model Library.")
            return {"CANCELLED"}

        max_px = int(props.max_texture_size)
        if max_px > 0:
            pbr_upgrader.optimize_scene_textures(max_px)

        base = _clean_base_url(props.server_url)
        default_name = (
            (context.active_object.name if (use_sel and context.active_object) else "")
            or (os.path.splitext(os.path.basename(bpy.data.filepath))[0] if bpy.data.filepath else "")
            or "SketchUp_AAA_Scene"
        )
        name = (props.asset_name or default_name).strip()

        tmp_fd, tmp_path = tempfile.mkstemp(suffix=".glb", prefix="archviz_skp_")
        os.close(tmp_fd)
        try:
            _export_archviz_glb(tmp_path, use_selection=use_sel, apply_modifiers=props.apply_modifiers)
            res = _send_glb_to_studio(base, self.mode, name, tmp_path, props.library_category, props.save_to_library)
            mb = res.get("sizeBytes", 0) / (1024 * 1024)
            props.status_text = (
                f"Saved '{name}' → {props.library_category} ({mb:.2f} MB)!"
                if use_sel
                else f"Sent '{name}' ({mb:.2f} MB) to Archviz Studio Pro!"
            )
            self.report({"INFO"}, props.status_text)
            return {"FINISHED"}
        except Exception as exc:
            props.status_text = f"Send failed: {exc}"
            self.report({"ERROR"}, f"Failed to send to Archviz Studio Pro ({base}): {exc}")
            return {"CANCELLED"}
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)


class ARCHVIZ_SKP_OT_export_glb(bpy.types.Operator, ExportHelper):
    bl_idname = "archviz_skp.export_glb"
    bl_label = "Export Archviz Studio Pro (.glb)"
    bl_description = "Save an offline-ready Triple-AAA PBR .GLB file for Archviz Studio Pro"

    filename_ext = ".glb"
    filter_glob: bpy.props.StringProperty(default="*.glb", options={"HIDDEN"})
    use_selection: bpy.props.BoolProperty(name="Selected Objects Only", default=False)

    def execute(self, context):
        props = context.scene.archviz_skp
        max_px = int(props.max_texture_size)
        if max_px > 0:
            pbr_upgrader.optimize_scene_textures(max_px)
        _export_archviz_glb(self.filepath, use_selection=self.use_selection, apply_modifiers=props.apply_modifiers)
        mb = os.path.getsize(self.filepath) / (1024 * 1024) if os.path.isfile(self.filepath) else 0.0
        props.status_text = f"Exported {os.path.basename(self.filepath)} ({mb:.2f} MB)"
        self.report({"INFO"}, props.status_text)
        return {"FINISHED"}


# ---------------------------------------------------------------------------
# 3D Viewport N-Panel ("Archviz SKP")
# ---------------------------------------------------------------------------

class VIEW3D_PT_archviz_skp_panel(bpy.types.Panel):
    bl_label = "Archviz SKP → AAA PBR"
    bl_idname = "VIEW3D_PT_archviz_skp_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Archviz SKP"

    def draw(self, context):
        layout = self.layout
        props = context.scene.archviz_skp

        # 1. Direct SketchUp Import
        box = layout.box()
        box.label(text="1. Direct SketchUp (.skp) Import", icon="IMPORT")
        row = box.row()
        row.scale_y = 1.4
        row.operator("import_scene.archviz_skp_aaa", text="Import .SKP → AAA PBR", icon="FILE_3D")

        # 2. AAA PBR Material & Studio Look Upgrader
        box2 = layout.box()
        box2.label(text="2. Triple-AAA PBR & Scene Polish", icon="MATERIAL")
        box2.prop(props, "add_micro_bump")
        box2.prop(props, "max_texture_size")
        col = box2.column(align=True)
        op_all = col.operator("archviz_skp.upgrade_materials", text="Upgrade ALL Scene Materials to PBR", icon="SHADING_RENDERED")
        op_all.selected_only = False
        op_sel = col.operator("archviz_skp.upgrade_materials", text="Upgrade Selected Materials to PBR", icon="NODE_MATERIAL")
        op_sel.selected_only = True
        col.separator()
        col.operator("archviz_skp.setup_lighting", text="Apply Nishita Sky + AgX Lighting", icon="LIGHT_SUN")
        col.operator("archviz_skp.ground_and_normals", text="Center & Ground Scene (Z = 0)", icon="GRID")

        # 3. Send Directly to Archviz Studio Pro
        box3 = layout.box()
        box3.label(text="3. Send to Archviz Studio Pro", icon="EXPORT")
        box3.prop(props, "server_url")
        box3.prop(props, "asset_name")
        box3.prop(props, "library_category")
        box3.prop(props, "save_to_library")
        box3.prop(props, "apply_modifiers")
        box3.operator("archviz_skp.ping_studio", text="Test Studio Connection", icon="LINKED")

        send_col = box3.column(align=True)
        send_col.scale_y = 1.25
        op_b = send_col.operator("archviz_skp.send_to_studio", text="Send Building → Archviz Studio Pro", icon="HOME")
        op_b.mode = "building"
        op_m = send_col.operator("archviz_skp.send_to_studio", text="Send Selected → Model Library", icon="OBJECT_DATA")
        op_m.mode = "mesh"

        box3.operator("archviz_skp.export_glb", text="Export Offline .GLB...", icon="FILE_TICK")

        # Status Footer
        st_box = layout.box()
        st_box.label(text=props.status_text, icon="INFO")


def _menu_func_import(self, context):
    self.layout.operator(IMPORT_SCENE_OT_archviz_skp_aaa.bl_idname, text="SketchUp AAA PBR (.skp)")


_CLASSES = (
    ArchvizSkpProps,
    IMPORT_SCENE_OT_archviz_skp_aaa,
    ARCHVIZ_SKP_OT_upgrade_materials,
    ARCHVIZ_SKP_OT_setup_lighting,
    ARCHVIZ_SKP_OT_ground_and_normals,
    ARCHVIZ_SKP_OT_ping_studio,
    ARCHVIZ_SKP_OT_send_to_studio,
    ARCHVIZ_SKP_OT_export_glb,
    VIEW3D_PT_archviz_skp_panel,
)


def register():
    for cls in _CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.archviz_skp = bpy.props.PointerProperty(type=ArchvizSkpProps)
    bpy.types.TOPBAR_MT_file_import.append(_menu_func_import)


def unregister():
    bpy.types.TOPBAR_MT_file_import.remove(_menu_func_import)
    if hasattr(bpy.types.Scene, "archviz_skp"):
        del bpy.types.Scene.archviz_skp
    for cls in reversed(_CLASSES):
        bpy.utils.unregister_class(cls)
