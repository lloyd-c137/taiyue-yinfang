#!/usr/bin/env python3
"""Restore a protected staging D1 export and rehearse the guarded bridge locally.

This script is deliberately offline with respect to Cloudflare: it consumes a
previously obtained D1 SQL export plus read-only schema/ledger JSON snapshots,
then runs Wrangler with --local only. It never exports or writes a remote D1.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WRANGLER = ["pnpm", "--dir", "apps/api", "exec", "wrangler", "d1"]

BASELINE_QUERY = """SELECT json_object(
 'users_by_role',(SELECT group_concat(role||':'||n,',') FROM (SELECT role,COUNT(*) n FROM users GROUP BY role ORDER BY role)),
 'active_sessions_by_role',(SELECT group_concat(role||':'||n,',') FROM (SELECT u.role,COUNT(*) n FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.revoked_at IS NULL GROUP BY u.role ORDER BY u.role)),
 'legacy_tech_owners',(SELECT COUNT(*) FROM tech_owners),
 'legacy_tech_sessions',(SELECT COUNT(*) FROM tech_sessions),
 'models',(SELECT COUNT(*) FROM models),
 'class_members',(SELECT COUNT(*) FROM class_members),
 'point_ledger',(SELECT COUNT(*) FROM point_ledger),
 'print_tasks',(SELECT COUNT(*) FROM print_tasks),
 'foreign_key_errors',(SELECT COUNT(*) FROM pragma_foreign_key_check),
 'ledger_rows',(SELECT COUNT(*) FROM d1_migrations)
) AS proof"""

MIGRATED_QUERY = """SELECT json_object(
 'fk_errors',(SELECT COUNT(*) FROM pragma_foreign_key_check),
 'role_check',(SELECT CASE WHEN instr(sql,'''TECH''')>0 THEN 1 ELSE 0 END FROM sqlite_master WHERE type='table' AND name='users'),
 'roles',(SELECT group_concat(role||':'||n,',') FROM (SELECT role,COUNT(*) n FROM users GROUP BY role ORDER BY role)),
 'legacy_owners',(SELECT COUNT(*) FROM tech_owners),
 'legacy_sessions',(SELECT COUNT(*) FROM tech_sessions),
 'active_sessions',(SELECT group_concat(role||':'||n,',') FROM (SELECT u.role,COUNT(*) n FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.revoked_at IS NULL GROUP BY u.role ORDER BY u.role)),
 'models',(SELECT COUNT(*) FROM models),
 'class_members',(SELECT COUNT(*) FROM class_members),
 'point_ledger',(SELECT COUNT(*) FROM point_ledger),
 'print_tasks',(SELECT COUNT(*) FROM print_tasks),
 'ledger_rows',(SELECT COUNT(*) FROM d1_migrations),
 'compat_tables',(SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name LIKE '_compat_%')
) AS proof"""


def run(command: list[str], *, capture: bool = True, expect_success: bool = True) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(command, cwd=ROOT, text=True, stdout=subprocess.PIPE if capture else None,
                            stderr=subprocess.STDOUT if capture else None)
    if expect_success and result.returncode:
        tail = (result.stdout or "")[-3000:]
        raise RuntimeError(f"command failed ({result.returncode}): {' '.join(command)}\n{tail}")
    return result


def wrangler(config: Path, persist: Path, *args: str, expect_success: bool = True) -> subprocess.CompletedProcess[str]:
    # Every operation in this harness is forced to Wrangler's local D1 mode.
    command = WRANGLER + list(args) + ["--local", "--persist-to", str(persist), "--config", str(config)]
    if "--remote" in command:
        raise AssertionError("remote Wrangler mode is forbidden in this harness")
    return run(command, expect_success=expect_success)


def query_proof(config: Path, persist: Path, query: str) -> dict:
    output = wrangler(config, persist, "execute", "DB", "--json", "--command", query).stdout or ""
    data = json.loads(output)
    return json.loads(data[0]["results"][0]["proof"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backup-sql", type=Path, required=True, help="protected D1 export of the exact target")
    parser.add_argument("--schema-json", type=Path, required=True, help="read-only sqlite_master snapshot")
    parser.add_argument("--ledger-json", type=Path, required=True, help="read-only d1_migrations snapshot")
    args = parser.parse_args()
    for path in (args.backup_sql, args.schema_json, args.ledger_json):
        if not path.is_file():
            raise FileNotFoundError(path)

    with tempfile.TemporaryDirectory(prefix="taiyue-exact-d1-bridge-") as name:
        temp = Path(name)
        os.chmod(temp, 0o700)
        backup = temp / "backup.sql"
        shutil.copyfile(args.backup_sql, backup)
        os.chmod(backup, 0o600)

        bundle = temp / "bridge"
        run(["python3", str(ROOT / "scripts/prepare-legacy-tech-bridge.py"),
             "--schema-json", str(args.schema_json), "--ledger-json", str(args.ledger_json),
             "--output-dir", str(bundle)])
        config = temp / "wrangler.jsonc"
        config.write_text(json.dumps({
            "name": "taiyue-exact-d1-bridge-rehearsal",
            "compatibility_date": "2026-11-01",
            "d1_databases": [{"binding": "DB", "database_name": "taiyue-dev",
                              "database_id": "00000000-0000-0000-0000-000000000000",
                              "migrations_dir": "bridge/migrations"}],
        }, indent=2) + "\n", encoding="utf-8")
        os.chmod(config, 0o600)
        persist = temp / "persist"
        persist.mkdir(mode=0o700)

        wrangler(config, persist, "execute", "DB", "--file", str(backup))
        before = query_proof(config, persist, BASELINE_QUERY)
        expected_before = {
            "users_by_role": "ADMIN:1,TEACHER:1",
            "active_sessions_by_role": "ADMIN:4,TEACHER:1",
            "legacy_tech_owners": 1,
            "legacy_tech_sessions": 2,
            "models": 0,
            "class_members": 0,
            "point_ledger": 0,
            "print_tasks": 0,
            "foreign_key_errors": 0,
            "ledger_rows": 12,
        }
        if before != expected_before:
            raise AssertionError(f"backup preflight mismatch (counts only): {before}")

        wrangler(config, persist, "migrations", "apply", "DB")
        after = query_proof(config, persist, MIGRATED_QUERY)
        expected_after = {
            "fk_errors": 0,
            "role_check": 1,
            "roles": "ADMIN:1,TEACHER:1",
            "legacy_owners": 1,
            "legacy_sessions": 2,
            "active_sessions": "ADMIN:4,TEACHER:1",
            "models": 491,
            "class_members": 0,
            "point_ledger": 0,
            "print_tasks": 0,
            "ledger_rows": 47,
            "compat_tables": 0,
        }
        if after != expected_after:
            raise AssertionError(f"post-migration proof mismatch (counts only): {after}")

        probe = bundle / "migrations/0045_recovery_probe.sql"
        probe.write_text("CREATE TABLE _recovery_probe(id TEXT PRIMARY KEY);\n"
                         "INSERT INTO _missing_recovery_table(id) VALUES ('fail');\n", encoding="utf-8")
        failed = wrangler(config, persist, "migrations", "apply", "DB", expect_success=False)
        if failed.returncode == 0:
            raise AssertionError("intentional migration failure unexpectedly succeeded")
        failure_proof = query_proof(config, persist, MIGRATED_QUERY.replace(
            "'compat_tables'", "'probe_table',(SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='_recovery_probe'),\n 'probe_ledger',(SELECT COUNT(*) FROM d1_migrations WHERE name='0045_recovery_probe.sql'),\n 'compat_tables'"))
        if failure_proof.get("probe_table") != 0 or failure_proof.get("probe_ledger") != 0 or failure_proof.get("ledger_rows") != 47:
            raise AssertionError(f"failed migration was not atomic (counts only): {failure_proof}")

        probe.write_text("CREATE TABLE _recovery_probe(id TEXT PRIMARY KEY);\n"
                         "INSERT INTO _recovery_probe(id) VALUES ('recovered');\n", encoding="utf-8")
        wrangler(config, persist, "migrations", "apply", "DB")
        retry_query = "SELECT json_object('probe_table',(SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='_recovery_probe'),'probe_row',(SELECT COUNT(*) FROM _recovery_probe WHERE id='recovered'),'probe_ledger',(SELECT COUNT(*) FROM d1_migrations WHERE name='0045_recovery_probe.sql'),'ledger_rows',(SELECT COUNT(*) FROM d1_migrations)) AS proof"
        retry = query_proof(config, persist, retry_query)
        if retry != {"probe_table": 1, "probe_row": 1, "probe_ledger": 1, "ledger_rows": 48}:
            raise AssertionError(f"corrected migration retry mismatch (counts only): {retry}")

        print("PASS protected backup restore and exact-target schema/ledger fingerprint")
        print("PASS preserved ADMIN/TEACHER roles and sessions; legacy TECH rows remain isolated; no FK errors")
        print("PASS main 0012 seeds 491 current catalog records; staging backup itself had zero models")
        print("PASS full guarded migration chain through 0044; failure rolled back atomically and corrected retry committed once")
        print("PASS all Wrangler operations were local; temporary backup copy and D1 state will be deleted")


if __name__ == "__main__":
    main()
