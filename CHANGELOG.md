# Changelog

## v0.4.0 (2027-01-01)

**稿型纠偏：逐字稿 = 有学生的 40 分钟正规课堂，不是无生试讲。**

- `SKILL.md`：默认稿型改为「上课逐字稿（40 分钟 · 有学生）」；删去 10 分钟无生试讲作主稿型，降级为「仅在用户点名考编面试 / 无生试讲时才出的压缩版」；话术规则新增：学生回答要像学生（短句、口语、会出错）、小组活动必须有指令+时长+巡视话术+汇报追问、评价语要具体、必须写时间不够/提前做完的预案；红线加「不演空课堂」；字数按 190-220 字/分钟口算说话量
- `references/templates.md`：B 段重写为 40 分钟上课逐字稿模板（含接话、错误回答接住、巡视话术、汇报追问、板书时机、当堂检测、课后反思）；C 常课稿并入 B；新增「公开课全案 C」；原 B 试讲稿移入末尾「附录 · 可选：10 分钟无生试讲压缩版」
- `scripts/check_output.py`：新增稿型「逐字稿」（默认），阈值 师原话 ≥55 / 追问 ≥5 / 预设回答 ≥6 / 过渡语 ≥4，时长合计 **不设容差** 必须等于 40；新增两项检查：含小组/同桌活动组织、含错误/片面回答预设；「试讲」保留为可选 10 分钟稿型
- 新增样例 `examples/五上1.1-研究放大镜-上课逐字稿.md`（40 分钟，5 环节 5+10+10+8+7，师原话 70 句、追问 6 处、预设回答 30 处、过渡语 4 处、7056 字）及 HTML 预览
- 移除 `examples/三上-水沸腾了-试讲逐字稿.md/.html`（10 分钟无生试讲，已不代表主稿型）
- README / index.html：样例、稿型说明、命令示例同步更新；版本 0.4.0
- `references/materials-checklist.md`：稿型清单与板书条目同步措辞

## v0.3.0 (2027-01-01)

去平台化：技能包不再绑定任何特定 AI 客户端，改成通用形态。

- `SKILL.md` frontmatter 精简为通用字段（`name` / `description` / `version` / `license`），去掉特定客户端才认的 `display-name`、`category`、`allowed-tools`
- 新增 `scripts/build_bundle.py` 与 `bundle/science-class-script.bundle.md`：把规则与 7 份参考资料打成一个 41 KB 单文件合集，供只支持「指令 / 知识文件」的应用使用
- `SKILL.md` 第 5 步增加「不能运行命令时改人工自检表」的分支；第 6 步增加纯聊天场景的输出约定
- `README.md` 重写安装章节为三档接法（技能目录 / 自定义指令与知识文件 / 纯聊天附件），补目录结构
- `index.html`：去掉平台字样，改为通用介绍，并加「怎么用」入口
- `.github/ISSUE_TEMPLATE/feedback.yml` 新增「用的哪个 AI 应用」一栏，便于比较跨模型表现

## v0.2.0 (2027-01-01)

- 新增 `references/textbook-index.md`：录入教科版五年级上册（2026 秋修订）4 单元 28 课目录（单元名、课序、建议课型、核心概念归类），并注明课题名在不同资料中的两种写法
- 新增说课稿样例 `examples/五上1.1-研究放大镜-说课稿.md`：按「教材分析 / 学情分析 / 教学目标 / 重难点 / 教法学法 / 教学过程 / 板书设计 / 评价设计」写法，附与资料包的对应关系表
- 新增 `scripts/build_html.py`：Markdown → 单文件 HTML 预览页（无外链、可打印 A4）
- `scripts/check_output.py`：说课稿八段检查改为同时接受「说教材…」与「教材分析…」两套命名；说课稿不再要求「师：」原话；核对标注判定放宽
- SKILL.md / templates.md：说明说课稿两套板块命名与「评价设计」写法
- examples 下补两份 HTML 预览

## v0.1.0 (2027-01-01)

首个骨架版本。

- 新增 SKILL.md：四类稿型分流（说课稿 / 试讲逐字稿 / 常态课逐字稿 / 公开课全案）、六步工作流、五条红线
- 新增 references/templates.md：四类稿型完整模板
- 新增 references/curriculum-2022.md：2022 版课标要点（四个核心素养、四大领域、13 个核心概念、学段认知特点）
- 新增 references/textbook-index.md：教材索引空骨架 + 录入规范
- 新增 references/experiment-safety.md：10 类危险源安全话术 + 分领域器材清单
- 新增 references/misconceptions.md：四个领域约 25 条常见迷思与追问
- 新增 references/compliance.md：版权、双减、AI 标注边界
- 新增 references/materials-checklist.md：待补资料清单与验证指标
- 新增 scripts/check_output.py：交付自检（结构、时长加总、话术条数、追问、安全、违规词）
- 新增 examples/三上-水沸腾了-试讲逐字稿.md：首份样例（自检全部通过）

### 已知缺口
- 教材目录索引未录入（12 册全部待补）
- 未经过在职教师审校
