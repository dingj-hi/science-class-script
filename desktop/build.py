#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把网页版 + 课程数据打成一个 Windows 单文件 exe。

产物：desktop/dist/科学出稿台.exe（双击即用）
用法：python desktop/build.py
前置：pip install pyinstaller
"""
import shutil
import subprocess
import sys
from pathlib import Path

DESKTOP = Path(__file__).resolve().parent
REPO = DESKTOP.parent
STAGE = DESKTOP / "build" / "webroot"
DIST = DESKTOP / "dist"
WORK = DESKTOP / "build" / "pyinstaller"
NAME = "科学出稿台"


def stage_webroot() -> None:
    # 直接覆盖写入，不整目录删除（避免触发环境的批量删除确认）
    (STAGE / "app").mkdir(parents=True, exist_ok=True)
    shutil.copy2(REPO / "app" / "index.html", STAGE / "app" / "index.html")
    shutil.copy2(REPO / "app" / "engine.js", STAGE / "app" / "engine.js")
    shutil.copytree(REPO / "data", STAGE / "data",
                    ignore=shutil.ignore_patterns("*.orig", ".gitkeep"),
                    dirs_exist_ok=True)
    shutil.copytree(REPO / "bundle", STAGE / "bundle", dirs_exist_ok=True)
    n = sum(1 for _ in STAGE.rglob("*") if _.is_file())
    print(f"已准备内置网页与数据：{STAGE}（{n} 个文件）")


def build() -> int:
    stage_webroot()
    cmd = [
        sys.executable, "-m", "PyInstaller",
        "--noconfirm", "--clean", "--onefile", "--noconsole",
        "--name", NAME,
        "--distpath", str(DIST),
        "--workpath", str(WORK),
        "--specpath", str(DESKTOP / "build"),
        "--add-data", f"{STAGE};webroot",
        str(DESKTOP / "shell.py"),
    ]
    print("运行：", " ".join(cmd))
    r = subprocess.run(cmd)
    if r.returncode != 0:
        print("打包失败")
        return r.returncode
    exe = DIST / f"{NAME}.exe"
    print(f"完成：{exe}（{exe.stat().st_size / 1048576:.1f} MB）")
    return 0


if __name__ == "__main__":
    sys.exit(build())
