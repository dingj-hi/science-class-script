# 桌面版（Windows 单文件 exe）

把「网页出稿台」连同五个册次 128 张课时数据卡和 256 篇现成稿一起装进一个 exe：**老师双击就能用，不用装 Python、不用上传附件、不用记网址、不用填 Key、不调用模型**。

- 产物：`dist/科学出稿台.exe`（约 9.5 MB，Windows 10 / 11 64 位，壳 1.3.0 · 数据 v1.0.0）
- 下载地址：<https://dingj-hi.github.io/science-class-script/download/科学出稿台.exe>
- 源码：`shell.py`（约 470 行，只用 Python 标准库）、打包脚本 `build.py`

## 它怎么工作（一张图说清）

```
双击 exe
├─ 解压内置的网页 + 数据（128 张卡 + 256 篇现成稿 + 规则 + 网页）到临时目录
  ├─ 起一个本地小服务，只监听 127.0.0.1:8790（被占用就自动换下一个端口）
  │    ├─ /                 → 网页出稿台（app/index.html）
  │    ├─ /data/… /bundle/…→ 内置快照；若本机缓存更新则用缓存
  │    ├─ /api/sync        → 手动触发同步
  │    ├─ /api/ping        → 页面每 8 秒报一次到，窗口关了就不再报
  │    └─ /api/shell       → 壳版本 / 数据版本 / 现成稿篇数（页面据此显示「桌面版」横幅）
  ├─ 后台线程联网检查更新（GitHub Pages 的 manifest.json）
└─ 版本号变了 → 并发下载网页 + 规则 + 128 张卡 + 256 篇现成稿 + 知识清单/教学计划 → 写进
  │         版本没变 → 只发 1 个请求就结束（省时间）；断网 / 超时 → 静默失败，继续用缓存
  └─ 用系统自带的 Edge（没有就用 Chrome）以 --app 模式打开窗口（无地址栏，像桌面软件）
        窗口关闭 → 80 秒没有任何 ping → 进程自动退出，不留后台
```

> 从 v1.2.0（数据 v0.9.0）起，没有 `/api/config`、没有「模型设置」、没有 Key：页面打开就是内置的 256 篇现成稿；壳 1.3.0（数据 v1.0.0）起同步五个册次 128 课。

## 老师这边的操作（三步）

1. 下载 `科学出稿台.exe`，双击（Windows 若提示「未知发布者」，点「更多信息 → 仍要运行」）。
2. 选单元、选课。
3. 选稿型（上课逐字稿 / 说课稿）→ 稿子自动打开（内置现成稿，断网也能看）→ 自动跑 18 项质检 → 复制 / 下载 `.md` / 打印。

## 你这边怎么更新内容

你只维护 GitHub 仓库里的 `app/`、`data/`（含 `data/manuscripts/`）、`bundle/`，**并把 `data/manifest.json` 的 `package_version` 加一位**（例如 0.8.0 → 0.9.0）。
老师下次打开 exe，后台比对到版本不同就自动把新内容（含新现成稿）拉到本机；不需要重新发 exe。

> 只有当「壳程序本身」要改（例如加按钮、改接口）时才需要重新打包 exe。

## 数据放在哪

| 内容 | 位置 |
|---|---|
| 同步下来的最新内容（网页 / 数据卡 / 现成稿 / 规则） | `%LOCALAPPDATA%\ScienceClassScript\site\` |
| 同步 / 启动日志 | `%LOCALAPPDATA%\ScienceClassScript\shell.log` |
| 独立浏览器配置（窗口用） | `%LOCALAPPDATA%\ScienceClassScript\browser-profile\` |
| 内置快照（含 256 篇现成稿） | exe 内部（运行时解压到临时目录，退出即清） |

卸载：删掉 exe 和 `%LOCALAPPDATA%\ScienceClassScript` 文件夹即可，不写注册表。旧版留下的 `config.json`（模型 Key）不再使用，可一并删除。

## 自己重新打包

```bash
pip install pyinstaller
python desktop/build.py
# 产物：desktop/dist/科学出稿台.exe
```

`build.py` 会把 `app/index.html`、`app/engine.js`、整个 `data/`（含 `data/manuscripts/` 的 256 篇现成稿）、`bundle/` 拷进 `build/webroot/`（这就是「数据内置」），
再用 PyInstaller 打成单文件（`--onefile --noconsole --add-data "webroot;webroot"`）。

## 命令行参数（调试用）

```bash
科学出稿台.exe                 # 正常使用
科学出稿台.exe --serve         # 只起服务、不弹窗、不自动退出（配合 --port 8791、--no-sync）
```

## 已知边界

- 仅 Windows（打包在这台机器上做；macOS / Linux 需在对应系统上重新打包，`shell.py` 本身跨平台）。
- Windows Defender 对「未签名 + PyInstaller 单文件」偶有误报；正式对外可考虑代码签名。
- 纯静态内容决定了：**没有服务端**，也没有任何在线调用——内容就是提前写好的 256 篇现成稿；新课题、改稿请用仓库里的 `SKILL.md` 走 AI 写稿。
- 首次启动若联网且线上版本比内置新，会同步到本机缓存（只同步「内容」，不改程序）。
