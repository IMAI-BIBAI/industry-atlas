"""EDINET の有価証券報告書（XBRL）から財務を取り出す処理の試験。通信はしない（小さな XBRL を作って試す）。

    python scripts/tests/test_edinet.py

試すこと:
  連結の値だけを使う（区分付きの文脈は使わない）／連結を作らない会社は単体の値
  書類の会計基準に合う要素を先に使い、会計基準を変えた会社は前の基準の要素で古い年を補う
  1年でない期間（決算期の変更など）の値・「－」の値は使わない
  各年の期間は XBRL に書かれた日付のまま
"""
from __future__ import annotations

import io
import sys
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "pipeline"))
import collect_edinet as ce  # noqa: E402


def ctx(cid: str, start: str | None, end: str, member: str | None = None) -> str:
    seg = f'<xbrli:segment><xbrldi:explicitMember dimension="jppfs_cor:ConsolidatedOrNonConsolidatedAxis">{member}</xbrldi:explicitMember></xbrli:segment>' if member else ""
    period = f"<xbrli:startDate>{start}</xbrli:startDate><xbrli:endDate>{end}</xbrli:endDate>" if start else f"<xbrli:instant>{end}</xbrli:instant>"
    return f'<xbrli:context id="{cid}"><xbrli:entity><xbrli:identifier scheme="x">E0</xbrli:identifier>{seg}</xbrli:entity><xbrli:period>{period}</xbrli:period></xbrli:context>'


def doc(body: str, standard: str = "Japan GAAP", consolidated: str = "true", contexts: str = "") -> bytes:
    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:xbrldi="http://xbrl.org/2006/xbrldi"
 xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
 xmlns:jpdei_cor="http://disclosure.edinet-fsa.go.jp/taxonomy/jpdei/2013-08-31/jpdei_cor"
 xmlns:jpcrp_cor="http://disclosure.edinet-fsa.go.jp/taxonomy/jpcrp/2025-11-01/jpcrp_cor"
 xmlns:jppfs_cor="http://disclosure.edinet-fsa.go.jp/taxonomy/jppfs/2025-11-01/jppfs_cor"
 xmlns:jpigp_cor="http://disclosure.edinet-fsa.go.jp/taxonomy/jpigp/2025-11-01/jpigp_cor"
 xmlns:jpcrp030000-asr_E0-000="http://disclosure.edinet-fsa.go.jp/jpcrp030000/asr/001/E0-000/2026-03-31/01/2026-06-20">
{ctx("FilingDateInstant", None, "2026-06-20")}
{ctx("CurrentYearDuration", "2025-04-01", "2026-03-31")}
{ctx("Prior1YearDuration", "2024-04-01", "2025-03-31")}
{ctx("Prior2YearDuration", "2023-04-01", "2024-03-31")}
{ctx("CurrentYearInstant", None, "2026-03-31")}
{ctx("CurrentYearDuration_NonConsolidatedMember", "2025-04-01", "2026-03-31", "jppfs_cor:NonConsolidatedMember")}
{contexts}
<jpdei_cor:AccountingStandardsDEI contextRef="FilingDateInstant">{standard}</jpdei_cor:AccountingStandardsDEI>
<jpdei_cor:WhetherConsolidatedFinancialStatementsArePreparedDEI contextRef="FilingDateInstant">{consolidated}</jpdei_cor:WhetherConsolidatedFinancialStatementsArePreparedDEI>
<jpdei_cor:FilerNameInJapaneseDEI contextRef="FilingDateInstant">試験株式会社</jpdei_cor:FilerNameInJapaneseDEI>
{body}
</xbrli:xbrl>"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("XBRL/PublicDoc/jpcrp030000-asr-001_E0-000_2026-03-31_01_2026-06-20.xbrl", xml.encode("utf-8"))
        z.writestr("XBRL/AuditDoc/jpaud-aar.xbrl", b"<x/>")
    return buf.getvalue()


def fact(name: str, cref: str, value: str, unit: str = "JPY") -> str:
    return f'<{name} contextRef="{cref}" unitRef="{unit}" decimals="-6">{value}</{name}>'


class ExtractTest(unittest.TestCase):
    def run_extract(self, blob: bytes):
        return ce.extract(ce.parse_xbrl(blob))

    def test_consolidated_only_and_dates(self):
        body = "".join([
            fact("jpcrp_cor:NetSalesSummaryOfBusinessResults", "CurrentYearDuration", "300000000"),
            fact("jpcrp_cor:NetSalesSummaryOfBusinessResults", "Prior1YearDuration", "200000000"),
            fact("jpcrp_cor:NetSalesSummaryOfBusinessResults", "CurrentYearDuration_NonConsolidatedMember", "999"),
            fact("jppfs_cor:OperatingIncome", "CurrentYearDuration", "50000000"),
            fact("jpcrp_cor:TotalAssetsSummaryOfBusinessResults", "CurrentYearInstant", "900000000"),
            fact("jpcrp_cor:NumberOfEmployees", "CurrentYearInstant", "1234", "pure"),
        ])
        m, info = self.run_extract(doc(body))
        self.assertEqual(info["basis"], "consolidated")
        self.assertEqual([(r["periodStart"], r["periodEnd"], r["value"]) for r in m["revenue"]],
                         [("2024-04-01", "2025-03-31", 200000000), ("2025-04-01", "2026-03-31", 300000000)])
        self.assertEqual(m["operatingIncome"][0]["value"], 50000000)
        self.assertEqual(m["totalAssets"][0]["periodStart"], None)
        self.assertEqual(m["employees"][0]["value"], 1234)
        self.assertEqual(m["netIncome"], [])  # 無い項目は空（推測で埋めない）

    def test_non_consolidated_company(self):
        body = fact("jpcrp_cor:NetSalesSummaryOfBusinessResults", "CurrentYearDuration_NonConsolidatedMember", "777000000")
        m, info = self.run_extract(doc(body, consolidated="false"))
        self.assertEqual(info["basis"], "nonConsolidated")
        self.assertEqual(m["revenue"][0]["value"], 777000000)

    def test_ifrs_preferred_and_old_standard_fills_older_years(self):
        body = "".join([
            fact("jpcrp_cor:NetSalesSummaryOfBusinessResults", "Prior2YearDuration", "100"),
            fact("jpcrp_cor:NetSalesSummaryOfBusinessResults", "Prior1YearDuration", "111"),  # 移行の年：IFRS の値を使う
            fact("jpcrp_cor:RevenueIFRSSummaryOfBusinessResults", "Prior1YearDuration", "120"),
            fact("jpcrp_cor:RevenueIFRSSummaryOfBusinessResults", "CurrentYearDuration", "130"),
        ])
        m, _ = self.run_extract(doc(body, standard="IFRS"))
        self.assertEqual([(r["periodEnd"][:4], r["value"], r["element"].split(":")[1][:8]) for r in m["revenue"]],
                         [("2024", 100, "NetSales"), ("2025", 120, "RevenueI"), ("2026", 130, "RevenueI")])

    def test_irregular_period_and_dash_are_skipped(self):
        extra = ctx("Prior3YearDuration", "2022-10-01", "2023-03-31")  # 6か月（決算期の変更）
        body = "".join([
            fact("jpcrp_cor:NetSalesSummaryOfBusinessResults", "Prior3YearDuration", "50"),
            fact("jpcrp_cor:NetSalesSummaryOfBusinessResults", "CurrentYearDuration", "－"),
            fact("jpcrp_cor:NetSalesSummaryOfBusinessResults", "Prior1YearDuration", "80"),
        ])
        m, _ = self.run_extract(doc(body, contexts=extra))
        self.assertEqual([r["value"] for r in m["revenue"]], [80])

    def test_company_specific_revenue_is_fallback_only(self):
        own = "jpcrp030000-asr_E0-000:OperatingRevenuesIFRSKeyFinancialData"
        m, _ = self.run_extract(doc(fact(own, "CurrentYearDuration", "500"), standard="IFRS"))
        self.assertEqual((m["revenue"][0]["value"], m["revenue"][0]["element"]), (500, own))
        both = fact(own, "CurrentYearDuration", "500") + fact("jpcrp_cor:RevenueIFRSSummaryOfBusinessResults", "CurrentYearDuration", "400")
        m, _ = self.run_extract(doc(both, standard="IFRS"))
        self.assertEqual(m["revenue"][0]["value"], 400)  # 標準の項目があれば、そちらを使う

    def test_latest_doc_prefers_newest_period_and_correction(self):
        docs = [
            {"docID": "A", "periodEnd": "2025-03-31", "submitDateTime": "2025-06-20 10:00", "xbrlFlag": "1", "withdrawalStatus": "0"},
            {"docID": "B", "periodEnd": "2026-03-31", "submitDateTime": "2026-06-20 10:00", "xbrlFlag": "1", "withdrawalStatus": "0"},
            {"docID": "C", "periodEnd": "2026-03-31", "submitDateTime": "2026-08-01 10:00", "xbrlFlag": "1", "withdrawalStatus": "0"},  # 訂正
            {"docID": "D", "periodEnd": "2026-03-31", "submitDateTime": "2026-09-01 10:00", "xbrlFlag": "1", "withdrawalStatus": "1"},  # 取り下げ
        ]
        self.assertEqual(ce.latest_doc(docs)["docID"], "C")


if __name__ == "__main__":
    unittest.main(verbosity=2)
