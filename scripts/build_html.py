#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把说课稿 / 逐字稿 Markdown 渲染成一张可直接打开、可打印的 HTML 预览页。

用法:
    python build_html.py <输入.md> [输出.html]

依赖:  markdown (pip install markdown)
设计:  不联网、不引外部字体与脚本；浅色纸面风格；支持打印为 A4。
"""
import sys
import re
from pathlib import Path

try:
    import markdown
except ImportError:
    raise SystemExit("需要 markdown 库: pip install markdown")

TEMPLATE = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<style>
  :root {{
    --ink: #1c1c1e; --muted: #6b6f76; --line: #e4e2dc; --paper: #fffefb;
    --accent: #1f6f5c; --accent-soft: #eaf3ef; --warm: #f6f2e8;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0; background: #f0eee8; color: var(--ink);
    font-family: "Noto Serif SC", "Songti SC", "SimSun", "Microsoft YaHei", serif;
    line-height: 1.9; font-size: 16.5px;
  }}
  .page {{
    max-width: 860px; margin: 28px auto 60px; background: var(--paper);
    padding: 56px 64px 70px; box-shadow: 0 2px 18px rgba(0,0,0,.08);
    border-radius: 3px;
  }}
  .toolbar {{
    max-width: 860px; margin: 18px auto 0; display: flex; gap: 10px;
    justify-content: flex-end;
  }}
  .toolbar button {{
    border: 1px solid var(--line); background: #fff; color: var(--ink);
    padding: 6px 14px; border-radius: 6px; cursor: pointer; font-size: 13px;
  }}
  .toolbar button:hover {{ background: var(--accent-soft); border-color: var(--accent); }}
  h1 {{
    font-size: 30px; line-height: 1.35; margin: 0 0 6px; letter-spacing: .5px;
    padding-bottom: 14px; border-bottom: 2px solid var(--accent);
  }}
  h2 {{
    font-size: 21px; margin: 42px 0 12px; padding-left: 12px;
    border-left: 5px solid var(--accent); line-height: 1.4;
  }}
  h3 {{ font-size: 17.5px; margin: 24px 0 8px; color: #14503f; }}
  p {{ margin: 10px 0; text-align: justify; }}
  strong {{ color: #124; }}
  blockquote {{
    margin: 14px 0; padding: 10px 16px; background: var(--warm);
    border-left: 3px solid #c9a227; color: #555; font-size: 14px;
  }}
  blockquote p {{ margin: 0; }}
  hr {{ border: 0; border-top: 1px dashed var(--line); margin: 34px 0; }}
  table {{ border-collapse: collapse; width: 100%; margin: 16px 0; font-size: 14.5px; }}
  th, td {{ border: 1px solid var(--line); padding: 8px 10px; text-align: left; vertical-align: top; }}
  th {{ background: var(--accent-soft); font-weight: 600; }}
  pre {{
    background: #fbf8f1; border: 1px solid var(--line); border-radius: 6px;
    padding: 16px 18px; overflow-x: auto; line-height: 1.75;
    font-family: "Cascadia Mono", Consolas, "Microsoft YaHei", monospace; font-size: 14.5px;
  }}
  code {{ font-family: Consolas, "Microsoft YaHei", monospace; }}
  ul, ol {{ padding-left: 1.6em; }}
  li {{ margin: 4px 0; }}
  /* 信息块：把开头的【…】行渲染成卡片 */
  .meta {{
    display: grid; grid-template-columns: auto 1fr; gap: 2px 10px;
    background: var(--accent-soft); border-radius: 8px; padding: 14px 18px;
    font-size: 13.5px; color: #234; margin: 16px 0 6px;
  }}
  .meta .k {{ color: var(--accent); font-weight: 600; white-space: nowrap; }}
  .hint {{ font-size: 12px; color: var(--muted); text-align: right; margin-top: 8px; }}
  @media print {{
    body {{ background: #fff; font-size: 12pt; }}
    .page {{ box-shadow: none; margin: 0; padding: 0; max-width: none; }}
    .toolbar {{ display: none; }}
    h2 {{ page-break-after: avoid; }}
    pre, table, blockquote {{ page-break-inside: avoid; }}
  }}
  @media (max-width: 720px) {{
    .page {{ padding: 26px 18px 40px; margin: 12px; }}
    body {{ font-size: 15.5px; }}
    h1 {{ font-size: 24px; }}
  }}
</style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()">打印 / 导出 PDF</button>
  </div>
  <article class="page" id="doc">
{body}
  </article>
  <div class="page hint" style="box-shadow:none;background:transparent;padding-top:0;">
    本页由 Markdown 自动渲染 · 说课稿为 AI 辅助整理，请教师核对教材与实验细节后使用
  </div>
</body>
</html>
"""


def extract_meta(md_text: str):
    """把开头的【键】值行抽出来，单独渲染成卡片。返回 (meta_dict, 剩余md)。"""
    meta, rest = [], []
    in_head = True
    for ln in md_text.splitlines():
        s = ln.strip()
        if in_head and s.startswith("【"):
            parts = re.findall(r"【([^】]+)】\s*([^【]*)", s)
            for k, v in parts:
                if v.strip():
                    meta.append((k.strip(), v.strip().rstrip("　 ")))
        elif in_head and (s == "" or s.startswith("#") or s.startswith(">") or s.startswith("---")):
            rest.append(ln)
        else:
            in_head = False
            rest.append(ln)
    return meta, "\n".join(rest)


def main():
    if len(sys.argv) < 2:
        raise SystemExit("用法: python build_html.py <输入.md> [输出.html]")
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else src.with_suffix(".html")
    md_text = src.read_text(encoding="utf-8")

    title = src.stem
    for ln in md_text.splitlines():
        if ln.startswith("# "):
            title = ln[2:].strip()
            break

    meta, body_md = extract_meta(md_text)
    body = markdown.markdown(body_md, extensions=["tables", "fenced_code", "sane_lists"])

    if meta:
        import html as _html
        def bold(s):
            s = _html.escape(s)
            return re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
        rows = "".join(f'<div class="k">【{k}】</div><div>{bold(v)}</div>' for k, v in meta)
        meta_html = f'<div class="meta">{rows}</div>\n'
        # 把信息块放在标题（h1）之后，而不是之前
        m = re.match(r"(\s*<h1>.*?</h1>\s*)", body, flags=re.S)
        body = (m.group(1) + meta_html + body[m.end():]) if m else (meta_html + body)

    html = TEMPLATE.format(title=title, body=body)
    dst.write_text(html, encoding="utf-8")
    print(f"OK -> {dst}  ({dst.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
