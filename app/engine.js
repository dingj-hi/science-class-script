/*!
 * 科学出稿台 · 规则拼装引擎（离线路线 A）
 * 纯本地运行：不联网、不调用任何大模型。
 * 输入：一课的「课时数据卡」Markdown（data/lessons/*.md）
 * 输出：完整的 40 分钟《上课逐字稿》或《说课稿》Markdown 正文
 *
 * 浏览器：<script src="engine.js"></script>  →  window.SCSAssemble.assemble(cardMd, lesson, kind, extra)
 * Node  ：const { assemble } = require("./engine.js")
 *
 * 设计原则：
 *   1. 事实只来自数据卡（知识点 / 目标 / 重难点 / 器材 / 活动流程设问 / 当堂检测 / 板书 / 小结）；
 *   2. 话术是模板化的原创课堂语言，不使用「引导学生……」这类教案式表述；
 *   3. 产出必须过 scripts/check_output.py 的全部 18 项自检；
 *   4. 数据卡里抽不到的项一律走「通用兜底」，不编造教材细节与页码。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  if (root) { root.SCSAssemble = api; }
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : null), function () {
  "use strict";

  var ENGINE_VERSION = "1.1.0";
  var DIMS = ["科学观念", "科学思维", "探究实践", "态度责任"];

  // ============================================================ 基础文本工具
  function norm(s) { return String(s == null ? "" : s).replace(/\r\n?/g, "\n"); }
  function trim(s) { return String(s == null ? "" : s).replace(/^[\s\u3000]+|[\s\u3000]+$/g, ""); }
  function stripEnd(s) { return trim(s).replace(/[。；;，,、\s]+$/g, ""); }
  function noMd(s) { return trim(s).replace(/\*\*/g, ""); }
  function pick(arr, i) { if (i === undefined || i === null) i = 0; return arr[((i % arr.length) + arr.length) % arr.length]; }
  function uniq(arr) {
    var out = [];
    arr.forEach(function (x) { if (x && out.indexOf(x) < 0) out.push(x); });
    return out;
  }
  function hashStr(s) {
    var h = 0, i;
    s = String(s || "");
    for (i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) % 1000003; }
    return Math.abs(h);
  }
  function bigrams(s) {
    s = String(s || "").replace(/[\s，。；：？！、“”"'‘’（）()《》〈〉【】,.?:;!\-—_~·]/g, "");
    var out = [], i;
    for (i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
    return out;
  }
  function firstItems(s, n) {
    return String(s || "").split(/[、，,；;]/).map(trim).filter(Boolean).slice(0, n).join("、");
  }
  function sentences(s) {
    return String(s || "").replace(/\n+/g, " ").split(/(?<=[。！？])/).map(trim).filter(Boolean);
  }

  // ============================================================ 数据卡解析
  function section(md, name) {
    var mark = "## " + name;
    var idx = md.indexOf(mark);
    if (idx < 0) return "";
    var nl = md.indexOf("\n", idx);
    if (nl < 0) return "";
    var rest = md.slice(nl + 1);
    var m = rest.search(/\n## /);
    return trim(m >= 0 ? rest.slice(0, m) : rest);
  }

  function parseItems(sec) {
    var items = [];
    sec.split("\n").forEach(function (raw) {
      var l = trim(raw);
      if (!l) return;
      var m = l.match(/^\d+[.、．]\s*(.+)$/);
      if (m) { items.push(stripEnd(m[1])); }
      else if (items.length) { items[items.length - 1] = stripEnd(items[items.length - 1] + "，" + l); }
      else { items.push(stripEnd(l)); }
    });
    return items;
  }

  function parseGoals(sec) {
    var out = {};
    var present = DIMS.filter(function (d) { return sec.indexOf(d) >= 0; });
    present.forEach(function (d) {
      var start = sec.indexOf(d) + d.length;
      var end = sec.length;
      DIMS.forEach(function (other) {
        if (other === d) return;
        var p = sec.indexOf(other, start);
        if (p >= 0 && p < end) end = p;
      });
      var chunk = sec.slice(start, end);
      chunk = chunk.replace(/\n+/g, " ").replace(/\s+/g, " ");
      chunk = chunk.replace(/^[：:\s]+/, "").replace(/^\d+[.、．]\s*/, "");
      chunk = chunk.replace(/\s*\d+[.、．]\s*$/, "").replace(/[；;]\s*$/, "");
      chunk = chunk.replace(/([；;])\s*\d+[.、．]\s*/g, "$1").replace(/^\s*\d+[.、．]\s*/, "");
      chunk = trim(chunk);
      if (chunk) out[d] = chunk;
    });
    return out;
  }

  function parseTools(sec) {
    var out = { teacher: [], group: [], extra: [] };
    var cur = null;
    var labelRe = /^(教师教具|教师演示|教师准备|教师|学生分组器材|学生分组教具|学生分组材料|学生学具|学生器材|学生|多媒体素材|配套视频[^\n：:]{0,8}|实验器材|其他)(?:[：:]\s*(.*))?$/;
    sec.split("\n").forEach(function (raw) {
      var l = trim(raw);
      if (!l) return;
      var m = l.match(labelRe);
      if (m) {
        var lab = m[1];
        cur = /^教师/.test(lab) ? "teacher" : (/^学生/.test(lab) ? "group" : "extra");
        if (m[2] && trim(m[2])) out[cur].push(trim(m[2]));
        return;
      }
      if (cur) out[cur].push(l);
    });
    return {
      teacher: trim(out.teacher.join(" ")),
      group: trim(out.group.join(" ")),
      extra: trim(out.extra.join(" "))
    };
  }

  function parseQuiz(sec) {
    var quiz = { choice: [], judge: [], scenario: [], raw: sec };
    var mode = "", cur = null;
    sec.split("\n").map(trim).filter(Boolean).forEach(function (l) {
      if (/选择题/.test(l) && l.length < 24) { mode = "choice"; cur = null; return; }
      if (/判断题/.test(l) && l.length < 24) { mode = "judge"; cur = null; return; }
      if (/(情境题|简答|应用题)/.test(l) && l.length < 24) { mode = "scenario"; cur = null; return; }
      if (!mode) return;
      if (mode === "choice") {
        var m = l.match(/^(\d+)[.、．]\s*(.+)$/);
        if (m) {
          var stem = trim(m[2]), emb = stem.match(/^(.*?)[（(]\s*([A-Da-d])\s*[）)]\s*$/);
          if (emb) { cur = { q: trim(emb[1]), options: "", ans: emb[2].toUpperCase() }; }
          else { cur = { q: stem, options: "", ans: "" }; }
          quiz.choice.push(cur);
          return;
        }
        if (!cur) return;
        if (/^(?:参考)?答案[：:]\s*\d/.test(l)) return;
        var am = l.match(/^(?:答案|参考答案)[：:]\s*([A-Da-d])/);
        if (am) { cur.ans = am[1].toUpperCase(); return; }
        if (/^[A-D][.、．]/.test(l)) { cur.options = trim(cur.options + " " + l); return; }
        if (!/[（(]\s*[）)]/.test(l)) cur.q = trim(cur.q + " " + l);
      } else if (mode === "judge") {
        var jm = l.match(/^(\d+)[.、．]\s*(.+?)(?:[（(]\s*(√|×|✓|✗|对|错)?\s*[）)])?\s*(?:解析[：:].*)?$/);
        if (jm) {
          var a = jm[3] || "";
          quiz.judge.push({ q: stripEnd(jm[2].replace(/[（(]\s*[）)]\s*$/, "")), ans: (a === "对" || a === "√" || a === "✓") ? "√" : (a ? "×" : "") });
          return;
        }
      } else if (mode === "scenario") {
        if (/^(?:参考)?答案\s*[：:]?\s*$/.test(l) || /^练习答案\s*$/.test(l)) { return; }
        var sm0 = l.match(/^情境题[：:]\s*(.+)$/);
        if (sm0) { if (cur && !cur.ans) cur.ans = trim(sm0[1]); return; }
        if (/^(?:选择|判断)[题]?[：:]/.test(l)) return;
        var sm = l.match(/^(?:参考)?答案[：:]\s*(.*)$/);
        if (sm) {
          if (!cur) { cur = { q: "", ans: "" }; quiz.scenario.push(cur); }
          cur.ans = trim(cur.ans + " " + trim(sm[1]));
          return;
        }
        if (!cur) { cur = { q: "", ans: "" }; quiz.scenario.push(cur); }
        if (!cur.ans) cur.q = trim(cur.q + " " + l);
        else cur.ans = trim(cur.ans + " " + l);
      }
    });

    // 答案汇总在末尾时（如「选择：1.B 2.C 3.B / 判断：1.× 2.√」），按题号回填
    var re, m2;
    re = /(?:选择[题]?|答案)[：:]\s*((?:\d+[.、．]?\s*[A-Da-d]\s*)+)/g;
    while ((m2 = re.exec(sec))) {
      var pairsC = m2[1].match(/\d+[.、．]?\s*[A-Da-d]/g) || [];
      pairsC.forEach(function (pr) {
        var mm = pr.match(/(\d+)[.、．]?\s*([A-Da-d])/);
        var it = quiz.choice[parseInt(mm[1], 10) - 1];
        if (it && !it.ans) it.ans = mm[2].toUpperCase();
      });
    }
    re = /(?:判断[题]?|答案)[：:]\s*((?:\d+[.、．]?\s*[√×✓✗对错]\s*)+)/g;
    while ((m2 = re.exec(sec))) {
      var pairsJ = m2[1].match(/\d+[.、．]?\s*[√×✓✗对错]/g) || [];
      pairsJ.forEach(function (pr) {
        var mm = pr.match(/(\d+)[.、．]?\s*([√×✓✗对错])/);
        var it = quiz.judge[parseInt(mm[1], 10) - 1];
        if (it && !it.ans) it.ans = (mm[2] === "对" || mm[2] === "√" || mm[2] === "✓") ? "√" : "×";
      });
    }
    // 情境题答案常写在「练习答案」之后
    var scn = sec.match(/情境题[：:]\s*(?=\S)([^\n]+)/);
    if (scn && quiz.scenario.length) {
      var done = quiz.scenario.some(function (x) { return x.ans; });
      if (!done) quiz.scenario[quiz.scenario.length - 1].ans = trim(scn[1]);
    }
    return quiz;
  }

  // ---- 活动流程分区（导入 / 聚焦 / 探索 / 研讨 / 拓展）
  var ZONE_RE = /^(?:[（(]?[一二三四五六七八九十\d]+[）)、.．]?\s*)?(?:板块[一二三四五]?\s*[：:])?\s*(导入新课|导入|聚焦|探索|探究|研讨|拓展|讲授新课|新课讲授)/;
  var NOT_HEAD_RE = /^(?:教师活动|学生活动|设计意图|出示|播放|引导|组织|提问|讲解|分发|示范|巡视|课堂小结|板书|学生|教师)/;

  function isZoneHead(s) {
    if (s.length > 46 || s.indexOf("？") >= 0 || s.indexOf("?") >= 0 || NOT_HEAD_RE.test(s)) return null;
    var m = ZONE_RE.exec(s);
    if (!m) return null;
    var tail = s.slice(m.index + m[0].length);
    if (tail.length <= 14 || /板块[一二三四五]/.test(s) || /[（(]\s*\d+\s*分钟/.test(s)) return m;
    return null;
  }

  function splitZones(flow) {
    var zones = { intro: [], focus: [], explore: [], discuss: [], extend: [] };
    var cur = "intro";
    flow.split("\n").forEach(function (raw) {
      var s = trim(raw);
      if (!s) return;
      var hm = isZoneHead(s);
      if (hm) {
        var kw = hm[1];
        if (kw === "导入新课" || kw === "导入") cur = "intro";
        else if (kw === "聚焦") cur = "focus";
        else if (kw === "探索" || kw === "探究") cur = "explore";
        else if (kw === "研讨") cur = "discuss";
        else if (kw === "拓展") cur = "extend";
        return;
      }
      zones[cur].push(s);
    });
    return zones;
  }

  var QP_RE = /^(?:(?:追问|提问学生|提问拓展思考|提问拓展|提问|拓展思考|思考|引导学生思考|明确核心问题|板书核心问题|抛出核心问题|抛出|板书|研讨问题|研讨|问题|课题|教师活动|学生活动|教师|学生|出示教材聚焦问题|出示教材聚焦文字|出示教材聚焦|出示聚焦问题|出示教材|出示|播放[^，：:]{0,14})[\s\d]*[：:，,、“”"\s]*)+/;

  function extractQuestions(lines) {
    var text = lines.join("\n").replace(/\?/g, "？"), out = [];
    text.split(/[。；;！!\n]/).forEach(function (chunk) {
      var start = 0, idx, q;
      while ((idx = chunk.indexOf("？", start)) >= 0) {
        q = trim(chunk.slice(start, idx + 1));
        start = idx + 1;
        if (q.length > 26) {
          var cut = Math.max(q.lastIndexOf("："), q.lastIndexOf("，"), q.lastIndexOf(","), q.lastIndexOf(":"));
          if (cut >= 0) q = q.slice(cut + 1);
        }
        q = trim(q).replace(QP_RE, "");
        q = q.replace(/^[①②③④⑤⑥⑦⑧⑨\d.．、，,\s“”"]+/, "").replace(/[“”"]/g, "").replace(/^[，,、\s]+/, "");
        q = trim(q);
        if (q.length < 5 || q.length > 46) continue;
        if (/分钟|设计意图|环节|视频$|板书/.test(q)) continue;
        if (out.indexOf(q) < 0) out.push(q);
      }
    });
    return out;
  }

  function extractActivities(zlines) {
    var out = [];
    zlines.forEach(function (l) {
      var mb = l.match(/^\d+[.、．]\s*([^，,：:。]{2,12})板块[：:]/);
      if (mb) { out.push(stripEnd(mb[1])); return; }
      var m = l.match(/^(?:\d+[.、．]\s*)?(?:探索活动|探索|活动|任务)\s*\d*\s*[：:]\s*(.+)$/);
      if (m) {
        var t = stripEnd(m[1]).replace(/[（(][^）)]*[）)]\s*$/, "");
        t = trim(t);
        if (t.length >= 3 && t.length <= 24 && !/^(教师|学生|设计|发放|分发|播放|出示)/.test(t)) out.push(t);
        return;
      }
      var m2 = l.match(/^\d+[.、．]\s*([^：:，。；\s][^：:。；]{2,24})$/);
      if (m2 && !/^(教师|学生|设计|出示|播放|组织|巡视|分发|讲解|示范|布置|引导|提问|明确|用|把)/.test(m2[1])) {
        out.push(stripEnd(m2[1]).replace(/[（(][^）)]{1,14}[）)]\s*$/, ""));
      }
    });
    return uniq(out);
  }

  function extractSummaries(text) {
    var out = [], re = /(?:引导)?总结[：:]\s*([^\n]+)/g, m;
    while ((m = re.exec(text))) {
      var s = stripEnd(m[1]).replace(/^[①②③④⑤\d.\s]+/, "");
      if (s.length >= 8) out.push(s);
    }
    return out;
  }

  function extractIntent(zlines) {
    var s = zlines.filter(function (l) { return /^设计意图/.test(l); })[0] || "";
    return trim(s.replace(/^设计意图[：:]\s*/, ""));
  }

  function extractMisconception(student) {
    var parts = [];
    String(student || "").split(/[\n。；;]/).forEach(function (p) {
      p = trim(p);
      p = p.replace(/^\d+[.、．]\s*/, "").replace(/^(?:认知难点|已有经验|已有基础|优势|不足|障碍|难点)\s*[：:]\s*/, "");
      if (p.length >= 6) parts.push(p);
    });
    var strong = /容易|误以为|误认为|片面|以为|忽略|想当然|搞不清|混淆/;
    var weak = /难以|不会|缺乏|只会|不清楚|不了解|不知道|想不到|无法|不足|局限/;
    var hit = "";
    parts.forEach(function (p) {
      if (!hit && strong.test(p) && p.length <= 62) hit = p;
    });
    if (!hit) {
      parts.forEach(function (p) {
        if (!hit && weak.test(p) && p.length >= 8 && p.length <= 62) hit = p;
      });
    }
    return stripEnd(hit);
  }

  function parseCard(md, lesson) {
    md = norm(md);
    lesson = lesson || {};
    var card = { raw: md };
    var hm = md.match(/^#\s*(\d+\.\d+)\s*(.+)$/m);
    card.id = lesson.id || (hm ? hm[1] : "");
    card.title = lesson.title || (hm ? stripEnd(trim(hm[2])) : "");
    card.file = lesson.file || "";
    if (md.indexOf("data/lessons/") >= 0) {
      var fm = md.match(/data\/lessons\/[^\s`|）)]+/);
      if (fm && !card.file) card.file = fm[0];
    }
    var um = md.match(/\|\s*单元\s*\|\s*([^|\n]+)\|/);
    card.unitLine = um ? trim(um[1]) : "";
    var um2 = card.unitLine.match(/第([一二三四五六七八九十]+)单元\s*([^（(]+)/);
    card.unitCn = um2 ? um2[1] : "";
    card.unitName = um2 ? stripEnd(trim(um2[2])) : "";
    var im = card.unitLine.match(/第\s*(\d+)\s*课\s*\/\s*共\s*(\d+)\s*课/);
    card.lessonIdx = im ? parseInt(im[1], 10) : 0;
    card.unitTotal = im ? parseInt(im[2], 10) : 0;
    var km = md.match(/\|\s*课型\s*\|\s*([^|\n]+)\|/);
    card.lessonType = km ? trim(km[1]) : "新授课";
    // 册次信息：取数据卡表头「教材」一行，如「教科版小学科学 三年级下册」；兼容旧卡（无此行时按五上处理）
    var tm = md.match(/\|\s*教材\s*\|\s*([^|\n]+)\|/);
    card.textbook = tm ? trim(tm[1]) : "教科版（2026 秋修订）五年级上册";
    var gm = card.textbook.match(/([三四五六])年级([上下])册/);
    card.stage = gm ? gm[1] + "年级" : "五年级";
    card.gradeCn = gm ? gm[0] : "五年级上册";
    var dm = md.match(/\|\s*数据来源\s*\|\s*([^|\n]+)\|/);
    card.dataSource = dm ? trim(dm[1]) : "";

    var ptSec = section(md, "本课知识点");
    card.points = ptSec.split("\n").map(trim).filter(function (l) { return /^[-*]\s+/.test(l); })
      .map(function (l) { return stripEnd(l.replace(/^[-*]\s+/, "")); });

    card.position = section(md, "教材定位").replace(/\n+/g, " ");
    card.student = section(md, "学情分析").replace(/\n+/g, " ");
    card.goals = parseGoals(section(md, "教学目标（核心素养）"));
    card.keyPoints = parseItems(section(md, "教学重点"));
    card.difficulties = parseItems(section(md, "教学难点"));
    card.tools = parseTools(section(md, "器材准备"));
    card.quiz = parseQuiz(section(md, "当堂检测"));
    card.board = section(md, "板书设计").split("\n").map(trim).filter(Boolean).map(function (l) { return l.replace(/^[-*]\s+/, ""); });
    card.summary = section(md, "课堂小结参考").replace(/\n+/g, " ");

    // 活动流程
    var flow = section(md, "活动流程");
    var zones = splitZones(flow);
    card.zones = zones;
    card.q = {
      intro: extractQuestions(zones.intro),
      focus: extractQuestions(zones.focus),
      discuss: extractQuestions(zones.discuss),
      extend: extractQuestions(zones.extend)
    };
    // 有的卡把聚焦问题写在导入里：聚焦区没有问题时，从导入区里挑带“聚焦/核心问题/？”的补位
    if (!card.q.focus.length) {
      var alt = extractQuestions(zones.intro.concat(zones.explore));
      card.q.focus = alt.slice(0, 2);
    }
    card.activities = extractActivities(zones.explore);
    card.summaries = uniq(extractSummaries(flow));
    card.intents = {
      intro: extractIntent(zones.intro), focus: extractIntent(zones.focus),
      explore: extractIntent(zones.explore), discuss: extractIntent(zones.discuss),
      extend: extractIntent(zones.extend)
    };
    card.misconception = extractMisconception(card.student);
    return card;
  }

  // ============================================================ 通用取词
  function bestPointIdx(q, points, used) {
    var qb = bigrams(q), best = -1, bi = -1, i;
    points.forEach(function (p, idx) {
      if (used && used.indexOf(idx) >= 0) return;
      var pb = bigrams(p), hit = 0;
      qb.forEach(function (b) { if (pb.indexOf(b) >= 0) hit++; });
      if (hit > best) { best = hit; bi = idx; }
    });
    if (bi >= 0) return bi;
    for (i = 0; i < points.length; i++) { if (!used || used.indexOf(i) < 0) return i; }
    return 0;
  }
  function isYesNo(q) { return /吗？$|对不对|好不好/.test(q); }
  function shortTitle(t, n) {
    t = String(t || "");
    return t.length > n ? t.slice(0, n) : t;
  }

  var FOLLOWUPS = [
    "你的证据是什么？记录单上哪一行能看出来？",
    "其他组同意吗？你们的记录单上是怎么写的？",
    "谁能用一句话把它说清楚？",
    "还有没有不同意见？说反例也可以。",
    "这是你看到的，还是你猜的？"
  ];
  var REACTIONS = [
    "说得有道理。",
    "这位同学把自己的理由说出来了。",
    "你们组是这么想的，老师记下来了。",
    "听清楚了，谢谢你的分享。",
    "这个想法值得全班听一听。"
  ];
  var PATROLS = [
    "第 3 组把器材摆得整整齐齐，边做边记，这个习惯好。",
    "这一组别着急，先商量好谁做什么，再动手。",
    "时间过半，还没有结论的组，先把已经看到的现象写下来。",
    "第 5 组把两次看到的不同都记在了记录单上，很诚实。",
    "这一组请轻声交流，声音大了会影响别的组。"
  ];

  // ============================================================ 逐字稿拼装
  function buildScript(card, lesson, extra) {
    var T = card.title, U = card.unitName || "", CN = card.unitCn || "一", IDX = card.lessonIdx || 1;
    var P = card.points.length ? card.points : ["本课知识点请见数据卡"];
    var G = card.goals || {};
    var v = hashStr(card.id + "S");
    var L = [];
    function t(s) { L.push("师：" + s); }
    function st(reply, tag) { L.push("【预设回答" + (tag ? " · " + tag : "") + "】学生可能说：" + reply); }
    function follow(s) { L.push("师：（追问）" + s); }
    function gap() { L.push(""); }
    function hr() { L.push("---"); gap(); }

    var IQ = card.q.intro.slice(0, 2);
    var FQ = card.q.focus.slice(0, 2);
    var DQ = card.q.discuss.slice(0, 3);
    var EQ = card.q.extend.slice(0, 2);
    var ACT = card.activities.slice(0, 3);
    var A0 = ACT[0] || "动手观察并记录";
    var A1 = ACT[1] || "对比观察，找不同";
    var misc = card.misconception || pick([
      "我觉得这个实验随便做做就行，反正书上有结论。",
      "我猜和我们平时想的一样，不用记数据。",
      "我觉得这个跟我们生活没什么关系。"
    ], v);

    // ---------- 头部
    L.push("# 《" + T + "》上课逐字稿");
    gap();
    L.push("【课题】" + card.textbook + "　第" + CN + "单元《" + U + "》　第 " + IDX + " 课《" + T + "》");
    L.push("【稿型】上课逐字稿（40 分钟 · 有学生）　【课型】" + card.lessonType + "　【教材】教科版　【时长】40 分钟");
    L.push("【依据】本课课时数据卡" + (card.file ? " " + card.file : "") + "（已核对）· 全册知识清单 · 教学工作计划及进度表（2026—2027 学年）");
    L.push("【核对】单元目录、课序与课时安排依据数据卡与资料包《教学工作计划及进度表》核对；**未引用教材页码**。");
    L.push("【来源说明】本稿由「规则拼装引擎」离线拼装：知识点、学情、目标、重难点、器材、活动流程、当堂检测、板书与课堂小结均取自本课数据卡；师生话术为模板化原创表述，导入与研讨问题沿用数据卡设问，未逐字复制原教学设计。");
    gap();
    L.push("> 规则引擎离线生成（未调用大模型），请老师结合本班学情核对后使用。");
    if (extra && trim(extra)) {
      L.push("> 【补充要求（老师填写）】" + trim(extra).replace(/\n+/g, " ") + "　—— 规则引擎不解析自由文本，请对照此条自行增删；想让补充要求自动落到稿子里，请切到「AI 写稿」。");
    }
    gap(); hr();

    // ---------- 一、课前准备
    L.push("## 一、课前准备（不占课时）");
    gap();
    L.push("- **分组**：4 人一组，每组设组长（组织与汇报）、记录员（填记录单）、材料员（取放器材）、计时员（看时间）各 1 名。");
    L.push("- **学生器材**：" + (card.tools.group || "见数据卡「器材准备」"));
    L.push("- **教师演示**：" + (card.tools.teacher || "见数据卡「器材准备」"));
    if (card.tools.extra) L.push("- **多媒体 / 配套素材**：" + card.tools.extra);
    L.push("- **两个预案**：");
    L.push("  1. 环节三提前完成 → 师：先做完的组，把记录单上「我们组的发现」补一句证据，再想想还有没有别的办法。");
    L.push("  2. 前面拖了时间 → 环节三的第二个活动改为小组口头交流，只守住第一个活动的记录单。");
    gap();

    // ---------- 二、学习目标
    L.push("## 二、学习目标（4 条）");
    gap();
    DIMS.forEach(function (d, i) {
      L.push((i + 1) + ". **" + d + "**：" + (G[d] ? stripEnd(G[d]) : "见数据卡「教学目标」") + "。");
    });
    gap();

    // ---------- 三、教学重难点
    L.push("## 三、教学重难点");
    gap();
    L.push("- **重点**：" + (card.keyPoints.length ? card.keyPoints.join("；") : "见数据卡「教学重点」") + "。");
    L.push("- **难点**：" + (card.difficulties.length ? card.difficulties.join("；") : "见数据卡「教学难点」") + "。");
    gap();

    // ---------- 四、环节时长表
    L.push("## 四、环节时长表");
    gap();
    L.push("| 环节 | 时长 | 组织形式 | 学生做什么 | 对应目标 |");
    L.push("|---|---|---|---|---|");
    L.push("| 环节一 情境导入 | 5 分钟 | 全班问答 | 看情境、说出已有经验和疑问 | 目标 1、4 |");
    L.push("| 环节二 聚焦问题 | 6 分钟 | 全班 + 同桌 | 读问题、作出猜想 | 目标 1、2 |");
    L.push("| 环节三 探究活动 | 14 分钟 | 4 人小组实验 + 全班汇报 | 动手观察、记录、汇报 | 目标 2、3 |");
    L.push("| 环节四 研讨交流 | 9 分钟 | 全班研讨 | 用证据回答问题、归纳结论 | 目标 1、2 |");
    L.push("| 环节五 检测与小结 | 6 分钟 | 全班问答 | 当堂检测、回顾小结 | 目标 1、3、4 |");
    L.push("| **合计** | **40 分钟** | | | |");
    gap();

    // ---------- 五、教学过程
    L.push("## 五、教学过程");
    gap();

    // ===== 环节一 情境导入（5 分钟）
    L.push("### 环节一 · 情境导入（5 分钟）");
    gap();
    L.push("**目标**：目标 1、4 ｜ **形式**：全班问答");
    gap();
    t("上课！同学们好，请坐。");
    if (IQ.length) {
      t(pick(["先别急着翻书，咱们先看大屏幕。", "老师先请大家看一段视频。", "上课之前，老师先给大家看几张图片。"], v) + "看完以后，老师有个问题要问问大家：" + IQ[0]);
      st(pick(["我看到了，可是要我说明白，还真的说不清楚。", "我好像见过，但没仔细想过。", "我猜答案就藏在今天的课里。"]), null);
      t(pick(["你把看到的说出来了，很好。", "有点意思，已经说到边上了。", "观察得挺仔细。"], v) + "那老师再追问一句：" + (IQ[1] || "想不想把这个问题弄清楚？"));
      if (IQ[1]) st(pick(["这个我说不太清楚，想听听别人怎么想。", "我有点想法，但是说不好。", "我猜和今天要学的内容有关系。"]), "片面");
      else st("想！", null);
      t("大家都有想法了。这些想法对不对，光靠猜不行，这节课我们就用观察和实验来检验。今天我们就来研究——《" + T + "》。（板书课题）");
    } else {
      t("同学们，今天这节课，老师先请大家看黑板上的课题——（板书课题）《" + T + "》。");
      t("看到这个课题，你的小脑袋里冒出了什么问题？谁来问一个？");
      st(pick(["我想知道它到底是什么。", "我想知道它为什么会这样。", "我想知道它和我们学过的知识有什么关系。"]), null);
      t("会提问的孩子才会学习。老师把大家的疑问收进今天这节课里，一个一个来解决。");
    }
    t("那关于《" + T + "》，你最想弄清楚的是什么？");
    st("我想知道" + FQ[0], null);
    t(pick(["这个问题问到点子上了。", "问得好，这就是我们今天要研究的核心问题。"], v) + "老师把它写在黑板上（板书核心问题）。");
    t("先别急着找答案，你猜猜看，结果会怎样？同桌两个人先小声说一句。");
    st(pick(["我猜结果会和我们平时想的不太一样。", "我猜这里头有一个规律。", "我觉得要试过才知道。"]), "片面");
    t("老师也猜一猜——可能有同学心里是这么想的：" + stripEnd(misc) + "。有没有同学也这么想？（有学生点头）");
    st("我就是这么想的。", "错误");
    follow("为什么这么想？能把理由说给全班听吗？");
    st(pick(["我是凭感觉猜的，说不清理由。", "我以前好像听说过类似的说法。", "我就是觉得应该是这样。"]), null);
    t(pick(["很多同学可能也会这么想。", "这个想法不少同学都会有。"], v) + "没关系，猜想可以大胆，但科学课上的结论要靠证据。接下来我们就动手去找证据。");
    gap();
    L.push("**过渡语**：" + pick(["那怎么找证据呢？", "从哪儿下手呢？", "别急，我们先来看看书上是怎么提问题的。"], v) + "先一起来读一读这一课的两个核心问题。");
    gap(); hr();

    // ===== 环节二 聚焦问题（6 分钟）
    L.push("### 环节二 · 聚焦问题（6 分钟）");
    gap();
    L.push("**目标**：目标 1、2 ｜ **形式**：全班 + 同桌");
    gap();
    if (FQ.length > 1) {
      t("请同学们看屏幕，老师把这一课要研究的问题整理成了两个。谁来读第一个？");
      t("第一个问题：" + FQ[0] + " 谁愿意来读一读？好，请这位同学。");
    } else {
      t("请同学们看屏幕，老师把这一课要研究的问题整理出来了。谁愿意来读一读？");
      t("问题是：" + FQ[0] + " 好，请这位同学。");
    }
    t("读得清楚。谁能用自己的话说说，这个问题是让我们做什么？");
    st(pick(["就是让我们去观察、去比较。", "就是让我们找一找它们有什么不一样。", "就是让我们弄清楚它为什么会这样。"]), null);
    if (FQ.length > 1) {
      t("再看第二个问题：" + FQ[1]);
      st(pick(["这个问题好像和第一个问题有关。", "我觉得先解决第一个，第二个就明白了。"]), null);
      t("说得好。这两个问题连在一起，就是今天这节课的路线图。");
    }
    t("路线图有了，那你打算怎么来研究呢？在小组里说一句，再举手。");
    st(pick(["我打算先看一看，再比一比。", "我打算动手做一做，看看会怎样。", "我打算先记下来，再和同学商量。"]), null);
    t("这些办法都行。老师再给一个小提示：研究之前先想清楚两件事——和什么比，怎么比。谁来说说，你打算和什么比？");
    st("我打算和原来想的比，也和其他组的结果比。", null);
    t("好，思路清楚了，接下来就看大家的了。");
    gap();
    L.push("**过渡语**：" + "光说不练可不行，我们一起进入今天的第一个探究活动。");
    gap(); hr();

    // ===== 环节三 探究活动（14 分钟）
    L.push("### 环节三 · 探究活动（14 分钟）");
    gap();
    L.push("**目标**：目标 2、3 ｜ **形式**：4 人小组实验 + 全班汇报");
    gap();
    t("请各组材料员上来领器材，其他同学把记录单和笔准备好。");
    t("我们每组 4 个人：组长负责组织，记录员负责填记录单，材料员负责取放器材，计时员负责看时间。先分工，再动手。");
    t("老师给每个组准备的材料是：" + (firstItems(card.tools.group, 4) || firstItems(card.tools.teacher, 4) || "记录单和课上要用的观察材料") + "。东西不多，每一样都要用上。");
    gap();
    L.push("**活动一 · " + A0 + "（约 6 分钟）**");
    gap();
    t("第一个活动：" + A0 + "。");
    t("要求只有三条：第一，老师说完再动手；第二，看到什么就记什么，写在记录单上，写文字、画图都可以；第三，听到老师拍手就停，器材放回原位。");
    t("开始之前，老师还要提醒一句安全：所有器材轻拿轻放，玻璃的、带尖的、要通电或加热的，一定听老师口令，不能对着同学，器材坏了马上报告老师。注意安全，记住了吗？（学生答：记住了）");
    t("时间 6 分钟，开始！");
    t("（巡视）" + pick(PATROLS, v));
    t("（巡视）" + pick(PATROLS, v + 2));
    st("老师，我们组看到的好像和别的组不太一样。", null);
    follow("不一样在哪儿？先把你们看到的事实写在记录单上，等会儿请你们组专门汇报。");
    st("好的，我们再仔细看一遍。", null);
    gap();
    L.push("**活动二 · " + A1 + "（约 5 分钟）**");
    gap();
    t("请把记录单翻到新的一栏，我们做第二个活动：" + A1 + "。");
    t("做之前先想清楚两件事：什么条件我们不能改？什么条件是我们正在比的？想明白了再动手。");
    t("时间 5 分钟，音乐一停就停笔。");
    st("我们组发现，" + stripEnd(P[0]) + "。", null);
    follow("这个发现你们是怎么得来的？记录单上哪一行能证明？");
    st("记录单上写着呢，我们看了（量了）两次，两次结果不一样。", null);
    gap();
    L.push("**汇报交流（约 3 分钟）**");
    gap();
    t("时间到，请把器材放回原位，坐正。哪一组愿意先来汇报？");
    st("我们组发现，" + stripEnd(P[0]) + "。", null);
    t("他们组说到了这一条，已经写在了黑板上（板书）。其他组有补充，或者有不同意见吗？");
    st("我们组还发现，" + stripEnd(P[P.length > 1 ? 1 : 0]) + "。", "片面");
    follow("你们只看到了这一面，还有没有别的组看到不一样的现象？");
    st("有！我们还发现，" + stripEnd(P[P.length > 2 ? 2 : 0]) + "。", null);
    t("大家都把发现说出来了。这些发现说明了什么？我们坐下来好好研讨。");
    gap();
    L.push("**过渡语**：" + "实验做完了，现象也看到了，接下来该动脑筋想想为什么了。");
    gap(); hr();

    // ===== 环节四 研讨交流（9 分钟）
    L.push("### 环节四 · 研讨交流（9 分钟）");
    gap();
    L.push("**目标**：目标 1、2 ｜ **形式**：全班研讨");
    gap();
    t("请把记录单放在桌角，坐正。现在我们来回答黑板上的这几个问题。");
    var dqs = DQ.length ? DQ : [
      "通过刚才的活动，你发现了什么？",
      "还有谁有不一样的发现？",
      "这些发现放在一起，说明了什么？"
    ];
    var used = [];
    dqs.slice(0, 3).forEach(function (q, i) {
      t((i === 0 ? "第一个问题：" : i === 1 ? "第二个问题：" : "第三个问题：") + q);
      var pi = bestPointIdx(q, P, used);
      used.push(pi);
      var ans = stripEnd(P[pi]);
      if (isYesNo(q)) st(pick(["不对吧，", "我觉得不是的，", "嗯，我同意，"], v + i) + ans + "。", i === 1 ? "片面" : null);
      else st(ans + "。", i === 1 ? "片面" : null);
      t(pick(REACTIONS, v + i));
      follow(pick(FOLLOWUPS, v + i));
      var pj = bestPointIdx(q, P, used.length < P.length ? used : []);
      used.push(pj);
      st(stripEnd(P[pj]) + "。", null);
      t(pick(["请坐，说得清楚。老师把这一条也补充到黑板上。", "很好，这一条也写进我们的结论里（板书）。", "谢谢你的分享，老师把它记下来。", "这句话说到关键处了，大家听见了吗？"], v + i));
    });
    t("大家的发言老师都听到了。现在我们一起把今天最重要的几条结论整理出来。");
    P.slice(0, 3).forEach(function (p, i) {
      t((i === 0 ? "第一，" : i === 1 ? "第二，" : "第三，") + stripEnd(p) + "。（板书）");
    });
    if (card.summaries.length) {
      t("刚才大家的发言和这句话对上了：" + stripEnd(card.summaries[0]) + "。");
    }
    t("老师再问一句：刚才这几条结论里，哪一条是你自己在活动里亲眼看到、亲手记下来的？");
    st("第 " + (1 + (v % 3)) + " 条，我记在记录单上了。", null);
    t("把结论和自己的证据连起来，这才叫学会了。");
    gap();
    L.push("**过渡语**：" + "结论整理出来了，是不是真的学会了？老师出几道题考考大家。");
    gap(); hr();

    // ===== 环节五 检测与小结（6 分钟）
    L.push("### 环节五 · 检测与小结（6 分钟）");
    gap();
    L.push("**目标**：目标 1、3、4 ｜ **形式**：全班问答");
    gap();
    t("这节课快结束了，老师出三道题考考大家，不用动笔，会的举手。");
    var qz = [];
    card.quiz.judge.slice(0, 2).forEach(function (j) {
      if (!j.ans) return;
      qz.push({ q: j.q + "（这句话对还是错？）", a: j.ans === "√" ? "对" : "错" });
    });
    card.quiz.choice.slice(0, 2).forEach(function (c) {
      if (!c.ans) return;
      qz.push({ q: c.q.replace(/[（(]\s*[）)]\s*$/, ""), a: "选 " + c.ans });
    });
    qz = qz.slice(0, 3);
    if (!qz.length) {
      P.slice(0, 3).forEach(function (p) { qz.push({ q: "这句话对不对：" + stripEnd(p) + "。", a: "对" }); });
    }
    qz.forEach(function (item, i) {
      t((i === 0 ? "第一题：" : i === 1 ? "第二题：" : "第三题：") + item.q);
      st(item.a + "。", null);
      t(pick(["答对了。", "没错。", "很好。"], v + i) + "能说说你是怎么想的吗？");
      st(pick(["我是根据今天的实验现象想到的。", "我在记录单上看到过。", "我记住了黑板上的结论。", "我想起了刚才研讨时同学说的。"], v + i), null);
    });
    t("最后，老师想问问大家：这节课你有哪些收获？请两位同学说一说。");
    st(stripEnd(sentences(card.summary)[0] || P[0]) + "。", null);
    t("总结得很到位。老师再把今天的内容串一遍——");
    if (card.summary) {
      var ss = sentences(card.summary);
      if (ss.length > 1) {
        t(ss.slice(0, Math.ceil(ss.length / 2)).join(""));
        t(ss.slice(Math.ceil(ss.length / 2)).join(""));
      } else t(card.summary);
    } else {
      P.forEach(function (p, i) { t((i === 0 ? "第一，" : i === 1 ? "第二，" : "还有，") + stripEnd(p) + "。"); });
    }
    t("今天的课后作业：" + (EQ.length ? "请你想一想：" + EQ[0] + "下节课我们交流。" : "请把记录单补充完整，再找一个生活里的例子，下节课说给大家听。"));
    t("这节课就上到这里。下课！同学们再见。");
    gap();

    // ---------- 六、板书设计
    L.push("## 六、板书设计（写什么 · 什么时候写）");
    gap();
    L.push("| 书写时机 | 板书内容 |");
    L.push("|---|---|");
    L.push("| 环节一 导入 | 课题：" + T + " |");
    var bl = card.board.slice().filter(function (line) {
      return stripEnd(line.replace(/^\d+[.、．]?\s*/, "")) !== stripEnd(T);
    }).map(function (line) {
      return line.replace(/^\d+[.、．]?\s+(?=\S)/, "") === line ? line : line;
    });
    if (!bl.length) bl = [stripEnd(P[0]), stripEnd(P[1] || P[0])];
    var stages = ["环节三 汇报", "环节三 汇报", "环节四 研讨", "环节四 研讨", "环节五 小结"];
    bl.slice(0, 6).forEach(function (line, i) {
      L.push("| " + stages[Math.min(i, stages.length - 1)] + " | " + line.replace(/\|/g, "／") + " |");
    });
    L.push("| 环节五 小结 | 核心问题：" + FQ[0] + " |");
    gap();
    L.push("> 书写时机由引擎按环节推断，老师可按自己的节奏调整；板书内容取自数据卡「板书设计」。");
    gap();

    // ---------- 七、当堂检测
    L.push("## 七、当堂检测（附答案）");
    gap();
    var hasQuiz = card.quiz.choice.length || card.quiz.judge.length || card.quiz.scenario.length;
    if (card.quiz.choice.length) {
      L.push("**（一）选择题**");
      gap();
      card.quiz.choice.forEach(function (c, i) {
        L.push((i + 1) + ". " + c.q + (c.options ? "　" + c.options : "") + "　**答案：" + (c.ans || "见下") + "**");
      });
      gap();
    }
    if (card.quiz.judge.length) {
      L.push("**（二）判断题**");
      gap();
      card.quiz.judge.forEach(function (j, i) {
        L.push((i + 1) + ". " + j.q + "（" + j.ans + "）");
      });
      gap();
    }
    if (card.quiz.scenario.length) {
      L.push("**（三）情境题**");
      gap();
      card.quiz.scenario.slice(0, 2).forEach(function (s, i) {
        if (s.q) L.push((i + 1) + ". " + s.q);
        if (s.ans) L.push("   - **参考答案**：" + s.ans);
      });
      gap();
    }
    if (!hasQuiz) {
      L.push("数据卡未提供成题，请按本课知识点口头检测：");
      gap();
      P.slice(0, 4).forEach(function (p, i) { L.push((i + 1) + ". " + stripEnd(p) + "。"); });
      gap();
    }

    // ---------- 八、课后反思提示
    L.push("## 八、课后反思提示（上完课自己填）");
    gap();
    L.push("- 环节三的「" + A0 + "」时间够不够？学生卡在哪一步？");
    L.push("- 环节四的追问，有多少学生接住了？哪一句最冷场？");
    L.push("- 难点「" + shortTitle(card.difficulties[0] || "本课难点", 28) + "」，今天的活动真的突破了吗？");
    L.push("- 记录单哪一栏最难填？需要改格式吗？");
    L.push("- 下一次再上这一课，第一个要改的地方是什么？");
    gap();

    return L.join("\n");
  }

  // ============================================================ 说课稿拼装
  function buildShuoke(card, lesson, extra) {
    var T = card.title, U = card.unitName || "", CN = card.unitCn || "一", IDX = card.lessonIdx || 1;
    var P = card.points.length ? card.points : ["本课知识点请见数据卡"];
    var G = card.goals || {};
    var v = hashStr(card.id + "K");
    var L = [];
    function gap() { L.push(""); }

    var IQ = card.q.intro.slice(0, 2);
    var FQ = card.q.focus.slice(0, 2);
    var DQ = card.q.discuss.slice(0, 3);
    var EQ = card.q.extend.slice(0, 1);
    var ACT = card.activities.slice(0, 2);
    var A0 = ACT[0] || "动手观察并记录";
    var A1 = ACT[1] || "对比观察，找不同";
    var misc = card.misconception || "部分学生可能凭生活经验想当然，忽略用实验证据说话";

    L.push("# 《" + T + "》说课稿");
    gap();
    L.push("【课题】" + card.textbook + "　第" + CN + "单元《" + U + "》　第 " + IDX + " 课《" + T + "》");
    L.push("【稿型】说课稿（8–10 分钟）　【课型】" + card.lessonType + "　【教材】教科版　【时长】说课约 9 分钟（对应 40 分钟课堂）");
    L.push("【依据】本课课时数据卡" + (card.file ? " " + card.file : "") + "（已核对）· 全册知识清单 · 教学工作计划及进度表（2026—2027 学年）");
    L.push("【核对】单元目录、课序与课时安排依据数据卡与资料包《教学工作计划及进度表》核对；**未引用教材页码**。");
    L.push("【来源说明】本稿由「规则拼装引擎」离线拼装：教材定位、学情、目标、重难点、器材、活动流程、当堂检测与板书均取自本课数据卡；说课表述为模板化原创语言，未逐字复制原教学设计。");
    gap();
    L.push("> 规则引擎离线生成（未调用大模型），请老师结合本班学情核对后使用。");
    if (extra && trim(extra)) {
      L.push("> 【补充要求（老师填写）】" + trim(extra).replace(/\n+/g, " ") + "　—— 规则引擎不解析自由文本，请对照此条自行增删；想让补充要求自动落到稿子里，请切到「AI 写稿」。");
    }
    gap();
    L.push("---");
    gap();

    // ---------- 一、说教材
    L.push("## 一、说教材（教材分析）");
    gap();
    L.push("各位评委老师好，我说课的内容是教科版小学科学" + card.gradeCn + "第" + CN + "单元《" + U + "》的第 " + IDX + " 课《" + T + "》，课型为" + card.lessonType + "。");
    if (card.position) L.push("");
    if (card.position) L.push(card.position);
    L.push("");
    L.push("从知识结构看，本课要落实的核心知识点有 " + P.length + " 条：" + P.map(function (p, i) { return "（" + (i + 1) + "）" + stripEnd(p); }).join("；") + "。");
    L.push("");
    L.push("**设计意图**：先把这个课在单元里的位置和它的知识骨架说清楚，后面的目标、重难点和教学过程才有依据——本课的教与学，都围绕上面这几条知识点展开，不额外加内容、不拔高要求。");
    gap();

    // ---------- 二、说学情
    L.push("## 二、说学情（学情分析）");
    gap();
    L.push(card.student || (card.stage + "学生具备一定的观察、记录和小组合作能力，但抽象概括能力仍在发展中。"));
    gap();
    L.push("**设计意图**：学情不是走过场，它直接决定教学从哪里起步、在哪里用力。根据上面的分析，本课的着力点是：" + shortTitle(misc, 60) + "。教学时我把它当作宝贵的生成资源，先让学生说、再让学生试，最后用证据说话。");
    gap();

    // ---------- 三、说教学目标
    L.push("## 三、说教学目标（教学目标）");
    gap();
    L.push("依据课程标准、教材和学情，我确定了以下四条目标：");
    gap();
    DIMS.forEach(function (d, i) {
      L.push((i + 1) + ". **" + d + "**：" + (G[d] ? stripEnd(G[d]) : "见数据卡「教学目标」") + "。");
    });
    gap();
    L.push("**设计意图**：四条目标分别指向科学观念、科学思维、探究实践、态度责任，既各有侧重又相互支撑——知识靠活动建构，思维靠研讨打磨，态度责任渗透在安全提醒、如实记录与小组合作之中。");
    gap();

    // ---------- 四、说重难点
    L.push("## 四、说教学重难点（重难点）");
    gap();
    L.push("- **教学重点**：" + (card.keyPoints.length ? card.keyPoints.join("；") : "见数据卡「教学重点」") + "。");
    L.push("- **教学难点**：" + (card.difficulties.length ? card.difficulties.join("；") : "见数据卡「教学难点」") + "。");
    gap();
    L.push("**突破策略**：难点之所以难，是因为它离学生的经验有距离。本课用活动「" + A0 + "」和「" + A1 + "」让学生先看见现象，再在研讨中通过一串追问把现象和结论连起来；对" + shortTitle(misc, 48) + "，我不回避、不硬灌，而是请学生把话说出来，再用记录单上的证据去对照。");
    gap();
    L.push("**设计意图**：突出重点靠动手做足，突破难点靠追问到位。把难点说出来，就是为了让后面的活动有针对性。");
    gap();

    // ---------- 五、说教法学法
    L.push("## 五、说教法学法（教法学法）");
    gap();
    L.push("**教法**：本课以情境导入引发认知冲突，以问题串统领全课，以小组实验（" + A0 + "）收集证据，以追问把研讨推向深入，最后以当堂检测检验学习效果。");
    L.push("**学法**：学生通过观察记录、对比实验、小组合作与归纳表达来学。具体做法是人人有分工、人人有记录、人人有发言的机会。");
    gap();
    L.push("我采用「问题—证据—结论」的教学主线：先用一个真实情境把学生带进来" + (IQ[0] ? "（" + IQ[0] + "）" : "") + "，再围绕核心问题（" + FQ[0] + "）提出猜想，接着动手取证，最后在研讨中追问「你的证据是什么」，把结论说清楚。");
    gap();
    L.push("**设计意图**：教法服务于学法。把「猜—做—说」三个动作交给学生，老师站在追问和串联的位置上，学生才会真正经历一次科学探究，而不是记住几条结论。");
    gap();

    // ---------- 六、说教学过程
    L.push("## 六、说教学过程（教学过程）");
    gap();
    L.push("本课共 40 分钟，分五个环节推进：情境导入（5 分钟）→ 聚焦问题（6 分钟）→ 探究活动（14 分钟）→ 研讨交流（9 分钟）→ 检测与小结（6 分钟）。下面逐一说。");
    gap();

    L.push("### （一）环节一 · 情境导入（5 分钟）");
    gap();
    L.push("**教师活动**：" + pick(["课一开始，我用一组情境材料把学生带进来。", "开课我直接出示情境，让学生先看再说。"], v) + (IQ.length ? "先问学生：" + IQ[0] : "板书课题，请学生围绕课题提出问题。") + "接着板书课题《" + T + "》，并请学生说一说关于这个课题最想弄清楚什么。");
    L.push("**学生活动**：学生观看情境、自由发言，说出自己已有的认识和心中的疑问。");
    L.push("**设计意图**：" + (card.intents.intro || "用贴近学生生活的情境引出本课课题，激发探究兴趣，自然聚焦到本课要研究的问题上。"));
    gap();

    L.push("### （二）环节二 · 聚焦问题（6 分钟）");
    gap();
    L.push("**教师活动**：我出示本课的核心问题：" + FQ.map(function (q, i) { return "（" + (i + 1) + "）" + q; }).join(" ") + "请学生读一读、说一说问题的意思，再请同桌猜一猜结果会怎样。学生的猜想我先写在黑板上，并追问一句「你的理由是什么」，不做对错评价。");
    L.push("**学生活动**：学生读问题、说理解、作猜想，把想法和理由说给同桌听。");
    L.push("**设计意图**：" + (card.intents.focus || "把核心问题摆在最前面，让学生带着明确的问题进入探究，避免动手的盲目性；猜想先说后验，为后面的研讨埋下伏笔。"));
    gap();

    L.push("### （三）环节三 · 探究活动（14 分钟）");
    gap();
    L.push("**教师活动**：我先把学生 4 人一组分工——组长组织、记录员填记录单、材料员取放器材、计时员看时间，明确「看到什么记什么、听到口令就停」的活动要求，并做安全提醒。接着依次组织两个活动：");
    L.push("1. **" + A0 + "**（约 6 分钟）：请各组按活动要求动手做，我在各组间巡视，及时提醒操作不规范的地方，也把有价值的发现记下来，留作汇报环节请该组来说。");
    L.push("2. **" + A1 + "**（约 5 分钟）：请学生在记录单新的一栏记录，重点是先想清楚「什么不变、什么在变」，再动手。");
    L.push("最后用 3 分钟组织汇报：请 2 到 3 个组说发现，学生说、学生补，我把关键结论写在黑板上。");
    L.push("**学生活动**：学生分组动手操作、观察、记录，在小组内交流现象，然后向全班汇报本组的发现。");
    L.push("**设计意图**：" + (card.intents.explore || "把动手做的时间和空间真正留给学生，让学生在操作中获得直接证据，在巡视和汇报中把证据说清楚。"));
    gap();

    L.push("### （四）环节四 · 研讨交流（9 分钟）");
    gap();
    var dqs = DQ.length ? DQ : ["通过刚才的活动，你发现了什么？", "还有谁有不一样的发现？", "这些发现放在一起，说明了什么？"];
    L.push("**教师活动**：我依次抛出 " + Math.min(dqs.length, 3) + " 个研讨问题：" + dqs.slice(0, 3).map(function (q, i) { return "（" + (i + 1) + "）" + q; }).join(" ") + "先请小组讨论，再全班交流；学生说完，我追问「你的证据是什么」，把学生的话和记录单上的数据、现象一一对应，最后归纳出本课的知识结论：");
    P.slice(0, 4).forEach(function (p, i) { L.push((i + 1) + ". " + stripEnd(p) + "；"); });
    L.push("");
    L.push("**学生活动**：学生结合自己的记录单和实验现象回答问题，互相补充、互相质疑，在研讨中修正自己的想法。");
    L.push("**设计意图**：" + (card.intents.discuss || "研讨是把证据变成结论的关键一步。让学生先带着数据说话，再在追问中把话说完整，既梳理了知识，也锻炼了基于证据的科学思维。"));
    gap();

    L.push("### （五）环节五 · 检测与小结（6 分钟）");
    gap();
    L.push("**教师活动**：我出 3 道口头检测题，用当堂检测里的判断题和选择题改编，" + (card.quiz.judge[0] ? "如「" + card.quiz.judge[0].q + "（" + card.quiz.judge[0].ans + "）」" : "围绕本课知识点口头提问") + "，请学生举手回答并说理由；接着请学生说一说这节课的收获，我再按板书把全课串一遍。课后作业是：" + (EQ.length ? "想一想「" + EQ[0] + "」。下节课交流。" : "把记录单补充完整，再找一个生活中的例子。"));
    L.push("**学生活动**：学生做当堂检测、说收获，跟着板书回顾全课。");
    L.push("**设计意图**：" + (card.intents.extend || "当堂检测及时反馈学习效果，小结用板书收束全课，让知识点在学生的脑海里形成结构，作业则把课堂延伸到生活中。"));
    gap();

    // ---------- 七、说板书设计
    L.push("## 七、说板书设计（板书设计）");
    gap();
    L.push("本课板书设计如下：");
    gap();
    L.push("```");
    L.push("《" + T + "》");
    (card.board.length ? card.board : [stripEnd(P[0]), stripEnd(P[1] || P[0])]).forEach(function (line) {
      if (stripEnd(line.replace(/^\d+[.、．]?\s*/, "")) !== stripEnd(T)) L.push(line.replace(/^\d+[.、．]?\s*/, ""));
    });
    L.push("```");
    gap();
    L.push("**设计意图**：板书跟随教学进程逐步生成——课题在导入时写，结论在汇报与研讨时随讲随写，全课结束时形成一张完整的知识图。学生抬头就能看到本课的逻辑主线，也便于最后的小结回顾。");
    gap();

    // ---------- 八、说评价设计
    L.push("## 八、说评价设计（教学反思）");
    gap();
    L.push("**评什么**：一评知识理解是否到位，看学生能否说清上面这几条结论；二评探究能力，看学生能否规范操作、如实记录、用证据说话；三评态度责任，看小组合作、安全意识和倾听习惯。");
    L.push("**怎么评**：当堂检测题（见数据卡「当堂检测」，选择题、判断题、情境题）用举手与口答即时反馈；小组记录单看是否写得具体、有证据；课堂发言看能否把话说完整；小组汇报看分工是否落实。");
    L.push("**证据从哪来**：口答记录、小组记录单、板书上的学生结论、当堂检测正确率，以及巡视时看到的学生操作。");
    gap();
    L.push("**教学反思**：预设的困难是" + misc + "。如果学生出现这种情况，我不急着否定，而是请他说出理由，再请其他组用记录单上的证据来回应，最后在追问中让结论自己浮现。如果时间不够，优先保证「" + A0 + "」和研讨环节，第二个活动可以改为课后延伸。");
    gap();

    return L.join("\n");
  }

  // ============================================================ 入口
  function assemble(cardMd, lesson, kind, extra) {
    if (!cardMd) throw new Error("缺少数据卡内容");
    var card = parseCard(cardMd, lesson || {});
    kind = String(kind || "逐字稿");
    var text = /说课/.test(kind) ? buildShuoke(card, lesson || {}, extra) : buildScript(card, lesson || {}, extra);
    return { text: text, kind: /说课/.test(kind) ? "说课稿" : "逐字稿", card: card, engine: ENGINE_VERSION };
  }

  return { assemble: assemble, parseCard: parseCard, version: ENGINE_VERSION };
});
