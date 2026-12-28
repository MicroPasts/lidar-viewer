from __future__ import annotations

import argparse
import copy
import json
import shutil
import tempfile
from pathlib import Path
import laspy


def _clone_header(src_header: laspy.LasHeader) -> laspy.LasHeader:
    header = copy.deepcopy(src_header)
    header.point_count = 0
    return header


def _write_chunk(
    out_path: Path,
    header: laspy.LasHeader,
    points: laspy.ScaleAwarePointRecord,
) -> int:
    chunk_header = _clone_header(header)
    with laspy.open(out_path, mode="w", header=chunk_header) as writer:
        writer.write_points(points)
    return out_path.stat().st_size


def split_laz_by_size(
    src: Path,
    out_dir: Path,
    target_mb: float = 10.0,
    initial_chunk_points: int = 1_000_000,
    tolerance: float = 0.25,
) -> list[dict]:
    out_dir.mkdir(parents=True, exist_ok=True)
    target_bytes = int(target_mb * 1024 * 1024)
    records: list[dict] = []

    with laspy.open(src) as reader:
        header = reader.header
        bytes_per_point: float | None = None
        part_idx = 0

        with tempfile.TemporaryDirectory(prefix="laz_split_") as tmp:
            tmp_dir = Path(tmp)

            for batch in reader.chunk_iterator(initial_chunk_points):
                n = len(batch)
                if n == 0:
                    continue

                if bytes_per_point and bytes_per_point > 0:
                    est_pts_per_chunk = max(1, int(target_bytes / bytes_per_point))
                else:
                    est_pts_per_chunk = n

                start = 0
                while start < n:
                    end = min(n, start + est_pts_per_chunk)
                    slice_points = batch[start:end]

                    tmp_file = tmp_dir / f"part_{part_idx:04d}.laz"
                    size = _write_chunk(tmp_file, header, slice_points)

                    observed_bpp = size / len(slice_points)
                    bytes_per_point = (
                        observed_bpp
                        if bytes_per_point is None
                        else 0.7 * bytes_per_point + 0.3 * observed_bpp
                    )

                    if size > target_bytes * (1 + tolerance) and len(slice_points) > 1:
                        tmp_file.unlink(missing_ok=True)
                        est_pts_per_chunk = max(
                            1, int(len(slice_points) * (target_bytes / size))
                        )
                        continue

                    final_path = out_dir / f"{src.stem}_part{part_idx:04d}.laz"
                    shutil.move(str(tmp_file), final_path)

                    records.append({
                        "file": str(final_path),
                        "points": len(slice_points),
                        "bytes": size,
                        "mb": round(size / (1024 * 1024), 2),
                    })
                    part_idx += 1
                    start = end

    return records


def iter_large_laz_files(root: Path, threshold_bytes: int, follow_symlinks: bool = False):
    for path in root.rglob("*"):
        if path.suffix.lower() != ".laz":
            continue
        if path.is_symlink() and not follow_symlinks:
            continue
        if not path.is_file():
            continue
        try:
            size = path.stat().st_size
        except OSError:
            continue
        if size > threshold_bytes:
            yield path, size


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Recursively split .laz files larger than a threshold into ~N MB chunks."
    )
    parser.add_argument("input_dir", type=Path, help="Root directory to scan recursively")
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output root directory (defaults to mirroring next to each file or under input_dir_chunks)",
    )
    parser.add_argument(
        "--mirror-in-place",
        action="store_true",
        help="Write <stem>_chunks/ beside each source .laz file (ignores --out)",
    )
    parser.add_argument("--mb", type=float, default=10.0, help="Threshold and target chunk size in MiB")
    parser.add_argument(
        "--initial-points",
        type=int,
        default=1_000_000,
        help="Initial read batch size for calibration",
    )
    parser.add_argument("--delete-originals", action="store_true", help="Delete source .laz after successful split")
    parser.add_argument("--follow-symlinks", action="store_true", help="Follow symlinked .laz files")
    parser.add_argument("--dry-run", action="store_true", help="List matching files without splitting")
    parser.add_argument("--manifest", type=Path, help="Optional JSONL log of all splits")
    args = parser.parse_args()

    root = args.input_dir.resolve()
    threshold_bytes = int(args.mb * 1024 * 1024)
    out_root = args.out.resolve() if args.out else root.parent / f"{root.name}_chunks"

    matches = sorted(iter_large_laz_files(root, threshold_bytes, follow_symlinks=args.follow_symlinks))
    if not matches:
        print(f"No .laz files > {args.mb} MiB found under {root}")
        return

    print(f"Found {len(matches)} .laz file(s) > {args.mb} MiB:")
    for path, size in matches:
        print(f"  {path} ({size / (1024 * 1024):.2f} MiB)")

    if args.dry_run:
        return

    for src, size in matches:
        rel_parent = src.parent.relative_to(root)
        dest_dir = (
            src.parent / f"{src.stem}_chunks"
            if args.mirror_in_place
            else out_root / rel_parent / src.stem
        )
        print(f"\nSplitting {src.name} -> {dest_dir}")
        try:
            parts = split_laz_by_size(
                src,
                dest_dir,
                target_mb=args.mb,
                initial_chunk_points=args.initial_points,
            )
            entry = {
                "source": str(src),
                "source_mb": round(size / (1024 * 1024), 2),
                "parts_count": len(parts),
                "total_points": sum(p["points"] for p in parts),
                "out_dir": str(dest_dir),
                "status": "ok",
            }
            if args.delete_originals and parts:
                src.unlink()
                entry["deleted_original"] = True
            print(f"  Wrote {len(parts)} chunk(s) ({entry['total_points']:,} points)")
        except Exception as exc:
            entry = {
                "source": str(src),
                "source_mb": round(size / (1024 * 1024), 2),
                "status": "error",
                "error": f"{type(exc).__name__}: {exc}",
            }
            print(f"  [error] {src}: {entry['error']}")

        if args.manifest:
            args.manifest.parent.mkdir(parents=True, exist_ok=True)
            with open(args.manifest, "a", encoding="utf-8") as mf:
                mf.write(json.dumps(entry) + "\n")


if __name__ == "__main__":
    main()
