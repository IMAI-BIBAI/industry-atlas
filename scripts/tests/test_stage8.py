"""第8段階（定期自動更新）の試験。本物のデータには触らず、一時フォルダの写し（IA_ROOT）で動かす。

    python scripts/tests/test_stage8.py      （python -m unittest でも可）

試すこと（要件 33.3 の考え方）:
  取得の失敗・回数制限・形式の変化・件数の急減 → 前回の取得結果を使う／形式の変化は停止
  一部の項目の失敗 → その項目だけ前回の値（前回の取得日付き）
  値の急な変化 → 前回の値に戻して確認待ち。承認後は新しい値
  公開前の確認 → 不正な JSON・NaN・置いてはいけないファイル・http(s) 以外の URL・未確認の関係・秘密情報
  書き出し → 変わったファイルだけ書き換え、更新履歴に変更内容
  ロールバック → 控えから戻る。書き出し後の確認で誤りがあれば自動で戻る
  実行日の判断（3か月ごと・毎月の点検・試験運用）
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

REAL = Path(__file__).resolve().parents[2]
PIPE = REAL / "scripts" / "pipeline"
WORK = Path(tempfile.mkdtemp(prefix="ia-stage8-"))


def _setup_root() -> None:
    for d in ("config", "public/data", "data/master", "data/raw"):
        src = REAL / d
        if src.exists():
            shutil.copytree(src, WORK / d, ignore=shutil.ignore_patterns("backups", "previous.json", "rejected.json"))
    (WORK / "data" / "status").mkdir(parents=True, exist_ok=True)


_setup_root()
os.environ["IA_ROOT"] = str(WORK)
sys.path.insert(0, str(PIPE))

import common  # noqa: E402
import guard  # noqa: E402
import plan_run  # noqa: E402
import snapshots as snap  # noqa: E402
import updates as upd  # noqa: E402
import validate_public as vp  # noqa: E402

assert common.ROOT == WORK.resolve(), "IA_ROOT が効いていません（本物のデータを書き換えるおそれ）"


def raw_path(src: str) -> Path:
    return common.RAW / src / "latest.json"


def put_raw(src: str, data: dict) -> None:
    """取得処理が保存したのと同じ状態にする（前回分は previous.json へ）。"""
    common.save_raw(src, data)


def py(script: str, *args: str, env: dict | None = None) -> subprocess.CompletedProcess:
    e = {**os.environ, "IA_ROOT": str(WORK), "PYTHONIOENCODING": "utf-8", **(env or {})}
    return subprocess.run([sys.executable, str(PIPE / script), *args], cwd=PIPE, env=e, capture_output=True, text=True, encoding="utf-8")


class GuardTest(unittest.TestCase):
    def setUp(self) -> None:
        common.write_json(guard.STATUS_FILE, {"sources": {}})
        common.write_json(common.MASTER / "decisions.json", {"items": {}})
        put_raw("oecd", {"items": {f"ind{i}": {"isic": "C26", "values": {}} for i in range(6)}, "errors": {}})
        self.before = guard.read_latest_bytes("oecd")

    def test_failure_keeps_previous(self) -> None:
        put_raw("oecd", {"items": {}, "errors": {"ind0": "timeout"}})  # 失敗の途中で保存された
        rec = guard.judge("oecd", self.before, 1)
        self.assertEqual(rec["state"], "failed")
        self.assertEqual(raw_path("oecd").read_bytes(), self.before)
        rec = guard.judge("oecd", self.before, 1)
        self.assertEqual(rec["consecutiveFailures"], 2)

    def test_rate_limited_keeps_previous(self) -> None:
        rec = guard.judge("oecd", self.before, common.EXIT_RATE_LIMITED)
        self.assertEqual(rec["state"], "rate_limited")
        self.assertEqual(raw_path("oecd").read_bytes(), self.before)

    def test_format_change_stops_source(self) -> None:
        put_raw("oecd", {"rows": [1, 2, 3]})  # 取得元の形が変わった
        rec = guard.judge("oecd", self.before, 0)
        self.assertEqual(rec["state"], "format_changed")
        self.assertTrue(guard.is_stopped("oecd"))
        self.assertEqual(raw_path("oecd").read_bytes(), self.before)
        self.assertTrue((common.RAW / "oecd" / "rejected.json").exists())
        self.assertTrue(any("oecd" in a and "停止" in a for a in guard.alerts()))
        r = py("guard.py", "--resume", "oecd")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(guard.is_stopped("oecd"))

    def test_count_drop_is_anomaly(self) -> None:
        put_raw("oecd", {"items": {"ind0": {"isic": "C26", "values": {}}}, "errors": {}})
        rec = guard.judge("oecd", self.before, 0)
        self.assertEqual(rec["state"], "anomaly")
        self.assertEqual(raw_path("oecd").read_bytes(), self.before)

    def test_partial_failure_carries_previous_item(self) -> None:
        items = {f"ind{i}": {"isic": "C26", "values": {"n": i}} for i in range(1, 6)}
        put_raw("oecd", {"items": items, "errors": {"ind0": "HTTP 500"}})
        rec = guard.judge("oecd", self.before, 0)
        self.assertEqual(rec["state"], "ok")
        self.assertEqual(rec["carriedOver"], ["ind0"])
        new = json.loads(raw_path("oecd").read_text(encoding="utf-8"))
        self.assertIn("ind0", new["items"])
        self.assertEqual(new["items"]["ind0"]["_retrievedAt"], json.loads(self.before)["retrievedAt"])

    def test_first_run_failure_leaves_nothing(self) -> None:
        p = raw_path("sec")
        if p.exists():
            p.unlink()
        put_raw("sec", {"broken": True})
        rec = guard.judge("sec", None, 0)
        self.assertEqual(rec["state"], "format_changed")
        self.assertFalse(p.exists())

    def test_skipped_when_not_saved(self) -> None:
        rec = guard.judge("oecd", self.before, 0)  # 取得処理が何も保存しなかった
        self.assertEqual(rec["state"], "skipped")


class ValueJumpTest(unittest.TestCase):
    def setUp(self) -> None:
        common.write_json(guard.STATUS_FILE, {"sources": {}})
        common.write_json(common.MASTER / "decisions.json", {"items": {}})
        self.orig = raw_path("wikidata").read_bytes()

    def tearDown(self) -> None:
        raw_path("wikidata").write_bytes(self.orig)
        common.write_json(common.MASTER / "decisions.json", {"items": {}})
        common.write_json(guard.ANOMALY_FILE, {"items": []})

    def _make(self, revenue: float) -> dict:
        d = json.loads(self.orig)
        d = {k: v for k, v in d.items() if k not in ("source", "retrievedAt", "fetchedAt")}
        q = next(iter(d["items"]))
        d["items"][q]["financials"]["revenue"] = {"value": revenue, "currency": "USD", "asOf": "2025-12-31"}
        return d

    def test_jump_reverted_until_approved(self) -> None:
        put_raw("wikidata", self._make(1_000_000_000))
        before = guard.read_latest_bytes("wikidata")
        put_raw("wikidata", self._make(50_000_000_000))  # 50倍
        guard.judge("wikidata", before, 0)
        q = next(iter(json.loads(before)["items"]))
        now = json.loads(raw_path("wikidata").read_text(encoding="utf-8"))
        self.assertEqual(now["items"][q]["financials"]["revenue"]["value"], 1_000_000_000)
        review = common.read_json(guard.ANOMALY_FILE)["items"]
        self.assertEqual(len(review), 1)
        # 管理者が承認 → 次の収集で新しい値を使う
        common.write_json(common.MASTER / "decisions.json", {"items": {review[0]["key"]: {"decision": "approved", "at": "2026-12-09"}}})
        before = guard.read_latest_bytes("wikidata")
        put_raw("wikidata", self._make(50_000_000_000))
        guard.judge("wikidata", before, 0)
        now = json.loads(raw_path("wikidata").read_text(encoding="utf-8"))
        self.assertEqual(now["items"][q]["financials"]["revenue"]["value"], 50_000_000_000)
        self.assertEqual(common.read_json(guard.ANOMALY_FILE)["items"], [])


class RateLimitTest(unittest.TestCase):
    def test_collector_exit_code(self) -> None:
        code = (
            "import sys; sys.path.insert(0, r'%s')\n"
            "from common import RateLimited, run_collector\n"
            "def main():\n"
            "    try:\n"
            "        raise RateLimited('429')\n"
            "    except Exception:\n"
            "        print('握りつぶされた')\n"
            "run_collector(main)\n" % PIPE
        )
        r = subprocess.run([sys.executable, "-c", code], env={**os.environ, "IA_ROOT": str(WORK)}, capture_output=True)
        self.assertEqual(r.returncode, common.EXIT_RATE_LIMITED)


class ValidateTest(unittest.TestCase):
    def setUp(self) -> None:
        self.base = WORK / "vp"
        if self.base.exists():
            shutil.rmtree(self.base)
        shutil.copytree(common.PUBLIC, self.base)

    def errs(self) -> list[str]:
        return vp.check_data(self.base)

    def test_current_data_passes(self) -> None:
        self.assertEqual(self.errs(), [])

    def test_nan_and_broken_json(self) -> None:
        (self.base / "stats" / "bad.json").write_text('{"v": NaN}', encoding="utf-8")
        (self.base / "fx" / "broken.json").write_text('{"v": ', encoding="utf-8")
        e = "\n".join(self.errs())
        self.assertIn("stats/bad.json", e)
        self.assertIn("fx/broken.json", e)

    def test_private_files_rejected(self) -> None:
        (self.base / "review").mkdir()
        (self.base / "review" / "relationships.json").write_text('{"items": []}', encoding="utf-8")
        self.assertTrue(any("置かないファイル" in x for x in self.errs()))

    def test_unverified_relationship_and_bad_url(self) -> None:
        p = self.base / "relationships" / "semiconductor.json"
        p.write_text(json.dumps([{"relationshipId": "r1", "publicationStatus": "pending", "sourceRefs": ["javascript:alert(1)"]}]), encoding="utf-8")
        e = "\n".join(self.errs())
        self.assertIn("確認済みではありません", e)
        self.assertIn("出典が http(s)", e)

    def test_secret_value_detected(self) -> None:
        os.environ["EDINET_API_KEY"] = "abc123SECRETxyz789"
        try:
            (self.base / "updates").mkdir(exist_ok=True)
            (self.base / "updates" / "x.json").write_text('{"u": "https://x.example/?q=abc123SECRETxyz789"}', encoding="utf-8")
            e = "\n".join(self.errs())
            self.assertIn("EDINET_API_KEY", e)
            self.assertNotIn("abc123SECRETxyz789", e)  # 値そのものは表示しない
        finally:
            del os.environ["EDINET_API_KEY"]

    def test_token_pattern_detected(self) -> None:
        (self.base / "updates").mkdir(exist_ok=True)
        (self.base / "updates" / "y.json").write_text('{"t": "ghp_' + "a" * 36 + '"}', encoding="utf-8")
        self.assertTrue(any("GitHub のトークン" in x for x in self.errs()))


class WriterHistoryTest(unittest.TestCase):
    def test_writer_and_summary(self) -> None:
        w = upd.Writer()
        p = common.PUBLIC / "updates" / "w-test.json"
        self.assertTrue(w(p, {"a": 1}))
        self.assertFalse(w(p, {"a": 1}))
        self.assertEqual(w.unchanged, 1)
        p.unlink()
        old = {"companies": {"x": [{"companyId": "c1", "nameJa": "甲"}, {"companyId": "c2", "nameJa": "乙", "v": 1}]}, "relationships": {}, "stats": {}, "world": None, "fx": None}
        new = {"companies": {"x": [{"companyId": "c2", "nameJa": "乙", "v": 2}, {"companyId": "c3", "nameJa": "丙"}]}, "relationships": {}, "stats": {}, "world": None, "fx": None}
        s = "\n".join(upd.summarize(old, new))
        self.assertIn("企業の追加（x）：丙", s)
        self.assertIn("企業の掲載終了（x）：甲", s)
        self.assertIn("企業情報の更新（x）：1社", s)
        same = {**old, "companies": {"x": [{"companyId": "c1", "nameJa": "甲", "retrievedAt": "2027-01-01"}]}}
        base = {**old, "companies": {"x": [{"companyId": "c1", "nameJa": "甲", "retrievedAt": "2026-10-01"}]}}
        self.assertEqual(upd.summarize(base, same), [])  # 取得日だけの違いは変更にしない


class SnapshotTest(unittest.TestCase):
    def test_take_and_restore(self) -> None:
        m = common.PUBLIC / "manifest.json"
        orig = m.read_bytes()
        name = snap.take("test")
        m.write_text('{"changed": true}', encoding="utf-8")
        extra = common.PUBLIC / "updates" / "extra.json"
        extra.parent.mkdir(exist_ok=True)
        extra.write_text("{}", encoding="utf-8")
        snap.restore(name)
        self.assertEqual(m.read_bytes(), orig)
        self.assertFalse(extra.exists())


class PlanTest(unittest.TestCase):
    def test_decide(self) -> None:
        d = plan_run.decide
        self.assertEqual(d("workflow_dispatch", "check", "", date(2027, 2, 1), None, None), ("check", "manual"))
        self.assertEqual(d("schedule", "", "2027-01-10", date(2026, 12, 20), "2026-12-09", None), ("full", "trial"))
        self.assertEqual(d("schedule", "", "2027-01-10", date(2027, 1, 11), None, None), ("full", "schedule"))
        self.assertEqual(d("schedule", "", "", date(2027, 1, 4), None, None), ("none", "none"))
        self.assertEqual(d("schedule", "", "", date(2027, 1, 7), "2027-01-05", None), ("none", "none"))
        self.assertEqual(d("schedule", "", "", date(2027, 2, 5), "2027-01-05", None), ("check", "schedule"))
        self.assertEqual(d("schedule", "", "", date(2027, 2, 9), "2027-01-05", "2027-02-05"), ("none", "none"))
        self.assertEqual(d("schedule", "", "", date(2027, 4, 6), "2027-01-05", "2027-03-05"), ("full", "schedule"))
        self.assertEqual(d("schedule", "", "bad", date(2027, 3, 1), "2027-01-05", "2027-02-05"), ("none", "none"))


class EndToEndTest(unittest.TestCase):
    """取得はせず（--skip-collect）、今ある取得結果から書き出す流れを通す。"""

    def test_publish_then_auto_rollback(self) -> None:
        common.write_json(guard.STATUS_FILE, {"sources": {}})
        r = py("run_all.py", "--publish", "--skip-collect", env={"IA_TRIGGER": "trial"})
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-3000:])
        self.assertEqual(py("validate_public.py").returncode, 0)
        m = common.read_json(common.PUBLIC / "manifest.json")
        self.assertEqual(m["generatedBy"], "trial")
        self.assertTrue((common.PUBLIC / "updates" / "history.json").exists())
        # 2回目：中身が同じなら、企業・統計のファイルは書き換えない
        r = py("run_all.py", "--publish", "--skip-collect")
        self.assertEqual(r.returncode, 0)
        last = common.read_json(common.MASTER / "last-build.json")
        self.assertNotIn("companies/semiconductor.json", last["changedFiles"])
        # 3回目：公開データに秘密の値が入ってしまった、という状況を作る（掲載企業の名前を「キー」とみなす）
        name = max((c["nameEn"] for c in common.read_json(common.PUBLIC / "companies" / "semiconductor.json")), key=len)
        self.assertGreaterEqual(len(name), 8)  # 8文字未満の値は秘密情報として探さない
        before = (common.PUBLIC / "manifest.json").read_bytes()
        r = py("run_all.py", "--publish", "--skip-collect", env={"FAKE_API_KEY": name})
        self.assertEqual(r.returncode, 1)
        self.assertIn("戻しました", r.stdout)
        self.assertEqual((common.PUBLIC / "manifest.json").read_bytes(), before)
        runs = (common.STATUS / "runs.jsonl").read_text(encoding="utf-8").splitlines()
        self.assertEqual(json.loads(runs[-1])["result"], "failed")
        self.assertIn("rolledBackTo", json.loads(runs[-1]))
        rep = py("trial_report.py")
        self.assertEqual(rep.returncode, 0, rep.stderr)
        self.assertIn("実行：3回", rep.stdout)


if __name__ == "__main__":
    try:
        unittest.main(verbosity=2)
    finally:
        shutil.rmtree(WORK, ignore_errors=True)
