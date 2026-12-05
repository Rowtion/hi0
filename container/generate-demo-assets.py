#!/usr/bin/env python3
"""Generate lightweight, deterministic demo assets for Hi0 Online Demo.

Zero third-party dependencies (pure Python stdlib) so it runs cleanly inside
minimal Debian containers during image build.

Outputs:
  - rainbow-cat.png   (960x640 moody starry rainbow-cat artwork for GIMP 3.0)
  - WeeklySales.xlsx  (clean OOXML workbook for LibreOffice Calc Chart + Writer)
  - hi0-demo-app/     (mini TypeScript project for VS Code edit + Takeover demo)
"""

from __future__ import annotations

import math
import os
import struct
import sys
import zipfile
import zlib


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def _clamp8(v: float) -> int:
    if v <= 0.0:
        return 0
    if v >= 255.0:
        return 255
    return int(v + 0.5)


def _hsv_to_rgb(h: float, s: float, v: float) -> tuple[float, float, float]:
    h = (h % 1.0) * 6.0
    i = int(h)
    f = h - i
    p = v * (1.0 - s)
    q = v * (1.0 - s * f)
    t = v * (1.0 - s * (1.0 - f))
    if i == 0:
        return v, t, p
    if i == 1:
        return q, v, p
    if i == 2:
        return p, v, t
    if i == 3:
        return p, q, v
    if i == 4:
        return t, p, v
    return v, p, q


def generate_rainbow_cat_png(out_path: str, width: int = 800, height: int = 520) -> None:
    """Create a charming, slightly underexposed starry rainbow-cat PNG.

    Intentionally kept ~62% bright so GIMP 3.0's Brightness-Contrast filter
    produces an unmistakable live visual transformation on screen.
    """
    cx, cy = width * 0.50, height * 0.56
    # Deterministic stars
    stars = [
        (0.11, 0.16, 2.2), (0.20, 0.28, 1.8), (0.31, 0.12, 2.5),
        (0.42, 0.18, 1.6), (0.64, 0.14, 2.4), (0.76, 0.22, 2.0),
        (0.86, 0.15, 2.3), (0.89, 0.36, 1.7), (0.14, 0.44, 1.9),
        (0.24, 0.78, 1.8), (0.79, 0.74, 2.1), (0.88, 0.62, 1.6),
    ]
    star_px = [(sx * width, sy * height, sr) for sx, sy, sr in stars]

    # Cat geometry (centered cute sitting cat silhouette + vibrant rainbow trail)
    head_x, head_y, head_r = width * 0.54, height * 0.45, 76.0
    body_x, body_y, body_rx, body_ry = width * 0.52, height * 0.67, 86.0, 96.0
    left_ear = ((head_x - 58, head_y - 38), (head_x - 66, head_y - 108), (head_x - 14, head_y - 68))
    right_ear = ((head_x + 58, head_y - 38), (head_x + 66, head_y - 108), (head_x + 14, head_y - 68))
    left_ear_in = ((head_x - 50, head_y - 46), (head_x - 56, head_y - 90), (head_x - 24, head_y - 66))
    right_ear_in = ((head_x + 50, head_y - 46), (head_x + 56, head_y - 90), (head_x + 24, head_y - 66))

    def point_in_tri(px: float, py: float, tri: tuple[tuple[float, float], tuple[float, float], tuple[float, float]]) -> bool:
        (x1, y1), (x2, y2), (x3, y3) = tri
        d1 = (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2)
        d2 = (px - x3) * (y2 - y3) - (x2 - x3) * (py - y3)
        d3 = (px - x1) * (y3 - y1) - (x3 - x1) * (py - y1)
        has_neg = (d1 < 0) or (d2 < 0) or (d3 < 0)
        has_pos = (d1 > 0) or (d2 > 0) or (d3 > 0)
        return not (has_neg and has_pos)

    rows = bytearray()
    for y in range(height):
        rows.append(0)  # PNG filter type 0 (None)
        ny = y / float(height)
        for x in range(width):
            nx = x / float(width)
            # Moody deep indigo-teal twilight background
            r = 14.0 + 18.0 * ny + 12.0 * (1.0 - abs(nx - 0.5) * 2.0)
            g = 22.0 + 26.0 * ny + 16.0 * (1.0 - abs(nx - 0.5) * 2.0)
            b = 44.0 + 38.0 * (1.0 - ny * 0.4)

            # Soft glowing rainbow arc sweeping behind the cat
            dx_arc = x - (width * 0.46)
            dy_arc = y - (height * 0.92)
            dist_arc = math.hypot(dx_arc, dy_arc)
            if 240.0 <= dist_arc <= 370.0 and y < height * 0.86:
                band = (dist_arc - 240.0) / 130.0
                # 6 crisp rainbow bands blended with twilight exposure
                rr, gg, bb = _hsv_to_rgb(band * 0.82, 0.85, 195.0)
                edge_fade = min(1.0, (dist_arc - 240.0) / 14.0, (370.0 - dist_arc) / 14.0)
                alpha = 0.62 * max(0.0, edge_fade)
                r = r * (1.0 - alpha) + rr * alpha
                g = g * (1.0 - alpha) + gg * alpha
                b = b * (1.0 - alpha) + bb * alpha

            # Horizontal pixel-wave rainbow trail from left edge into the cat
            if x < head_x - 20 and abs(y - (height * 0.58 + 14.0 * math.sin(nx * 18.0))) < 54.0:
                dy_wave = (y - (height * 0.58 + 14.0 * math.sin(nx * 18.0)) + 54.0) / 108.0
                band_idx = min(5, max(0, int(dy_wave * 6.0)))
                rr, gg, bb = _hsv_to_rgb(band_idx / 6.5, 0.88, 200.0)
                alpha = 0.72 * min(1.0, x / 90.0)
                r = r * (1.0 - alpha) + rr * alpha
                g = g * (1.0 - alpha) + gg * alpha
                b = b * (1.0 - alpha) + bb * alpha

            # Twinkling stars
            for sx, sy, sr in star_px:
                sd = math.hypot(x - sx, y - sy)
                if sd < sr * 2.4:
                    glow = math.exp(-(sd * sd) / (sr * sr * 1.4))
                    r += 165.0 * glow
                    g += 180.0 * glow
                    b += 210.0 * glow

            # Cat silhouette (body + tail + head + ears)
            in_body = ((x - body_x) / body_rx) ** 2 + ((y - body_y) / body_ry) ** 2 <= 1.0
            in_head = math.hypot(x - head_x, y - head_y) <= head_r
            in_ear = point_in_tri(x, y, left_ear) or point_in_tri(x, y, right_ear)
            # Curled tail on right side
            tail_d = abs(math.hypot(x - (body_x + 92), y - (body_y + 18)) - 44.0)
            in_tail = tail_d <= 12.0 and x >= body_x + 48 and y <= body_y + 62

            if in_body or in_head or in_ear or in_tail:
                # Warm slate-cream cat coat (dimmed slightly for GIMP brighten demo)
                coat_shade = 0.82 + 0.18 * (1.0 - (y - (head_y - 90)) / 300.0)
                r = 148.0 * coat_shade
                g = 156.0 * coat_shade
                b = 172.0 * coat_shade

                # Soft chest patch
                if ((x - body_x) / 42.0) ** 2 + ((y - (body_y + 12)) / 52.0) ** 2 <= 1.0:
                    r, g, b = 178.0, 184.0, 196.0

                # Pink inner ears
                if point_in_tri(x, y, left_ear_in) or point_in_tri(x, y, right_ear_in):
                    r, g, b = 186.0, 118.0, 136.0

                # Subtle Hi0 blue scarf around neck
                if abs(y - (head_y + 64)) <= 13.0 and abs(x - head_x) <= 68.0:
                    r, g, b = 32.0, 108.0, 206.0

            # Cat face features
            if in_head:
                # Eyes (golden amber with dark pupil & bright catchlight)
                for ex in (head_x - 27.0, head_x + 27.0):
                    ey = head_y - 4.0
                    ed = math.hypot(x - ex, y - ey)
                    if ed <= 13.5:
                        r, g, b = 212.0, 178.0, 62.0
                        if math.hypot(x - ex, y - ey) <= 7.5:
                            r, g, b = 16.0, 22.0, 32.0
                        if math.hypot(x - (ex - 3.5), y - (ey - 3.5)) <= 3.0:
                            r, g, b = 232.0, 240.0, 250.0
                # Cute nose triangle
                if abs(x - head_x) <= 7.0 and (head_y + 10) <= y <= (head_y + 19):
                    if abs(x - head_x) <= (head_y + 19 - y) * 0.85:
                        r, g, b = 204.0, 112.0, 134.0
                # Smile curves
                for sx_off in (-8.5, 8.5):
                    sd = abs(math.hypot(x - (head_x + sx_off), y - (head_y + 21.0)) - 9.0)
                    if sd <= 1.8 and y >= head_y + 21.0:
                        r, g, b = 46.0, 54.0, 68.0
                # Rosy cheeks
                for ch_x in (head_x - 42.0, head_x + 42.0):
                    cd = math.hypot((x - ch_x) / 14.0, (y - (head_y + 14.0)) / 8.0)
                    if cd <= 1.0:
                        a = 0.35 * (1.0 - cd)
                        r = r * (1.0 - a) + 218.0 * a
                        g = g * (1.0 - a) + 108.0 * a
                        b = b * (1.0 - a) + 132.0 * a

            # Whiskers
            for side in (-1.0, 1.0):
                for wy_off, slope in ((-4.0, -0.08), (5.0, 0.0), (14.0, 0.08)):
                    wx0 = head_x + side * 46.0
                    wx1 = head_x + side * 96.0
                    lo, hi = (wx0, wx1) if wx0 < wx1 else (wx1, wx0)
                    if lo <= x <= hi:
                        target_y = head_y + 12.0 + wy_off + (x - wx0) * slope * side
                        if abs(y - target_y) <= 1.4:
                            r, g, b = 188.0, 198.0, 214.0

            rows.append(_clamp8(r))
            rows.append(_clamp8(g))
            rows.append(_clamp8(b))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(rows), level=6)
    png = b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"IDAT", idat) + _png_chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(png)


def _xml_escape(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def generate_weekly_sales_xlsx(out_path: str) -> None:
    """Create a clean, standards-compliant WeeklySales.xlsx for LibreOffice Calc."""
    headers = ["Week", "Sales", "COGS", "Profit"]
    data_rows = [
        ("Week 1", 42800, 24100, 18700),
        ("Week 2", 48200, 26500, 21700),
        ("Week 3", 53900, 29400, 24500),
        ("Week 4", 51400, 28200, 23200),
        ("Week 5", 61200, 32800, 28400),
        ("Week 6", 67500, 35100, 32400),
        ("Week 7", 72400, 37600, 34800),
        ("Week 8", 79800, 40200, 39600),
    ]

    cols = ["A", "B", "C", "D"]
    sheet_rows_xml: list[str] = []

    # Row 1: header (styled bold with light blue fill via style s="1")
    header_cells = "".join(
        f'<c r="{cols[idx]}1" t="inlineStr" s="1"><is><t>{_xml_escape(h)}</t></is></c>'
        for idx, h in enumerate(headers)
    )
    sheet_rows_xml.append(f'<row r="1">{header_cells}</row>')

    # Data rows 2..9
    for row_offset, (week, sales, cogs, profit) in enumerate(data_rows, start=2):
        zebra_style = "2" if row_offset % 2 == 1 else "0"
        num_style = "4" if row_offset % 2 == 1 else "3"
        cells = (
            f'<c r="A{row_offset}" t="inlineStr" s="{zebra_style}"><is><t>{_xml_escape(week)}</t></is></c>'
            f'<c r="B{row_offset}" s="{num_style}"><v>{sales}</v></c>'
            f'<c r="C{row_offset}" s="{num_style}"><v>{cogs}</v></c>'
            f'<c r="D{row_offset}" s="{num_style}"><v>{profit}</v></c>'
        )
        sheet_rows_xml.append(f'<row r="{row_offset}">{cells}</row>')

    sheet_xml = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:D9"/>
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <selection activeCell="A1" sqref="A1:C9"/>
    </sheetView>
  </sheetViews>
  <cols>
    <col min="1" max="1" width="14" customWidth="1"/>
    <col min="2" max="4" width="14" customWidth="1"/>
  </cols>
  <sheetData>{"".join(sheet_rows_xml)}</sheetData>
</worksheet>'''

    styles_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><color rgb="FF1A2B3C"/><name val="Inter"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Inter"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1868C4"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF2F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD5DCE6"/></left>
      <right style="thin"><color rgb="FFD5DCE6"/></right>
      <top style="thin"><color rgb="FFD5DCE6"/></top>
      <bottom style="thin"><color rgb="FFD5DCE6"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>
    <xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="3" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>'''

    workbook_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Sales" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>'''

    workbook_rels = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>'''

    root_rels = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>'''

    content_types = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>'''

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)


def generate_vscode_sample_project(project_dir: str) -> None:
    """Create a crisp live-preview HTML + TypeScript sample project for VS Code <-> Chromium demo."""
    src_dir = os.path.join(project_dir, "src")
    os.makedirs(src_dir, exist_ok=True)

    with open(os.path.join(project_dir, "README.md"), "w", encoding="utf-8") as f:
        f.write(
            "# Hi0 Live Workspace\n\n"
            "Real VS Code + live Chromium preview running inside a pure-Wayland Linux container.\n"
            "Edit index.html and press Ctrl+S — Hi0 reloads Chromium live!\n"
        )

    with open(os.path.join(project_dir, "index.html"), "w", encoding="utf-8") as f:
        f.write(
            "<!DOCTYPE html>\n"
            '<html lang="en">\n'
            "<head>\n"
            '  <meta charset="UTF-8" />\n'
            "  <title>Draft App — Live Preview</title>\n"
            "  <style>\n"
            "    /* Hi0 Live Coding Demo: edit --accent or 'Draft App' and press Ctrl+S! */\n"
            "    :root { --accent: #64748b; --bg: #f4f6f9; --card: #ffffff; --ink: #0f172a; }\n"
            "    * { box-sizing: border-box; margin: 0; padding: 0; }\n"
            "    body {\n"
            "      min-height: 100vh; display: grid; place-items: center; padding: 28px;\n"
            "      font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;\n"
            "      background: radial-gradient(circle at 20% 0%, color-mix(in srgb, var(--accent) 16%, var(--bg)), var(--bg) 60%);\n"
            "      color: var(--ink);\n"
            "    }\n"
            "    .card {\n"
            "      width: min(560px, 100%); background: var(--card); border-radius: 22px;\n"
            "      padding: 32px; border: 2px solid color-mix(in srgb, var(--accent) 34%, transparent);\n"
            "      box-shadow: 0 20px 50px rgba(15, 23, 42, 0.1);\n"
            "    }\n"
            "    .badge {\n"
            "      display: inline-flex; align-items: center; gap: 8px; padding: 5px 12px;\n"
            "      border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em;\n"
            "      color: #fff; background: var(--accent); margin-bottom: 16px;\n"
            "    }\n"
            "    h1 { font-size: 32px; letter-spacing: -0.03em; margin-bottom: 10px; }\n"
            "    p { font-size: 15px; line-height: 1.6; color: #475569; margin-bottom: 22px; }\n"
            "    .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 22px; }\n"
            "    .metric { padding: 12px; border-radius: 12px; background: #f8fafc; border: 1px solid #e2e8f0; }\n"
            "    .metric b { display: block; font-size: 20px; color: var(--accent); }\n"
            "    .metric span { font-size: 11.5px; color: #64748b; }\n"
            "    .actions { display: flex; align-items: center; gap: 12px; }\n"
            "    button {\n"
            "      height: 40px; padding: 0 18px; border-radius: 11px; border: 0;\n"
            "      background: var(--accent); color: #fff; font: inherit; font-size: 14px;\n"
            "      font-weight: 600; cursor: pointer;\n"
            "    }\n"
            "    .status { font-size: 13px; font-weight: 600; color: var(--accent); }\n"
            "  </style>\n"
            "</head>\n"
            "<body>\n"
            '  <main class="card">\n'
            '    <span class="badge">LIVE PREVIEW · Draft App</span>\n'
            "    <h1>Draft App</h1>\n"
            "    <p>Running inside Hi0 pure-Wayland Linux. Edit this page in VS Code and reload Chromium to see changes instantly.</p>\n"
            '    <div class="metrics">\n'
            '      <div class="metric"><b>120 FPS</b><span>Wayland Stream</span></div>\n'
            '      <div class="metric"><b>CDP</b><span>Live DOM Control</span></div>\n'
            '      <div class="metric"><b id="accentLabel">#64748b</b><span>Theme Accent</span></div>\n'
            "    </div>\n"
            '    <div class="actions">\n'
            '      <button id="checkBtn" type="button">Run Live Check</button>\n'
            '      <span id="statusText" class="status">Ready to verify</span>\n'
            "    </div>\n"
            "  </main>\n"
            "  <script>\n"
            "    let checks = 0;\n"
            "    const btn = document.getElementById('checkBtn');\n"
            "    const status = document.getElementById('statusText');\n"
            "    btn.addEventListener('click', () => {\n"
            "      checks += 1;\n"
            "      status.textContent = '✓ Live check #' + checks + ' passed in Chromium';\n"
            "    });\n"
            "  </script>\n"
            "</body>\n"
            "</html>\n"
        )

    with open(os.path.join(src_dir, "greeting.ts"), "w", encoding="utf-8") as f:
        f.write(
            "export interface BannerConfig {\n"
            "  product: string;\n"
            "  runtime: string;\n"
            "  fps: number;\n"
            "}\n\n"
            "// Demo task: replace every 'Draft App' placeholder with 'Hi0 Live OS'\n"
            "export const BANNER: BannerConfig = {\n"
            '  product: "Draft App",\n'
            '  runtime: "Pure Wayland + CDP + AT-SPI2",\n'
            "  fps: 120,\n"
            "};\n\n"
            "export function renderBanner(cfg: BannerConfig = BANNER): string {\n"
            '  return `Welcome to ${cfg.product} — running at ${cfg.fps} FPS`;\n'
            "}\n"
        )


def main() -> None:
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "/usr/local/lib/hi0/demo-assets"
    os.makedirs(out_dir, exist_ok=True)
    generate_rainbow_cat_png(os.path.join(out_dir, "rainbow-cat.png"))
    generate_weekly_sales_xlsx(os.path.join(out_dir, "WeeklySales.xlsx"))
    generate_vscode_sample_project(os.path.join(out_dir, "hi0-demo-app"))
    print(f"[hi0-demo-assets] generated cleanly into {out_dir}")


if __name__ == "__main__":
    main()
