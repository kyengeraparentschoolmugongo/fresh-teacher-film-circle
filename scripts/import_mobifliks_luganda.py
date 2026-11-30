"""Offline, resumable Luganda-category import; never put transaction URLs in source.

Requires requests and beautifulsoup4. Run with --help for options.
Transaction template files are private temporary inputs and never appear in output.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import time
from urllib.parse import parse_qs, urlencode, urljoin, urlparse, urlunparse, quote, unquote

import requests
from bs4 import BeautifulSoup

ORIGIN = "https://www.mobifliks.com"
CATEGORY = "Luganda Translated Movies"
ROOT = Path(__file__).resolve().parents[1]


def fetch(url):
    for attempt in range(4):
        try:
            response = requests.get(url, timeout=(10, 30), headers={"User-Agent": "FreshFlix-Catalog-Migration/1.0"})
            response.raise_for_status()
            return response.text
        except requests.RequestException:
            if attempt == 3:
                # Deliberately omit URLs: transaction query parameters are private.
                raise RuntimeError("Origin request failed after four attempts") from None
            time.sleep(2 ** attempt)


def parse_name(name):
    match = re.match(r"^(.*?)\s*\(([^)]*)", name, re.I)
    if not match:
        return None
    title, suffix = match.groups()
    year_match = re.search(r"\b((?:19|20)\d{2})\b", suffix)
    if not year_match:
        return None
    year = year_match[1]
    suffix = re.sub(r"\b(?:19|20)\d{2}\b", "", suffix)
    suffix += name[match.end():]
    translator = re.search(r"\bvj\s*([a-z0-9. ]+?)(?=\s*(?:[-·)]|Luganda|$))", suffix, re.I)
    vj = "Luganda Translated"
    if translator:
        translator_name = re.sub(r"\s+", " ", translator[1].strip()).title()
        if translator_name:
            vj = "VJ " + translator_name
        vj = re.sub(r"Ice[. ]*P\b", "Ice P", vj, flags=re.I)
    elif re.search(r"\bice[. ]*p\b", suffix, re.I):
        vj = "VJ Ice P"
    return {"title": title.strip().rstrip("-").strip(), "year": int(year), "vj": vj}


def parse_listing(html, page):
    soup = BeautifulSoup(html, "html.parser")
    grid = soup.select_one("section.section.background-white")
    if grid is None:
        raise ValueError("Expected category grid is missing; refusing to treat a broken page as the end")
    movies = {}
    for anchor in grid.select('a[href*="vid_id="]'):
        href = urljoin(ORIGIN, anchor.get("href", ""))
        params = parse_qs(urlparse(href).query)
        if params.get("cat_id") != ["4"]:
            continue
        vid = params.get("vid_id", [""])[0]
        if not vid.isdecimal():
            continue
        name = params.get("vid_name", [anchor.get_text(" ", strip=True)])[0]
        metadata = parse_name(name)
        card = anchor.find_parent("div", class_="margin-m-bottom")
        image = card.find("img") if card else None
        movies[vid] = {
            "vid_id": int(vid), "category_id": 4, "source_page": page,
            "release_name": name, "movie_page": href,
            "source_poster": urljoin(ORIGIN, image.get("src", "")) if image else None,
            **(metadata or {}), "status": "pending" if metadata else "unparsed_metadata",
        }
    next_pages = []
    for anchor in soup.select('a[href*="page="]'):
        target = urlparse(urljoin(ORIGIN + "/displayvideos.php", anchor["href"]))
        params = parse_qs(target.query)
        if target.hostname != "www.mobifliks.com" or target.path != "/displayvideos.php" or params.get("cat_id") != ["4"]:
            continue
        p = params.get("page", [""])[0]
        if p.isdecimal() and int(p) > page:
            next_pages.append(int(p))
    return list(movies.values()), min(next_pages) if next_pages else None


def extract_download(html):
    soup = BeautifulSoup(html, "html.parser")
    for anchor in soup.select('a[href*="downloadmp4.php"]'):
        url = urlparse(urljoin(ORIGIN, anchor["href"]))
        if url.hostname not in {"mobifliks.info", "www.mobifliks.info"} or url.path != "/downloadmp4.php":
            continue
        file = parse_qs(url.query).get("file", [""])[0]
        if file.lower().endswith(".mp4") and ".." not in file:
            return "https://mobifliks.info/downloadmp4.php?file=" + quote(file, safe="/")
    return None


def stream_key(href):
    parsed = urlparse(href)
    file = parse_qs(parsed.query).get("file", [""])[0]
    return unquote(file) if file else href


def merge_catalog(existing, rows):
    merged = [dict(item) for item in existing]
    seen = {stream_key(item["href"]) for item in merged}
    added = 0
    for row in rows:
        if row.get("status") != "resolved" or not row.get("href") or not all(row.get(k) for k in ("title", "year", "vj")):
            continue
        key = stream_key(row["href"])
        if key in seen:
            row["merge_status"] = "existing_stream"
            continue
        # Keep exact filenames/parts and different VJ releases; don't guess filenames.
        merged.append({k: row[k] for k in ("title", "year", "vj", "href")} | {"thumbnail": None})
        seen.add(key)
        row["merge_status"] = "added"
        added += 1
    return merged, added


def save_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--transaction-template-file", type=Path)
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--merge", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.workers <= 5:
        parser.error("workers must be between 1 and 5")
    args.cache.mkdir(parents=True, exist_ok=True)
    template = args.transaction_template_file.read_text().strip() if args.transaction_template_file else None
    if template:
        target = urlparse(template)
        if target.scheme != "https" or target.hostname != "www.mobifliks.com" or target.path != "/downloadmovie.php":
            parser.error("template must be the HTTPS movie page on www.mobifliks.com")
    rows, seen_ids, fingerprints = [], set(), set()
    page, pages = 1, []
    while True:
        cache = args.cache / f"listing-{page}.json"
        if cache.exists():
            payload = json.loads(cache.read_text())
            found, next_page = payload["movies"], payload["next_page"]
        else:
            url = ORIGIN + "/displayvideos.php?" + urlencode({"page": page, "cat_id": 4, "category": CATEGORY})
            found, next_page = parse_listing(fetch(url), page)
            save_json(cache, {"movies": found, "next_page": next_page})
            time.sleep(0.2)
        # Reparse cached listing names when importer normalization improves.
        for row in found:
            metadata = parse_name(row["release_name"])
            row.update(metadata or {})
            row["status"] = "pending" if metadata else "unparsed_metadata"
        if not found:
            break
        fingerprint = tuple(sorted(row["vid_id"] for row in found))
        if fingerprint in fingerprints:
            raise RuntimeError("Pagination repeated a page; stopped without merging an incomplete crawl")
        fingerprints.add(fingerprint)
        for row in found:
            if row["vid_id"] not in seen_ids:
                seen_ids.add(row["vid_id"])
                rows.append(row)
        pages.append(page)
        print(f"Page {page}: {len(found)} category releases; {len(rows)} unique IDs", flush=True)
        if next_page is None:
            break
        page = next_page
        if page > 1000:
            raise RuntimeError("Pagination exceeded safety limit")

    def resolve(row):
        if row["status"] == "unparsed_metadata":
            return row
        cache = args.cache / f"movie-{row['vid_id']}.json"
        if cache.exists():
            return row | json.loads(cache.read_text())
        if template:
            parts = urlparse(template)
            params = parse_qs(parts.query, keep_blank_values=True)
            params["vid_id"] = [str(row["vid_id"])]
            url = urlunparse(parts._replace(query=urlencode(params, doseq=True)))
        else:
            url = ORIGIN + "/downloadmovie.php?" + urlencode({"vid_id": row["vid_id"]})
        try:
            html = fetch(url)
            soup = BeautifulSoup(html, "html.parser")
            title = soup.select_one('meta[property="og:title"]')
            actual = parse_name(title.get("content", "")) if title else None
            href = extract_download(html)
            if actual != {k: row[k] for k in ("title", "year", "vj")}:
                result = {"status": "metadata_mismatch"}
            else:
                result = {"status": "resolved", "href": href} if href else {"status": "no_download_link"}
        except RuntimeError:
            result = {"status": "fetch_failed"}
        if result["status"] == "resolved":
            save_json(cache, result)
        time.sleep(0.1)
        return row | result

    report = {"collected_at": datetime.now(timezone.utc).isoformat(), "category_id": 4,
              "category": CATEGORY, "pages": pages, "unique_ids": len(rows), "movies": rows}
    save_json(args.review, report)
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        resolved = []
        for row in executor.map(resolve, rows):
            resolved.append(row)
            if len(resolved) % 100 == 0:
                print(f"Resolved {len(resolved)}/{len(rows)} movie pages", flush=True)
                report["movies"] = resolved + rows[len(resolved):]
                save_json(args.review, report)
    report["movies"] = resolved
    catalog_path = ROOT / "src/data/freshflix/luganda-movies.json"
    existing = json.loads(catalog_path.read_text())
    merged, added = merge_catalog(existing, resolved)
    report["summary"] = {"existing_entries": len(existing), "added_entries": added,
                         "merged_entries": len(merged), "resolved_links": sum(r["status"] == "resolved" for r in resolved),
                         "needs_review": sum(r["status"] != "resolved" for r in resolved), "merged": args.merge}
    save_json(args.review, report)
    if args.merge:
        save_json(catalog_path, merged)
    print(json.dumps(report["summary"], indent=2), flush=True)


if __name__ == "__main__":
    main()