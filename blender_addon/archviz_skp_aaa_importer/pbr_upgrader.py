"""
Archviz Studio Pro — Triple-AAA PBR Material Engine for SketchUp (.skp) Imports
Upgrades flat SketchUp materials into fully functional Principled BSDF node trees
with procedural roughness variation, micro-bump/normal relief, architectural glass
transmission/coat, metallic finishes, fabric sheen, foliage alpha/subsurface, and
clean glTF/GLB export compatibility for Archviz Studio Pro.
"""
from __future__ import annotations

import os
import math
import bpy


# ---------------------------------------------------------------------------
# Helpers for Blender 3.6 / 4.x / 5.0 Principled BSDF socket compatibility
# ---------------------------------------------------------------------------

def _set_input(node, names, value):
    if isinstance(names, str):
        names = (names,)
    for n in names:
        sock = node.inputs.get(n)
        if sock is not None:
            try:
                sock.default_value = value
            except Exception:
                pass
            return sock
    return None


def _get_input(node, names):
    if isinstance(names, str):
        names = (names,)
    for n in names:
        sock = node.inputs.get(n)
        if sock is not None:
            return sock
    return None


def _find_first_image_texture(mat) -> bpy.types.Image | None:
    """Locate the primary diffuse/albedo Image used by a SketchUp-imported material."""
    if not mat or not mat.use_nodes or not mat.node_tree:
        return None
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE" and node.image:
            return node.image
    return None


def _extract_base_color_and_alpha(mat):
    """Read existing base color & alpha before rebuilding the Principled BSDF tree."""
    rgba = (0.78, 0.78, 0.78, 1.0)
    alpha = 1.0
    if mat and mat.use_nodes and mat.node_tree:
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                bc = node.inputs.get("Base Color")
                if bc is not None and not bc.is_linked:
                    v = bc.default_value
                    rgba = (float(v[0]), float(v[1]), float(v[2]), float(v[3]) if len(v) > 3 else 1.0)
                al = node.inputs.get("Alpha")
                if al is not None and not al.is_linked:
                    alpha = float(al.default_value)
                break
            elif node.type == "BSDF_DIFFUSE":
                bc = node.inputs.get("Color")
                if bc is not None and not bc.is_linked:
                    v = bc.default_value
                    rgba = (float(v[0]), float(v[1]), float(v[2]), 1.0)
    elif mat and hasattr(mat, "diffuse_color"):
        dc = mat.diffuse_color
        rgba = (float(dc[0]), float(dc[1]), float(dc[2]), float(dc[3]) if len(dc) > 3 else 1.0)
        alpha = rgba[3]
    return rgba, alpha


def relink_sibling_textures(skp_filepath: str) -> int:
    """Search sibling/parent Texture folders next to the .skp file and relink any missing images."""
    skp_dir = os.path.dirname(os.path.abspath(skp_filepath))
    search_roots = [skp_dir]
    parent_dir = os.path.dirname(skp_dir)
    if parent_dir and parent_dir != skp_dir:
        search_roots.append(parent_dir)

    disk_textures: dict[str, str] = {}
    valid_exts = (".jpg", ".jpeg", ".png", ".webp", ".tga", ".bmp", ".tif", ".tiff")
    for root_dir in search_roots:
        if not os.path.isdir(root_dir):
            continue
        for r, _dirs, files in os.walk(root_dir):
            # Keep search fast — max 3 levels below skp_dir
            rel_depth = r[len(root_dir):].count(os.sep)
            if rel_depth > 3:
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


def optimize_scene_textures(max_size: int = 2048) -> int:
    """Downscale oversized images cleanly so viewport & GLB exports stay fast and crisp."""
    if max_size <= 0:
        return 0
    resized = 0
    for img in bpy.data.images:
        try:
            w, h = img.size[0], img.size[1]
            if w <= 0 or h <= 0:
                continue
            if w > max_size or h > max_size:
                scale = max_size / float(max(w, h))
                nw = max(64, int(round(w * scale)))
                nh = max(64, int(round(h * scale)))
                img.scale(nw, nh)
                resized += 1
        except Exception:
            pass
    return resized


# ---------------------------------------------------------------------------
# Material Classification & Full Principled BSDF Node-Graph Builder
# ---------------------------------------------------------------------------

def classify_material(name: str, alpha: float, img: bpy.types.Image | None) -> str:
    lname = (name or "").lower()
    iname = (img.name.lower() if img else "")
    comb = f"{lname} {iname}"

    def has_any(*keys):
        return any(k in comb for k in keys)

    if has_any("mirror", "guong", "chrome_mirror"):
        return "mirror"
    if has_any("water", "pool", "nuoc", "be_boi", "swimming"):
        return "water"
    if has_any("glass", "window", "glaz", "kinh", "crystal", "acrylic", "plexiglass") or alpha < 0.85:
        return "glass"
    if has_any("emiss", "light", "lamp", "led", "neon", "bulb", "glow", "screen", "tv", "monitor", "den_"):
        return "emissive"
    if has_any("leaf", "leaves", "foliage", "plant", "tree", "palm", "grass", "lawn", "hedge", "bush", "cay", "la_", "co_"):
        return "foliage"
    if has_any("chrome", "inox", "stainless", "steel", "brass", "gold", "copper", "bronze", "alum", "iron", "metal", "kim_loai", "sat"):
        return "metal"
    if has_any("marble", "granite", "porcelain", "ceramic", "tile", "terrazzo", "quartz", "da_marble", "gach"):
        return "marble_tile"
    if has_any("wood", "oak", "walnut", "teak", "parquet", "timber", "plank", "floor", "deck", "veneer", "laminate", "go_", "san"):
        return "wood"
    if has_any("concrete", "cement", "brick", "stone", "asphalt", "paver", "gravel", "stucco", "betong", "be_tong", "da_"):
        return "stone_concrete"
    if has_any("leather", "da_ghe", "suede"):
        return "leather"
    if has_any("fabric", "cloth", "curtain", "linen", "cotton", "velvet", "rug", "carpet", "sofa", "cushion", "pillow", "bed", "blanket", "vai", "rem"):
        return "fabric"
    return "plaster_matte"


def _image_has_transparency(img: bpy.types.Image | None) -> bool:
    if not img:
        return False
    fname = (img.filepath or img.name or "").lower()
    if fname.endswith((".png", ".webp", ".tga")):
        return img.depth in (32, 64, 128)
    return False


def upgrade_material_to_aaa_pbr(mat: bpy.types.Material, add_micro_bump: bool = True) -> str:
    """
    Rebuilds a SketchUp material into a clean, physically-based Principled BSDF
    node tree with calibrated roughness, bump/normal relief, coat, transmission,
    and full Blender + glTF/GLB (Archviz Studio Pro) compatibility.
    Returns the detected material category.
    """
    if not mat:
        return "skipped"

    img = _find_first_image_texture(mat)
    rgba, alpha = _extract_base_color_and_alpha(mat)
    cat = classify_material(mat.name, alpha, img)

    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    # Create clean organized node graph
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (520, 0)

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (180, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_node = None
    if img is not None:
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = img
        tex_node.location = (-480, 120)
        # Ensure sRGB color space for diffuse/albedo textures
        try:
            img.colorspace_settings.name = "sRGB"
        except Exception:
            pass
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        _set_input(bsdf, "Base Color", (rgba[0], rgba[1], rgba[2], 1.0))

    # Helper to derive realistic Roughness variation + Bump relief from the diffuse map
    def wire_derived_roughness_and_bump(r_min: float, r_max: float, bump_strength: float, bump_dist: float = 0.008, invert_rough: bool = True):
        if tex_node is None:
            _set_input(bsdf, "Roughness", (r_min + r_max) * 0.5)
            return
        bw = nt.nodes.new("ShaderNodeRGBToBW")
        bw.location = (-200, -140)
        nt.links.new(tex_node.outputs["Color"], bw.inputs["Color"])

        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.location = (-20, -110)
        mr.clamp = True
        mr.inputs["From Min"].default_value = 0.08
        mr.inputs["From Max"].default_value = 0.92
        mr.inputs["To Min"].default_value = r_max if invert_rough else r_min
        mr.inputs["To Max"].default_value = r_min if invert_rough else r_max
        nt.links.new(bw.outputs["Val"], mr.inputs["Value"])
        nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

        if add_micro_bump and bump_strength > 0.001:
            bump = nt.nodes.new("ShaderNodeBump")
            bump.location = (-20, -340)
            bump.inputs["Strength"].default_value = bump_strength
            bump.inputs["Distance"].default_value = bump_dist
            nt.links.new(bw.outputs["Val"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # Disable backface culling by default — SketchUp models frequently contain flipped faces
    if hasattr(mat, "use_backface_culling"):
        mat.use_backface_culling = False

    # Apply physically calibrated AAA presets by category
    if cat == "glass":
        if tex_node is None:
            # Subtle cool-sky architectural glazing tint
            _set_input(bsdf, "Base Color", (0.72, 0.86, 0.94, 1.0))
        _set_input(bsdf, "Metallic", 0.05)
        _set_input(bsdf, "Roughness", 0.03)
        _set_input(bsdf, "IOR", 1.52)
        _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.72)
        _set_input(bsdf, ("Transmission Weight", "Transmission"), 0.86)
        _set_input(bsdf, ("Coat Weight", "Clearcoat"), 1.0)
        _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), 0.02)
        _set_input(bsdf, "Alpha", max(0.22, min(0.42, alpha if alpha < 0.85 else 0.30)))
        if hasattr(mat, "blend_method"):
            try:
                mat.blend_method = "BLEND"
            except Exception:
                pass
        if hasattr(mat, "surface_render_method"):
            try:
                mat.surface_render_method = "BLENDED"
            except Exception:
                pass

    elif cat == "mirror":
        if tex_node is None:
            _set_input(bsdf, "Base Color", (0.94, 0.96, 0.98, 1.0))
        _set_input(bsdf, "Metallic", 1.0)
        _set_input(bsdf, "Roughness", 0.02)
        _set_input(bsdf, "IOR", 1.50)

    elif cat == "water":
        if tex_node is None:
            _set_input(bsdf, "Base Color", (0.28, 0.74, 0.84, 1.0))
        _set_input(bsdf, "Metallic", 0.0)
        _set_input(bsdf, "Roughness", 0.04)
        _set_input(bsdf, "IOR", 1.333)
        _set_input(bsdf, ("Transmission Weight", "Transmission"), 0.90)
        _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.85)
        _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), 0.02)
        _set_input(bsdf, "Alpha", 0.72)
        if add_micro_bump:
            noise = nt.nodes.new("ShaderNodeTexNoise")
            noise.location = (-260, -320)
            noise.inputs["Scale"].default_value = 18.0
            noise.inputs["Detail"].default_value = 4.0
            bump = nt.nodes.new("ShaderNodeBump")
            bump.location = (-20, -320)
            bump.inputs["Strength"].default_value = 0.08
            bump.inputs["Distance"].default_value = 0.015
            nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    elif cat == "metal":
        lname = mat.name.lower()
        is_brushed = any(k in lname for k in ("brush", "satin", "alum", "iron", "steel", "dark", "black"))
        is_chrome = any(k in lname for k in ("chrome", "inox", "polish", "mirror"))
        _set_input(bsdf, "Metallic", 0.94)
        if is_chrome:
            wire_derived_roughness_and_bump(0.05, 0.14, 0.04)
        elif is_brushed:
            wire_derived_roughness_and_bump(0.22, 0.38, 0.09)
        else:
            wire_derived_roughness_and_bump(0.14, 0.28, 0.06)

    elif cat == "wood":
        _set_input(bsdf, "Metallic", 0.0)
        _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.48)
        _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.20)
        _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), 0.24)
        wire_derived_roughness_and_bump(0.28, 0.56, 0.14, 0.006, invert_rough=True)

    elif cat == "marble_tile":
        _set_input(bsdf, "Metallic", 0.0)
        _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.58)
        _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.35)
        _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), 0.10)
        wire_derived_roughness_and_bump(0.12, 0.34, 0.12, 0.005, invert_rough=True)

    elif cat == "stone_concrete":
        _set_input(bsdf, "Metallic", 0.0)
        _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.34)
        wire_derived_roughness_and_bump(0.55, 0.86, 0.24, 0.012, invert_rough=True)

    elif cat == "leather":
        _set_input(bsdf, "Metallic", 0.0)
        _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.50)
        _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.16)
        _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), 0.32)
        wire_derived_roughness_and_bump(0.34, 0.54, 0.14, 0.005, invert_rough=True)

    elif cat == "fabric":
        _set_input(bsdf, "Metallic", 0.0)
        _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.22)
        _set_input(bsdf, ("Sheen Weight", "Sheen"), 0.45)
        _set_input(bsdf, "Sheen Roughness", 0.62)
        wire_derived_roughness_and_bump(0.78, 0.95, 0.12, 0.004, invert_rough=True)

    elif cat == "foliage":
        _set_input(bsdf, "Metallic", 0.0)
        _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.34)
        _set_input(bsdf, ("Subsurface Weight", "Subsurface"), 0.16)
        wire_derived_roughness_and_bump(0.46, 0.72, 0.10, 0.004, invert_rough=True)
        if tex_node is not None and _image_has_transparency(img):
            nt.links.new(tex_node.outputs["Alpha"], bsdf.inputs["Alpha"])
            if hasattr(mat, "blend_method"):
                try:
                    mat.blend_method = "CLIP"
                    mat.alpha_threshold = 0.45
                except Exception:
                    pass

    elif cat == "emissive":
        _set_input(bsdf, "Metallic", 0.0)
        _set_input(bsdf, "Roughness", 0.18)
        em_col = _get_input(bsdf, ("Emission Color", "Emission"))
        if em_col is not None:
            if tex_node is not None:
                nt.links.new(tex_node.outputs["Color"], em_col)
            else:
                em_col.default_value = (max(0.85, rgba[0]), max(0.80, rgba[1]), max(0.68, rgba[2]), 1.0)
        _set_input(bsdf, "Emission Strength", 2.4)

    else:
        # Clean Matte Architectural Plaster / Paint (zero plastic glare!)
        _set_input(bsdf, "Metallic", 0.0)
        _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.26)
        wire_derived_roughness_and_bump(0.74, 0.90, 0.07, 0.005, invert_rough=True)

    return cat


def upgrade_materials_collection(materials, add_micro_bump: bool = True) -> dict[str, int]:
    """Upgrade a list/iterable of Blender materials and return counts by category."""
    counts: dict[str, int] = {}
    seen = set()
    for mat in materials:
        if not mat or mat.name in seen:
            continue
        seen.add(mat.name)
        cat = upgrade_material_to_aaa_pbr(mat, add_micro_bump=add_micro_bump)
        counts[cat] = counts.get(cat, 0) + 1
    return counts


# ---------------------------------------------------------------------------
# Instant Archviz Studio Lighting & Viewport Polish (Nishita Sky + AgX)
# ---------------------------------------------------------------------------

def setup_archviz_studio_lighting(scene: bpy.types.Scene) -> None:
    """
    Configures Blender's World with a physical Nishita Sky (crisp golden-daylight sun),
    AgX Filmic color management, and clean EEVEE Next shadows/raytracing so SketchUp
    imports immediately look like an architectural showcase in Blender's viewport!
    """
    # 1. Color management: AgX (Blender 4.0+/5.0) with Filmic fallback
    vs = scene.view_settings
    for transform in ("AgX", "Filmic"):
        try:
            vs.view_transform = transform
            break
        except Exception:
            pass
    for look in ("AgX - Medium High Contrast", "AgX - Base Contrast", "Medium High Contrast", "None"):
        try:
            vs.look = look
            break
        except Exception:
            pass
    vs.exposure = 0.0

    # 2. Physical Nishita Sun & Sky World
    world = scene.world
    if world is None:
        world = bpy.data.worlds.new("Archviz_Studio_Sky")
        scene.world = world
    world.use_nodes = True
    wnt = world.node_tree
    wnt.nodes.clear()

    w_out = wnt.nodes.new("ShaderNodeOutputWorld")
    w_out.location = (380, 0)

    w_bg = wnt.nodes.new("ShaderNodeBackground")
    w_bg.location = (120, 0)
    w_bg.inputs["Strength"].default_value = 0.42

    sky = wnt.nodes.new("ShaderNodeTexSky")
    sky.location = (-180, 0)
    try:
        sky.sky_type = "NISHITA"
    except Exception:
        pass
    if hasattr(sky, "sun_disc"):
        sky.sun_disc = True
    if hasattr(sky, "sun_elevation"):
        sky.sun_elevation = math.radians(34.0)
    if hasattr(sky, "sun_rotation"):
        sky.sun_rotation = math.radians(42.0)
    if hasattr(sky, "air_density"):
        sky.air_density = 1.15
    if hasattr(sky, "dust_density"):
        sky.dust_density = 1.1

    wnt.links.new(sky.outputs["Color"], w_bg.inputs["Color"])
    wnt.links.new(w_bg.outputs["Background"], w_out.inputs["Surface"])

    # 3. Clean Architectural Sun Light (for EEVEE crisp shadows) if none exists
    has_sun = any(o.type == "LIGHT" and o.data and o.data.type == "SUN" for o in scene.objects)
    if not has_sun:
        sun_data = bpy.data.lights.new("Archviz_Sun_Key", type="SUN")
        sun_data.energy = 3.2
        sun_data.color = (1.0, 0.96, 0.90)
        if hasattr(sun_data, "angle"):
            sun_data.angle = math.radians(1.2)
        sun_obj = bpy.data.objects.new("Archviz_Sun_Key", sun_data)
        sun_obj.rotation_euler = (math.radians(52.0), math.radians(12.0), math.radians(38.0))
        scene.collection.objects.link(sun_obj)

    # 4. EEVEE Next raytracing/GTAO polish if active
    eevee = getattr(scene, "eevee", None)
    if eevee is not None:
        for attr, val in (
            ("use_raytracing", True),
            ("use_gtao", True),
            ("use_ssr", True),
            ("use_ssr_refraction", True),
        ):
            if hasattr(eevee, attr):
                try:
                    setattr(eevee, attr, val)
                except Exception:
                    pass
