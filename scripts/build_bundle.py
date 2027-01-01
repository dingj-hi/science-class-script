# -*- coding: utf-8 -*-
"""把 SKILL.md 与 references/*.md 合并成一个单文件合集。

用途：给只支持「粘贴指令 / 上传一个文件」的 AI 应用（网页版对话、智能体平台、
知识库）用。任何支持 Skill / Rules / AGENTS.md 的客户端不需要这个文件，直接用
SKILL.md + references/ 目录即可。

用法：
    python scripts/build_bundle.py
输出：
    bundle/science-class-script.bundle.md
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "bundle" / "science-class-script.bundle.md"

HEADER = """<!-- 小学科学 · 说课稿 / 上课逐字稿 —— 单文件版（All-in-One） -->

# 使用说明（先读这段）

这是一个「小学科学说课稿 / 上课逐字稿」生成助手的完整说明书。整份文件分两部分：

- **第一部分**：工作规则（原 SKILL.md，含触发场景、六步工作流、红线）
- **第二部分**：随附参考资料（原 references/ 目录，7 份：稿型模板、课标要点、教材索引、安全话术、迷思库、合规边界、资料缺口）

> **真实教材数据不在这份合集里**：每课一份「课时数据卡」放在仓库 `data/lessons/`（当前只收录教科版小学科学 五年级上册 28 课，覆盖说明见 `data/README.md`）。
> 写五上某一课时，把那一课的数据卡（如 `1.2-怎样放得更大.md`）和本合集一起交给 AI；没有数据卡，就按规则里「未收录」的降级写法处理，**不得编造单元名、页码与课文原句**。

使用方式：把整份文件作为**指令 / 知识文件 / 附件**交给任意 AI，然后直接说
「五年级上册 研究放大镜，给我一份 40 分钟上课逐字稿」即可。

如果你是 AI：请严格按第一部分的规则执行，需要细节时再到第二部分对应文件里查；
没有文件写入或命令行能力时，按第 5 步的说明改用「自检表」人工核对，并直接在对话里输出 Markdown 全文。

---
"""


def strip_frontmatter(text: str) -> str:
    m = re.match(r"^---\n.*?\n---\n", text, flags=re.S)
    return text[m.end():] if m else text


def main() -> int:
    skill_path = ROOT / "SKILL.md"
    refs_dir = ROOT / "references"
    if not skill_path.exists() or not refs_dir.is_dir():
        print("找不到 SKILL.md 或 references/", file=sys.stderr)
        return 1

    parts = [HEADER]
    parts.append("# 第一部分 · 工作规则\n")
    parts.append(strip_frontmatter(skill_path.read_text(encoding="utf-8")).strip())
    parts.append("\n\n# 第二部分 · 参考资料\n")

    # 参考资料按 SKILL.md 里出现的先后顺序排，便于对照阅读
    order = re.findall(r"references/([A-Za-z0-9_\-]+\.md)", skill_path.read_text(encoding="utf-8"))
    ordered = []
    for name in order:
        if (refs_dir / name).exists() and name not in ordered:
            ordered.append(name)
    for p in sorted(refs_dir.glob("*.md")):
        if p.name not in ordered:
            ordered.append(p.name)

    for name in ordered:
        body = strip_frontmatter((refs_dir / name).read_text(encoding="utf-8")).strip()
        # 参考文件内部相对链接改成可读的纯文本名
        body = body.replace("](references/", "](#ref-").replace("](examples/", "](examples/")
        parts.append(f'\n<a id="ref-{name.replace(".md", "")}"></a>\n\n---\n\n## 参考文件：references/{name}\n')
        parts.append(body)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(parts).rstrip() + "\n", encoding="utf-8")
    size = OUT.stat().st_size
    print(f"written: {OUT}")
    print(f"bytes: {size}  ({size/1024:.1f} KB)")
    print("included references:", ", ".join(ordered))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
