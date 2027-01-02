# 桌面版（Windows 单文件 exe）

把「网页出稿台」连同 28 张课时数据卡一起装进一个 exe：**老师双击就能用，不用装 Python、不用上传附件、不用记网址**。

- 产物：`dist/科学出稿台.exe`（约 9 MB，Windows 10 / 11 64 位）
- 下载地址：<https://dingj-hi.github.io/science-class-script/download/科学出稿台.exe>
- 源码：`shell.py`（约 500 行，只用 Python 标准库）、打包脚本 `build.py`

## 它怎么工作（一张图说清）

```
双击 exe
  ├─ 解压内置的网页 + 数据（28 张卡 + 规则 + 网页）到临时目录
  ├─ 起一个本地小服务，只监听 127.0.0.1:8790（被占用就自动换下一个端口）
  │    ├─ /                 → 网页出稿台（app/index.html）
  │    ├─ /data/… /bundle/…→ 内置快照；若本机缓存更新则用缓存
  │    ├─ /api/config      → 读写 %LOCALAPPDATA%\ScienceClassScript\config.json（模型 Key）
  │    ├─ /api/sync        → 手动触发同步
  │    └─ /api/ping        → 页面每 8 秒报一次到，窗口关了就不再报
  ├─ 后台线程联网检查更新（GitHub Pages 的 manifest.json）
  │    └─ 版本号变了 → 并发下载网页 + 规则 + 28 张卡 → 写进 %LOCALAPPDATA%\ScienceClassScript\site\
  │         版本没变 → 只发 1 个请求就结束（省时间）；断网 / 超时 → 静默失败，继续用缓存
  └─ 用系统自带的 Edge（没有就用 Chrome）以 --app 模式打开窗口（无地址栏，像桌面软件）
        窗口关闭 → 80 秒没有任何 ping → 进程自动退出，不留后台
```

## 老师这边的操作（三步）

1. 下载 `科学出稿台.exe`，双击（Windows 若提示「未知发布者」，点「更多信息 → 仍要运行」）。
2. 右上角「模型设置」→ 选服务商（DeepSeek / 豆包方舟 / 通义千问 / OpenAI）→ 粘贴 Key → 保存。
3. 选单元、选课、选稿型 → 点「生成稿件」→ 生成完自动跑 18 项质检 → 复制 / 下载 `.md` / 打印。

**不填 Key 也能用**：点生成会跳到「提示词」页，给你拼好的两段话（规则 + 这一课的数据卡），复制去豆包就能出稿。

## 你这边怎么更新内容

你只维护 GitHub 仓库里的 `app/`、`data/`、`bundle/`，**并把 `data/manifest.json` 的 `package_version` 加一位**（例如 0.6.1 → 0.7.0）。
老师下次打开 exe，后台比对到版本不同就自动把新内容拉到本机；不需要重新发 exe。

> 只有当「壳程序本身」要改（例如加按钮、改接口）时才需要重新打包 exe。

## 数据放在哪

| 内容 | 位置 |
|---|---|
| 同步下来的最新内容 | `%LOCALAPPDATA%\ScienceClassScript\site\` |
| 模型 Key 等设置 | `%LOCALAPPDATA%\ScienceClassScript\config.json` |
| 同步 / 启动日志 | `%LOCALAPPDATA%\ScienceClassScript\shell.log` |
| 独立浏览器配置（窗口用） | `%LOCALAPPDATA%\ScienceClassScript\browser-profile\` |
| 内置快照 | exe 内部（运行时解压到临时目录，退出即清） |

卸载：删掉 exe 和 `%LOCALAPPDATA%\ScienceClassScript` 文件夹即可，不写注册表。

## 自己重新打包

```bash
pip install pyinstaller
python desktop/build.py
# 产物：desktop/dist/科学出稿台.exe
```

`build.py` 会先把 `app/index.html`、`data/`、`bundle/` 拷进 `build/webroot/`（这就是「数据内置」），
再用 PyInstaller 打成单文件（`--onefile --noconsole --add-data "webroot;webroot"`）。

## 命令行参数（调试用）

```bash
科学出稿台.exe                 # 正常使用
科学出稿台.exe --serve         # 只起服务、不弹窗、不自动退出（配合 --port 8791、--no-sync）
```

## 已知边界

- 仅 Windows（打包在这台机器上做；macOS / Linux 需在对应系统上重新打包，`shell.py` 本身跨平台）。
- Windows Defender 对「未签名 + PyInstaller 单文件」偶有误报；正式对外可考虑代码签名。
- 纯静态内容决定了：**没有服务端**，所以不能替你保管 Key、不能按人限额；Key 是老师自己的。
- 缺口：**离线、无 Key 时还不能直出成稿**（现在只能给提示词）。路线见仓库 README 的「以后能不能脱离 Key」。
