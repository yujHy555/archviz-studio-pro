bl_info = {
    "name": "Archviz Studio Pro — Live Bridge",
    "author": "Archviz Studio Pro",
    "version": (1, 0, 0),
    "blender": (3, 6, 0),
    "location": "View3D > Sidebar (N) > Archviz Pro",
    "description": "One-click export/send full buildings or selected meshes with all PBR materials & textures directly to Archviz Studio Pro.",
    "category": "Import-Export",
}

import os
import json
import tempfile
import urllib.request
import urllib.parse
import urllib.error
import bpy
from mathutils import Vector


class ArchvizBridgeProps(bpy.types.PropertyGroup):
    server_url: bpy.props.StringProperty(
        name="Studio URL",
        description="Running Archviz Studio Pro URL (default http://localhost:5182)",
        default="http://localhost:5182",
    )
    asset_name: bpy.props.StringProperty(
        name="Name",
        description="Custom label for the sent building or mesh (leave blank to auto-name)",
        default="",
    )
    library_category: bpy.props.EnumProperty(
        name="Library Category",
        description="Category in Archviz Studio Pro Model Library where this object will be saved",
        items=[
            ("PlantFactory", "PlantFactory", "PlantFactory procedural vegetation, grass clumps, shrubs & trees"),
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
    apply_modifiers: bpy.props.BoolProperty(
        name="Apply Modifiers",
        description="Apply all non-destructive modifiers before export",
        default=True,
    )
    use_draco: bpy.props.BoolProperty(
        name="Draco Mesh Compression",
        description="Compress geometry for faster transfer and lighter web performance",
        default=False,
    )
    recenter_mesh: bpy.props.BoolProperty(
        name="Recenter Mesh Pivot (Floor Center)",
        description="Temporarily move selected mesh(es) bottom-center to origin so placement snaps cleanly onto 3D surfaces",
        default=True,
    )
    status_text: bpy.props.StringProperty(
        name="Status",
        default="Ready — Start Archviz Studio Pro on localhost:5182",
    )


def _clean_base_url(url: str) -> str:
    return (url or "http://localhost:5182").strip().rstrip("/")


def _export_glb_compat(filepath: str, use_selection: bool, apply_modifiers: bool, use_draco: bool):
    """Exports GLB with all Principled BSDF PBR materials, textures, normals, roughness, UV2 & tangents across Blender 3.6 / 4.x / 5.0."""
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
        "export_image_format": "AUTO",
        "export_cameras": False,
        "export_lights": False,
        "export_draco_mesh_compression_enable": use_draco,
    }
    # Filter to only arguments supported by the user's installed Blender glTF exporter version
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
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


class ARCHVIZ_OT_ping_studio(bpy.types.Operator):
    bl_idname = "archviz.ping_studio"
    bl_label = "Test Connection"
    bl_description = "Verify connection to a running Archviz Studio Pro window"

    def execute(self, context):
        props = context.scene.archviz_bridge
        base = _clean_base_url(props.server_url)
        try:
            with urllib.request.urlopen(f"{base}/api/blender-bridge/ping", timeout=5) as resp:
                info = json.loads(resp.read().decode("utf-8"))
                clients = info.get("clients", 0)
                props.status_text = f"Connected! ({clients} studio tab{'s' if clients != 1 else ''} active)"
                self.report({"INFO"}, props.status_text)
        except Exception as exc:
            props.status_text = f"Offline: {exc}"
            self.report({"ERROR"}, f"Could not reach Archviz Studio Pro at {base}: {exc}")
        return {"FINISHED"}


class ARCHVIZ_OT_send_building(bpy.types.Operator):
    bl_idname = "archviz.send_building"
    bl_label = "Send Full Building to Archviz Studio Pro"
    bl_description = "Export all visible architectural meshes with all PBR materials & textures directly into Archviz Studio Pro"

    def execute(self, context):
        props = context.scene.archviz_bridge
        base = _clean_base_url(props.server_url)
        blend_name = os.path.splitext(os.path.basename(bpy.data.filepath))[0] if bpy.data.filepath else "Blender_Building"
        name = (props.asset_name or blend_name or "Blender_Building").strip()

        tmp_fd, tmp_path = tempfile.mkstemp(suffix=".glb", prefix="archviz_bldg_")
        os.close(tmp_fd)
        try:
            _export_glb_compat(tmp_path, use_selection=False, apply_modifiers=props.apply_modifiers, use_draco=props.use_draco)
            res = _send_glb_to_studio(base, "building", name, tmp_path)
            mb = res.get("sizeBytes", 0) / (1024 * 1024)
            props.status_text = f"Sent Building '{name}' ({mb:.2f} MB)!"
            self.report({"INFO"}, props.status_text)
            return {"FINISHED"}
        except Exception as exc:
            props.status_text = f"Send failed: {exc}"
            self.report({"ERROR"}, f"Failed to send building to {base}: {exc}")
            return {"CANCELLED"}
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)


class ARCHVIZ_OT_send_selected_mesh(bpy.types.Operator):
    bl_idname = "archviz.send_selected_mesh"
    bl_label = "Send Selected Mesh(es) to Archviz Studio Pro"
    bl_description = "Export only the selected object(s) with all PBR materials & textures into Archviz Studio Pro for instant placement"

    def execute(self, context):
        props = context.scene.archviz_bridge
        selected = [o for o in context.selected_objects if o.type in {"MESH", "EMPTY", "CURVE", "SURFACE"}]
        if not selected:
            self.report({"WARNING"}, "Select at least one mesh in Blender first.")
            return {"CANCELLED"}

        base = _clean_base_url(props.server_url)
        active = context.active_object or selected[0]
        name = (props.asset_name or active.name or "Blender_Mesh").strip()

        # Optional temporary bottom-center recentering so dropped props snap cleanly onto 3D surfaces
        saved_locs = {}
        if props.recenter_mesh:
            min_x = min_y = min_z = float("inf")
            max_x = max_y = float("-inf")
            for obj in selected:
                if obj.type == "MESH" and obj.bound_box:
                    for corner in obj.bound_box:
                        wc = obj.matrix_world @ Vector(corner)
                        min_x = min(min_x, wc.x)
                        max_x = max(max_x, wc.x)
                        min_y = min(min_y, wc.y)
                        max_y = max(max_y, wc.y)
                        min_z = min(min_z, wc.z)
            if min_x != float("inf"):
                offset = Vector(((min_x + max_x) * 0.5, (min_y + max_y) * 0.5, min_z))
                roots = [o for o in selected if o.parent not in selected]
                for r in roots:
                    saved_locs[r] = r.location.copy()
                    r.location = r.location - offset
                context.view_layer.update()

        tmp_fd, tmp_path = tempfile.mkstemp(suffix=".glb", prefix="archviz_mesh_")
        os.close(tmp_fd)
        try:
            _export_glb_compat(tmp_path, use_selection=True, apply_modifiers=props.apply_modifiers, use_draco=props.use_draco)
            res = _send_glb_to_studio(base, "mesh", name, tmp_path, props.library_category, props.save_to_library)
            mb = res.get("sizeBytes", 0) / (1024 * 1024)
            props.status_text = f"Saved '{name}' → {props.library_category} ({mb:.2f} MB)!"
            self.report({"INFO"}, props.status_text)
            return {"FINISHED"}
        except Exception as exc:
            props.status_text = f"Send failed: {exc}"
            self.report({"ERROR"}, f"Failed to send mesh to {base}: {exc}")
            return {"CANCELLED"}
        finally:
            for obj, loc in saved_locs.items():
                obj.location = loc
            if saved_locs:
                context.view_layer.update()
            if os.path.exists(tmp_path):
                os.remove(tmp_path)


class ARCHVIZ_OT_export_glb_file(bpy.types.Operator):
    bl_idname = "archviz.export_glb_file"
    bl_label = "Save .GLB Package to Disk"
    bl_description = "Export an Archviz Studio Pro compatible .GLB file with all PBR materials for offline or Vercel import"

    filepath: bpy.props.StringProperty(subtype="FILE_PATH", default="archviz_export.glb")
    selected_only: bpy.props.BoolProperty(name="Selected Only", default=False)

    def invoke(self, context, event):
        context.window_manager.fileselect_add(self)
        return {"RUNNING_MODAL"}

    def execute(self, context):
        props = context.scene.archviz_bridge
        out_path = self.filepath if self.filepath.lower().endswith(".glb") else self.filepath + ".glb"
        _export_glb_compat(out_path, use_selection=self.selected_only, apply_modifiers=props.apply_modifiers, use_draco=props.use_draco)
        props.status_text = f"Exported {os.path.basename(out_path)}"
        self.report({"INFO"}, props.status_text)
        return {"FINISHED"}


class ARCHVIZ_PT_bridge_panel(bpy.types.Panel):
    bl_label = "Archviz Studio Pro Bridge"
    bl_idname = "ARCHVIZ_PT_bridge_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Archviz Pro"

    def draw(self, context):
        layout = self.layout
        props = context.scene.archviz_bridge

        box = layout.box()
        box.label(text="Live Studio Connection", icon="LINKED")
        box.prop(props, "server_url")
        box.operator("archviz.ping_studio", icon="FILE_REFRESH")

        box2 = layout.box()
        box2.label(text="Export Options (All PBR Materials)", icon="MATERIAL")
        box2.prop(props, "asset_name")
        box2.prop(props, "library_category")
        box2.prop(props, "save_to_library")
        box2.prop(props, "apply_modifiers")
        box2.prop(props, "recenter_mesh")
        box2.prop(props, "use_draco")

        col = layout.column(align=True)
        col.scale_y = 1.35
        col.operator("archviz.send_building", icon="HOME")
        col.separator(factor=0.4)
        col.operator("archviz.send_selected_mesh", icon="MESH_CUBE")

        layout.separator()
        row = layout.row(align=True)
        op_b = row.operator("archviz.export_glb_file", text="Save Building .GLB", icon="EXPORT")
        op_b.selected_only = False
        op_m = row.operator("archviz.export_glb_file", text="Save Mesh .GLB", icon="EXPORT")
        op_m.selected_only = True

        status_box = layout.box()
        status_box.label(text=props.status_text, icon="INFO")


classes = (
    ArchvizBridgeProps,
    ARCHVIZ_OT_ping_studio,
    ARCHVIZ_OT_send_building,
    ARCHVIZ_OT_send_selected_mesh,
    ARCHVIZ_OT_export_glb_file,
    ARCHVIZ_PT_bridge_panel,
)


def register():
    for cls in classes:
        bpy.utils.register_class(cls)
    bpy.types.Scene.archviz_bridge = bpy.props.PointerProperty(type=ArchvizBridgeProps)


def unregister():
    del bpy.types.Scene.archviz_bridge
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
