"""第8段階：公開する前の最終確認。1つでも誤りがあれば終了コード 1（公開しない）。

    python scripts/pipeline/validate_public.py                 public/data を確認
    python scripts/pipeline/validate_public.py --also dist     ビルド後の dist も秘密情報を探す

確認すること:
  1. JSON として読めるか（NaN・Infinity も誤り）
  2. 置いてよいファイルか（決めたフォルダ以外のファイル・確認待ちや元帳のファイルが紛れていないか）
  3. 必須項目（manifest・企業・情報源）
  4. URL は http(s) だけか
  5. 公開してはいけないもの（確認済みでない関係・統計、再配布できない情報源の値）が無いか
  6. 秘密情報（API キー・トークン・連絡先の値・鍵の形の文字列）が無いか（要件 22.5）
  7. 大きさ（1ファイル・全体）
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

from common import PUBLIC, ROOT, read_json

# public/data に置いてよいもの
ALLOWED_TOP = {"companies", "countries", "fields", "fx", "industries", "layouts", "relationships", "sources", "stats", "updates", "manifest.json"}
MAX_FILE = 5 * 1024 * 1024  # 1ファイル 5MB（スマホで開ける大きさ）
MAX_TOTAL = 50 * 1024 * 1024  # 全体 50MB（GitHub Pages の上限 1GB に十分な余裕）
# 値を探す環境変数（設定されていれば、その値が公開物に含まれていないか確かめる。値そのものは表示しない）
SECRET_ENVS = ("EDINET_API_KEY", "DART_API_KEY", "IA_SEC_USER_AGENT", "DATA_REPO_TOKEN", "GITHUB_TOKEN", "GH_TOKEN")
SECRET_NAME = re.compile(r"(KEY|TOKEN|SECRET|PASSWORD|USER_AGENT)", re.I)
SECRET_PATTERNS = [
    ("GitHub のトークン", re.compile(r"\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}")),
    ("AWS のキー", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("秘密鍵", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("Slack のトークン", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("URL に入ったキー", re.compile(r"[?&](api[_-]?key|apikey|subscription-key|access_token|token)=[A-Za-z0-9._-]{8,}", re.I)),
]
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")


def _no_nan(x: str):
    raise ValueError(f"{x} は JSON に書けない値です")


def secret_values() -> list[tuple[str, str]]:
    out = []
    for k, v in os.environ.items():
        v = (v or "").strip()
        if len(v) < 8:
            continue
        if k in SECRET_ENVS or SECRET_NAME.search(k):
            out.append((k, v))
    return out


def scan_secrets(files: list[Path], base: Path) -> list[str]:
    errs = []
    values = secret_values()
    for p in files:
        try:
            text = p.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue  # 画像など
        rel = p.relative_to(base).as_posix()
        for name, v in values:
            if v in text:
                errs.append(f"{rel}: 環境変数 {name} の値が含まれています（値は表示しません）")
        for label, pat in SECRET_PATTERNS:
            if pat.search(text):
                errs.append(f"{rel}: {label}の形の文字列があります")
        if p.suffix == ".json":
            for m in EMAIL.findall(text):
                errs.append(f"{rel}: メールアドレスの形の文字列があります（{m.split('@')[1]}）")
    return errs


def walk(x, path: str, errs: list[str]) -> None:
    if isinstance(x, dict):
        for k, v in x.items():
            if k in ("url", "website", "sourceUrl", "documentUrl", "licenseUrl", "apiUrl", "termsUrl") and v not in (None, ""):
                if not (isinstance(v, str) and re.match(r"^https?://", v)):
                    errs.append(f"{path}.{k}: http(s) 以外の URL です")
            if k in ("sourceRefs",) and isinstance(v, list):
                for i, u in enumerate(v):
                    if not (isinstance(u, str) and (re.match(r"^https?://", u) or re.fullmatch(r"src-[a-z0-9-]+", u))):
                        errs.append(f"{path}.{k}[{i}]: 出典が http(s) の URL ではありません")
            walk(v, f"{path}.{k}", errs)
    elif isinstance(x, list):
        for i, v in enumerate(x):
            walk(v, f"{path}[{i}]", errs)


def check_data(base: Path = PUBLIC) -> list[str]:
    errs: list[str] = []
    if not (base / "manifest.json").exists():
        return ["manifest.json がありません"]
    files = sorted(p for p in base.rglob("*") if p.is_file())
    total = 0
    docs: dict[str, object] = {}
    for p in files:
        rel = p.relative_to(base).as_posix()
        size = p.stat().st_size
        total += size
        top = rel.split("/")[0]
        if top not in ALLOWED_TOP:
            errs.append(f"{rel}: 公開用データに置かないファイルです")
        if p.suffix != ".json":
            errs.append(f"{rel}: JSON 以外のファイルです")
            continue
        if size > MAX_FILE:
            errs.append(f"{rel}: 大きすぎます（{size // 1024}KB）")
        try:
            docs[rel] = json.loads(p.read_text(encoding="utf-8"), parse_constant=_no_nan)
        except ValueError as e:
            errs.append(f"{rel}: JSON として読めません（{e}）")
    if total > MAX_TOTAL:
        errs.append(f"公開用データ全体が大きすぎます（{total // 1024 // 1024}MB）")

    m = docs.get("manifest.json")
    if isinstance(m, dict):
        for k in ("dataVersion", "generatedAt", "dataAsOf", "industries", "sources"):
            if m.get(k) in (None, ""):
                errs.append(f"manifest.json: 必須項目 {k} がありません")
    sources = {s.get("sourceId"): s for s in (docs.get("sources/index.json") or []) if isinstance(s, dict)}
    for s in (m or {}).get("sources", []) if isinstance(m, dict) else []:
        if sources and sources.get(s, {}).get("redistributionStatus") != "allowed":
            errs.append(f"manifest.json: 再配布できない情報源 {s} を使っています")

    for rel, d in docs.items():
        walk(d, rel, errs)
        if rel.startswith("companies/"):
            if not isinstance(d, list):
                errs.append(f"{rel}: 企業の一覧ではありません")
                continue
            for c in d:
                for k in ("companyId", "nameJa", "nameEn", "headquartersCountry"):
                    if not c.get(k):
                        errs.append(f"{rel}: {c.get('companyId')} の必須項目 {k} がありません")
                if "publish" in c or "ids" in c:
                    errs.append(f"{rel}: {c.get('companyId')} にマスターの管理用の項目があります")
        elif rel.startswith("relationships/"):
            for r in d if isinstance(d, list) else []:
                if r.get("publicationStatus") not in (None, "verified") or r.get("verificationStatus") not in (None, "verified"):
                    errs.append(f"{rel}: {r.get('relationshipId')} は確認済みではありません")
                if not r.get("sourceRefs"):
                    errs.append(f"{rel}: {r.get('relationshipId')} に出典がありません")
        elif rel.startswith("stats/industries/"):
            for e in (d or {}).get("entries", []) if isinstance(d, dict) else []:
                if e.get("status") != "verified":
                    errs.append(f"{rel}: {e.get('statId')} は確認済みではありません")
                if sources and sources.get(e.get("sourceId"), {}).get("redistributionStatus") != "allowed":
                    errs.append(f"{rel}: {e.get('statId')} は再配布できない情報源の値です")
        elif rel.startswith("sources/") and rel != "sources/index.json" and isinstance(d, dict):
            if d.get("redistributionStatus") != "allowed":
                errs.append(f"{rel}: 再配布できない情報源の出典ファイルです")
    errs += scan_secrets(files, base)
    return errs


def main() -> None:
    errs = check_data()
    if "--also" in sys.argv:
        extra = ROOT / sys.argv[sys.argv.index("--also") + 1]
        if extra.exists():
            files = [p for p in extra.rglob("*") if p.is_file() and p.suffix in (".html", ".js", ".json", ".css", ".txt", ".map")]
            errs += [f"{extra.name}/{e}" for e in scan_secrets(files, extra)]
    if errs:
        print(f"公開前の確認：誤り {len(errs)}件")
        for e in errs[:200]:
            print(f"  - {e}")
        sys.exit(1)
    n = sum(1 for p in PUBLIC.rglob("*.json"))
    print(f"公開前の確認：問題なし（{n}ファイル）")


if __name__ == "__main__":
    main()
