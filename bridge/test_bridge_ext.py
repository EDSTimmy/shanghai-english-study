#!/usr/bin/env python3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import engstudy_bridge_ext as ext


class EngStudyBridgeExtTests(unittest.TestCase):
    def test_workspace_and_agents_creation(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp) / "data"
            ws_dir = data_dir / "agy_workspace"
            info = ext.ensure_eng_workspace_and_agents(data_dir, ws_dir)
            self.assertTrue(Path(info["coachAgentMd"]).exists())
            self.assertTrue(Path(info["tutorAgentMd"]).exists())
            coach_text = Path(info["coachAgentMd"]).read_text(encoding="utf-8")
            self.assertIn("E01.01", coach_text)
            self.assertIn("extracted_phrases", coach_text)

    def test_upsert_mistake_and_phrase_dedup_hit_count(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "engstudy.db"
            payload1 = {
                "title": "定语从句与 account for 辨析",
                "q_type": "single_choice",
                "stem_md": "Bad weather ___ the delay of the flight.",
                "primary_kp_id": "E03.01",
                "difficulty": 3,
                "error_cause": "phrase_collocation_gap",
                "shanghai_solution_md": "account for 表示解释原因。",
                "final_answer": "A",
                "answer_keys": ["A"],
                "extracted_phrases": [
                    {
                        "expression": "account for",
                        "phonetic": "/əˈkaʊnt fɔːr/",
                        "category": "phrase",
                        "meaning_zh": "解释……的原因；占（比例）",
                        "usage_pattern": "account for + n.",
                        "exam_trap": "容易与 count on 混淆",
                        "example_en": "Bad weather accounted for the delay.",
                        "example_zh": "恶劣天气是延误的原因。",
                        "topic_tag": "动词高频短语",
                        "priority": "high",
                    }
                ],
            }
            m1, p1, kps1 = ext.upsert_eng_mistake_and_phrases(db_path, payload1, [], True)
            self.assertEqual(len(p1), 1)
            self.assertEqual(p1[0]["mistakeHitCount"], 1)
            self.assertIn("E03.01", kps1)

            # 第二道错题再次命中同一个词组（大小写与空格差异），应合并并递增 mistakeHitCount
            payload2 = dict(payload1)
            payload2["title"] = "占比句型再错"
            payload2["extracted_phrases"] = [
                {
                    "expression": "  Account   For ",
                    "category": "phrase",
                    "meaning_zh": "占一定比例",
                    "exam_trap": "忽略其占比含义",
                    "priority": "high",
                }
            ]
            m2, p2, _ = ext.upsert_eng_mistake_and_phrases(db_path, payload2, [], True)
            self.assertEqual(len(p2), 1)
            self.assertEqual(p2[0]["id"], p1[0]["id"])
            self.assertEqual(p2[0]["mistakeHitCount"], 2)
            self.assertEqual(len(p2[0]["sourceMistakeIds"]), 2)
            self.assertIn(m1["id"], p2[0]["sourceMistakeIds"])
            self.assertIn(m2["id"], p2[0]["sourceMistakeIds"])

            summary = ext.get_eng_db_summary(db_path)
            self.assertEqual(summary["mistakes"], 2)
            self.assertEqual(summary["phrases"], 1)

    def test_sync_merges_and_respects_tombstones(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "engstudy.db"
            res1 = ext.sync_eng_snapshot_in_db(
                db_path,
                client_mistakes=[
                    {"id": "m1", "title": "T1", "primaryKpId": "E01.01", "createdAt": 1000, "updatedAt": 1000}
                ],
                client_phrases=[
                    {
                        "id": "p1",
                        "expression": "in terms of",
                        "normalizedKey": "in terms of",
                        "meaningZh": "就……而言",
                        "mistakeHitCount": 1,
                        "sourceMistakeIds": ["m1"],
                        "createdAt": 1000,
                        "updatedAt": 1000,
                    }
                ],
                client_variants=[
                    {"id": "v1", "sourceMistakeId": "m1", "createdAt": 1000, "updatedAt": 1000}
                ],
                client_kp_states={"E01.01": {"kpId": "E01.01", "pMastery": 0.4, "lastUpdatedAt": 1000}},
                client_tombstones={},
            )
            self.assertEqual(len(res1["mistakes"]), 1)
            self.assertEqual(len(res1["phrases"]), 1)
            self.assertEqual(len(res1["variants"]), 1)

            # 删除 m1 并合并同义词组
            res2 = ext.sync_eng_snapshot_in_db(
                db_path,
                client_mistakes=[],
                client_phrases=[
                    {
                        "id": "p2",
                        "expression": "In Terms Of",
                        "meaningZh": "从……角度来看",
                        "mistakeHitCount": 2,
                        "sourceMistakeIds": ["m2"],
                        "createdAt": 2000,
                        "updatedAt": 2000,
                    }
                ],
                client_variants=[],
                client_kp_states={},
                client_tombstones={"mistake:m1": 3000},
            )
            self.assertEqual(len(res2["mistakes"]), 0)
            self.assertEqual(len(res2["phrases"]), 1)
            self.assertEqual(res2["phrases"][0]["mistakeHitCount"], 2)
            self.assertEqual(set(res2["phrases"][0]["sourceMistakeIds"]), {"m1", "m2"})


if __name__ == "__main__":
    unittest.main()
