from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import re
import time
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import urlparse

SEARCH_URL = "https://environment.data.gov.uk/tiles/collections/survey/search"


def bbox_to_polygon(bbox: tuple[float, float, float, float]) -> dict:
    west, south, east, north = bbox
    return {
        "type": "Polygon",
        "coordinates": [[
            [west, south],
            [east, south],
            [east, north],
            [west, north],
            [west, south],
        ]],
    }


def search_tiles(bbox: tuple[float, float, float, float]) -> list[dict]:
    payload = json.dumps(bbox_to_polygon(bbox)).encode("utf-8")
    req = urllib.request.Request(
        SEARCH_URL,
        data=payload,
        headers={
            "Content-Type": "application/geo+json",
            "User-Agent": "python-defra-lidar-client",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp).get("results", [])


def _safe_slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", text).strip("_") or "tile"


def _res_label(record: dict) -> str:
    res = record.get("resolution") or {}
    label = res.get("label")
    return "" if label is None else str(label)


def _tile_stem(record: dict) -> str:
    product = (record.get("product") or {}).get("id", "product")
    year = (record.get("year") or {}).get("label", "year")
    res = _res_label(record) or "na"
    tile = (record.get("tile") or {}).get("label", "tile")
    uri = record.get("uri", "")
    short_hash = hashlib.sha1(uri.encode("utf-8")).hexdigest()[:8]
    return _safe_slug(f"{product}_{year}_{res}_{tile}_{short_hash}")


def _fetch_with_retry(uri: str, dest_part: Path, retries: int, timeout: int) -> str:
    last_err: Exception | None = None
    filename = Path(urlparse(uri).path).name or "tile.zip"

    for attempt in range(1, retries + 1):
        try:
            headers = {"User-Agent": "python-defra-lidar-client"}
            existing = dest_part.stat().st_size if dest_part.exists() else 0
            if existing > 0:
                headers["Range"] = f"bytes={existing}-"

            req = urllib.request.Request(uri, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                hdr_name = resp.headers.get_filename()
                if hdr_name:
                    filename = hdr_name

                mode = "ab" if (existing > 0 and resp.status == 206) else "wb"
                if mode == "wb":
                    existing = 0

                expected_total = None
                content_length = resp.headers.get("Content-Length")
                if content_length and content_length.isdigit():
                    expected_total = existing + int(content_length)

                with open(dest_part, mode) as f:
                    while chunk := resp.read(1 << 20):
                        f.write(chunk)

                if expected_total is not None and dest_part.stat().st_size < expected_total:
                    raise http.client.IncompleteRead(
                        b"", expected_total - dest_part.stat().st_size
                    )

            return filename
        except (
            urllib.error.URLError,
            http.client.HTTPException,
            TimeoutError,
            ConnectionResetError,
            OSError,
        ) as exc:
            last_err = exc
            if attempt < retries:
                sleep_s = min(2 ** attempt, 30)
                print(
                    f"  Retry {attempt}/{retries} after {type(exc).__name__}: {exc}; "
                    f"sleeping {sleep_s}s"
                )
                time.sleep(sleep_s)

    dest_part.unlink(missing_ok=True)
    assert last_err is not None
    raise last_err


def process_tile(
    record: dict,
    out_dir: Path,
    *,
    extract: bool = True,
    delete_archive: bool = False,
    extensions: set[str] | None = None,
    retries: int = 3,
    timeout: int = 600,
    skip_existing: bool = True,
) -> dict:
    uri = record.get("uri")
    stem = _tile_stem(record)
    tile_dir = out_dir / "tiles" / stem
    done_marker = tile_dir / ".done"

    if skip_existing and done_marker.exists():
        return {"stem": stem, "status": "skipped", "uri": uri}

    tile_dir.mkdir(parents=True, exist_ok=True)
    part_path = tile_dir / "download.part"

    filename = _fetch_with_retry(uri, part_path, retries=retries, timeout=timeout)
    archive_path = tile_dir / _safe_slug(filename)
    part_path.replace(archive_path)

    extracted_files: list[str] = []
    if extract and zipfile.is_zipfile(archive_path):
        with zipfile.ZipFile(archive_path) as zf:
            for member in zf.infolist():
                if member.is_dir():
                    continue
                member_path = Path(member.filename)
                if extensions and member_path.suffix.lower() not in extensions:
                    continue
                target = (tile_dir / member_path.name).resolve()
                if not str(target).startswith(str(tile_dir.resolve())):
                    continue
                with zf.open(member) as src, open(target, "wb") as dst:
                    while chunk := src.read(1 << 20):
                        dst.write(chunk)
                extracted_files.append(target.name)

        if delete_archive:
            archive_path.unlink(missing_ok=True)

    done_marker.write_text("ok\n", encoding="utf-8")
    return {
        "stem": stem,
        "status": "ok",
        "uri": uri,
        "archive": archive_path.name if archive_path.exists() else None,
        "extracted": extracted_files,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Search and download Defra LiDAR tiles.")
    parser.add_argument(
        "--bbox",
        nargs=4,
        type=float,
        required=True,
        metavar=("WEST", "SOUTH", "EAST", "NORTH"),
    )
    parser.add_argument("--list", action="store_true", help="List available tiles and exit")
    parser.add_argument("--product", help="Filter by product id")
    parser.add_argument("--year", help="Filter by survey year label")
    parser.add_argument("--resolution", help="Filter by resolution label")
    parser.add_argument("--tile", help="Filter by single tile label (case-insensitive, e.g. SP91sw)")
    parser.add_argument("--out", type=Path, default=Path("defra_lidar"), help="Output folder")

    parser.add_argument("--per-file", action="store_true", help="Download/extract each tile separately")
    parser.add_argument("--workers", type=int, default=1, help="Concurrent tile workers")
    parser.add_argument("--retries", type=int, default=5, help="Retries per tile on transient errors")
    parser.add_argument("--timeout", type=int, default=900, help="Per-request timeout in seconds")
    parser.add_argument("--no-extract", action="store_true", help="Keep archives without extracting")
    parser.add_argument("--delete-zips", action="store_true", help="Remove zip archives after extraction")
    parser.add_argument("--ext", nargs="+", help="Only extract matching extensions, e.g. .laz .tif")
    parser.add_argument("--no-skip", action="store_true", help="Re-download tiles even if .done exists")
    args = parser.parse_args()

    results = search_tiles(tuple(args.bbox))

    if args.list:
        print(f"Found {len(results)} tile records:")
        for r in results:
            prod = (r.get("product") or {}).get("id", "")
            yr = (r.get("year") or {}).get("label", "")
            res = _res_label(r)
            tile = (r.get("tile") or {}).get("label", "")
            print(f"  {prod:<38} {str(yr):<6} {res:<4} {tile}")
        return

    tile_filter = args.tile.lower() if args.tile else None
    filtered = [
        r for r in results
        if r.get("uri")
        and (not args.product or (r.get("product") or {}).get("id") == args.product)
        and (not args.year or str((r.get("year") or {}).get("label")) == str(args.year))
        and (not args.resolution or _res_label(r) == str(args.resolution))
        and (not tile_filter or str((r.get("tile") or {}).get("label", "")).lower() == tile_filter)
    ]

    if not filtered:
        print("No matching tiles found.")
        return

    extensions = {e.lower() if e.startswith(".") else f".{e.lower()}" for e in args.ext} if args.ext else None
    workers = 1 if not args.per_file else max(1, args.workers)

    manifest_path = args.out / "manifest.jsonl"
    args.out.mkdir(parents=True, exist_ok=True)

    statuses: list[dict] = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {
            pool.submit(
                process_tile,
                r,
                args.out,
                extract=not args.no_extract,
                delete_archive=args.delete_zips,
                extensions=extensions,
                retries=args.retries,
                timeout=args.timeout,
                skip_existing=not args.no_skip,
            ): r
            for r in filtered
        }
        for fut in as_completed(futures):
            rec = futures[fut]
            tile_label = (rec.get("tile") or {}).get("label", "unknown")
            try:
                entry = fut.result()
                print(f"[{entry['status']}] {tile_label} -> {entry['stem']}")
            except Exception as exc:
                entry = {
                    "stem": _tile_stem(rec),
                    "status": "error",
                    "uri": rec.get("uri"),
                    "error": f"{type(exc).__name__}: {exc}",
                }
                print(f"[error] {tile_label}: {entry['error']}")
            statuses.append(entry)
            with open(manifest_path, "a", encoding="utf-8") as mf:
                mf.write(json.dumps(entry) + "\n")

    ok = sum(1 for s in statuses if s["status"] == "ok")
    skipped = sum(1 for s in statuses if s["status"] == "skipped")
    errors = sum(1 for s in statuses if s["status"] == "error")
    print(f"Done. ok={ok}, skipped={skipped}, errors={errors}. Manifest: {manifest_path}")


if __name__ == "__main__":
    main()
