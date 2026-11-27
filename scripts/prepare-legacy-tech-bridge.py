#!/usr/bin/env python3
"""Prepare (but never execute) a schema-fingerprinted legacy TECH D1 bridge.

Inputs are read-only Wrangler JSON exports of sqlite_master and d1_migrations.
The script refuses any app-schema or ledger drift from the pinned legacy
migrations, then writes a one-time migration bundle for offline review/rehearsal.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import shutil
import sqlite3
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODULE_SPEC = importlib.util.spec_from_file_location("legacy_upgrade", ROOT / "scripts/test-legacy-tech-upgrade.py")
assert MODULE_SPEC and MODULE_SPEC.loader
legacy = importlib.util.module_from_spec(MODULE_SPEC)
MODULE_SPEC.loader.exec_module(legacy)
D1_SPEC = importlib.util.spec_from_file_location("legacy_d1_bridge", ROOT / "scripts/test-legacy-tech-d1-bridge.py")
assert D1_SPEC and D1_SPEC.loader
d1_bridge = importlib.util.module_from_spec(D1_SPEC)
D1_SPEC.loader.exec_module(d1_bridge)

SYSTEM_OBJECTS = {("table", "_cf_KV"), ("table", "d1_migrations"), ("table", "sqlite_sequence")}


def canonical_sql(value: str | None) -> str:
    return " ".join((value or "").split())


def read_wr_json(path: Path) -> list[dict]:
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, list) or len(value) != 1 or not isinstance(value[0].get("results"), list):
        raise ValueError(f"{path} is not a single-result Wrangler D1 JSON export")
    meta = value[0].get("meta", {})
    if meta.get("changed_db") is True or meta.get("rows_written", 0) != 0:
        raise ValueError(f"{path} reports a write; schema/ledger preflight accepts read-only snapshots only")
    return value[0]["results"]


def expected_legacy_schema() -> dict[tuple[str, str], str]:
    db = sqlite3.connect(":memory:")
    for migration in legacy.LEGACY_MIGRATIONS:
        legacy.apply_migration(db, (legacy.LEGACY_FIXTURES / migration).read_text(encoding="utf-8"))
    rows = db.execute("SELECT type,name,sql FROM sqlite_master WHERE type IN ('table','index','trigger') AND sql IS NOT NULL")
    return {(row[0], row[1]): canonical_sql(row[2]) for row in rows if (row[0], row[1]) not in SYSTEM_OBJECTS}


def actual_schema(rows: list[dict]) -> dict[tuple[str, str], str]:
    result = {}
    for row in rows:
        key = (row.get("type"), row.get("name"))
        if key in SYSTEM_OBJECTS or not row.get("sql"):
            continue
        result[key] = canonical_sql(row["sql"])
    return result


def validate_inputs(schema_path: Path, ledger_path: Path) -> tuple[dict, list[str], str]:
    actual = actual_schema(read_wr_json(schema_path))
    expected = expected_legacy_schema()
    if actual != expected:
        missing = sorted(set(expected) - set(actual))
        extra = sorted(set(actual) - set(expected))
        changed = sorted(k for k in set(actual) & set(expected) if actual[k] != expected[k])
        raise ValueError(
            "D1 schema does not exactly match the pinned legacy fixture; "
            f"missing={missing[:12]}, extra={extra[:12]}, changed={changed[:12]}"
        )

    ledger_rows = read_wr_json(ledger_path)
    ledger = [row.get("name") for row in ledger_rows]
    if sorted(ledger) != sorted(legacy.LEGACY_MIGRATIONS):
        raise ValueError(
            "D1 migration ledger is not the expected 12-entry legacy lineage; "
            f"expected={legacy.LEGACY_MIGRATIONS}, actual={ledger}"
        )
    schema_payload = [{"type": key[0], "name": key[1], "sql": sql} for key, sql in sorted(actual.items())]
    schema_fingerprint = hashlib.sha256(json.dumps(schema_payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return actual, ledger, schema_fingerprint


def guarded_sql(path: Path) -> tuple[str, int]:
    kept = []
    skipped = 0
    for statement in legacy.statements(path.read_text(encoding="utf-8")):
        executable = re.sub(r"^(?:\s*--[^\n]*\n)+", "", statement).strip()
        column = re.match(r"ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(\w+)", executable, re.I)
        if column and column.group(2) in legacy.SKIP_DUPLICATE_COLUMNS.get(path.name, {}).get(column.group(1), set()):
            skipped += 1
            continue
        table = re.match(r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)", executable, re.I)
        if table and table.group(1) in legacy.SKIP_DUPLICATE_TABLES.get(path.name, set()):
            skipped += 1
            continue
        index = re.match(r"CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)", executable, re.I)
        if index and index.group(1) in legacy.SKIP_DUPLICATE_INDEXES.get(path.name, set()):
            skipped += 1
            continue
        kept.append(statement)
    return "\n".join(kept), skipped


def prepare(schema_path: Path, ledger_path: Path, output: Path) -> dict:
    _, ledger, fingerprint = validate_inputs(schema_path, ledger_path)
    output = output.resolve()
    if output.exists():
        raise FileExistsError(f"refusing to overwrite existing bridge output: {output}")
    migrations = output / "migrations"
    migrations.mkdir(parents=True)

    for name in legacy.LEGACY_MIGRATIONS:
        shutil.copyfile(legacy.LEGACY_FIXTURES / name, migrations / name)
    (migrations / "0012_teacher_only_makerworld.sql").write_text(d1_bridge.build_fk_safe_0012(), encoding="utf-8")
    (migrations / "0013_analytics.sql").write_text((ROOT / "db/migrations/0013_analytics.sql").read_text(encoding="utf-8"), encoding="utf-8")
    (migrations / "0014_onboarding.sql").write_text((ROOT / "db/migrations/0014_onboarding.sql").read_text(encoding="utf-8"), encoding="utf-8")
    (migrations / "0014z_compat_snapshot.sql").write_text(
        "CREATE TABLE _compat_user_locale(id TEXT PRIMARY KEY, preferred_locale TEXT NOT NULL);\n"
        "INSERT INTO _compat_user_locale SELECT id,preferred_locale FROM users;\n"
        "CREATE TABLE _compat_student_favorites AS SELECT * FROM student_favorites;\n", encoding="utf-8")
    (migrations / "0015_tech_role.sql").write_text((ROOT / "db/migrations/0015_tech_role.sql").read_text(encoding="utf-8"), encoding="utf-8")

    skipped_counts = {}
    for source in sorted((ROOT / "db/migrations").glob("*.sql")):
        if int(source.name[:4]) < 16:
            continue
        sql, skipped = guarded_sql(source)
        skipped_counts[source.name] = skipped
        (migrations / source.name).write_text(sql, encoding="utf-8")
        if source.name == "0016_i18n_p2s_onboarding.sql":
            (migrations / "0016z_compat_restore.sql").write_text(
                "UPDATE users SET preferred_locale=(SELECT preferred_locale FROM _compat_user_locale WHERE id=users.id) "
                "WHERE id IN (SELECT id FROM _compat_user_locale);\n"
                "INSERT OR IGNORE INTO student_favorites(user_id,model_id,created_at) "
                "SELECT user_id,model_id,created_at FROM _compat_student_favorites;\n"
                "DROP TABLE _compat_user_locale;\nDROP TABLE _compat_student_favorites;\n", encoding="utf-8")

    migration_hashes = {
        path.name: hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(migrations.glob("*.sql"))
    }
    manifest = {
        "purpose": "review-only legacy TECH schema bridge bundle; not executed by this tool",
        "source_main_commit": subprocess.check_output(["git", "merge-base", "HEAD", "origin/main"], cwd=ROOT, text=True).strip(),
        "expected_legacy_ledger": ledger,
        "schema_sha256": fingerprint,
        "migration_sha256": migration_hashes,
        "guarded_duplicate_ddl_skips": skipped_counts,
    }
    (output / "MANIFEST.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (output / "verify.sql").write_text(
        "SELECT COUNT(*) AS foreign_key_errors FROM pragma_foreign_key_check;\n"
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='users';\n"
        "SELECT name,applied_at FROM d1_migrations ORDER BY name;\n", encoding="utf-8")
    (output / "README.md").write_text(
        "# Legacy TECH D1 Bridge Bundle\n\n"
        "Generated after exact application-schema and 12-entry migration-ledger validation. "
        "This directory is a review/rehearsal artifact only. The generator never connects to D1.\n\n"
        "Before any use, compare the schema fingerprint and ledger against a protected backup of the exact target, "
        "review every skipped DDL item in `MANIFEST.json`, rehearse interruption/retry and restore, and obtain the "
        "required later deployment authorization. Do not apply to the live database from this artifact.\n", encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schema-json", type=Path, required=True, help="read-only Wrangler sqlite_master JSON result")
    parser.add_argument("--ledger-json", type=Path, required=True, help="read-only Wrangler d1_migrations JSON result")
    parser.add_argument("--output-dir", type=Path, required=True, help="new directory; existing paths are never overwritten")
    args = parser.parse_args()
    manifest = prepare(args.schema_json, args.ledger_json, args.output_dir)
    print(f"PASS target schema fingerprint {manifest['schema_sha256']}")
    print(f"PASS exact legacy ledger entries: {len(manifest['expected_legacy_ledger'])}")
    print(f"PREPARED review-only bridge bundle at {args.output_dir.resolve()}; no database was changed")


if __name__ == "__main__":
    main()
