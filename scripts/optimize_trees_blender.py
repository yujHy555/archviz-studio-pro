import bpy
import os

TMP_BASE = r"C:\Users\rorym\OneDrive\Desktop\ARCHVIZ_STUDIO_PRO\.tmp_trees"
OUT_BASE = r"C:\Users\rorym\OneDrive\Desktop\ARCHVIZ_STUDIO_PRO\public\assets\models"

TARGETS = [
    ("jacaranda_tree", "jacaranda_tree_1k.gltf", "jacaranda_tree_opt.glb", 0.045),
    ("tree_small_02", "tree_small_02_1k.gltf", "tree_small_02_opt.glb", 0.08),
    ("island_tree_01", "island_tree_01_1k.gltf", "island_tree_01_opt.glb", 0.12),
    ("searsia_lucida", "searsia_lucida_1k.gltf", "searsia_lucida_opt.glb", 0.22),
]

for folder, src_name, dst_name, ratio in TARGETS:
    src = os.path.join(TMP_BASE, folder, src_name)
    dst = os.path.join(OUT_BASE, folder, dst_name)
    if not os.path.exists(src):
        print(f"SKIP missing {src}")
        continue

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)

    # Ensure every leaf/foliage material keeps ALPHA MASK (CLIP) and two-sided display
    for mat in bpy.data.materials:
        lname = mat.name.lower()
        has_alpha = any(k in lname for k in ['leaf', 'leaves', 'foliage', 'blossom', 'flower', 'branch', 'twig', 'bush'])
        if mat.use_nodes:
            for node in mat.node_tree.nodes:
                if node.type == 'BSDF_PRINCIPLED':
                    alpha_inp = node.inputs.get('Alpha')
                    if alpha_inp and alpha_inp.is_linked:
                        has_alpha = True
        if has_alpha:
            try:
                mat.blend_method = 'CLIP'
                mat.alpha_threshold = 0.45
            except Exception:
                pass
            mat.use_backface_culling = False

    # Decimate high-poly meshes cleanly while preserving UV leaf cards!
    for obj in list(bpy.data.objects):
        if obj.type != 'MESH':
            continue
        poly_count = len(obj.data.polygons)
        if poly_count > 6000:
            bpy.context.view_layer.objects.active = obj
            mod = obj.modifiers.new(name="OptDecimate", type='DECIMATE')
            mod.ratio = max(0.03, min(1.0, ratio if poly_count > 40000 else ratio * 2.2))
            mod.use_collapse_triangulate = True
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception as e:
                print(f"Decimate warn on {obj.name}: {e}")

    os.makedirs(os.path.dirname(dst), exist_ok=True)
    # CRITICAL: export_image_format='AUTO' keeps PNG alpha channels intact for all leaf textures!
    bpy.ops.export_scene.gltf(
        filepath=dst,
        export_format='GLB',
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format='AUTO',
        export_materials='EXPORT',
        export_texcoords=True,
        export_normals=True,
    )
    sz_mb = os.path.getsize(dst) / (1024 * 1024)
    print(f"ALPHA-PRESERVED TREE OK: {dst_name} -> {sz_mb:.2f} MB")
