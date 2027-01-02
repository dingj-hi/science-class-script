#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""小学科学出稿台 · 桌面版（薄壳程序）

它只做四件事：
  1. 把内置的网页与课程数据放进一个本地 HTTP 服务（只监听 127.0.0.1，外面访问不到）
  2. 启动时后台联网检查更新：GitHub 上的内容更新后，自动同步到本机缓存（断网就用内置快照）
  3. 提供 /api/config 接口，让模型 Key 存在本机配置文件里（换端口、清浏览器都不丢）
  4. 用 Edge / Chrome 的「--app」方式打开一个像桌面软件的窗口；窗口关了，程序自动退出

用法：
    python shell.py              # 正常使用
    python shell.py --serve      # 只起服务、不弹窗口、不自动退出（调试或自测用）
    python shell.py --no-sync    # 启动时不联网同步
    python shell.py --port 8790  # 指定端口（默认 8790，被占用会自动往后找）
"""
from __future__ import annotations

import json
import os
import shutil
import sys
import threading
import time
import traceback
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_NAME = "小学科学出稿台"
APP_ID = "science-class-script-desktop"
SHELL_VERSION = "1.1.0"
REMOTE_BASE = "https://dingj-hi.github.io/science-class-script/"
SYNC_FILES = [
    "app/index.html",
    "app/engine.js",
    "data/manifest.json",
    "bundle/science-class-script.bundle.md",
]
DEFAULT_PORT = 8790
PORT_TRIES = 12

# ---------------------------------------------------------------- 路径
def data_root() -> Path:
    base = os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA") or str(Path.home())
    p = Path(base) / "ScienceClassScript"
    p.mkdir(parents=True, exist_ok=True)
    return p


DATA_DIR = data_root()
SITE_DIR = DATA_DIR / "site"          # 联网同步下来的最新内容（优先使用）
CONFIG_FILE = DATA_DIR / "config.json"
STATE_FILE = DATA_DIR / "state.json"
LOG_FILE = DATA_DIR / "shell.log"
PROFILE_DIR = DATA_DIR / "browser-profile"

def bundled_dir() -> Path:
    """exe 里用 sys._MEIPASS，源码运行时用同目录下的 webroot"""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS) / "webroot"
    return Path(__file__).resolve().parent / "webroot"

# ---------------------------------------------------------------- 日志
_log_lock = threading.Lock()

def log(msg: str) -> None:
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + msg
    try:
        with _log_lock:
            with open(LOG_FILE, "a", encoding="utf-8") as f:
                f.write(line + "\n")
            if LOG_FILE.stat().st_size > 300_000:
                tail = LOG_FILE.read_text(encoding="utf-8", errors="replace").splitlines()[-400:]
                LOG_FILE.write_text("\n".join(tail) + "\n", encoding="utf-8")
    except Exception:
        pass

# ---------------------------------------------------------------- 同步
_sync_lock = threading.Lock()
SYNC_STATE = {"at": None, "result": None, "version": None}

def load_state() -> dict:
    st = {"synced_at": None, "version": None}
    try:
        if STATE_FILE.exists():
            st.update(json.loads(STATE_FILE.read_text(encoding="utf-8")))
    except Exception:
        pass
    return st

def save_state(st: dict) -> None:
    try:
        STATE_FILE.write_text(json.dumps(st, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass

def _fetch(rel: str, timeout: float = 8.0) -> bytes:
    url = REMOTE_BASE + urllib.parse.quote(rel, safe="/")
    req = urllib.request.Request(url, headers={
        "User-Agent": f"SCS-Desktop/{SHELL_VERSION}",
        "Cache-Control": "no-cache",
    })
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def _fetch_retry(rel: str, attempts: int = 3, timeout: float = 20.0) -> bytes:
    last = None
    for i in range(attempts):
        try:
            return _fetch(rel, timeout)
        except Exception as e:  # 网络抖动就重试，最后一次抛出去
            last = e
            time.sleep(1.5 * (i + 1))
    raise last

def _atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_bytes(data)
    os.replace(tmp, path)

def sync(verbose: bool = True, force: bool = False) -> dict:
    """从 GitHub Pages 拉取最新网页、数据卡与规则。失败时保留旧缓存，不抛异常。"""
    res = {"ok": False, "updated": False, "files": 0, "version": None, "error": None, "skipped": False}
    with _sync_lock:
        try:
            manifest_raw = _fetch_retry("data/manifest.json")
            manifest = json.loads(manifest_raw.decode("utf-8"))
            version = str(manifest.get("package_version") or "")
            st = load_state()
            # 版本没变、且上次同步的网页还在 → 不用重复下载
            if (not force and version and st.get("version") == version
                    and (SITE_DIR / "app" / "index.html").is_file()
                    and (SITE_DIR / "app" / "engine.js").is_file()
                    and (SITE_DIR / "bundle" / "science-class-script.bundle.md").is_file()):
                st["synced_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                save_state(st)
                res.update({"ok": True, "updated": False, "skipped": True,
                            "files": 0, "version": version})
                SYNC_STATE.update({"at": st["synced_at"], "result": res, "version": version})
                if verbose:
                    log(f"已是最新 v{version}，跳过下载")
                return res

            ed = manifest.get("editions", [{}])[0]
            lessons = [x.get("file") for x in ed.get("lessons", []) if x.get("file")]
            if not lessons:
                raise RuntimeError("manifest 里没有课时文件列表")
            for rel in lessons:
                if not rel.startswith("data/") or ".." in rel:
                    raise RuntimeError("课时路径异常：" + str(rel))

            # 并发取回全部文件并校验，再一起落盘（避免半截更新把数据弄坏）
            todo = ["app/index.html", "app/engine.js", "bundle/science-class-script.bundle.md"] + lessons
            with ThreadPoolExecutor(max_workers=4) as pool:
                got = dict(zip(todo, pool.map(_fetch_retry, todo)))
            page = got["app/index.html"]
            if len(page) < 10000 or b"SCS" not in page:
                raise RuntimeError("网页内容校验失败")
            eng = got["app/engine.js"]
            if len(eng) < 8000 or b"SCSAssemble" not in eng:
                raise RuntimeError("规则引擎校验失败")
            if len(got["bundle/science-class-script.bundle.md"]) < 20000:
                raise RuntimeError("规则合集校验失败")

            files: dict[str, bytes] = {"data/manifest.json": manifest_raw}
            files.update(got)
            for rel, data in files.items():
                _atomic_write(SITE_DIR / rel, data)

            changed = st.get("version") != version or st.get("synced_at") is None
            st.update({"synced_at": time.strftime("%Y-%m-%d %H:%M:%S"), "version": version})
            save_state(st)
            res.update({"ok": True, "updated": True, "files": len(files), "version": version})
            SYNC_STATE.update({"at": st["synced_at"], "result": res, "version": version})
            if verbose:
                log(f"同步成功 v{version} 共 {len(files)} 个文件")
        except Exception as e:  # 断网、超时、被墙……都算正常，用旧缓存
            res["error"] = str(e)
            SYNC_STATE.update({"at": SYNC_STATE.get("at"), "result": res})
            if verbose:
                log("同步失败（继续用本机缓存）：" + repr(e))
    return res

# ---------------------------------------------------------------- HTTP
STATIC_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ico": "image/x-icon",
    ".exe": "application/octet-stream",
}

def _safe_join(root: Path, rel: str) -> Path | None:
    try:
        target = (root / rel).resolve()
        if not str(target).startswith(str(root.resolve())):
            return None
        return target
    except Exception:
        return None

def find_static(rel: str) -> Path | None:
    rel = rel.lstrip("/")
    if rel == "" or rel.endswith("/"):
        rel += "index.html"
    for root in (SITE_DIR, bundled_dir()):
        if not root.exists():
            continue
        p = _safe_join(root, rel)
        if p is not None and p.is_file():
            return p
    return None

class LocalServer(ThreadingHTTPServer):
    """只监听本机。注意：Windows 上必须关掉 allow_reuse_address，
    否则端口已被别的程序占用时也能「绑定成功」，请求会被分到旧程序那边去。"""
    allow_reuse_address = False
    daemon_threads = True


class Handler(BaseHTTPRequestHandler):
    server_version = "SCS-Desktop/" + SHELL_VERSION
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # 静默，不刷控制台
        pass

    # ---- 小工具
    def _send(self, code: int, ctype: str, body: bytes, extra: dict | None = None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(body)
            except Exception:
                pass

    def _json(self, obj, code: int = 200):
        self._send(code, "application/json; charset=utf-8", json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    def _read_json(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except Exception:
            n = 0
        if n <= 0 or n > 200_000:
            return None
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return None

    # ---- GET
    def do_GET(self):
        try:
            parsed = urllib.parse.urlparse(self.path)
            path = urllib.parse.unquote(parsed.path)

            if path == "/api/shell":
                st = load_state()
                m = None
                mf = find_static("data/manifest.json")
                if mf:
                    try:
                        m = json.loads(mf.read_text(encoding="utf-8")).get("package_version")
                    except Exception:
                        pass
                self._json({
                    "app": APP_ID, "shell": True, "name": APP_NAME,
                    "shell_version": SHELL_VERSION, "data_version": m,
                    "synced_at": st.get("synced_at"), "sync_version": st.get("version"),
                    "site_dir": str(SITE_DIR), "config_path": str(CONFIG_FILE),
                    "remote": REMOTE_BASE,
                })
                return
            if path == "/api/config":
                cfg = {}
                try:
                    if CONFIG_FILE.exists():
                        cfg = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
                except Exception:
                    cfg = {}
                self._json(cfg if isinstance(cfg, dict) else {})
                return
            if path == "/api/ping":
                self.server.last_ping = time.time()  # type: ignore[attr-defined]
                self._json({"ok": True})
                return

            if path in ("/", ""):
                self.send_response(302)
                self.send_header("Location", "/app/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            p = find_static(path)
            if p is None:
                self._send(404, "text/plain; charset=utf-8", ("未找到：" + path).encode("utf-8"))
                return
            ctype = STATIC_TYPES.get(p.suffix.lower(), "application/octet-stream")
            self._send(200, ctype, p.read_bytes())
        except Exception:
            log("GET 出错: " + traceback.format_exc())
            try:
                self._send(500, "text/plain; charset=utf-8", b"internal error")
            except Exception:
                pass

    do_HEAD = do_GET

    # ---- POST
    def do_POST(self):
        try:
            parsed = urllib.parse.urlparse(self.path)
            path = urllib.parse.unquote(parsed.path)
            if path == "/api/config":
                body = self._read_json()
                if not isinstance(body, dict):
                    self._json({"ok": False, "error": "bad json"}, 400)
                    return
                allowed = {"provider", "base_url", "model", "api_key", "temperature", "max_tokens"}
                out = {}
                # 保留原有字段里本次没提交的（例如只改 Key）
                try:
                    if CONFIG_FILE.exists():
                        old = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
                        if isinstance(old, dict):
                            out.update({k: v for k, v in old.items() if k in allowed})
                except Exception:
                    pass
                for k, v in body.items():
                    if k in allowed:
                        out[k] = v
                _atomic_write(CONFIG_FILE, json.dumps(out, ensure_ascii=False, indent=2).encode("utf-8"))
                res = dict(out)
                res.pop("api_key", None)
                res["has_key"] = bool(out.get("api_key"))
                self._json({"ok": True, "config": res})
                return
            if path == "/api/sync":
                q = urllib.parse.parse_qs(parsed.query)
                force = q.get("force", ["0"])[0] in ("1", "true", "yes")
                self._json(sync(verbose=True, force=force))
                return
            self._json({"ok": False, "error": "not found"}, 404)
        except Exception:
            log("POST 出错: " + traceback.format_exc())
            try:
                self._json({"ok": False, "error": "internal error"}, 500)
            except Exception:
                pass

# ---------------------------------------------------------------- 浏览器窗口
def find_browser() -> str | None:
    cands = []
    for env in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        base = os.environ.get(env)
        if base:
            cands += [
                os.path.join(base, r"Microsoft\Edge\Application\msedge.exe"),
                os.path.join(base, r"Google\Chrome\Application\chrome.exe"),
            ]
    cands += [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for c in cands:
        if c and os.path.isfile(c):
            return c
    for name in ("msedge", "chrome", "chromium"):
        w = shutil.which(name)
        if w:
            return w
    return None

def open_window(url: str) -> bool:
    """优先用 Edge/Chrome 的 --app 模式开一个无地址栏窗口；找不到就退回默认浏览器。"""
    exe = find_browser()
    if exe:
        try:
            import subprocess
            PROFILE_DIR.mkdir(parents=True, exist_ok=True)
            args = [
                exe,
                "--app=" + url,
                "--window-size=1200,920",
                "--user-data-dir=" + str(PROFILE_DIR),
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-features=Translate,msEdgeTranslate",
            ]
            CREATE_NO_WINDOW = 0x08000000
            CREATE_NEW_PROCESS_GROUP = 0x00000200
            subprocess.Popen(args, creationflags=CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True
        except Exception:
            log("启动浏览器窗口失败：" + traceback.format_exc())
    try:
        import webbrowser
        webbrowser.open(url)
        return True
    except Exception:
        log("打开默认浏览器失败：" + traceback.format_exc())
        return False

# ---------------------------------------------------------------- 主流程
def bind_server(start_port: int):
    """依次尝试端口；若撞上已经跑着的自己，就直接返回 (None, 已有端口)。"""
    for i in range(PORT_TRIES):
        port = start_port + i
        try:
            httpd = LocalServer(("127.0.0.1", port), Handler)
            httpd.last_ping = time.time()  # type: ignore[attr-defined]
            return httpd, port
        except OSError:
            # 端口被占：是不是上一个本程序？
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/shell", timeout=1.5) as r:
                    j = json.loads(r.read().decode("utf-8"))
                if j.get("app") == APP_ID:
                    return None, port
            except Exception:
                pass
            continue
    return False, 0

def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    serve_only = "--serve" in argv
    no_sync = "--no-sync" in argv
    port = DEFAULT_PORT
    if "--port" in argv:
        try:
            port = int(argv[argv.index("--port") + 1])
        except Exception:
            pass

    log(f"启动 shell {SHELL_VERSION} argv={argv} bundled={bundled_dir()}")

    httpd, actual = bind_server(port)
    if httpd is None:
        # 已有实例在跑：直接开窗口连过去
        url = f"http://127.0.0.1:{actual}/app/"
        if not serve_only:
            open_window(url)
        return 0
    if httpd is False:
        log("没有可用端口")
        return 2

    url = f"http://127.0.0.1:{actual}/app/"
    if not serve_only:
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        if not no_sync:
            threading.Thread(target=sync, kwargs={"verbose": True}, daemon=True).start()
        ok = open_window(url)
        if not ok:
            return 3
        # 看门狗：页面每 8 秒 ping 一次；超过 80 秒没有任何动静 = 窗口已关，程序退出
        last = {"t": time.time()}
        while True:
            time.sleep(2)
            cur = getattr(httpd, "last_ping", last["t"])
            if cur > last["t"]:
                last["t"] = cur
            if time.time() - last["t"] > 80:
                log("窗口已关闭，程序退出")
                break
        try:
            httpd.shutdown()
        except Exception:
            pass
        return 0

    # --serve：仅服务，不弹窗、不自动退出
    try:
        print(f"serving http://127.0.0.1:{actual}/app/  (Ctrl+C 结束)", flush=True)
        if not no_sync:
            sync(verbose=True)
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0

if __name__ == "__main__":
    sys.exit(main())
