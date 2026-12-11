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
