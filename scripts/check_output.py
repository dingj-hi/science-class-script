#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
science-class-script 交付自检脚本

用法:
    python check_output.py <稿件.md>
    python check_output.py <稿件.md> --json   # 机器可读结果（网页后台 / 其他程序调用）

检查内容:
  1. 信息块（课题/稿型/时长/依据/来源说明）
  2. 目标维度（科学观念等）
  3. 环节时长加总 = 声明课时（说课稿除外）
  4. "师：" 原话条数、追问数、预设学生回答数、过渡语
  5. 板书、安全提示
  6. 违规词（提分/保过/...）
退出码: 0 = 全部通过；1 = 有 FAIL
"""
import json
import re
import sys
from pathlib import Path

# 逐字稿 = 有学生的 40 分钟正规课堂（默认稿型）；试讲 = 可选的 10 分钟无生面试稿
MIN = {
    "说课": {"teacher_lines": 0, "followup": 2, "student": 0, "trans": 0, "minutes": None},
    "逐字稿": {"teacher_lines": 55, "followup": 5, "student": 6, "trans": 4, "minutes": 40},
    "试讲": {"teacher_lines": 28, "followup": 3, "student": 4, "trans": 1, "minutes": 10},
}

BANNED = ["提分", "保过", "包过", "押题", "押中", "绝密", "内部资料"]

HAZARD = re.compile(
    r"酒精灯|明火|蜡烛|热水|开水|沸腾|水蒸气|烫|刀片|剪刀|玻片|针|玻璃|烧杯|试管|"
    r"电路|电池|导线|插座|活体|蚯蚓|蜗牛|小鱼|药品|小苏打|白醋|石灰水|品尝|尝一尝|激光"
)


def detect_type(text: str, name: str):
    probe = name + "\n" + text[:600]
    if "说课" in probe and ("评课" not in probe):
        return "说课"
    if "无生" in probe or "试讲" in probe:
        return "试讲"
    return "逐字稿"


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    as_json = "--json" in sys.argv
    if not args:
        print("用法: python check_output.py <稿件.md> [--json]")
        return 1
    p = Path(args[0])
    if not p.exists():
        print("FAIL  文件不存在:", p)
        return 1
    text = p.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    kind = detect_type(text, p.name)

    results = []  # (level, label, detail)

    def check(cond, label, detail=""):
        results.append(("PASS" if cond else "FAIL", label, detail))

    # 1. 信息块
    for key in ["【课题】", "【稿型】", "【依据】"]:
        check(key in text, f"信息块含 {key}")
    check(("来源说明" in text), "含「来源说明」")
    check(any(k in text for k in ["待核对", "已核对", "教材索引", "核对"]),
          "教材归属有核对标注", "写明已核对/待核对/索引未收录")

    # 2. 目标
    check(any(k in text for k in ["学习目标", "教学目标"]), "含学习目标")
    dims = [k for k in ["科学观念", "科学思维", "探究实践", "态度责任"] if k in text]
    check(len(dims) >= 2, "目标覆盖核心素养≥2个维度", f"命中: {dims}")

    # 3. 时长
    declared = None
    m = re.search(r"【时长】\s*(\d+)\s*分钟", text)
    if m:
        declared = int(m.group(1))
    if declared is None:
        m = re.search(r"(\d+)\s*分钟", text[:500])
        declared = int(m.group(1)) if m else None

    if kind in ("逐字稿", "试讲"):
        # 以 "## 环节/一、二…" 行中的（X 分钟）为准；其次取 **时间**：X 分钟
        mins = []
        for ln in lines:
            # 只认「环节标题」：## 一、xxx（N 分钟） / ## 环节一 · xxx（N 分钟） / ### 1. xxx（N 分钟）
            if re.match(r"^\s*#{1,3}\s*(环节|[一二三四五六七八九十]+[、.．]|\d+[、.．])\s*\S", ln) and ("分钟" in ln):
                mm = re.findall(r"(\d+)\s*分钟", ln)
                if mm:
                    mins.append(int(mm[0]))
        if not mins:
            for ln in lines:
                mm = re.search(r"\*\*时间\*\*\s*[:：]\s*(\d+)\s*分钟", ln)
                if mm:
                    mins.append(int(mm.group(1)))
        total = sum(mins)
        if declared is None:
            check(False, "能读到声明时长", "文首【时长】X 分钟")
        else:
            tol = 0
            check(abs(total - declared) <= tol, "环节时长合计 = 声明时长（不设容差）",
                  f"环节合计 {total} 分钟 / 声明 {declared} 分钟（明细 {mins}）")
    else:
        # 说课稿：八段式（两种常见命名都认）
        groups = {
            "教材分析": ["教材分析", "说教材"],
            "学情分析": ["学情分析", "说学情"],
            "教学目标": ["教学目标", "说目标"],
            "重难点": ["重难点", "教学重点", "说重难点"],
            "教法学法": ["教法"],
            "教学过程": ["教学过程", "说教学过程"],
            "板书设计": ["板书"],
            "评价/反思": ["评价设计", "说评价", "教学反思", "说反思"],
        }
        miss = [name for name, keys in groups.items() if not any(k in text for k in keys)]
        check(not miss, "说课八段齐全（教材/学情/目标/重难点/教法/过程/板书/评价）",
              f"缺: {miss}" if miss else "")
        check("设计意图" in text, "说课稿含「设计意图」")

    # 4. 话术
    teacher_lines = sum(1 for ln in lines if re.match(r"^\s*[\*\-]*\s*(师|老师)\s*[:：]", ln))
    stu_lines = sum(1 for ln in lines if re.search(r"(生|学生)\s*[:：]|预设回答|【预设", ln))
    followup = len(re.findall(r"追问", text))
    trans = len(re.findall(r"过渡语", text))
    th = MIN[kind]
    check(teacher_lines >= th["teacher_lines"], f"[{kind}]「师：」原话条数 ≥ {th['teacher_lines']}",
          f"实际 {teacher_lines}")
    check(followup >= th["followup"], f"追问处数 ≥ {th['followup']}", f"实际 {followup}")
    if th["student"] > 0:
        check(stu_lines >= th["student"], f"预设学生回答/回应 ≥ {th['student']}", f"实际 {stu_lines}")

    # 5. 板书 + 过渡 + 安全
    check("板书" in text, "含板书设计")
    need_trans = th["trans"]
    if need_trans > 0:
        check(trans >= need_trans, f"含过渡语（≥{need_trans} 处）", f"实际 {trans}")
    # 5.1 逐字稿 = 有学生的课堂：要有小组/同桌活动，且预设回答里要有说错、教师接住的写法
    if kind == "逐字稿":
        group = re.search(r"小组|同桌|前后桌|四人一组|两人一组", text)
        check(bool(group), "含小组/同桌活动组织（有学生的课堂）", "写明分组、活动指令、巡视、汇报")
        wrong = re.search(r"错误|片面|说错|不对吧|不对，|不是的", text)
        check(bool(wrong), "含错误/片面回答的预设（≥1 处）", "预设回答要有学生说错、教师接住的写法")
    if HAZARD.search(text):
        has_safe = any(k in text for k in ["安全", "当心", "烫", "不能", "不要", "注意"])
        check(has_safe, "涉及实验/危险源 → 有安全提示", "需在对应环节内嵌教师提醒语")
    else:
        results.append(("PASS", "安全提示", "未命中危险源，跳过"))

    # 6. 违规词
    hit = [w for w in BANNED if w in text]
    check(not hit, "无违规宣传词", f"命中: {hit}" if hit else "")

    # 7. 必修：不得出现"教案术语代替话术"的占位
    vague = len(re.findall(r"引导学生(观察|思考|讨论|说出)", text))
    check(vague <= 3, "教案式表述不过量", f"「引导学生…」出现 {vague} 次（应改写成师：原话）")

    # 输出
    n_fail = sum(1 for lv, _, _ in results if lv == "FAIL")
    if as_json:
        print(json.dumps({
            "kind": kind,
            "file": p.name,
            "passed": n_fail == 0,
            "failed": n_fail,
            "results": [{"level": lv, "label": lb, "detail": dt} for lv, lb, dt in results],
            "stats": {"teacher_lines": teacher_lines, "followup": followup,
                      "student_replies": stu_lines, "transitions": trans, "chars": len(text)},
        }, ensure_ascii=False))
        return 0 if n_fail == 0 else 1
    print(f"\n== 自检: {p.name}  稿型={kind} ==")
    if kind == "逐字稿":
        print("   （逐字稿 = 有学生的 40 分钟正规课堂；10 分钟无生试讲请用「试讲」稿型）")
    for lv, label, detail in results:
        print(f"[{lv}] {label}" + (f"  —— {detail}" if detail else ""))
    print("=" * 46)
    print(f"结果: {'全部通过 ✅' if n_fail == 0 else f'{n_fail} 项未通过 ❌'}")
    print(f"统计: 师原话 {teacher_lines} 句 | 追问 {followup} 处 | 预设学生回应 {stu_lines} 处 | 字数 {len(text)}")
    return 0 if n_fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
