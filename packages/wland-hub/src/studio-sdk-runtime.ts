/**
 * Built-in Python `hi0.studio` runtime extension injected into the Hi0 Code Mode
 * Python SDK (`hi0.py`). Gives ANY external Agent a zero-boilerplate, crash-proof
 * way to launch resident HTTP backends or headless Blender 5.1 parametric 3D studios
 * wired directly to `hi0_present(layout="studio_3d", backend={port, modelPath, actionPath})`.
 */

export const HI0_PYTHON_STUDIO_SDK_SOURCE = String.raw`
import re as _hi0_re
import shutil as _hi0_shutil
import subprocess as _hi0_subprocess
import urllib.request as _hi0_urllib_req

_BLENDER_STUDIO_HARNESS = r'''#!/usr/bin/env python3
"""Auto-generated Hi0 Resident Blender 5.1 Studio Server (main-thread bpy safe)."""
import base64
import json
import math
import os
import struct
import time
import urllib.request
import zlib
from http.server import BaseHTTPRequestHandler, HTTPServer

import bmesh
import bpy
from mathutils import Matrix, Vector

STUDIO_NAME = __HI0_STUDIO_NAME__
STUDIO_PORT = __HI0_STUDIO_PORT__
OUT_DIR = "/workspace/out"
TEX_DIR = "/tmp/hi0_studio_tex"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)

GLB_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}.glb")
BLEND_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}.blend")
STL_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}.stl")
RENDER_JPG_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}-cycles.jpg")

STATE = json.loads(__HI0_INITIAL_STATE_JSON__)
INIT_SAMPLES = int(__HI0_INIT_SAMPLES__)

CACHED_GLB_B64 = ""
CACHED_STATS = {"triangles": 0, "objects": 0, "build_ms": 0.0, "glb_kb": 0.0, "dims_mm": [0, 0, 0]}
CACHED_METRICS = []
CACHED_SUBTITLE = f"Blender {bpy.app.version_string} · {STUDIO_NAME}"
STL_OBJECT_NAMES = None


def _write_png_rgb(path, width, height, rgb_bytes):
    def chunk(ctype, data):
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)
    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)
        raw.extend(rgb_bytes[y * stride:(y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def _ensure_builtin_textures():
    paths = {
        "walnut": os.path.join(TEX_DIR, "walnut.png"),
        "brass": os.path.join(TEX_DIR, "brass.png"),
        "ceramic": os.path.join(TEX_DIR, "ceramic.png"),
    }
    if all(os.path.exists(p) for p in paths.values()):
        return paths
    W = H = 128
    buf = bytearray(W * H * 3)
    for y in range(H):
        v = y / H
        for x in range(W):
            u = x / W
            wave = math.sin(v * 38.0 + math.sin(u * 6.283 * 2.0) * 1.6) * 0.5 + 0.5
            fine = math.sin(v * 110.0 + u * 6.283) * 0.06
            t = max(0.0, min(1.0, 0.78 + wave * 0.16 + fine))
            i = (y * W + x) * 3
            buf[i], buf[i + 1], buf[i + 2] = int(255 * t), int(242 * t), int(226 * t)
    _write_png_rgb(paths["walnut"], W, H, buf)

    buf2 = bytearray(W * H * 3)
    for y in range(H):
        row_seed = ((y * 2654435761) & 0xFFFF) / 65535.0
        for x in range(W):
            streak = math.sin((x / W) * 12.566 + row_seed * 6.283) * 0.045
            c = int(255 * max(0.78, min(1.0, 0.88 + (row_seed - 0.5) * 0.12 + streak)))
            i = (y * W + x) * 3
            buf2[i] = buf2[i + 1] = buf2[i + 2] = c
    _write_png_rgb(paths["brass"], W, H, buf2)

    buf3 = bytearray(W * H * 3)
    for y in range(H):
        for x in range(W):
            h = ((x * 374761393 + y * 668265263) ^ (x * y * 1274126177)) & 0xFFFF
            n = h / 65535.0
            layer = math.sin((y / H) * 6.283 * 24.0) * 0.018
            speck = -0.14 if n > 0.985 else (n - 0.5) * 0.04
            c = int(255 * max(0.70, min(1.0, 0.94 + speck + layer)))
            i = (y * W + x) * 3
            buf3[i], buf3[i + 1], buf3[i + 2] = c, int(c * 0.99), int(c * 0.97)
    _write_png_rgb(paths["ceramic"], W, H, buf3)
    return paths


class StudioContext:
    def __init__(self, tex_paths):
        self._tex_paths = tex_paths
        self.metrics = None
        self.subtitle = None
        self.stl_objects = None
        self.custom_status = None

    def make_mat(
        self,
        name,
        color,
        metallic=0.1,
        roughness=0.4,
        alpha=1.0,
        emission=None,
        emission_strength=0.0,
        texture=None,
    ):
        rgba = tuple(color) if len(color) == 4 else (color[0], color[1], color[2], 1.0)
        m = bpy.data.materials.new(name=name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Metallic"].default_value = float(metallic)
        bsdf.inputs["Roughness"].default_value = float(roughness)
        bsdf.inputs["Alpha"].default_value = float(alpha)
        if emission is not None and emission_strength > 0.0:
            er = tuple(emission) if len(emission) == 4 else (emission[0], emission[1], emission[2], 1.0)
            bsdf.inputs["Emission Color"].default_value = er
            bsdf.inputs["Emission Strength"].default_value = float(emission_strength)
        tex_path = self._tex_paths.get(texture) if texture in self._tex_paths else (texture if isinstance(texture, str) and os.path.exists(texture) else None)
        if tex_path and os.path.exists(tex_path):
            tex_node = nt.nodes.new("ShaderNodeTexImage")
            img = bpy.data.images.load(tex_path, check_existing=True)
            img.pack()
            tex_node.image = img
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs[6].default_value = rgba
            nt.links.new(tex_node.outputs["Color"], mix.inputs[7])
            nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
        return m

    def link_mesh(self, name, bm, mat, smooth=True, split_deg=35.0, bevel_mm=0.0, bevel_segs=4, solidify_mm=0.0):
        """Link a bmesh with safe Blender 5.1 modifier ordering (BEVEL/SOLIDIFY always BEFORE EDGE_SPLIT) and auto box UVs."""
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if not bm.loops.layers.uv and len(bm.faces) > 0:
            uv_layer = bm.loops.layers.uv.new("UVMap")
            for face in bm.faces:
                n = face.normal
                ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
                for loop in face.loops:
                    co = loop.vert.co
                    if az >= ax and az >= ay:
                        loop[uv_layer].uv = (co.x * 8.0, co.y * 8.0)
                    elif ax >= ay:
                        loop[uv_layer].uv = (co.y * 8.0, co.z * 8.0)
                    else:
                        loop[uv_layer].uv = (co.x * 8.0, co.z * 8.0)
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        if smooth and len(mesh.polygons) > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if mat is not None:
            obj.data.materials.append(mat)
        if solidify_mm and float(solidify_mm) > 0.0:
            sol = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
            sol.thickness = float(solidify_mm) / 1000.0
            sol.offset = -1.0
            sol.use_even_offset = True
        if bevel_mm and float(bevel_mm) > 0.0:
            bev = obj.modifiers.new(name="Bevel", type="BEVEL")
            bev.width = float(bevel_mm) / 1000.0
            bev.segments = int(bevel_segs)
            bev.limit_method = "ANGLE"
            bev.angle_limit = math.radians(30.0)
            bev.use_clamp_overlap = True
        if smooth and split_deg is not None:
            es = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
            es.use_edge_angle = True
            es.split_angle = math.radians(float(split_deg))
        return obj

    def import_model(self, path, center_on_floor=True):
        """Import an existing .glb/.gltf/.stl/.obj model into the scene."""
        ext = os.path.splitext(path)[1].lower()
        before = set(bpy.data.objects)
        if ext in (".glb", ".gltf"):
            bpy.ops.import_scene.gltf(filepath=path)
        elif ext == ".stl":
            bpy.ops.wm.stl_import(filepath=path)
        elif ext == ".obj":
            bpy.ops.wm.obj_import(filepath=path)
        else:
            raise ValueError(f"Unsupported import format: {ext}")
        imported = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
        if center_on_floor and imported:
            xs, ys, zs = [], [], []
            for o in imported:
                for corner in o.bound_box:
                    w = o.matrix_world @ Vector(corner)
                    xs.append(w.x); ys.append(w.y); zs.append(w.z)
            cx = (min(xs) + max(xs)) * 0.5
            cy = (min(ys) + max(ys)) * 0.5
            min_z = min(zs)
            for o in imported:
                o.location.x -= cx
                o.location.y -= cy
                o.location.z -= min_z
        return imported

    def set_metrics(self, items):
        self.metrics = list(items)

    def set_subtitle(self, text):
        self.subtitle = str(text)

    def set_stl_objects(self, names):
        self.stl_objects = list(names)


# ---------- User-provided build_scene(bpy, bmesh, state, ctx) ----------
__HI0_BUILDER_CODE__
# -----------------------------------------------------------------------


def _auto_setup_studio_lighting_and_camera(min_v, max_v):
    size = max_v - min_v
    center = (min_v + max_v) * 0.5
    radius = max(0.03, size.length * 0.5)

    if bpy.context.scene.camera is None:
        cam_data = bpy.data.cameras.new("Hi0StudioCam")
        cam_data.lens = 62.0
        cam_obj = bpy.data.objects.new("Hi0StudioCam", cam_data)
        bpy.context.scene.collection.objects.link(cam_obj)
        dist = radius * 3.15
        cam_loc = Vector((center.x + dist * 0.45, center.y - dist * 0.85, center.z + dist * 0.38))
        cam_obj.location = cam_loc
        cam_obj.rotation_euler = (center - cam_loc).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.camera = cam_obj

    has_lights = any(o.type == "LIGHT" for o in bpy.data.objects)
    if not has_lights:
        def add_area(name, offset, energy, sz, color):
            ld = bpy.data.lights.new(name=name, type="AREA")
            ld.energy = energy * max(0.25, (radius / 0.12) ** 2)
            ld.size = radius * sz
            ld.color = color
            lo = bpy.data.objects.new(name, ld)
            bpy.context.scene.collection.objects.link(lo)
            lo.location = center + Vector(offset) * radius
            lo.rotation_euler = (center - lo.location).to_track_quat("-Z", "Y").to_euler()
        add_area("Hi0KeySoftbox", (2.6, -2.5, 3.2), 15.0, 2.2, (1.0, 0.97, 0.94))
        add_area("Hi0CoolFill", (-3.0, -1.8, 1.8), 7.5, 2.5, (0.76, 0.87, 1.0))
        add_area("Hi0WarmRim", (-0.6, 3.0, 2.2), 11.5, 1.8, (1.0, 0.88, 0.74))

    if bpy.context.scene.world is None:
        world = bpy.data.worlds.new("Hi0StudioWorld")
        bpy.context.scene.world = world
        world.use_nodes = True
        bg = world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs["Color"].default_value = (0.018, 0.022, 0.032, 1.0)
            bg.inputs["Strength"].default_value = 0.55

    if bpy.data.objects.get("__Hi0StudioFloor") is None:
        bm_fl = bmesh.new()
        bmesh.ops.create_grid(
            bm_fl, x_segments=1, y_segments=1, size=radius * 8.0,
            matrix=Matrix.Translation((center.x, center.y, min_v.z - 0.0004)),
        )
        m_fl = bpy.data.materials.new("__Hi0StudioFloorMat")
        m_fl.use_nodes = True
        bsdf = m_fl.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (0.026, 0.030, 0.040, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.36
        mesh = bpy.data.meshes.new("__Hi0StudioFloor")
        bm_fl.to_mesh(mesh)
        bm_fl.free()
        obj = bpy.data.objects.new("__Hi0StudioFloor", mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.data.materials.append(m_fl)


def _rebuild_all():
    global CACHED_GLB_B64, CACHED_STATS, CACHED_METRICS, CACHED_SUBTITLE, STL_OBJECT_NAMES
    t0 = time.perf_counter()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    tex_paths = _ensure_builtin_textures()
    ctx = StudioContext(tex_paths)
    build_scene(bpy, bmesh, STATE, ctx)

    depsgraph = bpy.context.evaluated_depsgraph_get()
    total_tris = 0
    mesh_count = 0
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj.name == "__Hi0StudioFloor":
            continue
        mesh_count += 1
        ev = obj.evaluated_get(depsgraph)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        total_tris += len(me.loop_triangles)
        for v in me.vertices:
            w = obj.matrix_world @ v.co
            min_v.x = min(min_v.x, w.x); min_v.y = min(min_v.y, w.y); min_v.z = min(min_v.z, w.z)
            max_v.x = max(max_v.x, w.x); max_v.y = max(max_v.y, w.y); max_v.z = max(max_v.z, w.z)
        ev.to_mesh_clear()

    if min_v.x > max_v.x:
        min_v = Vector((-0.05, -0.05, 0.0))
        max_v = Vector((0.05, 0.05, 0.10))

    # Export pure product GLB BEFORE studio floor/lights
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
    )
    with open(GLB_PATH, "rb") as f:
        glb_bytes = f.read()

    _auto_setup_studio_lighting_and_camera(min_v, max_v)
    build_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    dims_mm = [
        int(round((max_v.x - min_v.x) * 1000.0)),
        int(round((max_v.y - min_v.y) * 1000.0)),
        int(round((max_v.z - min_v.z) * 1000.0)),
    ]
    CACHED_GLB_B64 = base64.b64encode(glb_bytes).decode("ascii")
    CACHED_STATS = {
        "triangles": total_tris,
        "objects": mesh_count,
        "build_ms": build_ms,
        "glb_kb": round(len(glb_bytes) / 1024.0, 1),
        "dims_mm": dims_mm,
    }
    STL_OBJECT_NAMES = ctx.stl_objects
    CACHED_METRICS = ctx.metrics if ctx.metrics is not None else [
        {"label": "Dimensions", "value": f"{dims_mm[0]}×{dims_mm[1]}×{dims_mm[2]}mm"},
        {"label": "Triangles", "value": f"{total_tris:,}"},
        {"label": "Rebuild", "value": f"{build_ms:.0f} ms"},
        {"label": "GLB Size", "value": f"{len(glb_bytes) / 1024.0:.0f} KB"},
    ]
    CACHED_SUBTITLE = ctx.subtitle or f"Blender {bpy.app.version_string} · {dims_mm[0]}×{dims_mm[1]}×{dims_mm[2]} mm"


def _save_assets():
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj.name == "__Hi0StudioFloor":
            continue
        if STL_OBJECT_NAMES is None or obj.name in STL_OBJECT_NAMES:
            obj.select_set(True)
    bpy.ops.wm.stl_export(filepath=STL_PATH, export_selected_objects=True, global_scale=1000.0)
    return os.path.getsize(BLEND_PATH), os.path.getsize(STL_PATH)


def _render_cycles(samples=20, res_x=680, res_y=460):
    t0 = time.perf_counter()
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = int(samples)
    scene.cycles.use_denoising = False  # ARM64 OIDN safe
    scene.cycles.sample_clamp_indirect = 2.5
    scene.cycles.max_bounces = 6
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 90
    scene.render.filepath = RENDER_JPG_PATH
    bpy.ops.render.render(write_still=True)
    with open(RENDER_JPG_PATH, "rb") as f:
        raw = f.read()
    return base64.b64encode(raw).decode("ascii"), round((time.perf_counter() - t0) * 1000.0, 0), len(raw)


def _list_files():
    out = []
    for p, title in [
        (STL_PATH, f"{STUDIO_NAME}.stl (3D Print mm)"),
        (GLB_PATH, f"{STUDIO_NAME}.glb (PBR 3D)"),
        (BLEND_PATH, f"{STUDIO_NAME}.blend (Blender)"),
        (RENDER_JPG_PATH, f"{STUDIO_NAME}-cycles.jpg (Cycles)"),
    ]:
        if os.path.exists(p):
            out.append({"path": p, "title": title, "sizeBytes": os.path.getsize(p)})
    return out


class _StudioHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send(self, status, obj):
        raw = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {
                "ok": True,
                "engine": f"blender-{bpy.app.version_string}",
                "studio": STUDIO_NAME,
                "stats": CACHED_STATS,
                "metrics": CACHED_METRICS,
                "subtitle": CACHED_SUBTITLE,
                "files": _list_files(),
                "paths": {
                    "glb": GLB_PATH,
                    "blend": BLEND_PATH,
                    "stl": STL_PATH,
                    "preview": RENDER_JPG_PATH,
                },
            })
            return
        if self.path == "/api/model":
            self._send(200, {"ok": True, "modelBase64": CACHED_GLB_B64, "stats": CACHED_STATS})
            return
        self._send(404, {"ok": False, "error": "Not found"})

    def do_POST(self):
        if self.path != "/api/action":
            self._send(404, {"ok": False, "error": "Not found"})
            return
        n = int(self.headers.get("Content-Length", "0") or 0)
        body = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
        vals = body.get("values") or {}
        if isinstance(vals, dict):
            STATE.update(vals)
        cid = body.get("controlId")
        val = body.get("value")
        if cid == "__restore__" and isinstance(val, dict):
            STATE.update(val)
        elif cid and cid not in ("cycles_render", "export_stl", "export_assets", "open_blender_gui"):
            STATE[cid] = val

        if cid == "cycles_render":
            spp = max(12, min(64, int(float(STATE.get("samples", 24)))))
            jpg_b64, ms, sz = _render_cycles(samples=spp, res_x=720, res_y=500)
            self._send(200, {
                "ok": True,
                "imageBase64": jpg_b64,
                "mimeType": "image/jpeg",
                "viewMode": "render",
                "subtitle": CACHED_SUBTITLE,
                "metrics": CACHED_METRICS,
                "files": _list_files(),
                "statusText": f"Blender Cycles ({spp} spp · {ms/1000.0:.1f}s · {sz//1024} KB)",
            })
            return

        if cid in ("export_stl", "export_assets"):
            b_sz, s_sz = _save_assets()
            self._send(200, {
                "ok": True,
                "subtitle": CACHED_SUBTITLE,
                "metrics": CACHED_METRICS,
                "files": _list_files(),
                "statusText": f"Exported .stl ({s_sz//1024} KB) + .blend ({b_sz//1024} KB)",
            })
            return

        if cid == "open_blender_gui":
            _save_assets()
            try:
                req = urllib.request.Request(
                    "http://127.0.0.1:48081/launch",
                    data=json.dumps({"app": "blender", "args": [BLEND_PATH]}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=5) as r:
                    _ = r.read()
                msg = f"Opened {BLEND_PATH} in Blender GUI"
            except Exception as exc:
                msg = f"Saved {BLEND_PATH} (GUI launch failed: {exc})"
            self._send(200, {"ok": True, "files": _list_files(), "statusText": msg})
            return

        _rebuild_all()
        self._send(200, {
            "ok": True,
            "modelBase64": CACHED_GLB_B64,
            "viewMode": "3d",
            "subtitle": CACHED_SUBTITLE,
            "metrics": CACHED_METRICS,
            "state": dict(STATE),
            "files": _list_files(),
            "statusText": f"Blender rebuilt {CACHED_STATS['triangles']:,} tris ({CACHED_STATS['build_ms']:.0f} ms)",
        })


if __name__ == "__main__":
    _rebuild_all()
    _save_assets()
    _render_cycles(samples=INIT_SAMPLES, res_x=640, res_y=440)
    print(f"[hi0-studio:{STUDIO_NAME}] ready on :{STUDIO_PORT} {CACHED_STATS}", flush=True)
    HTTPServer(("127.0.0.1", STUDIO_PORT), _StudioHandler).serve_forever()
'''


_MEDIA_STUDIO_HARNESS = r'''#!/usr/bin/env python3
"""Auto-generated Hi0 Resident Media & Color Grading Studio Server (Pillow/NumPy/FFmpeg/GIMP)."""
import base64
import io
import json
import math
import os
import subprocess
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

from PIL import Image, ImageEnhance, ImageFilter, ImageOps

STUDIO_NAME = __HI0_STUDIO_NAME__
STUDIO_PORT = __HI0_STUDIO_PORT__
SOURCE_PATH = __HI0_SOURCE_PATH__
PREVIEW_MAX_PX = int(__HI0_PREVIEW_MAX_PX__)
OUT_DIR = "/workspace/out"
os.makedirs(OUT_DIR, exist_ok=True)

BEFORE_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}-before.jpg")
PREVIEW_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}-graded.jpg")
EXPORT_PNG_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}-export.png")
EXPORT_JPG_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}-export.jpg")

STATE = json.loads(__HI0_INITIAL_STATE_JSON__)

FULL_SRC_IMG = None
PREVIEW_SRC_IMG = None
MEDIA_META = {"width": 0, "height": 0, "format": "JPG"}
CACHED_AFTER_B64 = ""
CACHED_BEFORE_B64 = ""
CACHED_METRICS = []
CACHED_SUBTITLE = f"Media Studio · {STUDIO_NAME}"
CACHED_STATUS = "Ready"
LAST_MS = 0.0


class MediaContext:
    def __init__(self, source_path, out_path, is_full_res=False):
        self.source_path = source_path
        self.out_path = out_path
        self.is_full_res = is_full_res
        self.metrics = None
        self.subtitle = None
        self.status = None

    def set_metrics(self, items):
        self.metrics = list(items)

    def set_subtitle(self, text):
        self.subtitle = str(text)

    def set_status(self, text):
        self.status = str(text)

    def run_cmd(self, args, timeout=30):
        return subprocess.run(args, check=True, capture_output=True, text=True, timeout=timeout)


# ---------- User-provided process_media(img, state, ctx) ----------
__HI0_PROCESSOR_CODE__
# ------------------------------------------------------------------


def _encode_jpeg_under_cap(img, max_bytes=340 * 1024, start_q=90):
    rgb = img.convert("RGB")
    q = start_q
    raw = b""
    while q >= 62:
        buf = io.BytesIO()
        rgb.save(buf, format="JPEG", quality=q, optimize=True, progressive=True)
        raw = buf.getvalue()
        if len(raw) <= max_bytes:
            break
        q -= 6
    return raw


def _init_source():
    global FULL_SRC_IMG, PREVIEW_SRC_IMG, MEDIA_META, CACHED_BEFORE_B64
    img = Image.open(SOURCE_PATH).convert("RGB")
    FULL_SRC_IMG = img
    MEDIA_META = {
        "width": img.width,
        "height": img.height,
        "format": os.path.splitext(SOURCE_PATH)[1].lstrip(".").upper() or "PNG",
    }
    prev = img.copy()
    if max(prev.width, prev.height) > PREVIEW_MAX_PX:
        prev.thumbnail((PREVIEW_MAX_PX, PREVIEW_MAX_PX), Image.Resampling.LANCZOS)
    PREVIEW_SRC_IMG = prev
    before_bytes = _encode_jpeg_under_cap(prev, max_bytes=320 * 1024, start_q=88)
    with open(BEFORE_PATH, "wb") as f:
        f.write(before_bytes)
    CACHED_BEFORE_B64 = base64.b64encode(before_bytes).decode("ascii")


def _rebuild_preview():
    global CACHED_AFTER_B64, CACHED_METRICS, CACHED_SUBTITLE, CACHED_STATUS, LAST_MS
    t0 = time.perf_counter()
    ctx = MediaContext(SOURCE_PATH, PREVIEW_PATH, is_full_res=False)
    out = process_media(PREVIEW_SRC_IMG.copy(), STATE, ctx)
    if isinstance(out, Image.Image):
        raw = _encode_jpeg_under_cap(out, max_bytes=340 * 1024, start_q=90)
        with open(PREVIEW_PATH, "wb") as f:
            f.write(raw)
    else:
        with open(PREVIEW_PATH, "rb") as f:
            raw = f.read()
    LAST_MS = round((time.perf_counter() - t0) * 1000.0, 1)
    CACHED_AFTER_B64 = base64.b64encode(raw).decode("ascii")
    CACHED_METRICS = ctx.metrics if ctx.metrics is not None else [
        {"label": "Resolution", "value": f"{MEDIA_META['width']}×{MEDIA_META['height']}"},
        {"label": "Grade Time", "value": f"{LAST_MS:.0f} ms"},
    ]
    CACHED_SUBTITLE = ctx.subtitle or f"{MEDIA_META['width']}×{MEDIA_META['height']} · {LAST_MS:.0f} ms"
    CACHED_STATUS = ctx.status or f"Graded in {LAST_MS:.0f} ms ({len(raw) // 1024} KB)"


def _export_full_res():
    t0 = time.perf_counter()
    ctx = MediaContext(SOURCE_PATH, EXPORT_PNG_PATH, is_full_res=True)
    out = process_media(FULL_SRC_IMG.copy(), STATE, ctx)
    if isinstance(out, Image.Image):
        rgb = out.convert("RGB")
        rgb.save(EXPORT_PNG_PATH, format="PNG", optimize=True)
        rgb.save(EXPORT_JPG_PATH, format="JPEG", quality=95, optimize=True)
    elif os.path.exists(EXPORT_PNG_PATH):
        Image.open(EXPORT_PNG_PATH).convert("RGB").save(EXPORT_JPG_PATH, format="JPEG", quality=95, optimize=True)
    ms = round((time.perf_counter() - t0) * 1000.0, 0)
    return os.path.getsize(EXPORT_PNG_PATH), os.path.getsize(EXPORT_JPG_PATH), ms


def _list_files():
    out = []
    for p, title in [
        (EXPORT_PNG_PATH, f"{STUDIO_NAME}-export.png (Lossless)"),
        (EXPORT_JPG_PATH, f"{STUDIO_NAME}-export.jpg (Print JPG)"),
        (PREVIEW_PATH, f"{STUDIO_NAME}-graded.jpg (Preview)"),
        (BEFORE_PATH, f"{STUDIO_NAME}-before.jpg (Original)"),
    ]:
        if os.path.exists(p):
            out.append({"path": p, "title": title, "sizeBytes": os.path.getsize(p)})
    return out


class _MediaHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send(self, status, obj):
        raw = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {
                "ok": True,
                "engine": "hi0-media-pillow",
                "studio": STUDIO_NAME,
                "mediaMeta": MEDIA_META,
                "metrics": CACHED_METRICS,
                "subtitle": CACHED_SUBTITLE,
                "files": _list_files(),
                "paths": {
                    "before": BEFORE_PATH,
                    "preview": PREVIEW_PATH,
                    "exportPng": EXPORT_PNG_PATH,
                    "exportJpg": EXPORT_JPG_PATH,
                },
            })
            return
        self._send(404, {"ok": False, "error": "Not found"})

    def do_POST(self):
        if self.path != "/api/action":
            self._send(404, {"ok": False, "error": "Not found"})
            return
        n = int(self.headers.get("Content-Length", "0") or 0)
        body = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
        vals = body.get("values") or {}
        if isinstance(vals, dict):
            STATE.update(vals)
        cid = body.get("controlId")
        val = body.get("value")
        if cid == "__restore__" and isinstance(val, dict):
            STATE.update(val)
        elif cid and cid not in ("export_media", "export_full_res", "open_gimp_gui"):
            STATE[cid] = val

        if cid in ("export_media", "export_full_res"):
            png_sz, jpg_sz, ms = _export_full_res()
            self._send(200, {
                "ok": True,
                "subtitle": CACHED_SUBTITLE,
                "metrics": CACHED_METRICS,
                "files": _list_files(),
                "statusText": f"Exported full-res PNG ({png_sz // 1024} KB) + JPG ({jpg_sz // 1024} KB) in {ms:.0f} ms",
            })
            return

        if cid == "open_gimp_gui":
            _export_full_res()
            try:
                req = urllib.request.Request(
                    "http://127.0.0.1:48081/launch",
                    data=json.dumps({"app": "gimp", "args": [EXPORT_PNG_PATH]}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=5) as r:
                    _ = r.read()
                msg = f"Opened {EXPORT_PNG_PATH} in GIMP"
            except Exception as exc:
                msg = f"Saved {EXPORT_PNG_PATH} (GIMP launch failed: {exc})"
            self._send(200, {"ok": True, "files": _list_files(), "statusText": msg})
            return

        _rebuild_preview()
        self._send(200, {
            "ok": True,
            "imageBase64": CACHED_AFTER_B64,
            "mimeType": "image/jpeg",
            "mediaMeta": MEDIA_META,
            "subtitle": CACHED_SUBTITLE,
            "metrics": CACHED_METRICS,
            "state": dict(STATE),
            "files": _list_files(),
            "statusText": CACHED_STATUS,
        })


if __name__ == "__main__":
    _init_source()
    _rebuild_preview()
    _export_full_res()
    print(f"[hi0-media-studio:{STUDIO_NAME}] ready on :{STUDIO_PORT} {MEDIA_META}", flush=True)
    HTTPServer(("127.0.0.1", STUDIO_PORT), _MediaHandler).serve_forever()
'''


_DATA_STUDIO_HARNESS = r'''#!/usr/bin/env python3
"""Auto-generated Hi0 Resident Data & Financial Model Studio Server (Python + openpyxl + LibreOffice Calc)."""
import csv
import json
import math
import os
import time
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from xml.sax.saxutils import escape as _xml_escape

STUDIO_NAME = __HI0_STUDIO_NAME__
STUDIO_PORT = __HI0_STUDIO_PORT__
OUT_DIR = "/workspace/out"
os.makedirs(OUT_DIR, exist_ok=True)

XLSX_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}.xlsx")
CSV_PATH = os.path.join(OUT_DIR, f"{STUDIO_NAME}.csv")

STATE = json.loads(__HI0_INITIAL_STATE_JSON__)

CACHED_CHART = None
CACHED_TABLE = None
CACHED_METRICS = []
CACHED_SUBTITLE = f"Data Studio · {STUDIO_NAME}"
CACHED_STATUS = "Ready"
CACHED_SHEETS = None
LAST_MS = 0.0


class DataContext:
    def __init__(self):
        self.chart = None
        self.table = None
        self.metrics = None
        self.subtitle = None
        self.status = None
        self.sheets = None

    def set_chart(self, chart_obj):
        self.chart = dict(chart_obj)

    def set_table(self, table_obj):
        self.table = dict(table_obj)

    def set_metrics(self, items):
        self.metrics = list(items)

    def set_subtitle(self, text):
        self.subtitle = str(text)

    def set_status(self, text):
        self.status = str(text)

    def set_workbook_sheets(self, sheets):
        """Optional list of {'name': str, 'headers': list, 'rows': list[list]} for styled .xlsx export."""
        self.sheets = list(sheets)


# ---------- User-provided compute_model(state, ctx) ----------
__HI0_MODEL_CODE__
# -------------------------------------------------------------


def _recompute():
    global CACHED_CHART, CACHED_TABLE, CACHED_METRICS, CACHED_SUBTITLE, CACHED_STATUS, CACHED_SHEETS, LAST_MS
    t0 = time.perf_counter()
    ctx = DataContext()
    compute_model(STATE, ctx)
    LAST_MS = round((time.perf_counter() - t0) * 1000.0, 1)
    CACHED_CHART = ctx.chart
    CACHED_TABLE = ctx.table
    CACHED_METRICS = ctx.metrics or []
    CACHED_SUBTITLE = ctx.subtitle or f"Python model · {LAST_MS:.1f} ms"
    CACHED_STATUS = ctx.status or f"Python recomputed in {LAST_MS:.1f} ms"
    CACHED_SHEETS = ctx.sheets


def _col_letter(idx):
    out = ""
    n = idx + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def _write_stdlib_xlsx(path, sheets):
    """Zero-dependency OOXML .xlsx writer fallback when openpyxl is not installed."""
    if not sheets:
        return
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zf:
        ct_overrides = [
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
        ]
        wb_sheets = []
        wb_rels = []
        for idx, sh in enumerate(sheets, start=1):
            name = _xml_escape(str(sh.get("name", f"Sheet{idx}"))[:31])
            ct_overrides.append(
                f'<Override PartName="/xl/worksheets/sheet{idx}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            )
            wb_sheets.append(f'<sheet name="{name}" sheetId="{idx}" r:id="rId{idx}"/>')
            wb_rels.append(
                f'<Relationship Id="rId{idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{idx}.xml"/>'
            )
            all_rows = []
            if sh.get("headers"):
                all_rows.append((True, list(sh["headers"])))
            for r in sh.get("rows") or []:
                all_rows.append((False, list(r)))
            xml_rows = []
            for r_idx, (is_hdr, vals) in enumerate(all_rows, start=1):
                cells = []
                for c_idx, val in enumerate(vals):
                    ref = f"{_col_letter(c_idx)}{r_idx}"
                    style_attr = ' s="1"' if is_hdr else ""
                    if val is None or val == "":
                        continue
                    if isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val):
                        cells.append(f'<c r="{ref}"{style_attr}><v>{val}</v></c>')
                    elif isinstance(val, str) and val.startswith("="):
                        cells.append(f'<c r="{ref}"{style_attr}><f>{_xml_escape(val[1:])}</f></c>')
                    else:
                        cells.append(f'<c r="{ref}" t="inlineStr"{style_attr}><is><t>{_xml_escape(str(val))}</t></is></c>')
                xml_rows.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
            sheet_xml = (
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
                f'<sheetData>{"".join(xml_rows)}</sheetData></worksheet>'
            )
            zf.writestr(f"xl/worksheets/sheet{idx}.xml", sheet_xml)
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            + "".join(ct_overrides)
            + "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f'<sheets>{"".join(wb_sheets)}</sheets></workbook>',
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(wb_rels)
            + '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            + "</Relationships>",
        )
        zf.writestr(
            "xl/styles.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFF8FAFC"/><name val="Calibri"/></font></fonts>'
            '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF141824"/></patternFill></fill></fills>'
            '<borders count="1"><border/></borders>'
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>'
            "</styleSheet>",
        )


def _save_workbook():
    # Write CSV from active table
    if CACHED_TABLE and CACHED_TABLE.get("columns"):
        cols = CACHED_TABLE["columns"]
        with open(CSV_PATH, "w", encoding="utf-8", newline="") as f:
            w = csv.writer(f)
            w.writerow([c.get("label", c["key"]) for c in cols])
            for row in CACHED_TABLE.get("rows", []):
                w.writerow([row.get(c["key"], "") for c in cols])

    sheets_to_write = CACHED_SHEETS
    if not sheets_to_write and CACHED_TABLE and CACHED_TABLE.get("columns"):
        cols = CACHED_TABLE["columns"]
        sheets_to_write = [{
            "name": "Model",
            "headers": [c.get("label", c["key"]) for c in cols],
            "rows": [[row.get(c["key"], "") for c in cols] for row in CACHED_TABLE.get("rows", [])],
        }]

    # Prefer openpyxl when installed; fall back to zero-dependency OOXML .xlsx writer
    wrote_xlsx = False
    try:
        import openpyxl
        from openpyxl.styles import Alignment, Font, PatternFill

        wb = openpyxl.Workbook()
        if sheets_to_write:
            for idx, sheet in enumerate(sheets_to_write):
                ws = wb.active if idx == 0 else wb.create_sheet()
                ws.title = str(sheet.get("name", f"Sheet{idx + 1}"))[:31]
                headers = sheet.get("headers") or []
                if headers:
                    ws.append(headers)
                    hdr_fill = PatternFill("solid", fgColor="141824")
                    hdr_font = Font(bold=True, color="F8FAFC")
                    for cell in ws[1]:
                        cell.fill = hdr_fill
                        cell.font = hdr_font
                        cell.alignment = Alignment(horizontal="center")
                    ws.freeze_panes = "A2"
                for r in sheet.get("rows") or []:
                    ws.append(list(r))
                for col_cells in ws.columns:
                    max_len = max((len(str(c.value or "")) for c in col_cells), default=8)
                    ws.column_dimensions[col_cells[0].column_letter].width = min(32, max(11, max_len + 3))
        wb.save(XLSX_PATH)
        wrote_xlsx = True
    except Exception:
        pass

    if not wrote_xlsx and sheets_to_write:
        try:
            _write_stdlib_xlsx(XLSX_PATH, sheets_to_write)
        except Exception:
            pass

    x_sz = os.path.getsize(XLSX_PATH) if os.path.exists(XLSX_PATH) else 0
    c_sz = os.path.getsize(CSV_PATH) if os.path.exists(CSV_PATH) else 0
    return x_sz, c_sz


def _list_files():
    out = []
    for p, title in [
        (XLSX_PATH, f"{STUDIO_NAME}.xlsx (Excel Model)"),
        (CSV_PATH, f"{STUDIO_NAME}.csv (Data Table)"),
    ]:
        if os.path.exists(p):
            out.append({"path": p, "title": title, "sizeBytes": os.path.getsize(p)})
    return out


class _DataHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send(self, status, obj):
        raw = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {
                "ok": True,
                "engine": "hi0-data-python",
                "studio": STUDIO_NAME,
                "chart": CACHED_CHART,
                "table": CACHED_TABLE,
                "metrics": CACHED_METRICS,
                "subtitle": CACHED_SUBTITLE,
                "files": _list_files(),
                "paths": {"xlsx": XLSX_PATH, "csv": CSV_PATH},
            })
            return
        self._send(404, {"ok": False, "error": "Not found"})

    def do_POST(self):
        if self.path != "/api/action":
            self._send(404, {"ok": False, "error": "Not found"})
            return
        n = int(self.headers.get("Content-Length", "0") or 0)
        body = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
        vals = body.get("values") or {}
        if isinstance(vals, dict):
            STATE.update(vals)
        cid = body.get("controlId")
        val = body.get("value")
        if cid == "__restore__" and isinstance(val, dict):
            STATE.update(val)
        elif cid and cid not in ("export_xlsx", "export_data", "open_calc_gui"):
            STATE[cid] = val

        if cid in ("export_xlsx", "export_data"):
            x_sz, c_sz = _save_workbook()
            self._send(200, {
                "ok": True,
                "subtitle": CACHED_SUBTITLE,
                "metrics": CACHED_METRICS,
                "files": _list_files(),
                "statusText": f"Exported .xlsx ({max(1, x_sz // 1024)} KB) + .csv ({max(1, c_sz // 1024)} KB)",
            })
            return

        if cid == "open_calc_gui":
            _save_workbook()
            try:
                req = urllib.request.Request(
                    "http://127.0.0.1:48081/launch",
                    data=json.dumps({"app": "libreoffice-calc", "args": [XLSX_PATH]}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=5) as r:
                    _ = r.read()
                msg = f"Opened {XLSX_PATH} in LibreOffice Calc"
            except Exception as exc:
                msg = f"Saved {XLSX_PATH} (Calc launch failed: {exc})"
            self._send(200, {"ok": True, "files": _list_files(), "statusText": msg})
            return

        _recompute()
        self._send(200, {
            "ok": True,
            "chart": CACHED_CHART,
            "table": CACHED_TABLE,
            "metrics": CACHED_METRICS,
            "subtitle": CACHED_SUBTITLE,
            "state": dict(STATE),
            "files": _list_files(),
            "statusText": CACHED_STATUS,
        })


if __name__ == "__main__":
    _recompute()
    _save_workbook()
    print(f"[hi0-data-studio:{STUDIO_NAME}] ready on :{STUDIO_PORT}", flush=True)
    HTTPServer(("127.0.0.1", STUDIO_PORT), _DataHandler).serve_forever()
'''


class _StudioNamespace:
    def serve_http(self, name, port, script_code, executable=None, args=None, env=None, health_timeout=45.0):
        """Write, detach, and health-verify a resident Hybrid App HTTP server inside the container."""
        safe = _hi0_re.sub(r"[^a-zA-Z0-9_-]", "-", str(name or "studio")).strip("-")[:40] or "studio"
        port_i = int(port)
        studio_dir = os.path.join("/workspace/.hi0-studios", safe)
        os.makedirs(studio_dir, exist_ok=True)
        script_path = os.path.join(studio_dir, "server.py")
        log_path = f"/tmp/hi0-studio-{safe}.log"
        with open(script_path, "w", encoding="utf-8") as f:
            f.write(script_code)

        _hi0_subprocess.run(["pkill", "-f", script_path], check=False)
        time.sleep(0.2)

        cmd = [executable or "python3"] + list(args or []) + [script_path]
        run_env = os.environ.copy()
        if env:
            run_env.update({str(k): str(v) for k, v in env.items()})
        with open(log_path, "wb") as logf:
            proc = _hi0_subprocess.Popen(
                cmd,
                stdin=_hi0_subprocess.DEVNULL,
                stdout=logf,
                stderr=logf,
                env=run_env,
                start_new_session=True,
            )

        deadline = time.time() + float(health_timeout)
        health = None
        while time.time() < deadline:
            if proc.poll() is not None:
                break
            try:
                with _hi0_urllib_req.urlopen(f"http://127.0.0.1:{port_i}/health", timeout=1.0) as r:
                    health = json.loads(r.read().decode("utf-8"))
                    break
            except Exception:
                time.sleep(0.25)

        if not health or not health.get("ok"):
            tail = ""
            try:
                with open(log_path, "r", encoding="utf-8", errors="replace") as lf:
                    tail = lf.read()[-2400:]
            except Exception:
                pass
            raise RuntimeError(f"Studio '{safe}' failed to become healthy on port {port_i}:\n{tail}")

        return {
            "ok": True,
            "name": safe,
            "port": port_i,
            "health": health,
            "scriptPath": script_path,
            "logPath": log_path,
        }

    def serve_blender(
        self,
        name,
        port,
        builder_code,
        initial_state=None,
        initial_render_samples=16,
        health_timeout=60.0,
    ):
        """Launch a resident Blender 5.1 Studio server from a concise build_scene(bpy, bmesh, state, ctx) function."""
        blender_bin = "/opt/hi0-apps/opt/blender/blender"
        if not os.path.exists(blender_bin):
            blender_bin = _hi0_shutil.which("blender") or ""
        if not blender_bin:
            raise RuntimeError(
                "Blender is not installed in this Hi0 container. Install 'app-blender' from Hi0 Store first."
            )
        safe = _hi0_re.sub(r"[^a-zA-Z0-9_-]", "-", str(name or "blender-studio")).strip("-")[:40] or "blender-studio"
        rendered = (
            _BLENDER_STUDIO_HARNESS
            .replace("__HI0_STUDIO_NAME__", json.dumps(safe))
            .replace("__HI0_STUDIO_PORT__", str(int(port)))
            .replace(
                "__HI0_INITIAL_STATE_JSON__",
                json.dumps(json.dumps(dict(initial_state or {}), ensure_ascii=False), ensure_ascii=False),
            )
            .replace("__HI0_INIT_SAMPLES__", str(int(initial_render_samples)))
            .replace("__HI0_BUILDER_CODE__", str(builder_code))
        )
        res = self.serve_http(
            safe,
            port,
            rendered,
            executable=blender_bin,
            args=["--background", "--factory-startup", "--python"],
            env={"LIBGL_ALWAYS_SOFTWARE": "1", "GALLIUM_DRIVER": "llvmpipe"},
            health_timeout=health_timeout,
        )
        health = res["health"]
        paths = health.get("paths") or {}
        return {
            "ok": True,
            "name": safe,
            "port": int(port),
            "engine": health.get("engine"),
            "stats": health.get("stats"),
            "metrics": health.get("metrics"),
            "subtitle": health.get("subtitle"),
            "files": health.get("files"),
            "previewPath": paths.get("preview"),
            "glbPath": paths.get("glb"),
            "blendPath": paths.get("blend"),
            "stlPath": paths.get("stl"),
        }

    def serve_media(
        self,
        name,
        port,
        processor_code,
        source_path,
        initial_state=None,
        preview_max_px=1200,
        health_timeout=45.0,
    ):
        """Launch a resident Media & Color Grading Studio server from a process_media(img, state, ctx) function."""
        if not source_path or not os.path.exists(source_path):
            raise RuntimeError(f"Source media file not found: {source_path}")
        py_bin = "python3"
        try:
            _hi0_subprocess.run([py_bin, "-c", "import PIL"], check=True, capture_output=True)
        except Exception:
            raise RuntimeError(
                "Pillow (PIL) is not installed in this Hi0 container. Enable the 'python-science' capability pack in Hi0 Settings/Store first."
            )
        safe = _hi0_re.sub(r"[^a-zA-Z0-9_-]", "-", str(name or "media-studio")).strip("-")[:40] or "media-studio"
        rendered = (
            _MEDIA_STUDIO_HARNESS
            .replace("__HI0_STUDIO_NAME__", json.dumps(safe))
            .replace("__HI0_STUDIO_PORT__", str(int(port)))
            .replace("__HI0_SOURCE_PATH__", json.dumps(os.path.abspath(source_path)))
            .replace("__HI0_PREVIEW_MAX_PX__", str(int(preview_max_px)))
            .replace(
                "__HI0_INITIAL_STATE_JSON__",
                json.dumps(json.dumps(dict(initial_state or {}), ensure_ascii=False), ensure_ascii=False),
            )
            .replace("__HI0_PROCESSOR_CODE__", str(processor_code))
        )
        res = self.serve_http(safe, port, rendered, executable="python3", health_timeout=health_timeout)
        health = res["health"]
        paths = health.get("paths") or {}
        return {
            "ok": True,
            "name": safe,
            "port": int(port),
            "engine": health.get("engine"),
            "mediaMeta": health.get("mediaMeta"),
            "metrics": health.get("metrics"),
            "subtitle": health.get("subtitle"),
            "files": health.get("files"),
            "beforePath": paths.get("before"),
            "previewPath": paths.get("preview"),
            "exportPngPath": paths.get("exportPng"),
            "exportJpgPath": paths.get("exportJpg"),
        }

    def serve_data(
        self,
        name,
        port,
        model_code,
        initial_state=None,
        health_timeout=30.0,
    ):
        """Launch a resident Data & Financial Modeling Studio server from a compute_model(state, ctx) function."""
        safe = _hi0_re.sub(r"[^a-zA-Z0-9_-]", "-", str(name or "data-studio")).strip("-")[:40] or "data-studio"
        rendered = (
            _DATA_STUDIO_HARNESS
            .replace("__HI0_STUDIO_NAME__", json.dumps(safe))
            .replace("__HI0_STUDIO_PORT__", str(int(port)))
            .replace(
                "__HI0_INITIAL_STATE_JSON__",
                json.dumps(json.dumps(dict(initial_state or {}), ensure_ascii=False), ensure_ascii=False),
            )
            .replace("__HI0_MODEL_CODE__", str(model_code))
        )
        res = self.serve_http(safe, port, rendered, executable="python3", health_timeout=health_timeout)
        health = res["health"]
        paths = health.get("paths") or {}
        return {
            "ok": True,
            "name": safe,
            "port": int(port),
            "engine": health.get("engine"),
            "chart": health.get("chart"),
            "table": health.get("table"),
            "metrics": health.get("metrics"),
            "subtitle": health.get("subtitle"),
            "files": health.get("files"),
            "xlsxPath": paths.get("xlsx"),
            "csvPath": paths.get("csv"),
        }


studio = _StudioNamespace()
`;
