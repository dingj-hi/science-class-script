# 小学科学 · 说课稿 / 上课逐字稿（通用 AI 技能包）

给小学科学老师的备课技能：说出**年级 + 册次 + 课题**，直接拿到一份能开口念的稿子。

**不绑定任何平台**：Claude、ChatGPT、Cursor、Claude Code、Codex、Gemini CLI、Cherry Studio、豆包、Kimi、DeepSeek 等任何能读指令或读文件的 AI 都能用 —— 见下面的[安装](#安装不绑定平台)。

- **说课稿**：8-10 分钟，八段式（教材分析 / 学情分析 / 教学目标 / 重难点 / 教法学法 / 教学过程 / 板书设计 / 评价设计）
- **试讲逐字稿**：10 分钟无生试讲，带互动话术、评价语、追问
- **常态课逐字稿**：40 分钟，颗粒度到每一句「师：」，含预设学生回答、过渡语、巡视话术
- **公开课全案**：逐字稿 + 试讲稿 + 说课稿合订

## 为什么不是「又一个教案生成器」

通用大模型能写教案，但老师站上讲台要的不是"引导学生观察"，而是**下一句说什么**。本技能强制输出：

| 要求 | 说明 |
|---|---|
| 教师原话 | `师：` 开头的完整句子，能直接念 |
| 预设学生回答 | 含一个错误/片面回答，后面紧跟教师的接话和追问 |
| 追问 | 每节课至少 3 处「你为什么这么想」式追问 |
| 过渡语 | 每个环节收尾一句承上启下 |
| 安全提示 | 涉及热水、明火、锐器、电路、活体生物时内嵌教师提醒语 |
| 时长硬约束 | 环节分钟数相加必须等于课时，脚本自动校验 |
| 诚实标注 | 教材索引没收录就写「待核对」，绝不编页码、单元序号 |

## 安装（不绑定平台）

整个包只有 Markdown 和三个零依赖的 Python 脚本，**无需联网、无需 API Key**。按你的 AI 支持哪种方式，选一档：

### A 档 ｜ 支持「技能 / Skill」机制的客户端

把整个 `science-class-script/` 文件夹放到对应目录（目录名保持 `science-class-script`）：

| 客户端 | 放置位置 |
|---|---|
| Claude Code | `~/.claude/skills/science-class-script/`（全局）或 `<项目>/.claude/skills/science-class-script/`（单项目） |
| 其它支持 `SKILL.md` 或「Agent Skill」约定的客户端 | 按它的技能目录放置，直接指向本文件夹即可 |

### B 档 ｜ 支持「自定义指令 / 规则文件 / 智能体提示词」的应用

有两种做法，任选其一：

1. **单文件合集**：把 [`bundle/science-class-script.bundle.md`](bundle/science-class-script.bundle.md)（41 KB，规则 + 7 份参考资料全在里面）整份粘贴进「指令 / 系统提示词 / 知识文件」；
2. **主文件 + 参考资料**：把 `SKILL.md` 的正文（去掉 `---` 前后的 frontmatter）贴进指令区，再把 `references/*.md` 作为知识文件或附件上传。

常见落位：Cursor 的 Rules、Codex 的 `AGENTS.md`、Gemini CLI 的 `GEMINI.md`、ChatGPT 的 Custom GPT Instructions、Cherry Studio / Dify / Coze 等的「智能体提示词 + 知识库」。

### C 档 ｜ 只有聊天框的网页 / 手机 AI

新建一个对话，把 `bundle/science-class-script.bundle.md` 作为**附件上传**（或粘贴第一部分的规则），然后直接说需求。没有文件写入和命令行能力的，技能会改用「自检表」人工核对，并在对话里直接输出 Markdown 全文。

> 这一档上下文有限，稿子一长可能被截断：优先用 A / B 档，或让它一次只出一节课。

## 使用

直接说：

```
三年级上册 水沸腾了，给我一份 10 分钟试讲逐字稿
帮我把《我们知道的植物》写成说课稿，说课比赛用
四年级 声音是怎样产生的，常态课详稿，40 分钟
```

缺信息时它最多问你 2 个问题，其余按默认值（教科版 / 40 分钟 / 中等水平班级）并在文首写清假设。

生成后可以自己跑两遍（有命令行时）：

```bash
python scripts/check_output.py examples/五上1.1-研究放大镜-说课稿.md   # 交付自检
python scripts/build_html.py  examples/五上1.1-研究放大镜-说课稿.md    # 生成可打印的预览页
```

## 样例

| 样例 | 稿型 | 查看 |
|---|---|---|
| 五上 1.1《研究放大镜》（2026 秋教科版新教材） | 说课稿 · 8 段式 · 含评价设计 | [Markdown](examples/五上1.1-研究放大镜-说课稿.md) · [网页预览](examples/五上1.1-研究放大镜-说课稿.html) |
| 三上《水沸腾了》 | 试讲逐字稿 · 10 分钟 | [Markdown](examples/三上-水沸腾了-试讲逐字稿.md) · [网页预览](examples/三上-水沸腾了-试讲逐字稿.html) |

两份样例都通过了 `check_output.py` 的全部检查。在线预览：https://dingj-hi.github.io/science-class-script/

## 目录结构

```
science-class-script/
├── SKILL.md                       # 主文件（触发条件、六步工作流、红线）；A 档直接用
├── bundle/
│   └── science-class-script.bundle.md   # 单文件合集（规则 + 全部参考资料），B/C 档用
├── references/
│   ├── templates.md               # 四类稿型模板
│   ├── curriculum-2022.md         # 2022 版课标要点（概括，非原文）
│   ├── textbook-index.md          # 教材索引（已录教科版五上 26 秋，4 单元 28 课）
│   ├── experiment-safety.md       # 危险源 → 安全话术 + 器材清单
│   ├── misconceptions.md          # 常见迷思与追问库
│   ├── compliance.md              # 版权 / 双减 / AI 标注边界
│   └── materials-checklist.md     # 维护者用：还缺什么资料
├── scripts/check_output.py        # 交付自检
├── scripts/build_html.py          # Markdown → 可打印的 HTML 预览页
├── scripts/build_bundle.py        # 由 SKILL.md + references 重新生成单文件合集
├── examples/                      # 成稿样例（md + html）
├── .github/ISSUE_TEMPLATE/        # 反馈模板
└── LICENSE                        # MIT
```

改了 `SKILL.md` 或 `references/` 之后，记得跑一次 `python scripts/build_bundle.py` 同步单文件合集。

## 现在能用到什么程度（v0.3.0 诚实说明）

- ✅ 四类稿型的结构、话术规范、自检脚本、网页预览已可用
- ✅ 三种接入方式（技能目录 / 单文件合集 / 聊天贴规则）都可用，不依赖特定平台
- ✅ 课标定位（领域 / 学段 / 13 个核心概念）、安全话术、迷思库已具备
- ✅ 教科书五年级上册（2026 秋修订）目录已录入：4 单元 28 课，含建议课型与核心概念归类
- ⚠️ 其余册次仍未录入；**页码一列没有提供**（资料未含课本页码，成稿只写单元与课序）
- ⚠️ 样例稿由 AI 整理自配套教师资料，**未经在职教师逐句审校**，请核对实验细节后使用
- ⚠️ 跨模型的表现会有差异：A 档（能跑脚本、能读写文件）的稳定性明显高于 C 档（纯聊天，只能人工自检）

## 版权与免责

- 本技能只输出**原创话术**，不复制、不搬运任何教材、教参、他人教案原文。
- 课标要点为概括整理，逐字引用请以教育部发布的课标原书为准。
- 成稿为 AI 辅助生成，教师使用前请核对教材与实验细节。
- 本项目不使用任何学科培训宣传用语，不适用于面向学生的付费补课场景。

## 反馈

遇到问题、想补课题、觉得哪里不像老师说的话，请提 Issue（模板已备好）。你的每一条反馈都会变成下一个小版本。

## License

MIT
