#!/usr/bin/env python3
"""Inspect local catalogue metadata/artifacts. Makes no network requests."""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from adapters.local_import import capabilities, inspect_artifact, load_metadata


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("metadata", type=Path, help="Local CSV/JSON metadata file")
    parser.add_argument("--artifact", action="append", type=Path, default=[], help="Local model file to inspect; repeatable")
    parser.add_argument("--authorized-by", help="Person or organization that supplied/authorized the files")
    parser.add_argument("--authorization-reference", help="Evidence reference; do not use a secret")
    parser.add_argument("--out", type=Path, help="Optional local JSON result path")
    args = parser.parse_args()
    result = {"capabilities": capabilities(), "metadataCount": 0, "uniqueCount": 0, "metadata": [], "artifacts": [], "errors": []}
    try:
        result["metadata"] = load_metadata(args.metadata)
        result["metadataCount"] = sum(1 for _ in _row_count(args.metadata))
        result["uniqueCount"] = len(result["metadata"])
    except Exception as exc:
        result["errors"].append({"stage": "metadata", "error": getattr(exc, "args", ["metadata_import_failed"])[0]})
    for path in args.artifact:
        try:
            result["artifacts"].append(inspect_artifact(path, authorized_by=args.authorized_by or "", authorization_reference=args.authorization_reference or ""))
        except Exception as exc:
            result["errors"].append({"stage": "artifact", "file": path.name, "error": getattr(exc, "args", ["artifact_inspection_failed"])[0]})
    rendered = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args.out:
        args.out.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")
    return 1 if result["errors"] else 0


def _row_count(path: Path):
    import csv
    if path.suffix.lower() != ".csv":
        return range(len(load_metadata(path)))
    with path.open(newline="", encoding="utf-8-sig") as f:
        yield from csv.DictReader(f)


if __name__ == "__main__":
    raise SystemExit(main())
