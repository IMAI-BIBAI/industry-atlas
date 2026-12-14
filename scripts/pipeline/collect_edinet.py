"""EDINET（金融庁の開示。公共データ利用規約 PDL1.0）から、日本企業の年次の財務を取得する。

    python scripts/pipeline/collect_edinet.py

- API キーは環境変数 EDINET_API_KEY から読み、リクエストのヘッダーで送る（URL・エラー文・ログに出さない）。
  未設定なら何もせず終わる（前回の取得結果はそのまま残る）。
- EDINET コードは、マスターの ids.edinetCode → 東証の証券コードと EDINET コードリストの対応、の順で決める。
  どちらでも決まらない企業（非上場など）は推測で探さず、errors に理由を残す（管理者がマスターに設定する）。
- 書類一覧 API を1日ずつ見て、各社の最新の有価証券報告書（訂正を含む）を探す。
  前回の取得結果に「どの日まで見たか」を残し、次回はその少し前からだけ見る（初回は約13か月分）。
- 書類の XBRL を読み、「主要な経営指標等の推移」から5年分の売上高・純利益・総資産・従業員数、
  財務諸表から2年分の営業利益を取り出す。各年の期間は XBRL に書かれた開始日・終了日をそのまま使う（推測しない）。
- 連結財務諸表を作っている会社は連結の値、作っていない会社は単体の値（basis に記録）。
- 約1年（330〜380日）でない期間の値（決算期の変更など）は使わない。
"""
from __future__ import annotations

import csv
import io
import re
import zipfile
from datetime import date, timedelta
import xml.etree.ElementTree as ET

from common import Http, env, load_master, load_raw, save_raw, run_collector

API = "https://api.edinet-fsa.go.jp/api/v2"
CODE_LIST = "https://disclosure2dl.edinet-fsa.go.jp/searchdocument/codelist/Edinetcode.zip"
VIEWER = "https://disclosure2.edinet-fsa.go.jp/WZEK0040.aspx?{doc},,"
JP_MARKETS = ("東証", "名証", "福証", "札証")
FIRST_SCAN_DAYS = 400  # 初回に見る日数（決算期が1年の会社なら、最新の有価証券報告書が必ず入る）
RESCAN_MARGIN_DAYS = 7  # 前回見た日の少し前から見直す（書類一覧は後から増えることがある）
# 取り出し方を変えたら上げる（同じ書類でも取り出し直す）
PARSER_VERSION = 3
ANNUAL_DOC_TYPES = {"120": "有価証券報告書", "130": "訂正有価証券報告書"}

XBRLI = "{http://www.xbrl.org/2003/instance}"
XSI_NIL = "{http://www.w3.org/2001/XMLSchema-instance}nil"

# 取り出す項目。上から順に探し、最初に見つかった要素を使う（会計基準で名前が違う）
SUMMARY = "jpcrp_cor"
COMPANY = "*"  # 会社独自の項目（名前空間が標準の …_cor でないもの）
METRICS: dict[str, list[tuple[str, str]]] = {
    "revenue": [
        (SUMMARY, "NetSalesSummaryOfBusinessResults"),
        (SUMMARY, "RevenueIFRSSummaryOfBusinessResults"),
        (SUMMARY, "RevenuesUSGAAPSummaryOfBusinessResults"),
        (SUMMARY, "OperatingRevenue1SummaryOfBusinessResults"),
        (SUMMARY, "OperatingRevenue2SummaryOfBusinessResults"),
        (SUMMARY, "NetSalesIFRSSummaryOfBusinessResults"),
        # 会社が独自に作った「主要な経営指標等」の売上の項目（標準の項目が無いときだけ使う）。
        # 例：トヨタ自動車「営業収益」、ソニーグループ「売上高及び金融ビジネス収入」
        (COMPANY, "OperatingRevenuesIFRSKeyFinancialData"),
        (COMPANY, "SalesAndFinancialServicesRevenueIFRSKeyFinancialData"),
        (COMPANY, "RevenueIFRSKeyFinancialData"),
        (COMPANY, "RevenuesIFRSKeyFinancialData"),
        (COMPANY, "NetSalesIFRSKeyFinancialData"),
    ],
    "operatingIncome": [
        ("jppfs_cor", "OperatingIncome"),
        ("jpigp_cor", "OperatingProfitLossIFRS"),
        (SUMMARY, "OperatingIncomeLossUSGAAPSummaryOfBusinessResults"),
    ],
    "netIncome": [
        (SUMMARY, "ProfitLossAttributableToOwnersOfParentSummaryOfBusinessResults"),
        (SUMMARY, "ProfitLossAttributableToOwnersOfParentIFRSSummaryOfBusinessResults"),
        (SUMMARY, "NetIncomeLossAttributableToOwnersOfParentUSGAAPSummaryOfBusinessResults"),
        (SUMMARY, "NetIncomeLossSummaryOfBusinessResults"),
    ],
    "totalAssets": [
        (SUMMARY, "TotalAssetsSummaryOfBusinessResults"),
        (SUMMARY, "TotalAssetsIFRSSummaryOfBusinessResults"),
        (SUMMARY, "TotalAssetsUSGAAPSummaryOfBusinessResults"),
    ],
    "employees": [(SUMMARY, "NumberOfEmployees")],
}
# 期間（売上高など）か時点（総資産など）か
INSTANT = {"totalAssets", "employees"}
CTX = re.compile(r"(CurrentYear|Prior[1-4]Year)(Duration|Instant)")


def days(a: str, b: str) -> int:
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def edinet_codes(http: Http) -> dict[str, dict]:
    """証券コード（5桁）→ EDINET コードと提出者名。コードリストは誰でも取得できる（キー不要）。"""
    r = http.get(CODE_LIST)
    r.raise_for_status()
    z = zipfile.ZipFile(io.BytesIO(r.content))
    text = z.read(z.namelist()[0]).decode("cp932")
    rows = list(csv.reader(text.splitlines()[1:]))
    head = rows[0]
    i_code, i_sec, i_name, i_listed = head.index("ＥＤＩＮＥＴコード"), head.index("証券コード"), head.index("提出者名"), head.index("上場区分")
    out = {}
    for row in rows[1:]:
        if len(row) > i_sec and row[i_sec].strip():
            out[row[i_sec].strip()] = {"edinetCode": row[i_code], "filerName": row[i_name], "listed": row[i_listed]}
    return out


def code_of(c: dict, by_sec: dict[str, dict]) -> tuple[str | None, str]:
    if c["ids"].get("edinetCode"):
        return c["ids"]["edinetCode"], "master"
    for l in c["listings"]:
        if l["market"].startswith(JP_MARKETS):
            hit = by_sec.get(l["ticker"].upper() + "0")
            if hit:
                return hit["edinetCode"], "securitiesCode"
    return None, ""


def scan_documents(http: Http, headers: dict, codes: set[str], start: date, end: date) -> dict[str, list[dict]]:
    """start〜end の書類一覧から、対象の会社の有価証券報告書を集める。"""
    found: dict[str, list[dict]] = {}
    d = end
    while d >= start:
        r = http.get(f"{API}/documents.json", params={"date": d.isoformat(), "type": 2}, headers=headers)
        r.raise_for_status()
        j = r.json()
        status = str((j.get("metadata") or {}).get("status") or j.get("StatusCode") or "")
        if status != "200":
            raise RuntimeError(f"書類一覧の応答が正常ではありません（{d.isoformat()}、status {status}）")
        for x in j.get("results") or []:
            if x.get("edinetCode") in codes and x.get("docTypeCode") in ANNUAL_DOC_TYPES:
                found.setdefault(x["edinetCode"], []).append(
                    {k: x.get(k) for k in ("docID", "docTypeCode", "periodStart", "periodEnd", "submitDateTime", "xbrlFlag", "withdrawalStatus", "parentDocID", "filerName")}
                )
        d -= timedelta(days=1)
    return found


def latest_doc(docs: list[dict]) -> dict | None:
    """取り下げていない・XBRL のある書類のうち、期末が最も新しく、提出が最も新しいもの（訂正を優先）。"""
    ok = [x for x in docs if x.get("withdrawalStatus") == "0" and x.get("xbrlFlag") == "1" and x.get("periodEnd")]
    if not ok:
        return None
    return max(ok, key=lambda x: (x["periodEnd"], x["submitDateTime"] or ""))


def parse_xbrl(blob: bytes) -> dict:
    z = zipfile.ZipFile(io.BytesIO(blob))
    inst = [n for n in z.namelist() if n.startswith("XBRL/PublicDoc/") and n.endswith(".xbrl")]
    if len(inst) != 1:
        raise RuntimeError(f"XBRL の本体が見つかりません（{len(inst)}件）")
    root = ET.fromstring(z.read(inst[0]))
    ns = {v: k for k, v in re.findall(r'xmlns:([\w.-]+)="([^"]+)"', z.read(inst[0])[:20000].decode("utf-8", "ignore"))}

    contexts = {}
    for c in root.iter(XBRLI + "context"):
        p = c.find(XBRLI + "period")
        dims = [m.text for m in c.iter() if m.tag.endswith("explicitMember")]
        contexts[c.get("id")] = {
            "start": p.findtext(XBRLI + "startDate"),
            "end": p.findtext(XBRLI + "endDate") or p.findtext(XBRLI + "instant"),
            "dims": dims,
        }

    facts: dict[tuple[str, str], dict[str, str]] = {}
    dei: dict[str, str] = {}
    for el in root:
        if not isinstance(el.tag, str) or "}" not in el.tag:
            continue
        uri, local = el.tag[1:].split("}")
        prefix = ns.get(uri, "")
        if prefix == "jpdei_cor":
            dei[local] = (el.text or "").strip()
            continue
        cref = el.get("contextRef")
        if cref is None or el.get(XSI_NIL) == "true":
            continue
        facts.setdefault((prefix, local), {})[cref] = (el.text or "").strip() + "\t" + (el.get("unitRef") or "")
    return {"contexts": contexts, "facts": facts, "dei": dei}


def extract(x: dict) -> tuple[dict, dict]:
    dei = x["dei"]
    consolidated = dei.get("WhetherConsolidatedFinancialStatementsArePreparedDEI") == "true"
    # 連結は区分（次元）の無い文脈だけ。単体だけの会社は「単体」の区分も認める
    allowed_dims = [[]] if consolidated else [[], ["jppfs_cor:NonConsolidatedMember"]]

    std = (dei.get("AccountingStandardsDEI") or "").upper()
    std_key = "IFRS" if "IFRS" in std else "USGAAP" if "US" in std else None

    def rank(c: tuple[str, str]) -> int:
        # 書類の会計基準に合う要素を先に使う。会計基準を変えた会社は、前の基準の要素で古い年だけを補う
        if std_key:
            return 0 if std_key in c[1] else 1
        return 1 if ("IFRS" in c[1] or "USGAAP" in c[1]) else 0

    metrics: dict[str, list[dict]] = {}
    for m, cands in METRICS.items():
        rows: dict[str, dict] = {}
        for prefix, name in sorted(cands, key=rank):
            if prefix == COMPANY:
                pairs = [(k, v) for k, v in x["facts"].items() if k[1] == name and not k[0].endswith("_cor")]
                found = [(f"{k[0]}", cref, raw) for k, v in pairs for cref, raw in v.items()]
            else:
                found = [(prefix, cref, raw) for cref, raw in x["facts"].get((prefix, name), {}).items()]
            for prefix_used, cref, raw in found:
                ctx = x["contexts"].get(cref)
                base = cref.split("_")[0]
                if not ctx or not CTX.fullmatch(base) or ctx["dims"] not in allowed_dims:
                    continue
                if (m in INSTANT) != base.endswith("Instant"):
                    continue
                if ctx["start"] and not (330 <= days(ctx["start"], ctx["end"]) <= 380):
                    continue  # 決算期の変更などで1年でない期間は使わない
                text, unit = raw.split("\t")
                try:
                    value = float(text)
                except ValueError:
                    continue  # 「－」など値の無いもの
                if ctx["end"] in rows:
                    continue  # 同じ期末は、先に見た（優先する）要素の値を使う
                rows[ctx["end"]] = {
                    "periodStart": ctx["start"],
                    "periodEnd": ctx["end"],
                    "value": int(value) if value.is_integer() else value,
                    "unit": unit,
                    "element": f"{prefix_used}:{name}",
                }
        metrics[m] = [rows[k] for k in sorted(rows)]
    info = {
        "accountingStandard": dei.get("AccountingStandardsDEI") or None,
        "basis": "consolidated" if consolidated else "nonConsolidated",
        "fiscalYearStart": dei.get("CurrentFiscalYearStartDateDEI") or None,
        "fiscalYearEnd": dei.get("CurrentFiscalYearEndDateDEI") or None,
        "filerNameJa": dei.get("FilerNameInJapaneseDEI") or None,
        "filerNameEn": dei.get("FilerNameInEnglishDEI") or None,
    }
    return metrics, info


def main() -> None:
    key = env("EDINET_API_KEY")
    if not key:
        print("EDINET: 環境変数 EDINET_API_KEY が未設定のため取得しません（前回の結果があればそのまま使います）。")
        return
    headers = {"Ocp-Apim-Subscription-Key": key}
    http = Http(min_interval=0.3)
    master = load_master()
    prev = load_raw("edinet") or {}

    by_sec = edinet_codes(http)
    targets: dict[str, tuple[dict, str, str]] = {}
    errors: dict[str, str] = {}
    for c in master:
        if c["headquartersCountry"] != "JP" or not c.get("publish", True):
            continue
        code, origin = code_of(c, by_sec)
        if code:
            targets[c["companyId"]] = (c, code, origin)
        else:
            errors[c["companyId"]] = "EDINET コードが決まりません（東証の上場が無い企業は、管理ツールでマスターの EDINET コードを設定してください）"

    # 書類の探し方：前回見た日の少し前から今日まで。初回や対象の会社が増えたときは約13か月分
    end = date.today()
    prev_codes = set(prev.get("scannedCodes") or [])
    codes = {code for _, code, _ in targets.values()}
    if prev.get("scannedThrough") and codes <= prev_codes:
        start = date.fromisoformat(prev["scannedThrough"]) - timedelta(days=RESCAN_MARGIN_DAYS)
    else:
        start = end - timedelta(days=FIRST_SCAN_DAYS)
    found = scan_documents(http, headers, codes, start, end)
    docs = {k: list(v) for k, v in (prev.get("documents") or {}).items()}
    for code, rows in found.items():
        seen = {x["docID"] for x in docs.get(code, [])}
        docs.setdefault(code, []).extend(x for x in rows if x["docID"] not in seen)
    # 書類の控えは、会社ごとに新しいものから4件だけ残す
    docs = {k: sorted(v, key=lambda x: x["submitDateTime"] or "", reverse=True)[:4] for k, v in docs.items() if k in codes}

    items = {}
    for cid, (c, code, origin) in targets.items():
        doc = latest_doc(docs.get(code, []))
        if not doc:
            errors[cid] = f"有価証券報告書が見つかりません（{code}、{start.isoformat()}〜{end.isoformat()} を確認）"
            continue
        old = (prev.get("items") or {}).get(cid)
        if old and old.get("docID") == doc["docID"] and old.get("parserVersion") == PARSER_VERSION and not old.get("_retrievedAt"):
            items[cid] = old  # 同じ書類なら取り直さない
            continue
        try:
            r = http.get(f"{API}/documents/{doc['docID']}", params={"type": 1}, headers=headers)
            r.raise_for_status()
            if "zip" not in (r.headers.get("content-type") or "") and not r.content.startswith(b"PK"):
                raise RuntimeError(f"書類 {doc['docID']} が ZIP ではありません")
            metrics, info = extract(parse_xbrl(r.content))
            if not any(metrics.values()):
                raise RuntimeError(f"書類 {doc['docID']} から財務の値を取り出せません")
            items[cid] = {
                "edinetCode": code,
                "parserVersion": PARSER_VERSION,
                "codeOrigin": origin,
                "docID": doc["docID"],
                "docTypeCode": doc["docTypeCode"],
                "docTypeJa": ANNUAL_DOC_TYPES[doc["docTypeCode"]],
                "submitted": (doc["submitDateTime"] or "")[:10],
                "periodEnd": doc["periodEnd"],
                **info,
                "metrics": metrics,
            }
        except Exception as e:
            errors[cid] = str(e)[:200]
    path = save_raw(
        "edinet",
        {"items": items, "errors": errors, "documents": docs, "scannedThrough": end.isoformat(), "scannedCodes": sorted(codes)},
    )
    print(f"保存: {path}（{len(items)}社、失敗・対象外 {len(errors)}社、書類一覧 {start.isoformat()}〜{end.isoformat()}）")


if __name__ == "__main__":
    run_collector(main)
