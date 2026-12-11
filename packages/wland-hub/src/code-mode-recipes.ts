/**
 * Progressive Discovery App Recipes & Tool Use Examples for Hi0 Code Mode.
 *
 * Inspired by Cloudflare Code Mode `search` and Anthropic Tool Use Examples:
 * Never bloat upfront MCP prompts with per-app guides — return concise,
 * immediately runnable Python/JS recipes on demand when `hi0_search(query)` matches.
 */

export interface CodeModeRecipe {
  id: string;
  title: string;
  keywords: readonly string[];
  summary: string;
  language: 'python' | 'javascript';
  example: string;
}

export const CODE_MODE_RECIPES: readonly CodeModeRecipe[] = [
  {
    id: 'hybrid_3d_blender_studio',
    title: 'Hybrid 3D Studio App (Resident Blender 5.1 + 120 FPS WebGL2 PBR Viewport)',
    keywords: [
      '3d',
      'blender',
      'cad',
      'stl',
      'glb',
      'gltf',
      'studio',
      'hybrid',
      'present',
      'parametric',
      'print',
      'lamp',
      'stand',
      'case',
      'holder',
      '建模',
      '模型',
      '支架',
      '灯',
      '打印',
      '工作室',
      '交互',
      '混合',
    ],
    summary:
      'For ANY 3D modeling, parametric CAD, or 3D-printable design request: NEVER hand-code an HTTPServer. Call `hi0.studio.serve_blender(name, port, builder_code, initial_state=...)` with a clean `build_scene(bpy, bmesh, state, ctx)` function. Conventions: 1.0 = 1000mm, table floor Z=0, front faces -Y. `ctx` methods: `ctx.make_mat(name, rgb, metallic=0.1, roughness=0.4, alpha=1.0, emission=None, emission_strength=0.0, texture="walnut"|"brass"|"ceramic"|path)`, `ctx.link_mesh(name, bm, mat, smooth=True, split_deg=35.0, bevel_mm=0.0, bevel_segs=4, solidify_mm=0.0)`, `ctx.import_model(path, center_on_floor=True)`, `ctx.set_metrics([...])`, `ctx.set_subtitle(...)`, `ctx.set_stl_objects([names])` (exclude non-printable preview props from STL). Built-in action button IDs: `cycles_render`, `export_stl`, `open_blender_gui`. Pair with `hi0_present(layout="studio_3d", imagePath=res["previewPath"], modelPath=res["glbPath"], backend={"port": port, "healthPath": "/health", "modelPath": "/api/model", "actionPath": "/api/action"}, controls=[...], files=res["files"])`.',
    language: 'python',
    example: `builder_code = '''
def build_scene(bpy, bmesh, state, ctx):
    width = float(state.get("width_mm", 78)) / 1000.0
    angle = math.radians(float(state.get("angle_deg", 62)))
    wall = float(state.get("wall_mm", 4.0)) / 1000.0
    finish = state.get("finish", "walnut")
    pal = {
        "walnut": ((0.36, 0.21, 0.12), 0.04, 0.48, "walnut"),
        "brass":  ((0.82, 0.65, 0.34), 0.94, 0.22, "brass"),
        "ivory":  ((0.92, 0.89, 0.84), 0.02, 0.44, "ceramic"),
        "matte":  ((0.10, 0.11, 0.13), 0.25, 0.42, "brass"),
    }.get(finish, ((0.36, 0.21, 0.12), 0.04, 0.48, "walnut"))
    mat = ctx.make_mat("BodyMat", pal[0], metallic=pal[1], roughness=pal[2], texture=pal[3])

    # Build clean parametric geometry in meters (1.0 = 1000mm), Z=0 on table
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, wall * 0.5)) @ Matrix.Diagonal((width, 0.095, wall, 1.0)))
    ctx.link_mesh("BasePlate", bm, mat, bevel_mm=1.6)

    bm2 = bmesh.new()
    back_h = 0.115
    rot = Matrix.Rotation(math.pi * 0.5 - angle, 4, "X")
    bmesh.ops.create_cube(bm2, size=1.0, matrix=Matrix.Translation((0, 0.025, back_h * 0.5)) @ rot @ Matrix.Diagonal((width, wall, back_h, 1.0)))
    ctx.link_mesh("BackSupport", bm2, mat, bevel_mm=1.6)

    ctx.set_subtitle(f"Blender 5.1 · {int(width*1000)}mm · {int(math.degrees(angle))}° · {finish}")
    ctx.set_metrics([
        {"label": "Width", "value": f"{int(width*1000)} mm"},
        {"label": "Angle", "value": f"{int(math.degrees(angle))}°"},
        {"label": "Wall", "value": f"{wall*1000:.1f} mm"},
    ])
'''

hi0.phase("Start resident Blender 5.1 Studio")
res = hi0.studio.serve_blender(
    "phone-stand",
    port=8770,
    builder_code=builder_code,
    initial_state={"width_mm": 78, "angle_deg": 62, "wall_mm": 4.0, "finish": "walnut", "samples": "24"},
)
hi0.deliver(res["stlPath"], "3D Printable Model (.stl)")
hi0.deliver(res["blendPath"], "Blender Project (.blend)")
hi0.result(res)
# Next tool call -> hi0_present(layout="studio_3d", title="...", imagePath=res["previewPath"],
#   backend={"port": 8770, "healthPath": "/health", "modelPath": "/api/model", "actionPath": "/api/action"},
#   controls=[...section="design"|"material"|"light"|"render"...], state=..., metrics=res["metrics"], files=res["files"])`,
  },
  {
    id: 'hybrid_media_studio',
    title: 'Hybrid Media & Color Grading Studio (Resident Pillow/NumPy/FFmpeg/GIMP + 120 FPS Split Wipe & RGB Histogram)',
    keywords: [
      'photo',
      'image',
      'color',
      'grade',
      'grading',
      'lut',
      'retouch',
      'gimp',
      'ffmpeg',
      'filter',
      'film',
      'portrait',
      'before',
      'after',
      'crop',
      '调色',
      '修图',
      '照片',
      '滤镜',
      '胶片',
      '对比',
      '图片',
      '影棚',
    ],
    summary:
      'For ANY interactive photo retouching, film color grading, or visual before/after comparison request: call `hi0.studio.serve_media(name, port, processor_code, source_path, initial_state=...)` with a clean `process_media(img, state, ctx)` function returning a graded `PIL.Image` (uses in-RAM preview for <40ms live sliders + full-res export on `export_media` + GIMP GUI launch on `open_gimp_gui`). Pair with `hi0_present(layout="studio_media", imagePath=res["previewPath"], beforeImagePath=res["beforePath"], mediaMeta=res["mediaMeta"], backend={"port": port, "healthPath": "/health", "actionPath": "/api/action"}, controls=[...section="looks"|"color"|"detail"|"export"...], files=res["files"])` for 120 FPS interactive Before/After split-wipe curtain, live RGB histogram, crop guides, and Finder reveal.',
    language: 'python',
    example: `processor_code = '''
import numpy as np
from PIL import Image, ImageEnhance

def process_media(img, state, ctx):
    arr = np.asarray(img, dtype=np.float32) / 255.0
    exp = float(state.get("exposure", 0.0))
    temp = float(state.get("temp", 0.0))
    arr = np.clip(arr * (2.0 ** exp), 0.0, 1.0)
    arr[..., 0] = np.clip(arr[..., 0] * (1.0 + temp * 0.14), 0.0, 1.0)
    arr[..., 2] = np.clip(arr[..., 2] * (1.0 - temp * 0.14), 0.0, 1.0)
    out = Image.fromarray((arr * 255.0).astype(np.uint8), mode="RGB")
    out = ImageEnhance.Contrast(out).enhance(float(state.get("contrast", 1.08)))
    out = ImageEnhance.Color(out).enhance(float(state.get("saturation", 1.05)))
    ctx.set_subtitle(f"CineGrade · {state.get('look', 'portra')} · Exp {exp:+.2f} EV")
    return out
'''

res = hi0.studio.serve_media(
    "cine-grade",
    port=8772,
    processor_code=processor_code,
    source_path="/workspace/out/source.png",
    initial_state={"look": "portra", "exposure": 0.1, "contrast": 1.08, "saturation": 1.05, "temp": 0.15},
)
hi0.deliver(res["exportPngPath"], "Graded Full-Res Image (.png)")
hi0.result(res)
# Next tool call -> hi0_present(layout="studio_media", title="...", imagePath=res["previewPath"],
#   beforeImagePath=res["beforePath"], mediaMeta=res["mediaMeta"],
#   backend={"port": 8772, "healthPath": "/health", "actionPath": "/api/action"},
#   controls=[...section="looks"|"color"|"detail"|"export"..., buttons "export_media", "open_gimp_gui"], files=res["files"])`,
  },
  {
    id: 'hybrid_data_studio',
    title: 'Hybrid Financial & Data Studio (Resident Python/pandas/openpyxl + LibreOffice Calc + Interactive Charts & Table)',
    keywords: [
      'dashboard',
      'financial',
      'runway',
      'arr',
      'mrr',
      'saas',
      'forecast',
      'scenario',
      'sensitivity',
      'budget',
      'analytics',
      'roi',
      'cohort',
      'kpi',
      '财务',
      '预测',
      '看板',
      '测算',
      '敏感性',
      '现金流',
      '增长',
      '分析',
      '报表',
    ],
    summary:
      'For ANY interactive financial model, SaaS runway simulator, pricing/sensitivity calculator, or live analytics workbench: call `hi0.studio.serve_data(name, port, model_code, initial_state=...)` with a clean `compute_model(state, ctx)` function calling `ctx.set_metrics([...])`, `ctx.set_chart({"type":"area"|"line"|"bar"|"stacked_bar", "title":"...", "xLabels":[...], "yPrefix":"$", "series":[{"id":"...","label":"...","color":"#3b82f6","values":[...]}]})`, `ctx.set_table({"columns":[...], "rows":[...]})`, and optional `ctx.set_workbook_sheets([...])` for styled `.xlsx` + `.csv` export (`export_xlsx`) and LibreOffice Calc launch (`open_calc_gui`). Pair with `hi0_present(layout="studio_data", chart=res["chart"], table=res["table"], metrics=res["metrics"], backend={"port": port, "healthPath": "/health", "actionPath": "/api/action"}, controls=[...section="model"|"drivers"|"chart"|"export"...], files=res["files"])`.',
    language: 'python',
    example: `model_code = '''
def compute_model(state, ctx):
    arr0 = float(state.get("start_arr_k", 480)) * 1000.0
    growth = float(state.get("mom_growth", 9.0)) / 100.0
    burn = float(state.get("monthly_burn_k", 85)) * 1000.0
    cash = float(state.get("cash_k", 1800)) * 1000.0
    labels, arr_s, cash_s, rows = [], [], [], []
    arr = arr0
    for m in range(1, 25):
        arr *= (1.0 + growth)
        rev = arr / 12.0
        net = rev * 0.82 - burn
        cash = max(0.0, cash + net)
        lbl = f"M{m}"
        labels.append(lbl); arr_s.append(round(arr)); cash_s.append(round(cash))
        rows.append({"month": lbl, "arr": round(arr), "mrr": round(rev), "net_cf": round(net), "cash": round(cash)})
    ctx.set_metrics([
        {"label": "M24 ARR", "value": f"\${arr/1e6:.2f}M", "delta": f"+{(arr/arr0-1)*100:.0f}%"},
        {"label": "Ending Cash", "value": f"\${cash/1e6:.2f}M", "delta": "Default Alive" if cash > 0 else "Risk"},
    ])
    ctx.set_chart({"type": "area", "title": "24-Month ARR & Cash Projection", "xLabels": labels, "yPrefix": "$",
        "series": [{"id": "arr", "label": "ARR", "color": "#3b82f6", "values": arr_s}, {"id": "cash", "label": "Cash", "color": "#10b981", "values": cash_s}]})
    ctx.set_table({"columns": [{"key": "month", "label": "Month"}, {"key": "arr", "label": "ARR", "format": "currency"}, {"key": "net_cf", "label": "Net CF", "format": "currency"}, {"key": "cash", "label": "Cash", "format": "currency"}], "rows": rows})
'''

res = hi0.studio.serve_data("saas-runway", port=8774, model_code=model_code, initial_state={"start_arr_k": 480, "mom_growth": 9.0, "monthly_burn_k": 85, "cash_k": 1800})
hi0.deliver(res["xlsxPath"], "Financial Model (.xlsx)")
hi0.result(res)
# Next tool call -> hi0_present(layout="studio_data", title="...", chart=res["chart"], table=res["table"], metrics=res["metrics"],
#   backend={"port": 8774, "healthPath": "/health", "actionPath": "/api/action"},
#   controls=[...section="model"|"drivers"|"chart"|"export"..., buttons "export_xlsx", "open_calc_gui"], files=res["files"])`,
  },
  {
    id: 'spreadsheet_calc',
    title: 'Spreadsheets & Financial Models (LibreOffice Calc + openpyxl)',
    keywords: ['calc', 'excel', 'xlsx', 'spreadsheet', 'table', 'chart', 'formula', 'model', 'csv', '表格', '财务', '模型', '收入', '图表'],
    summary:
      'NEVER build spreadsheets cell-by-cell with mouse clicks. Generate the full styled .xlsx with real Excel formulas and embedded charts in Python (openpyxl) in 1s, launch it in libreoffice-calc to showcase on stage, and call hi0.deliver(path, title).',
    language: 'python',
    example: `import os
import openpyxl
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Font, PatternFill, Alignment

hi0.phase("Build financial model & chart")
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Revenue"
ws.append(["Channel", "Q1", "Q2", "Q3", "Q4", "Total"])
rows = [
    ["Direct", 120000, 145000, 178000, 210000],
    ["Partner", 85000, 96000, 118000, 142000],
]
for idx, r in enumerate(rows, start=2):
    ws.append(r + [f"=SUM(B{idx}:E{idx})"])

# Style header & number formats
for cell in ws[1]:
    cell.font = Font(bold=True, color="FFFFFF")
    cell.fill = PatternFill("solid", fgColor="1868C4")
    cell.alignment = Alignment(horizontal="center")

chart = BarChart()
chart.title = "Quarterly Revenue"
chart.add_data(Reference(ws, min_col=2, max_col=5, min_row=1, max_row=len(rows) + 1), titles_from_data=True)
chart.set_categories(Reference(ws, min_col=1, min_row=2, max_row=len(rows) + 1))
ws.add_chart(chart, "H2")

out_dir = os.getcwd() if os.getcwd().startswith("/host/") else "/workspace/out"
os.makedirs(out_dir, exist_ok=True)
out = os.path.join(out_dir, "channel_model.xlsx")
wb.save(out)

hi0.phase("Open workbook in LibreOffice Calc")
hi0.app.launch("libreoffice-calc", args=[out], layout="maximize")
hi0.deliver(out, "SaaS Channel Revenue Model")
hi0.result({"file": out, "rows": len(rows)})`,
  },
  {
    id: 'webpage_interactive',
    title: 'Interactive Webpages & Dashboards (Single-File HTML + Chromium)',
    keywords: ['html', 'web', 'webpage', 'dashboard', 'page', 'site', 'interactive', 'canvas', '3d', 'three', '网页', '交互', '页面', '星球', '演示'],
    summary:
      'Write a clean self-contained HTML file (inline CSS/JS or CDN), launch it in Chromium on stage to verify, and publish ONLY the final index.html via hi0.deliver(path, title) — never declare separate .css/.js or debug screenshots.',
    language: 'python',
    example: `import os
hi0.phase("Build interactive webpage")
out_dir = os.getcwd() if os.getcwd().startswith("/host/") else "/workspace/out/demo"
os.makedirs(out_dir, exist_ok=True)
out = os.path.join(out_dir, "index.html")
with open(out, "w", encoding="utf-8") as f:
    f.write("<!doctype html><html><body><h1>Interactive Demo</h1></body></html>")

hi0.phase("Preview page in Chromium")
hi0.app.launch("chromium", args=[f"file://{out}"], layout="maximize")
hi0.deliver(out, "Interactive Demo Page")
hi0.result({"url": f"file://{out}"})`,
  },
  {
    id: 'document_pdf_report',
    title: 'Reports, Markdown & PDF Export (Markdown / python-docx / LibreOffice)',
    keywords: ['report', 'pdf', 'docx', 'word', 'writer', 'markdown', 'doc', 'document', '报告', '文档', '调研', '总结'],
    summary:
      'Generate structured Markdown, HTML->PDF, or python-docx directly in Python, convert via `soffice --headless --convert-to pdf` if needed, then publish ONLY the final report file via hi0.deliver(path, title).',
    language: 'python',
    example: `import os
hi0.phase("Write analysis report")
out_dir = os.getcwd() if os.getcwd().startswith("/host/") else "/workspace/out"
os.makedirs(out_dir, exist_ok=True)
out = os.path.join(out_dir, "q3_report.md")
with open(out, "w", encoding="utf-8") as f:
    f.write("# Q3 Market Report\\n\\n## Key Findings\\n- Finding 1\\n")
hi0.deliver(out, "Q3 Market Report")
hi0.result({"file": out})`,
  },
  {
    id: 'charts_images_svg',
    title: 'Charts, Posters & Vector Diagrams (matplotlib / Pillow / SVG / Inkscape)',
    keywords: ['image', 'png', 'svg', 'diagram', 'poster', 'chart', 'plot', 'gimp', 'inkscape', 'pillow', 'matplotlib', '画图', '海报', '架构图', '图片'],
    summary:
      'Render crisp charts via matplotlib, raster edits via Pillow, or clean SVG architecture diagrams directly in Python (optionally opening in Inkscape/GIMP for stage preview), then call hi0.deliver(path, title).',
    language: 'python',
    example: `import os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

hi0.phase("Generate data chart")
fig, ax = plt.subplots(figsize=(8, 4.5), dpi=180)
ax.bar(["Q1", "Q2", "Q3", "Q4"], [120, 155, 198, 260], color="#1868C4")
ax.set_title("Quarterly Growth")
out_dir = os.getcwd() if os.getcwd().startswith("/host/") else "/workspace/out"
os.makedirs(out_dir, exist_ok=True)
out = os.path.join(out_dir, "growth_chart.png")
fig.savefig(out, bbox_inches="tight")
hi0.deliver(out, "Quarterly Growth Chart")
hi0.result({"file": out})`,
  },
  {
    id: 'gui_loop_batch',
    title: 'Multi-Step GUI & Browser Automation with Local Control Flow',
    keywords: ['browser', 'chromium', 'gui', 'click', 'form', 'scrape', 'loop', 'filter', 'observe', 'dom', '点击', '抓取', '表单', '批量'],
    summary:
      'Run observe -> filter -> conditional click/fill loops inside ONE hi0_execute script so large DOM/AT-SPI trees stay in the container and zero extra LLM round-trips are wasted.',
    language: 'javascript',
    example: `await hi0.phase("Scrape and filter page items");
await hi0.app.launch("https://example.com", { layout: "maximize" });
await hi0.ui.wait(800);
const obs = await hi0.ui.observe({ app: "chromium", maxNodes: 120 });
const links = (obs?.nodes || [])
  .filter((n) => n.role === "link" && n.name)
  .slice(0, 10)
  .map((n) => ({ ref: n.ref, name: n.name }));
return { count: links.length, links };`,
  },
];

export function searchCodeModeRecipes(query?: string, limit = 3): CodeModeRecipe[] {
  const q = (query ?? '').trim().toLowerCase();
  if (!q) {
    return CODE_MODE_RECIPES.slice(0, Math.min(limit, 2));
  }
  const tokens = q.split(/[\s,./_-]+/).filter(Boolean);
  const scored = CODE_MODE_RECIPES.map((recipe) => {
    let score = 0;
    const hay = `${recipe.id} ${recipe.title} ${recipe.summary} ${recipe.keywords.join(' ')}`.toLowerCase();
    if (hay.includes(q)) score += 6;
    for (const tok of tokens) {
      if (recipe.keywords.some((kw) => kw.toLowerCase() === tok)) score += 5;
      else if (recipe.keywords.some((kw) => kw.toLowerCase().includes(tok) || tok.includes(kw.toLowerCase()))) score += 3;
      else if (hay.includes(tok)) score += 1;
    }
    return { recipe, score };
  });

  const hits = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.recipe);

  return hits.length > 0 ? hits : CODE_MODE_RECIPES.slice(0, 1);
}
