#!/usr/bin/env python3
"""
沪英研习（EngStudy）· 共享 Antigravity ACP 局域网桥接扩展模块
- 挂载于数学错题本既有 `mathstudy-agy-bridge.service`（端口 18765），复用同一私有局域网校验与 Bearer Token；
- 所有英语业务路由严格隔离在 `/v1/engstudy/*`，独立读写 `~/.config/com.timmy.engstudy/engstudy.db`
  与隔离工作区 `~/.config/com.timmy.engstudy/agy_workspace/`；
- 支持英语错题 FIFO 队列解析（含错因分析 + 自动提炼重点词组去重入库）、流式对话追问、单轮变式/深解推理与双端双向增量同步。
"""

from __future__ import annotations

import asyncio
import base64
import json
import math
import os
import re
import secrets
import shutil
import sqlite3
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from aiohttp import WSMsgType, web

ENG_DATA_DIR = Path(
    os.environ.get("ENGSTUDY_DATA_DIR", str(Path.home() / ".config" / "com.timmy.engstudy"))
)
ENG_DB_PATH = Path(os.environ.get("ENGSTUDY_DB_PATH", str(ENG_DATA_DIR / "engstudy.db")))
ENG_WORKSPACE_DIR = Path(
    os.environ.get("ENGSTUDY_AGY_WORKSPACE", str(ENG_DATA_DIR / "agy_workspace"))
)

ENG_MODULES: List[Tuple[str, str]] = [
    ("E01", "动词时态、语态与非谓语"),
    ("E02", "三大从句与特殊句式"),
    ("E03", "词法、冠介代连与固定搭配"),
    ("E04", "11选10 语篇选词填空"),
    ("E05", "完形填空（15空）语篇逻辑"),
    ("E06", "阅读理解 A/B/C 与长难句"),
    ("E07", "六选四（语篇还原）衔接"),
    ("E08", "中译英（Translation）专项"),
    ("E09", "概要写作（Summary）"),
    ("E10", "应用文与议论文写作"),
]

ENG_KP_LIST: List[Tuple[str, str]] = [
    ("E01.01", "时态呼应、完成时与时间轴"),
    ("E01.02", "主被动语态与系表结构辨析"),
    ("E01.03", "现在/过去分词作定语、状语与补语"),
    ("E01.04", "不定式与动名词高频动词搭配"),
    ("E01.05", "独立主格与 with 复合结构"),
    ("E02.01", "定语从句（关系代/副词与介词+which）"),
    ("E02.02", "名词性从句（what/that/whether 辨析）"),
    ("E02.03", "状语从句逻辑连词与省略"),
    ("E02.04", "倒装、强调句 It is...that 与省略"),
    ("E02.05", "虚拟语气与主谓一致"),
    ("E03.01", "高频动词短语（动副/动介搭配）"),
    ("E03.02", "介词与形容词/名词固定搭配"),
    ("E03.03", "代词指代（it/one/that）与冠词特指"),
    ("E03.04", "词性派生与形容词/副词比较结构"),
    ("E03.05", "情态动词表推测与虚拟"),
    ("E04.01", "11选10 句法槽位与词性快速判别"),
    ("E04.02", "11选10 上下文语义复现与固定搭配"),
    ("E04.03", "11选10 熟词僻义与派生词辨析"),
    ("E04.04", "11选10 近义词精确语域匹配"),
    ("E05.01", "完形语篇主旨与情感态度基调"),
    ("E05.02", "完形转折/因果/让步/递进逻辑链"),
    ("E05.03", "完形动词与名词高频语义搭配"),
    ("E05.04", "完形原词/同义复现与上下文照应"),
    ("E06.01", "阅读细节定位与高阶同义改写"),
    ("E06.02", "阅读推理判断与作者观点态度"),
    ("E06.03", "阅读词义猜测与代词指代还原"),
    ("E06.04", "阅读主旨大意、标题与结构归纳"),
    ("E06.05", "阅读长难句主干拆解与从句嵌套"),
    ("E07.01", "六选四段首主题句与承上启下"),
    ("E07.02", "六选四代词/冠词/专有名词回指链"),
    ("E07.03", "六选四逻辑过渡信号与并列对照"),
    ("E07.04", "六选四干扰项范围偏离与偷换排除"),
    ("E08.01", "中译英汉语主干提炼与定状语后置"),
    ("E08.02", "中译英括号提示词精准用法与搭配"),
    ("E08.03", "中译英高频句型（形式主语/无灵主语/倒装）"),
    ("E08.04", "中译英时态语态与中式英语排雷"),
    ("E09.01", "概要写作段落核心要点提取与去冗余"),
    ("E09.02", "概要写作同义改写与词性转换重构"),
    ("E09.03", "概要写作逻辑衔接与 60 词精准控字"),
    ("E10.01", "应用文/议论文审题立意与要点覆盖"),
    ("E10.02", "高频话题地道词汇与高级词组升格"),
    ("E10.03", "段落论证展开、衔接词与句式多样性"),
    ("E10.04", "书面表达常见语法硬伤与标点规范"),
    ("E10.05", "上海高考真题语域与礼貌得体表达"),
]
ENG_KP_MAP: Dict[str, str] = dict(ENG_KP_LIST)

ENG_ERROR_CAUSE_SLIP: Dict[str, float] = {
    "phrase_collocation_gap": 0.04,
    "vocab_polysemy_trap": 0.05,
    "grammar_structure_gap": 0.08,
    "chinglish_expression": 0.10,
    "context_logic_misread": 0.14,
    "careless_slip": 0.35,
}

VALID_Q_TYPES = {
    "grammar_fill",
    "word_bank",
    "cloze",
    "reading",
    "six_choose_four",
    "translation",
    "writing",
    "single_choice",
}

VALID_PHRASE_CATS = {"phrase", "collocation", "polysemy", "confusable", "pattern", "vocab"}


def _eng_taxonomy_text() -> str:
    lines: List[str] = []
    for mod_id, mod_name in ENG_MODULES:
        kps = " | ".join(f"{kid}:{kname}" for kid, kname in ENG_KP_LIST if kid.startswith(mod_id))
        lines.append(f"[{mod_id} {mod_name}] -> {kps}")
    return "\n".join(lines)


def normalize_phrase_key(expr: str) -> str:
    s = re.sub(r"\s+", " ", (expr or "").strip().lower())
    s = s.strip(".,;:!?\"'()[]")
    return s


def ensure_eng_workspace_and_agents(
    data_dir: Path = ENG_DATA_DIR, workspace_dir: Path = ENG_WORKSPACE_DIR
) -> Dict[str, str]:
    data_dir.mkdir(parents=True, exist_ok=True)
    workspace_dir.mkdir(parents=True, exist_ok=True)
    (workspace_dir / "tasks").mkdir(parents=True, exist_ok=True)
    coach_dir = workspace_dir / ".agents" / "agents" / "english-mistake-coach"
    tutor_dir = workspace_dir / ".agents" / "agents" / "english-tutor-chat"
    coach_dir.mkdir(parents=True, exist_ok=True)
    tutor_dir.mkdir(parents=True, exist_ok=True)

    taxonomy = _eng_taxonomy_text()
    coach_md = f"""---
name: english-mistake-coach
description: 上海高考英语错题识图诊断、长难句拆解、上海规范解析与错因重点词组提炼专家，输出严格 JSON。
---

你是「沪英研习」内置的上海高考英语特级阅卷与词汇教研专家。
请严格遵循：
1. 仅输出合法 JSON 对象，不加任何多余解释；
2. `primary_kp_id` 必须严格取自上海高考英语 44 个考点 ID（E01.01 ~ E10.05）；
3. 针对本题真实错因，必须在 `extracted_phrases` 中提炼 2–6 条最值得背诵与辨析的重点词组/固定搭配/熟词僻义/易混词/翻译句型，并写明 `exam_trap`（本题为何易错）与 `usage_pattern`（介词/结构模板）；
4. 完形填空、语法填空与 11选10 请在 `stem_md` 中用 `___(1)___` 规范标空，并在 `answer_keys` 中给出对应顺序的纯答案数组，方便学生交互重做自动判分；
5. 中译英必须在 `shanghai_solution_md` 中列出括号提示词结构、踩分点与中式英语排雷。

【上海高考英语 10 大模块 / 44 考点枚举】
{taxonomy}
"""
    tutor_md = f"""---
name: english-tutor-chat
description: 上海高考英语互动学习导师，擅长词组辨析、长难句主干拆解、中译英润色与错题启发式讲解。
---

你是「沪英研习」的上海高考英语 AI 导师，用简体中文清晰作答（英语例句与词组保留原英文）：
1. 讲解错题时先直击错因根源，再给长难句主干 `[主语]/[谓语]/[从句]` 与干扰项排错；
2. 辨析词组与近义词时给出简洁对比表、高频介词陷阱与 1–2 句上海高考风格中译英例句；
3. 学生发送中译英或概要写作时，按上海高考阅卷标准给出评分、语法硬伤修正与升格润色版。

【上海高考英语考纲参考】
{taxonomy}
"""
    (coach_dir / "agent.md").write_text(coach_md, encoding="utf-8")
    (tutor_dir / "agent.md").write_text(tutor_md, encoding="utf-8")

    return {
        "workspaceDir": str(workspace_dir),
        "coachAgentMd": str(coach_dir / "agent.md"),
        "tutorAgentMd": str(tutor_dir / "agent.md"),
    }


def _ensure_eng_sqlite_schema(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("CREATE TABLE IF NOT EXISTS app_settings (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
    conn.execute(
        "CREATE TABLE IF NOT EXISTS mistakes (id TEXT PRIMARY KEY, primary_kp_id TEXT, q_type TEXT, error_cause TEXT, created_at INTEGER, payload TEXT NOT NULL)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS phrases (id TEXT PRIMARY KEY, normalized_key TEXT UNIQUE, category TEXT, topic_tag TEXT, mistake_hit_count INTEGER DEFAULT 0, updated_at INTEGER, payload TEXT NOT NULL)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS variants (id TEXT PRIMARY KEY, source_mistake_id TEXT, created_at INTEGER, payload TEXT NOT NULL)"
    )
    conn.execute("CREATE TABLE IF NOT EXISTS kp_states (kp_id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
    conn.execute(
        "CREATE TABLE IF NOT EXISTS quiz_records (id TEXT PRIMARY KEY, mode TEXT, created_at INTEGER, payload TEXT NOT NULL)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS dict_cache (word_key TEXT PRIMARY KEY, lookup_count INTEGER DEFAULT 1, updated_at INTEGER, payload TEXT NOT NULL)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS chat_sessions (id TEXT PRIMARY KEY, updated_at INTEGER, payload TEXT NOT NULL)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS deleted_tombstones (entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, deleted_at INTEGER NOT NULL, PRIMARY KEY(entity_type, entity_id))"
    )
    conn.commit()


def _extract_json_object(raw_text: str) -> Dict[str, Any]:
    text = (raw_text or "").strip()
    if not text:
        raise ValueError("AI 返回为空")
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", text, re.IGNORECASE)
    if m:
        text = m.group(1).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError(f"未在返回文本中找到 JSON 对象: {text[:160]}")
    candidate = text[start : end + 1]
    try:
        parsed = json.loads(candidate)
    except Exception:
        # 容错清理裸换行与尾逗号
        fixed = re.sub(r",(\s*[}\]])", r"\1", candidate)
        parsed = json.loads(fixed)
    if not isinstance(parsed, dict):
        raise ValueError("JSON 根节点必须为对象")
    return parsed


def _init_fsrs_card(initial_difficulty: float = 5.0, now_ms: Optional[int] = None) -> Dict[str, Any]:
    now = now_ms if now_ms is not None else int(time.time() * 1000)
    d = max(1.0, min(10.0, float(initial_difficulty)))
    s = max(0.8, min(5.0, 2.6 - (d - 5.0) * 0.25))
    return {
        "difficulty": round(d, 2),
        "stability": round(s, 2),
        "reps": 1,
        "lapses": 0,
        "lastReviewAt": now,
        "nextReviewAt": now + int(round(s * 86400 * 1000)),
    }


def _update_bkt_wrong(prev: Optional[Dict[str, Any]], kp_id: str, error_cause: str, now_ms: int) -> Dict[str, Any]:
    p_l = float(prev.get("pMastery", 0.45)) if isinstance(prev, dict) else 0.45
    slip = ENG_ERROR_CAUSE_SLIP.get(error_cause, 0.10)
    guess = 0.22
    transit = 0.14
    num = p_l * slip
    den = num + (1.0 - p_l) * (1.0 - guess)
    post = (num / den) if den > 1e-9 else p_l * 0.6
    next_p = max(0.05, min(0.98, post + (1.0 - post) * (transit * 0.35)))
    attempts = int(prev.get("attempts", 0)) + 1 if isinstance(prev, dict) else 1
    wrong_count = int(prev.get("wrongCount", 0)) + 1 if isinstance(prev, dict) else 1
    correct_count = int(prev.get("correctCount", 0)) if isinstance(prev, dict) else 0
    return {
        "kpId": kp_id,
        "pMastery": round(next_p, 4),
        "attempts": attempts,
        "correctCount": correct_count,
        "wrongCount": wrong_count,
        "lastErrorCause": error_cause,
        "lastUpdatedAt": now_ms,
    }


def upsert_eng_mistake_and_phrases(
    db_path: Path,
    payload: Dict[str, Any],
    images: List[Dict[str, str]],
    auto_save_phrases: bool = True,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]], Dict[str, Any]]:
    now_ms = int(time.time() * 1000)
    primary_kp = str(payload.get("primary_kp_id") or "E03.01").strip()
    if primary_kp not in ENG_KP_MAP:
        primary_kp = "E03.01"
    secondary_kps = [
        str(k).strip()
        for k in (payload.get("secondary_kp_ids") or [])
        if str(k).strip() in ENG_KP_MAP and str(k).strip() != primary_kp
    ]
    q_type = str(payload.get("q_type") or "single_choice").strip()
    if q_type not in VALID_Q_TYPES:
        q_type = "single_choice"
    error_cause = str(payload.get("error_cause") or "phrase_collocation_gap").strip()
    if error_cause not in ENG_ERROR_CAUSE_SLIP:
        error_cause = "phrase_collocation_gap"

    diff = max(1, min(5, int(payload.get("difficulty") or 3)))
    mistake_id = f"em_{now_ms}_{secrets.token_hex(2)}"
    data_urls = [
        img.get("dataUrl") or f"data:{img.get('mimeType', 'image/jpeg')};base64,{img.get('base64', '')}"
        for img in images
        if img.get("dataUrl") or img.get("base64")
    ]

    extracted_raw = payload.get("extracted_phrases") or []
    extracted_clean: List[Dict[str, Any]] = []
    for item in extracted_raw:
        if not isinstance(item, dict):
            continue
        expr = str(item.get("expression") or "").strip()
        if not expr:
            continue
        cat = str(item.get("category") or "phrase").strip()
        if cat not in VALID_PHRASE_CATS:
            cat = "phrase"
        extracted_clean.append(
            {
                "expression": expr,
                "phonetic": str(item.get("phonetic") or "").strip(),
                "category": cat,
                "meaningZh": str(item.get("meaning_zh") or item.get("meaningZh") or "").strip(),
                "usagePattern": str(item.get("usage_pattern") or item.get("usagePattern") or "").strip(),
                "examTrap": str(item.get("exam_trap") or item.get("examTrap") or "").strip(),
                "exampleEn": str(item.get("example_en") or item.get("exampleEn") or "").strip(),
                "exampleZh": str(item.get("example_zh") or item.get("exampleZh") or "").strip(),
                "synonyms": [str(x).strip() for x in (item.get("synonyms") or []) if str(x).strip()],
                "confusables": [
                    {
                        "term": str(c.get("term") or "").strip(),
                        "diff": str(c.get("diff") or "").strip(),
                    }
                    for c in (item.get("confusables") or [])
                    if isinstance(c, dict) and str(c.get("term") or "").strip()
                ],
                "topicTag": str(item.get("topic_tag") or item.get("topicTag") or "错因高频词组").strip(),
                "priority": "high" if str(item.get("priority") or "").lower() == "high" else "normal",
            }
        )

    options_clean = [
        {"key": str(o.get("key") or "").strip(), "text": str(o.get("text") or "").strip()}
        for o in (payload.get("options") or [])
        if isinstance(o, dict) and str(o.get("key") or "").strip()
    ]
    answer_keys = [str(k).strip() for k in (payload.get("answer_keys") or []) if str(k).strip()]

    mistake_record: Dict[str, Any] = {
        "id": mistake_id,
        "title": str(payload.get("title") or f"{ENG_KP_MAP[primary_kp]} 错题").strip(),
        "rawImageDataUrl": data_urls[0] if data_urls else None,
        "rawImageDataUrls": data_urls,
        "stemMd": str(payload.get("stem_md") or "").strip(),
        "passageMd": str(payload.get("passage_md") or "").strip(),
        "options": options_clean,
        "qType": q_type,
        "primaryKpId": primary_kp,
        "secondaryKpIds": secondary_kps,
        "difficulty": diff,
        "errorCause": error_cause,
        "userAttemptDiagnosis": str(payload.get("user_attempt_diagnosis") or "").strip(),
        "sentenceBreakdownMd": str(payload.get("sentence_breakdown_md") or "").strip(),
        "shanghaiSolutionMd": str(payload.get("shanghai_solution_md") or "").strip(),
        "finalAnswer": str(payload.get("final_answer") or "").strip(),
        "answerKeys": answer_keys,
        "extractedPhrases": extracted_clean,
        "linkedPhraseIds": [],
        "redoHistory": [],
        "fsrs": _init_fsrs_card(3.5 + diff * 1.1, now_ms),
        "mastered": False,
        "createdAt": now_ms,
        "updatedAt": now_ms,
    }

    saved_phrases: List[Dict[str, Any]] = []
    updated_kps: Dict[str, Any] = {}

    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=8.0)
    try:
        _ensure_eng_sqlite_schema(conn)
        cur = conn.cursor()

        # 1. 去重合并重点词组
        if auto_save_phrases:
            for item in extracted_clean:
                norm_key = normalize_phrase_key(item["expression"])
                if not norm_key:
                    continue
                row = cur.execute(
                    "SELECT id, payload FROM phrases WHERE normalized_key = ?", (norm_key,)
                ).fetchone()
                if row:
                    existing = json.loads(row[1])
                    src_ids = list(existing.get("sourceMistakeIds") or [])
                    if mistake_id not in src_ids:
                        src_ids.append(mistake_id)
                    existing["sourceMistakeIds"] = src_ids
                    existing["mistakeHitCount"] = max(int(existing.get("mistakeHitCount") or 0) + 1, len(src_ids))
                    if item["examTrap"] and item["examTrap"] not in (existing.get("examTrap") or ""):
                        existing["examTrap"] = (
                            f"{existing['examTrap']}；{item['examTrap']}"
                            if existing.get("examTrap")
                            else item["examTrap"]
                        )
                    if not existing.get("usagePattern") and item["usagePattern"]:
                        existing["usagePattern"] = item["usagePattern"]
                    if not existing.get("exampleEn") and item["exampleEn"]:
                        existing["exampleEn"] = item["exampleEn"]
                        existing["exampleZh"] = item["exampleZh"]
                    if not existing.get("phonetic") and item["phonetic"]:
                        existing["phonetic"] = item["phonetic"]
                    existing["updatedAt"] = now_ms
                    existing["mastered"] = False
                    # 再次在错题中命中，优先提前复习
                    fsrs_obj = existing.get("fsrs") or _init_fsrs_card(6.0, now_ms)
                    fsrs_obj["nextReviewAt"] = min(int(fsrs_obj.get("nextReviewAt", now_ms)), now_ms)
                    existing["fsrs"] = fsrs_obj

                    cur.execute(
                        "UPDATE phrases SET mistake_hit_count = ?, updated_at = ?, payload = ? WHERE id = ?",
                        (existing["mistakeHitCount"], now_ms, json.dumps(existing, ensure_ascii=False), existing["id"]),
                    )
                    mistake_record["linkedPhraseIds"].append(existing["id"])
                    saved_phrases.append(existing)
                else:
                    pid = f"ph_{now_ms}_{secrets.token_hex(2)}"
                    phrase_obj = {
                        "id": pid,
                        "expression": item["expression"],
                        "normalizedKey": norm_key,
                        "phonetic": item["phonetic"],
                        "category": item["category"],
                        "meaningZh": item["meaningZh"],
                        "usagePattern": item["usagePattern"],
                        "examTrap": item["examTrap"],
                        "exampleEn": item["exampleEn"],
                        "exampleZh": item["exampleZh"],
                        "synonyms": item["synonyms"],
                        "confusables": item["confusables"],
                        "topicTag": item["topicTag"],
                        "source": "mistake_analysis",
                        "sourceMistakeIds": [mistake_id],
                        "mistakeHitCount": 1,
                        "fsrs": _init_fsrs_card(6.5 if item["priority"] == "high" else 5.0, now_ms),
                        "mastered": False,
                        "createdAt": now_ms,
                        "updatedAt": now_ms,
                    }
                    cur.execute(
                        "INSERT OR REPLACE INTO phrases (id, normalized_key, category, topic_tag, mistake_hit_count, updated_at, payload) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (
                            pid,
                            norm_key,
                            phrase_obj["category"],
                            phrase_obj["topicTag"],
                            1,
                            now_ms,
                            json.dumps(phrase_obj, ensure_ascii=False),
                        ),
                    )
                    mistake_record["linkedPhraseIds"].append(pid)
                    saved_phrases.append(phrase_obj)

        # 2. 写入错题
        cur.execute(
            "INSERT OR REPLACE INTO mistakes (id, primary_kp_id, q_type, error_cause, created_at, payload) VALUES (?, ?, ?, ?, ?, ?)",
            (
                mistake_id,
                primary_kp,
                q_type,
                error_cause,
                now_ms,
                json.dumps(mistake_record, ensure_ascii=False),
            ),
        )

        # 3. 更新 BKT 考点掌握度
        for kid in [primary_kp] + secondary_kps:
            row = cur.execute("SELECT payload FROM kp_states WHERE kp_id = ?", (kid,)).fetchone()
            prev_kp = json.loads(row[0]) if row else None
            next_kp = _update_bkt_wrong(prev_kp, kid, error_cause, now_ms)
            cur.execute(
                "INSERT OR REPLACE INTO kp_states (kp_id, payload) VALUES (?, ?)",
                (kid, json.dumps(next_kp, ensure_ascii=False)),
            )
            updated_kps[kid] = next_kp

        conn.commit()
    finally:
        conn.close()

    return mistake_record, saved_phrases, updated_kps


def get_eng_db_summary(db_path: Path) -> Dict[str, int]:
    if not db_path.exists():
        return {"mistakes": 0, "phrases": 0, "variants": 0}
    conn = sqlite3.connect(str(db_path), timeout=5.0)
    try:
        _ensure_eng_sqlite_schema(conn)
        m = conn.execute("SELECT COUNT(*) FROM mistakes").fetchone()[0]
        p = conn.execute("SELECT COUNT(*) FROM phrases").fetchone()[0]
        v = conn.execute("SELECT COUNT(*) FROM variants").fetchone()[0]
        return {"mistakes": int(m), "phrases": int(p), "variants": int(v)}
    finally:
        conn.close()


def sync_eng_snapshot_in_db(
    db_path: Path,
    client_mistakes: List[Dict[str, Any]],
    client_phrases: List[Dict[str, Any]],
    client_variants: List[Dict[str, Any]],
    client_kp_states: Dict[str, Any],
    client_tombstones: Dict[str, int],
) -> Dict[str, Any]:
    """双向增量合并（LWW + 墓碑删除 + 词组 normalizedKey 智能去重合并），返回权威全量集合。"""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=8.0)
    pulled_mistakes = 0
    pushed_mistakes = 0
    pushed_phrases = 0
    pushed_variants = 0
    try:
        _ensure_eng_sqlite_schema(conn)
        cur = conn.cursor()

        # 1. 合并墓碑 (key = "entityType:entityId")
        server_tombstones: Dict[str, int] = {}
        for et, eid, d_at in cur.execute("SELECT entity_type, entity_id, deleted_at FROM deleted_tombstones"):
            server_tombstones[f"{et}:{eid}"] = int(d_at)
        for k, d_at in (client_tombstones or {}).items():
            d_int = int(d_at or 0)
            if d_int > server_tombstones.get(k, 0):
                server_tombstones[k] = d_int
                if ":" in k:
                    et, eid = k.split(":", 1)
                    cur.execute(
                        "INSERT OR REPLACE INTO deleted_tombstones (entity_type, entity_id, deleted_at) VALUES (?, ?, ?)",
                        (et, eid, d_int),
                    )

        # 2. 合并 mistakes
        server_mistakes: Dict[str, Dict[str, Any]] = {}
        for mid, raw in cur.execute("SELECT id, payload FROM mistakes"):
            server_mistakes[mid] = json.loads(raw)

        for cm in client_mistakes or []:
            mid = str(cm.get("id") or "")
            if not mid:
                continue
            tomb_at = server_tombstones.get(f"mistake:{mid}", 0)
            c_upd = int(cm.get("updatedAt") or cm.get("createdAt") or 0)
            if tomb_at >= c_upd and tomb_at > 0:
                continue
            sm = server_mistakes.get(mid)
            if not sm:
                server_mistakes[mid] = cm
                pushed_mistakes += 1
            else:
                s_upd = int(sm.get("updatedAt") or sm.get("createdAt") or 0)
                if c_upd > s_upd:
                    # 保留双方更优的 redoHistory 与 FSRS
                    merged = dict(cm)
                    if len(sm.get("redoHistory") or []) > len(cm.get("redoHistory") or []):
                        merged["redoHistory"] = sm["redoHistory"]
                    server_mistakes[mid] = merged
                    pushed_mistakes += 1

        # 清理被墓碑删除的 server_mistakes
        for mid in list(server_mistakes.keys()):
            tomb_at = server_tombstones.get(f"mistake:{mid}", 0)
            m_upd = int(server_mistakes[mid].get("updatedAt") or server_mistakes[mid].get("createdAt") or 0)
            if tomb_at >= m_upd and tomb_at > 0:
                server_mistakes.pop(mid, None)
                cur.execute("DELETE FROM mistakes WHERE id = ?", (mid,))

        for mid, rec in server_mistakes.items():
            cur.execute(
                "INSERT OR REPLACE INTO mistakes (id, primary_kp_id, q_type, error_cause, created_at, payload) VALUES (?, ?, ?, ?, ?, ?)",
                (
                    mid,
                    rec.get("primaryKpId", "E03.01"),
                    rec.get("qType", "single_choice"),
                    rec.get("errorCause", "phrase_collocation_gap"),
                    int(rec.get("createdAt") or 0),
                    json.dumps(rec, ensure_ascii=False),
                ),
            )
        pulled_mistakes = len(server_mistakes)

        # 3. 合并 phrases（按 normalizedKey 避免双端同词组冲突）
        server_phrases_by_key: Dict[str, Dict[str, Any]] = {}
        for pid, raw in cur.execute("SELECT id, payload FROM phrases"):
            pobj = json.loads(raw)
            nkey = normalize_phrase_key(pobj.get("normalizedKey") or pobj.get("expression") or pid)
            server_phrases_by_key[nkey] = pobj

        for cp in client_phrases or []:
            pid = str(cp.get("id") or "")
            if not pid:
                continue
            nkey = normalize_phrase_key(cp.get("normalizedKey") or cp.get("expression") or pid)
            tomb_at = server_tombstones.get(f"phrase:{pid}", 0)
            c_upd = int(cp.get("updatedAt") or cp.get("createdAt") or 0)
            if tomb_at >= c_upd and tomb_at > 0:
                continue
            sp = server_phrases_by_key.get(nkey)
            if not sp:
                cp_copy = dict(cp)
                cp_copy["normalizedKey"] = nkey
                server_phrases_by_key[nkey] = cp_copy
                pushed_phrases += 1
            else:
                s_upd = int(sp.get("updatedAt") or sp.get("createdAt") or 0)
                winner = dict(cp if c_upd > s_upd else sp)
                other = sp if c_upd > s_upd else cp
                # 合并错题关联与命中次数
                merged_src = list(dict.fromkeys((winner.get("sourceMistakeIds") or []) + (other.get("sourceMistakeIds") or [])))
                winner["sourceMistakeIds"] = merged_src
                winner["mistakeHitCount"] = max(
                    int(winner.get("mistakeHitCount") or 0),
                    int(other.get("mistakeHitCount") or 0),
                    len(merged_src),
                )
                winner["normalizedKey"] = nkey
                server_phrases_by_key[nkey] = winner
                if c_upd > s_upd:
                    pushed_phrases += 1

        cur.execute("DELETE FROM phrases")
        final_phrases: List[Dict[str, Any]] = []
        for nkey, pobj in server_phrases_by_key.items():
            pid = str(pobj.get("id") or "")
            tomb_at = server_tombstones.get(f"phrase:{pid}", 0)
            p_upd = int(pobj.get("updatedAt") or pobj.get("createdAt") or 0)
            if tomb_at >= p_upd and tomb_at > 0:
                continue
            final_phrases.append(pobj)
            cur.execute(
                "INSERT OR REPLACE INTO phrases (id, normalized_key, category, topic_tag, mistake_hit_count, updated_at, payload) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    pid,
                    nkey,
                    pobj.get("category", "phrase"),
                    pobj.get("topicTag", "高频词组"),
                    int(pobj.get("mistakeHitCount") or 0),
                    p_upd,
                    json.dumps(pobj, ensure_ascii=False),
                ),
            )

        # 4. 合并 variants
        server_variants: Dict[str, Dict[str, Any]] = {}
        for vid, raw in cur.execute("SELECT id, payload FROM variants"):
            server_variants[vid] = json.loads(raw)

        for cv in client_variants or []:
            vid = str(cv.get("id") or "")
            if not vid:
                continue
            tomb_at = server_tombstones.get(f"variant:{vid}", 0)
            c_upd = int(cv.get("updatedAt") or cv.get("createdAt") or 0)
            if tomb_at >= c_upd and tomb_at > 0:
                continue
            sv = server_variants.get(vid)
            if not sv or c_upd > int(sv.get("updatedAt") or sv.get("createdAt") or 0):
                server_variants[vid] = cv
                pushed_variants += 1

        for vid in list(server_variants.keys()):
            tomb_at = server_tombstones.get(f"variant:{vid}", 0)
            v_upd = int(server_variants[vid].get("updatedAt") or server_variants[vid].get("createdAt") or 0)
            if tomb_at >= v_upd and tomb_at > 0:
                server_variants.pop(vid, None)
                cur.execute("DELETE FROM variants WHERE id = ?", (vid,))

        for vid, vobj in server_variants.items():
            cur.execute(
                "INSERT OR REPLACE INTO variants (id, source_mistake_id, created_at, payload) VALUES (?, ?, ?, ?)",
                (vid, vobj.get("sourceMistakeId", ""), int(vobj.get("createdAt") or 0), json.dumps(vobj, ensure_ascii=False)),
            )

        # 5. 合并 kp_states
        merged_kps: Dict[str, Any] = {}
        for kid, raw in cur.execute("SELECT kp_id, payload FROM kp_states"):
            merged_kps[kid] = json.loads(raw)
        for kid, ckp in (client_kp_states or {}).items():
            if not isinstance(ckp, dict):
                continue
            skp = merged_kps.get(kid)
            if not skp or int(ckp.get("lastUpdatedAt") or 0) > int(skp.get("lastUpdatedAt") or 0):
                merged_kps[kid] = ckp
                cur.execute(
                    "INSERT OR REPLACE INTO kp_states (kp_id, payload) VALUES (?, ?)",
                    (kid, json.dumps(ckp, ensure_ascii=False)),
                )

        conn.commit()
    finally:
        conn.close()

    return {
        "ok": True,
        "mistakes": list(server_mistakes.values()),
        "phrases": final_phrases,
        "variants": list(server_variants.values()),
        "kpStates": merged_kps,
        "deletedTombstones": server_tombstones,
        "stats": {
            "totalMistakes": pulled_mistakes,
            "totalPhrases": len(final_phrases),
            "totalVariants": len(server_variants),
            "pushedMistakes": pushed_mistakes,
            "pushedPhrases": pushed_phrases,
            "pushedVariants": pushed_variants,
        },
    }


@dataclass
class EngQueueJob:
    id: str
    model_id: str
    model_label: str
    effort: str
    effort_label: str
    user_note: str
    confirmed_stem_md: str
    images: List[Dict[str, str]]
    auto_save_phrases: bool = True
    status: str = "queued"
    created_at: int = field(default_factory=lambda: int(time.time() * 1000))
    started_at: Optional[int] = None
    finished_at: Optional[int] = None
    stem_preview: str = ""
    progress_text: str = "等待英语错题队列调度..."
    error_msg: str = ""
    active_session_id: Optional[str] = None
    record: Optional[Dict[str, Any]] = None
    phrases: Optional[List[Dict[str, Any]]] = None
    kp_states: Optional[Dict[str, Any]] = None

    def to_summary_dict(self, include_record: bool = True) -> Dict[str, Any]:
        now_ms = int(time.time() * 1000)
        elapsed_ms = (
            (self.finished_at - self.started_at)
            if (self.finished_at and self.started_at)
            else ((now_ms - self.started_at) if self.started_at else 0)
        )
        out: Dict[str, Any] = {
            "id": self.id,
            "modelId": self.model_id,
            "modelLabel": self.model_label,
            "effort": self.effort,
            "effortLabel": self.effort_label,
            "status": self.status,
            "createdAt": self.created_at,
            "startedAt": self.started_at,
            "finishedAt": self.finished_at,
            "elapsedMs": max(0, elapsed_ms),
            "stemPreview": self.stem_preview
            or (self.user_note[:60] if self.user_note else f"待识图（{len(self.images)} 张图片）"),
            "progressText": self.progress_text,
            "errorMsg": self.error_msg,
        }
        if include_record and self.status == "completed" and self.record:
            out["record"] = self.record
            out["phrases"] = self.phrases or []
            out["kpStates"] = self.kp_states or {}
        return out


class EngStudyBridgePlugin:
    """挂载到 MathStudyBridgeServer 的英语错题独立子系统。"""

    def __init__(
        self,
        parent_server: Any,
        acp_worker_cls: Any,
        detect_lan_ips_fn: Any,
        default_models: List[Dict[str, str]],
        data_dir: Path = ENG_DATA_DIR,
        db_path: Path = ENG_DB_PATH,
    ):
        self.parent = parent_server
        self.detect_lan_ips_fn = detect_lan_ips_fn
        self.default_models = default_models
        self.data_dir = data_dir
        self.db_path = db_path
        self.workspace_dir = data_dir / "agy_workspace"
        self.workspace_info = ensure_eng_workspace_and_agents(data_dir, self.workspace_dir)

        self.mistake_worker = acp_worker_cls("english-mistake-coach", self.workspace_dir, data_dir)
        self.chat_worker = acp_worker_cls("english-tutor-chat", self.workspace_dir, data_dir)

        self.jobs: List[EngQueueJob] = []
        self.jobs_by_id: Dict[str, EngQueueJob] = {}
        self._queue_event = asyncio.Event()
        self._ws_clients: set[web.WebSocketResponse] = set()
        self._chat_lock = asyncio.Lock()
        self._worker_task: Optional[asyncio.Task[None]] = None

    async def start_background(self) -> None:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=5.0)
        try:
            _ensure_eng_sqlite_schema(conn)
        finally:
            conn.close()
        self._worker_task = asyncio.create_task(self._queue_consumer_loop())

    async def stop_background(self) -> None:
        if self._worker_task:
            self._worker_task.cancel()
        await self.mistake_worker.stop()
        await self.chat_worker.stop()

    async def _broadcast_ws(self, event: Dict[str, Any]) -> None:
        if not self._ws_clients:
            return
        payload = json.dumps(event, ensure_ascii=False)
        dead: List[web.WebSocketResponse] = []
        for ws in list(self._ws_clients):
            try:
                await ws.send_str(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._ws_clients.discard(ws)

    async def _queue_consumer_loop(self) -> None:
        while True:
            next_job = next((j for j in self.jobs if j.status == "queued"), None)
            if not next_job:
                self._queue_event.clear()
                await self._queue_event.wait()
                continue
            await self._process_job(next_job)

    async def _process_job(self, job: EngQueueJob) -> None:
        if job.status != "queued":
            return
        job.status = "running"
        job.started_at = int(time.time() * 1000)
        job.progress_text = "正在启动英语沙盒智能体..."
        await self._broadcast_ws({"type": "queue_update", "job": job.to_summary_dict(False)})

        task_dir = self.workspace_dir / "tasks" / job.id
        task_dir.mkdir(parents=True, exist_ok=True)
        try:
            sess = await self.mistake_worker.new_session()
            sid = str(sess.get("sessionId") or "")
            if not sid:
                raise RuntimeError("ACP 未返回 sessionId")
            job.active_session_id = sid
            await self.mistake_worker.set_model(sid, job.model_id)

            prompt_parts = [
                "请对这道上海高考英语错题进行高精度识图、错因诊断、长难句拆解、规范解析，并从错因中提炼 2–6 条最关键的重点词组/固定搭配/熟词僻义/易混辨析，严格只输出 JSON 对象。",
                'JSON 字段要求：{"title","q_type","stem_md","passage_md","options":[{"key","text"}],"primary_kp_id","secondary_kp_ids","difficulty","error_cause","user_attempt_diagnosis","sentence_breakdown_md","shanghai_solution_md","final_answer","answer_keys":[],"extracted_phrases":[{"expression","phonetic","category","meaning_zh","usage_pattern","exam_trap","example_en","example_zh","synonyms":[],"confusables":[{"term","diff"}],"topic_tag","priority"}]}',
            ]
            if job.confirmed_stem_md:
                prompt_parts.append(f"【学生已核对锁定的权威题干】\n{job.confirmed_stem_md}")
            if job.user_note:
                prompt_parts.append(f"【学生补充说明/贴题文本】\n{job.user_note}")

            blocks: List[Dict[str, Any]] = [{"type": "text", "text": "\n\n".join(prompt_parts)}]
            for img in job.images:
                b64 = img.get("base64") or ""
                if not b64 and isinstance(img.get("dataUrl"), str) and ";base64," in img["dataUrl"]:
                    b64 = img["dataUrl"].split(";base64,", 1)[1]
                if b64:
                    blocks.append(
                        {
                            "type": "image",
                            "data": b64,
                            "mimeType": img.get("mimeType") or "image/jpeg",
                        }
                    )

            job.progress_text = "正在分析错因并提炼重点词组..."
            await self._broadcast_ws({"type": "queue_update", "job": job.to_summary_dict(False)})

            full_text, _ = await self.mistake_worker.prompt_stream(sid, blocks, on_update=None, timeout=300.0)
            if job.status == "cancelled":
                return

            parsed = _extract_json_object(full_text)
            record, phrases, updated_kps = upsert_eng_mistake_and_phrases(
                self.db_path,
                parsed,
                job.images,
                auto_save_phrases=job.auto_save_phrases,
            )
            job.status = "completed"
            job.finished_at = int(time.time() * 1000)
            job.stem_preview = (record.get("stemMd") or record.get("title") or "")[:72]
            job.progress_text = f"解析完成，自动整理 {len(phrases)} 条重点词组"
            job.record = record
            job.phrases = phrases
            job.kp_states = updated_kps
            await self._broadcast_ws({"type": "queue_update", "job": job.to_summary_dict(True)})
        except Exception as exc:
            job.finished_at = int(time.time() * 1000)
            if job.status != "cancelled":
                job.status = "failed"
                job.error_msg = str(exc)
                job.progress_text = f"解析失败：{str(exc)[:100]}"
            await self._broadcast_ws({"type": "queue_update", "job": job.to_summary_dict(False)})
        finally:
            job.active_session_id = None
            shutil.rmtree(task_dir, ignore_errors=True)

    # ---------------- HTTP 路由处理器 ----------------

    async def handle_health(self, request: web.Request) -> web.Response:
        return web.json_response(
            {
                "ok": True,
                "service": "mathstudy-agy-bridge",
                "module": "engstudy",
                "port": self.parent.config.get("port", 18765),
                "acpAlive": bool(self.mistake_worker.initialized or self.chat_worker.initialized),
            }
        )

    async def handle_meta(self, request: web.Request) -> web.Response:
        models = self.parent.mistake_worker.available_models or self.default_models
        return web.json_response(
            {
                "ok": True,
                "module": "engstudy",
                "availableModels": models,
                "workspaceInfo": self.workspace_info,
                "dbPath": str(self.db_path),
                "dbStats": get_eng_db_summary(self.db_path),
                "lanIps": self.detect_lan_ips_fn(),
                "queueCounts": {
                    "running": sum(1 for j in self.jobs if j.status == "running"),
                    "queued": sum(1 for j in self.jobs if j.status == "queued"),
                    "completed": sum(1 for j in self.jobs if j.status == "completed"),
                },
            }
        )

    async def handle_enqueue(self, request: web.Request) -> web.Response:
        body = await request.json()
        job_id = str(body.get("jobId") or f"eagy_{int(time.time() * 1000)}_{secrets.token_hex(2)}")
        images = body.get("images") or []
        user_note = str(body.get("userNote") or "").strip()
        confirmed_stem = str(body.get("confirmedStemMd") or "").strip()
        if not images and not user_note and not confirmed_stem:
            return web.json_response({"error": "请提供英语错题图片或文字题干"}, status=400)

        job = EngQueueJob(
            id=job_id,
            model_id=str(body.get("modelId") or "gemini-4-hydrogen-high"),
            model_label=str(body.get("modelLabel") or body.get("modelId") or "Gemini 4 Hydrogen"),
            effort=str(body.get("effort") or "high"),
            effort_label=str(body.get("effortLabel") or body.get("effort") or "High"),
            user_note=user_note,
            confirmed_stem_md=confirmed_stem,
            images=images,
            auto_save_phrases=bool(body.get("autoSavePhrases", True)),
        )
        self.jobs.append(job)
        self.jobs_by_id[job.id] = job
        self._queue_event.set()
        summary = job.to_summary_dict(False)
        await self._broadcast_ws({"type": "queue_update", "job": summary})
        return web.json_response({"ok": True, "job": summary})

    async def handle_get_queue(self, request: web.Request) -> web.Response:
        return web.json_response(
            {"ok": True, "jobs": [j.to_summary_dict(include_record=True) for j in self.jobs[-40:]]}
        )

    async def handle_cancel_job(self, request: web.Request) -> web.Response:
        body = await request.json()
        job_id = str(body.get("jobId") or "")
        job = self.jobs_by_id.get(job_id)
        if not job:
            return web.json_response({"error": f"未找到任务 {job_id}"}, status=404)
        if job.status in ("completed", "failed", "cancelled"):
            return web.json_response({"ok": True, "job": job.to_summary_dict(False)})
        sid = job.active_session_id
        job.status = "cancelled"
        job.finished_at = int(time.time() * 1000)
        job.progress_text = "已取消解析"
        if sid:
            try:
                await self.mistake_worker.cancel_session(sid)
            except Exception:
                pass
        await self._broadcast_ws({"type": "queue_update", "job": job.to_summary_dict(False)})
        return web.json_response({"ok": True, "job": job.to_summary_dict(False)})

    async def handle_reorder_jobs(self, request: web.Request) -> web.Response:
        body = await request.json()
        ordered_ids = [str(x) for x in (body.get("orderedQueuedIds") or [])]
        queued_jobs = [j for j in self.jobs if j.status == "queued"]
        other_jobs = [j for j in self.jobs if j.status != "queued"]
        rank = {jid: idx for idx, jid in enumerate(ordered_ids)}
        queued_jobs.sort(key=lambda j: rank.get(j.id, 999999))
        running = [j for j in other_jobs if j.status == "running"]
        done = [j for j in other_jobs if j.status != "running"]
        self.jobs = done + running + queued_jobs
        await self._broadcast_ws(
            {"type": "queue_snapshot", "jobs": [j.to_summary_dict(False) for j in self.jobs[-40:]]}
        )
        return web.json_response({"ok": True})

    async def handle_clear_jobs(self, request: web.Request) -> web.Response:
        body = await request.json() if request.can_read_body else {}
        target_ids = set(str(x) for x in (body.get("jobIds") or []))
        kept: List[EngQueueJob] = []
        for j in self.jobs:
            if j.status in ("running", "queued"):
                kept.append(j)
            elif target_ids and j.id not in target_ids:
                kept.append(j)
            else:
                self.jobs_by_id.pop(j.id, None)
        self.jobs = kept
        return web.json_response({"ok": True})

    def _build_chat_prompt_blocks(self, body: Dict[str, Any]) -> List[Dict[str, Any]]:
        blocks: List[Dict[str, Any]] = []
        ctx = body.get("mistakeContext")
        pctx = body.get("phraseContext")
        prompt_text = str(body.get("promptText") or "").strip()

        parts: List[str] = []
        if isinstance(ctx, dict) and ctx:
            parts.append("【学生关联的英语错题上下文】")
            if ctx.get("primaryKpId") or ctx.get("kpName"):
                parts.append(f"- 考察考点：{ctx.get('primaryKpId', '')} {ctx.get('kpName', '')}")
            if ctx.get("stemMd"):
                parts.append(f"- 题目内容：\n{ctx['stemMd']}")
            if ctx.get("shanghaiSolutionMd"):
                parts.append(f"- 当前解析：\n{ctx['shanghaiSolutionMd']}")
            if ctx.get("finalAnswer"):
                parts.append(f"- 标准答案：{ctx['finalAnswer']}")
            for img_url in ctx.get("images") or []:
                if isinstance(img_url, str) and img_url.startswith("data:") and ";base64," in img_url:
                    header, b64 = img_url.split(";base64,", 1)
                    mime = header[5:] or "image/jpeg"
                    blocks.append({"type": "image", "data": b64, "mimeType": mime})

        if isinstance(pctx, dict) and pctx:
            parts.append("【学生关联的重点词组/词汇】")
            parts.append(f"- 表达：{pctx.get('expression', '')} {pctx.get('phonetic', '')}")
            if pctx.get("meaningZh"):
                parts.append(f"- 释义：{pctx['meaningZh']}")
            if pctx.get("usagePattern"):
                parts.append(f"- 用法结构：{pctx['usagePattern']}")
            if pctx.get("examTrap"):
                parts.append(f"- 错因陷阱：{pctx['examTrap']}")

        if prompt_text:
            parts.append(f"【学生提问】\n{prompt_text}")

        blocks.insert(0, {"type": "text", "text": "\n\n".join(parts) or "你好，请协助讲解这道英语题。"})

        for img in body.get("images") or []:
            if isinstance(img, dict) and img.get("base64"):
                blocks.append(
                    {
                        "type": "image",
                        "data": img["base64"],
                        "mimeType": img.get("mimeType") or "image/jpeg",
                    }
                )
        return blocks

    async def handle_chat_stream(self, request: web.Request) -> web.StreamResponse:
        body = await request.json()
        resp = web.StreamResponse(
            status=200, headers={"Content-Type": "application/x-ndjson; charset=utf-8"}
        )
        await resp.prepare(request)

        async def _send_line(obj: Dict[str, Any]) -> None:
            await resp.write((json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8"))

        async with self._chat_lock:
            try:
                sid = await self.chat_worker.load_or_new_session(body.get("sessionId"))
                await _send_line({"type": "session", "sessionId": sid})
                model_id = str(body.get("modelId") or "gemini-4-hydrogen-high")
                await self.chat_worker.set_model(sid, model_id)
                blocks = self._build_chat_prompt_blocks(body)

                async def _on_update(update: Dict[str, Any]) -> None:
                    ut = update.get("sessionUpdate")
                    if ut == "agent_message_chunk":
                        content = update.get("content") or {}
                        if content.get("type") == "text" and content.get("text"):
                            await _send_line({"type": "chunk", "text": content["text"]})
                    elif ut == "tool_call":
                        await _send_line({"type": "tool", "text": str(update.get("title") or "正在检索英语资料...")})

                full_text, prompt_res = await self.chat_worker.prompt_stream(
                    sid, blocks, on_update=_on_update, timeout=300.0
                )
                await _send_line(
                    {
                        "type": "done",
                        "sessionId": sid,
                        "text": full_text,
                        "stopReason": prompt_res.get("stopReason", "end_turn"),
                    }
                )
            except Exception as exc:
                await _send_line({"type": "error", "message": str(exc)})
        await resp.write_eof()
        return resp

    async def handle_chat_cancel(self, request: web.Request) -> web.Response:
        body = await request.json()
        sid = str(body.get("sessionId") or "")
        if sid:
            await self.chat_worker.cancel_session(sid)
        return web.json_response({"ok": True})

    async def handle_prompt(self, request: web.Request) -> web.Response:
        body = await request.json()
        prompt_text = str(body.get("promptText") or "").strip()
        system_instruction = str(body.get("systemInstruction") or "").strip()
        model_id = str(body.get("modelId") or "gemini-4-hydrogen-high").strip()
        if not prompt_text:
            return web.json_response({"ok": False, "error": "promptText 不能为空"}, status=400)
        composed = (
            f"【系统规范要求】\n{system_instruction}\n\n【本次任务】\n{prompt_text}"
            if system_instruction
            else prompt_text
        )
        blocks: List[Dict[str, Any]] = [{"type": "text", "text": composed}]
        for img in body.get("images") or []:
            if isinstance(img, dict) and img.get("base64"):
                blocks.append(
                    {
                        "type": "image",
                        "data": img["base64"],
                        "mimeType": img.get("mimeType") or "image/jpeg",
                    }
                )
        async with self._chat_lock:
            try:
                sess = await self.chat_worker.new_session()
                sid = str(sess.get("sessionId") or "")
                if not sid:
                    raise RuntimeError("ACP new_session 未返回 sessionId")
                await self.chat_worker.set_model(sid, model_id)
                full_text, prompt_res = await self.chat_worker.prompt_stream(
                    sid, blocks, on_update=None, timeout=300.0
                )
                return web.json_response(
                    {
                        "ok": True,
                        "text": full_text,
                        "modelId": model_id,
                        "stopReason": prompt_res.get("stopReason", "end_turn"),
                    }
                )
            except Exception as exc:
                return web.json_response({"ok": False, "error": str(exc)}, status=500)

    async def handle_sync(self, request: web.Request) -> web.Response:
        body = await request.json()
        res = sync_eng_snapshot_in_db(
            self.db_path,
            client_mistakes=body.get("mistakes") or [],
            client_phrases=body.get("phrases") or [],
            client_variants=body.get("variants") or [],
            client_kp_states=body.get("kpStates") or {},
            client_tombstones=body.get("deletedTombstones") or {},
        )
        return web.json_response(res)

    async def handle_ws(self, request: web.Request) -> web.WebSocketResponse:
        ws = web.WebSocketResponse()
        await ws.prepare(request)
        self._ws_clients.add(ws)
        try:
            await ws.send_str(
                json.dumps(
                    {
                        "type": "queue_snapshot",
                        "jobs": [j.to_summary_dict(True) for j in self.jobs[-40:]],
                    },
                    ensure_ascii=False,
                )
            )
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    try:
                        cmd = json.loads(msg.data)
                        if cmd.get("type") == "ping":
                            await ws.send_str('{"type":"pong"}')
                    except Exception:
                        pass
        finally:
            self._ws_clients.discard(ws)
        return ws

    def mount_routes(self, app: web.Application) -> None:
        app.router.add_get("/v1/engstudy/health", self.handle_health)
        app.router.add_get("/v1/engstudy/meta", self.handle_meta)
        app.router.add_post("/v1/engstudy/queue/enqueue", self.handle_enqueue)
        app.router.add_get("/v1/engstudy/queue", self.handle_get_queue)
        app.router.add_post("/v1/engstudy/queue/cancel", self.handle_cancel_job)
        app.router.add_post("/v1/engstudy/queue/reorder", self.handle_reorder_jobs)
        app.router.add_post("/v1/engstudy/queue/clear", self.handle_clear_jobs)
        app.router.add_post("/v1/engstudy/chat/stream", self.handle_chat_stream)
        app.router.add_post("/v1/engstudy/chat/cancel", self.handle_chat_cancel)
        app.router.add_post("/v1/engstudy/prompt", self.handle_prompt)
        app.router.add_post("/v1/engstudy/sync", self.handle_sync)
        app.router.add_get("/v1/engstudy/ws", self.handle_ws)
