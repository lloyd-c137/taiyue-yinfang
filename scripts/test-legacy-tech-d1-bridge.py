#!/usr/bin/env python3
"""Exercise the generated legacy TECH bridge through temporary local D1.

It creates an ephemeral Wrangler database from pinned legacy migrations and
synthetic business rows, exports only its local schema/ledger, generates the
guarded bundle, and applies it locally. It never points at a remote database.
"""
from __future__ import annotations

import importlib.util
import base64
import hashlib
import json
import os
import socket
import selectors
import signal
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODULE_SPEC = importlib.util.spec_from_file_location("legacy_upgrade", ROOT / "scripts/test-legacy-tech-upgrade.py")
assert MODULE_SPEC and MODULE_SPEC.loader
legacy = importlib.util.module_from_spec(MODULE_SPEC)
MODULE_SPEC.loader.exec_module(legacy)

REMOVE_ORDER = ["issues", "task_events", "print_tasks", "student_favorites"]
RESTORE_ORDER = ["print_tasks", "student_favorites", "task_events", "issues"]
SEED = """
INSERT INTO users(id,store_id,login,display_name,role,password_hash,password_salt,password_iter,created_at,updated_at,preferred_locale)
VALUES ('admin','main','admin-fixture','Fixture Admin','ADMIN','hash','salt',210000,'2026-01-01','2026-01-01','en-US');
INSERT INTO users(id,store_id,login,display_name,role,password_hash,password_salt,password_iter,created_at,updated_at,preferred_locale)
VALUES ('student','main','student-fixture','Fixture Student','STUDENT','hash','salt',210000,'2026-01-01','2026-01-01','zh-CN');
INSERT INTO users(id,store_id,login,display_name,role,password_hash,password_salt,password_iter,created_at,updated_at,preferred_locale)
VALUES ('teacher','main','teacher-fixture','Fixture Teacher','TEACHER','hash','salt',210000,'2026-01-01','2026-01-01','zh-CN');
INSERT INTO sessions(id,user_id,created_at,last_seen_at,expires_at)
VALUES ('admin-session','admin','2026-01-01','2026-01-01','2030-01-01'),
       ('teacher-session','teacher','2026-01-01','2026-01-01','2030-01-01'),
       ('student-session','student','2026-01-01','2026-01-01','2030-01-01');
INSERT INTO models(id,title,category,status,created_by,created_at,updated_at)
VALUES ('model','Fixture Model','交通','LISTED','admin','2026-01-01','2026-01-01');
INSERT INTO print_tasks(id,task_no,store_id,student_id,created_by,created_by_role,handle_model_id,handle_color,snapshot_json,quantity,handle_points,points_total,rule_version,status,status_changed_at,created_at,updated_at)
VALUES ('task','FIXTURE-ORDER-1','main','student','admin','ADMIN','model','red','{}',1,15,15,1,'PICKED_UP','2026-01-02','2026-01-01','2026-01-02');
INSERT INTO task_events(id,task_id,actor_type,created_at) VALUES ('event','task','SYSTEM','2026-01-02');
INSERT INTO issues(id,task_id,reporter_id,type,created_at) VALUES ('issue','task','admin','OTHER','2026-01-02');
INSERT INTO student_favorites(user_id,model_id,created_at) VALUES ('student','model','2026-01-01');
INSERT INTO wallets(user_id,balance,held,version,updated_at) VALUES ('student',17,2,4,'2026-01-01');
INSERT INTO point_ledger(id,user_id,kind,amount,balance_after,held_after,reason_text,actor_id,idempotency_key,created_at)
VALUES ('point','student','GRANT',17,17,0,'fixture grant','admin','point-key','2026-01-01');
INSERT INTO tech_owners(id,login,display_name,password_hash,password_salt,password_iter,created_at,updated_at)
VALUES ('legacy-tech','legacy-tech-fixture','Fixture Tech','legacy-hash','legacy-salt',210000,'2026-01-01','2026-01-01');
INSERT INTO tech_sessions(id,tech_owner_id,created_at,last_seen_at,expires_at)
VALUES ('legacy-session','legacy-tech','2026-01-01','2026-01-01','2030-01-01');
INSERT INTO gateways(id,store_id,name,token_hash,sign_key_enc,created_at)
VALUES ('gateway','main','Fixture Gateway','token-hash','encrypted-sign-key','2026-01-01');
INSERT INTO printers(id,store_id,name,serial,lan_ip,gateway_id,created_at,updated_at)
VALUES ('printer','main','Fixture P2S','SERIAL-FIXTURE','192.0.2.10','gateway','2026-01-01','2026-01-01');
INSERT INTO app_logs(id,level,service,event,context_json,created_at)
VALUES ('log','INFO','fixture','test','{}','2026-01-01');
INSERT INTO gateway_commands(id,gateway_id,printer_id,type,dedupe_key,payload_json,status,created_at)
VALUES ('command','gateway','printer','printer.probe','probe-fixture','{}','PENDING','2026-01-01');
"""


def build_fk_safe_0012() -> str:
    """Detach/recreate every legacy child of models and print_tasks around 0012."""
    import sqlite3

    schema = sqlite3.connect(":memory:")
    schema.execute("PRAGMA foreign_keys=ON")
    for migration in legacy.LEGACY_MIGRATIONS:
        legacy.apply_migration(schema, (legacy.LEGACY_FIXTURES / migration).read_text(encoding="utf-8"))

    parts: list[str] = []
    for table in REMOVE_ORDER:
        parts.append(f"CREATE TABLE _compat_{table} AS SELECT * FROM {table};")
        parts.append(f"DROP TABLE {table};")
    parts.append((ROOT / "db/migrations/0012_teacher_only_makerworld.sql").read_text(encoding="utf-8"))
    for table in RESTORE_ORDER:
        create_sql = schema.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()[0]
        columns = [row[1] for row in schema.execute(f"PRAGMA table_info({table})")]
        column_list = ",".join(columns)
        parts.append(create_sql + ";")
        parts.append(f"INSERT INTO {table} ({column_list}) SELECT {column_list} FROM _compat_{table};")
        indexes = schema.execute(
            "SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL ORDER BY name",
            (table,),
        ).fetchall()
        parts.extend(index[0] + ";" for index in indexes)
        parts.append(f"DROP TABLE _compat_{table};")
    return "\n".join(parts)


def verify_legacy_worker_against_upgraded_d1(temp: Path, persist: Path, wrangler_config: Path) -> None:
    """Run pinned legacy Worker source against the migrated disposable D1 copy."""
    legacy_ref = "409a1b5c7eb3c09ebd5a0f983e29b8d11b036c7d"
    worker_root = temp / "legacy-worker"
    worker_root.mkdir(mode=0o700)
    archive = subprocess.run(
        ["git", "archive", "--format=tar", legacy_ref], cwd=ROOT,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True,
    ).stdout
    extracted = subprocess.run(["tar", "-xf", "-", "-C", str(worker_root)], input=archive,
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if extracted.returncode:
        raise AssertionError(f"could not extract pinned legacy Worker source: {extracted.stdout[-2000:]}")

    # Recreate only the dependency symlinks needed by Wrangler; keep the exact
    # legacy shared package source from the pinned archive.
    api_dir = worker_root / "apps/api"
    api_node_modules = api_dir / "node_modules"
    api_node_modules.mkdir()
    for entry in (ROOT / "apps/api/node_modules").iterdir():
        if entry.name != "@taiyue":
            (api_node_modules / entry.name).symlink_to(entry.resolve(), target_is_directory=entry.is_dir())
    shared_scope = api_node_modules / "@taiyue"
    shared_scope.mkdir()
    (shared_scope / "shared").symlink_to(worker_root / "packages/shared", target_is_directory=True)
    shared_modules = worker_root / "packages/shared/node_modules"
    shared_modules.mkdir()
    (shared_modules / "zod").symlink_to((ROOT / "apps/api/node_modules/zod").resolve(), target_is_directory=True)
    web_dist = worker_root / "apps/web/dist"
    web_dist.mkdir(parents=True)
    (web_dist / "index.html").write_text("<!doctype html><title>isolated legacy Worker test</title>\n", encoding="utf-8")

    password = b"Fixture-Legacy-Tech-2026"
    salt = b"isolated-legacy-tech"
    digest = hashlib.pbkdf2_hmac("sha256", password, salt, 210_000, dklen=32)
    b64 = lambda value: base64.b64encode(value).decode("ascii")
    update = wrangler_config.parent / "legacy-tech-account.sql"
    update.write_text(
        "UPDATE tech_owners SET password_hash='" + b64(digest) + "', password_salt='" + b64(salt) +
        "', password_iter=210000 WHERE id='legacy-tech';\n"
        "INSERT INTO stores(id,name,timezone) VALUES ('other','Synthetic Other Store','Asia/Shanghai');\n"
        "INSERT INTO gateways(id,store_id,name,token_hash,sign_key_enc,created_at) "
        "VALUES ('other-gateway','other','Other Store Gateway','token','encrypted','2026-01-01');\n"
        "INSERT INTO printers(id,store_id,name,serial,lan_ip,gateway_id,created_at,updated_at) "
        "VALUES ('other-printer','other','Other Store Synthetic Printer','SERIAL-OTHER','192.0.2.20','other-gateway','2026-01-01','2026-01-01');\n",
        encoding="utf-8",
    )

    def wrangler(*args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run([
            "pnpm", "--filter", "@taiyue/api", "exec", "wrangler", "d1", *args,
            "--local", "--persist-to", str(persist), "--config", str(wrangler_config),
        ], cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)

    seeded = wrangler("execute", "DB", "--file", str(update))
    assert seeded.returncode == 0, f"could not seed isolated legacy compatibility fixtures: {seeded.stdout[-2000:]}"
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    log_path = temp / "legacy-worker.log"
    wrangler_binary = ROOT / "apps/api/node_modules/.bin/wrangler"
    child: subprocess.Popen[str] | None = None
    with log_path.open("w", encoding="utf-8") as log:
        try:
            child = subprocess.Popen([
                str(wrangler_binary), "dev", "--local", "--port", str(port),
                "--persist-to", str(persist), "--config", str(api_dir / "wrangler.jsonc"),
            ], cwd=api_dir, stdout=log, stderr=subprocess.STDOUT)
            origin = f"http://127.0.0.1:{port}"

            def request(path: str, *, method: str = "GET", body: dict | None = None,
                        cookie: str | None = None) -> tuple[int, dict, str | None]:
                headers = {"origin": origin, "x-requested-with": "taiyue", "content-type": "application/json"}
                if cookie:
                    headers["cookie"] = cookie
                data = json.dumps(body).encode() if body is not None else None
                req = urllib.request.Request(origin + path, data=data, headers=headers, method=method)
                try:
                    response = urllib.request.urlopen(req, timeout=2)
                except urllib.error.HTTPError as error:
                    return error.code, json.loads(error.read() or b"{}"), error.headers.get("set-cookie")
                return response.status, json.loads(response.read() or b"{}"), response.headers.get("set-cookie")

            deadline = time.monotonic() + 35
            health: tuple[int, dict, str | None] | None = None
            while time.monotonic() < deadline and child.poll() is None:
                try:
                    health = request("/api/v1/health")
                    if health[0] == 200:
                        break
                except Exception:
                    time.sleep(0.2)
            if not health or health[0] != 200:
                raise AssertionError(f"pinned legacy Worker did not start: {log_path.read_text()[-3000:]}")

            status, login_body, set_cookie = request("/api/v1/tech/auth/login", method="POST",
                body={"login": "legacy-tech-fixture", "password": password.decode()})
            assert status == 200 and login_body.get("user", {}).get("role") == "TECH_OWNER", (
                f"legacy TECH login failed against upgraded D1 (status={status}, body={login_body})"
            )
            assert set_cookie and "__Host-ty_tech_sid=" in set_cookie, "legacy Worker did not establish its historical cookie"
            session_cookie = set_cookie.split(";", 1)[0]
            status, me, _ = request("/api/v1/tech/auth/me", cookie=session_cookie)
            assert status == 200 and me.get("user", {}).get("login") == "legacy-tech-fixture", (
                f"legacy TECH session failed against upgraded D1: status={status}, body={me}"
            )
            status, devices, _ = request("/api/v1/tech/devices", cookie=session_cookie)
            assert status == 200, f"legacy printer list failed against upgraded D1: status={status}, body={devices}"
            stores = sorted({item.get("storeId") for item in devices.get("items", [])})
            assert stores == ["main", "other"], f"expected to detect legacy cross-store exposure, got stores={stores}"
            status, gateways, _ = request("/api/v1/tech/gateways", cookie=session_cookie)
            assert status == 200 and all(item.get("store_id") == "main" for item in gateways.get("items", [])), (
                f"unexpected gateway scope while checking the known legacy printer scope gap: {gateways}"
            )
            print("PASS pinned legacy Worker compiles, authenticates a synthetic TECH_OWNER, and serves its legacy printer API on upgraded local D1")
            print("CONFIRMED INCOMPATIBILITY pinned legacy /tech/devices returns both main and other store printers, while /tech/gateways is store-scoped; old Worker is not a safe rollback target after multi-store writes")
        finally:
            if child is not None and child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait(timeout=5)


def main() -> None:
    with tempfile.TemporaryDirectory(prefix="taiyue-legacy-tech-d1-") as temp_name:
        temp = Path(temp_name)
        migrations = temp / "migrations"
        migrations.mkdir()
        for name in legacy.LEGACY_MIGRATIONS:
            shutil.copyfile(legacy.LEGACY_FIXTURES / name, migrations / name)

        config = temp / "wrangler.jsonc"
        config.write_text(json.dumps({
            "name": "taiyue-legacy-tech-d1-bridge-test",
            "compatibility_date": "2026-11-01",
            "d1_databases": [{
                "binding": "DB",
                "database_name": "taiyue-legacy-tech-d1-bridge-test",
                "database_id": "00000000-0000-0000-0000-000000000000",
                "migrations_dir": "migrations",
            }],
        }), encoding="utf-8")
        persist = temp / "persist"

        def wrangler_raw(*args: str) -> subprocess.CompletedProcess[str]:
            command = [
                "pnpm", "--filter", "@taiyue/api", "exec", "wrangler", "d1", *args,
                "--local", "--persist-to", str(persist), "--config", str(config),
            ]
            return subprocess.run(command, cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)

        def wrangler(*args: str) -> str:
            result = wrangler_raw(*args)
            if result.returncode:
                raise AssertionError(f"temporary local D1 command failed: {' '.join(args)}\n{result.stdout[-4000:]}")
            return result.stdout

        wrangler("migrations", "apply", "DB")
        seed_file = temp / "seed.sql"
        seed_file.write_text(SEED, encoding="utf-8")
        wrangler("execute", "DB", "--file", str(seed_file))
        schema_file = temp / "schema.json"
        schema_file.write_text(wrangler("execute", "DB", "--command",
            "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE type IN ('table','index','trigger') ORDER BY type,name", "--json"), encoding="utf-8")
        ledger_file = temp / "ledger.json"
        ledger_file.write_text(wrangler("execute", "DB", "--command",
            "SELECT name FROM d1_migrations ORDER BY name", "--json"), encoding="utf-8")
        bundle = temp / "bridge-bundle"
        generated = subprocess.run([
            sys.executable, str(ROOT / "scripts/prepare-legacy-tech-bridge.py"),
            "--schema-json", str(schema_file), "--ledger-json", str(ledger_file), "--output-dir", str(bundle),
        ], cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if generated.returncode:
            raise AssertionError(f"bridge generator rejected the exact local D1 fixture:\n{generated.stdout[-4000:]}")
        print(generated.stdout.strip())
        schema_drift = json.loads(schema_file.read_text(encoding="utf-8"))
        user_schema = next(row for row in schema_drift[0]["results"] if row.get("type") == "table" and row.get("name") == "users")
        user_schema["sql"] += " /* simulated schema drift */"
        drift_schema_file = temp / "schema-drift.json"
        drift_schema_file.write_text(json.dumps(schema_drift), encoding="utf-8")
        drift_output = temp / "schema-drift-bundle"
        rejected_schema = subprocess.run([
            sys.executable, str(ROOT / "scripts/prepare-legacy-tech-bridge.py"),
            "--schema-json", str(drift_schema_file), "--ledger-json", str(ledger_file), "--output-dir", str(drift_output),
        ], cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        assert rejected_schema.returncode != 0 and not drift_output.exists(), "bridge generator accepted schema drift or wrote output after rejection"
        ledger_drift = json.loads(ledger_file.read_text(encoding="utf-8"))
        ledger_drift[0]["results"].pop()
        drift_ledger_file = temp / "ledger-drift.json"
        drift_ledger_file.write_text(json.dumps(ledger_drift), encoding="utf-8")
        ledger_output = temp / "ledger-drift-bundle"
        rejected_ledger = subprocess.run([
            sys.executable, str(ROOT / "scripts/prepare-legacy-tech-bridge.py"),
            "--schema-json", str(schema_file), "--ledger-json", str(drift_ledger_file), "--output-dir", str(ledger_output),
        ], cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        assert rejected_ledger.returncode != 0 and not ledger_output.exists(), "bridge generator accepted ledger drift or wrote output after rejection"
        print("PASS bridge generator refuses schema or ledger drift without writing a bundle")
        config_data = json.loads(config.read_text(encoding="utf-8"))
        config_data["d1_databases"][0]["migrations_dir"] = "bridge-bundle/migrations"
        config.write_text(json.dumps(config_data), encoding="utf-8")
        migrations = bundle / "migrations"
        wrangler("migrations", "apply", "DB")
        output = wrangler("execute", "DB", "--command", """
SELECT json_object(
  'foreign_key_errors',(SELECT count(*) FROM pragma_foreign_key_check),
  'locale',(SELECT preferred_locale FROM users WHERE id='admin'),
  'role_check',(SELECT CASE WHEN instr(sql,'''TECH''')>0 THEN 1 ELSE 0 END FROM sqlite_master WHERE type='table' AND name='users'),
  'order',(SELECT task_no || ':' || status FROM print_tasks WHERE id='task'),
  'session_transition',(
    (SELECT COUNT(*) FROM sessions WHERE id='admin-session' AND revoked_at IS NULL) || ':' ||
    (SELECT COUNT(*) FROM sessions WHERE id='teacher-session' AND revoked_at IS NULL) || ':' ||
    (SELECT COUNT(*) FROM sessions WHERE id='student-session' AND revoked_at IS NOT NULL)
  ),
  'event',(SELECT count(*) FROM task_events WHERE id='event'),
  'issue',(SELECT count(*) FROM issues WHERE id='issue'),
  'favorite',(SELECT count(*) FROM student_favorites WHERE user_id='student' AND model_id='model'),
  'model_category',(SELECT category FROM models WHERE id='model'),
  'legacy_tech',(SELECT count(*) FROM tech_owners WHERE id='legacy-tech'),
  'legacy_session',(SELECT count(*) FROM tech_sessions WHERE id='legacy-session'),
  'promoted_tech_users',(SELECT count(*) FROM users WHERE role='TECH'),
  'wallet',(SELECT balance || ':' || held || ':' || version FROM wallets WHERE user_id='student'),
  'ledger',(SELECT kind || ':' || amount || ':' || reason_text FROM point_ledger WHERE id='point'),
  'command_store',(SELECT store_id FROM gateway_commands WHERE id='command'),
  'printer_gateway',(SELECT gateway_id || ':' || serial FROM printers WHERE id='printer'),
  'diagnostic_log',(SELECT count(*) FROM app_logs WHERE id='log'),
  'slice_jobs_table',(SELECT count(*) FROM sqlite_master WHERE type='table' AND name='model_slice_jobs'),
  'slice_gateway_columns',(SELECT count(*) FROM pragma_table_info('gateways') WHERE name IN ('slicer_available','slice_profiles_json')),
  'active_file_index',(SELECT count(*) FROM sqlite_master WHERE type='index' AND name='idx_printer_file_operation_active'),
  'bridge_tables',(SELECT count(*) FROM sqlite_master WHERE type='table' AND name LIKE '_compat_%'),
  'migration_rows',(SELECT count(*) FROM d1_migrations)
) AS proof;
""", "--json")
        json_start = output.find("[\n")
        assert json_start >= 0, f"Wrangler did not return JSON results: {output[-1500:]}"
        result = json.loads(output[json_start:])
        proof = json.loads(result[0]["results"][0]["proof"])
        expected = {
            "foreign_key_errors": 0, "locale": "en-US", "role_check": 1,
            "order": "FIXTURE-ORDER-1:PICKED_UP", "session_transition": "1:1:1", "event": 1, "issue": 1,
            "favorite": 1, "model_category": "交通和太空", "legacy_tech": 1, "legacy_session": 1,
            "promoted_tech_users": 0,
            "wallet": "17:2:4", "ledger": "GRANT:17:fixture grant", "command_store": "main",
            "printer_gateway": "gateway:SERIAL-FIXTURE", "diagnostic_log": 1,
            "slice_jobs_table": 1, "slice_gateway_columns": 2,
            "bridge_tables": 0, "migration_rows": 47, "active_file_index": 1,
        }
        assert proof == expected, f"temporary local D1 full-chain replay mismatch: expected {expected}, got {proof}"
        print("PASS temporary Wrangler local D1 replayed guarded main 0012–0044 with locale and legacy business rows preserved, TECH CHECK, local slicing and guarded file-operation schema enabled, and zero FK errors")

        operation_columns = "(id,printer_id,gateway_id,actor_id,kind,status,created_at,updated_at)"
        wrangler("execute", "DB", "--command", f"INSERT INTO printer_file_operations {operation_columns} VALUES ('file-op-1','printer','gateway','synthetic-tech','LIST','QUEUED',datetime('now'),datetime('now'))")
        duplicate = wrangler_raw("execute", "DB", "--command", f"INSERT INTO printer_file_operations {operation_columns} VALUES ('file-op-2','printer','gateway','synthetic-tech','UPLOAD','RUNNING',datetime('now'),datetime('now'))")
        assert duplicate.returncode != 0, "migration 0044 allowed two unresolved operations for one printer"
        wrangler("execute", "DB", "--command", "UPDATE printer_file_operations SET status='FAILED' WHERE id='file-op-1'")
        wrangler("execute", "DB", "--command", f"INSERT INTO printer_file_operations {operation_columns} VALUES ('file-op-2','printer','gateway','synthetic-tech','UPLOAD','RUNNING',datetime('now'),datetime('now'))")
        operation_proof = wrangler("execute", "DB", "--command", "SELECT json_object('unresolved',(SELECT COUNT(*) FROM printer_file_operations WHERE printer_id='printer' AND status IN ('QUEUED','RUNNING','UNKNOWN')),'terminal',(SELECT COUNT(*) FROM printer_file_operations WHERE printer_id='printer' AND status='FAILED')) AS proof", "--json")
        operation_json_start = operation_proof.find("[\n")
        assert operation_json_start >= 0, f"Wrangler did not return file-operation index proof: {operation_proof[-1000:]}"
        operation_result = json.loads(operation_proof[operation_json_start:])
        operation_counts = json.loads(operation_result[0]["results"][0]["proof"])
        assert operation_counts == {"unresolved": 1, "terminal": 1}, f"active operation constraint proof mismatch: {operation_counts}"
        print("PASS migration 0044 allows one unresolved file operation, rejects a duplicate, and permits a new operation after FAILED")

        verify_legacy_worker_against_upgraded_d1(temp, persist, config)

        # Exercise failed-file atomicity and retry behavior in the disposable D1.
        recovery_migration = migrations / "0045_recovery_probe.sql"
        recovery_migration.write_text(
            "CREATE TABLE _recovery_probe(id TEXT PRIMARY KEY);\n"
            "INSERT INTO _missing_recovery_table(id) VALUES ('fail');\n", encoding="utf-8")
        failed = wrangler_raw("migrations", "apply", "DB")
        assert failed.returncode != 0, "the intentionally invalid recovery migration unexpectedly succeeded"
        output = wrangler("execute", "DB", "--command", """
SELECT json_object(
  'table',(SELECT count(*) FROM sqlite_master WHERE type='table' AND name='_recovery_probe'),
  'ledger',(SELECT count(*) FROM d1_migrations WHERE name='0045_recovery_probe.sql'),
  'migration_rows',(SELECT count(*) FROM d1_migrations)
) AS proof;
""", "--json")
        json_start = output.find("[\n")
        assert json_start >= 0, f"Wrangler did not return JSON after failed migration: {output[-1200:]}"
        failed_proof = json.loads(json.loads(output[json_start:])[0]["results"][0]["proof"])
        assert failed_proof == {"table": 0, "ledger": 0, "migration_rows": 47}, f"failed migration left partial DDL/ledger state: {failed_proof}"

        recovery_migration.write_text(
            "CREATE TABLE _recovery_probe(id TEXT PRIMARY KEY);\n"
            "INSERT INTO _recovery_probe(id) VALUES ('recovered');\n", encoding="utf-8")
        wrangler("migrations", "apply", "DB")
        output = wrangler("execute", "DB", "--command", """
SELECT json_object(
  'row',(SELECT count(*) FROM _recovery_probe WHERE id='recovered'),
  'ledger',(SELECT count(*) FROM d1_migrations WHERE name='0045_recovery_probe.sql'),
  'migration_rows',(SELECT count(*) FROM d1_migrations)
) AS proof;
""", "--json")
        json_start = output.find("[\n")
        recovered_proof = json.loads(json.loads(output[json_start:])[0]["results"][0]["proof"])
        assert recovered_proof == {"row": 1, "ledger": 1, "migration_rows": 48}, f"migration retry did not commit exactly once: {recovered_proof}"
        print("PASS temporary Wrangler local D1 rolls back a failed migration file and resumes successfully with one ledger record")

        # Kill the complete Wrangler/workerd process group during an intentionally
        # long migration. This is a disposable local D1, not a production probe.
        interruption_migration = migrations / "0046_interruption_probe.sql"
        interruption_migration.write_text(
            "CREATE TABLE _interruption_probe(id INTEGER PRIMARY KEY, value TEXT);\n"
            "WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<12000000) "
            "INSERT INTO _interruption_probe(id,value) SELECT x, printf('row-%08d',x) FROM n;\n"
            "CREATE INDEX _interruption_probe_value ON _interruption_probe(value);\n",
            encoding="utf-8",
        )
        command = [
            "pnpm", "--filter", "@taiyue/api", "exec", "wrangler", "d1",
            "migrations", "apply", "DB", "--local", "--persist-to", str(persist),
            "--config", str(config),
        ]
        interrupted = subprocess.Popen(
            command, cwd=ROOT, text=True, stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT, start_new_session=True, bufsize=1,
        )
        assert interrupted.stdout is not None
        selector = selectors.DefaultSelector()
        selector.register(interrupted.stdout, selectors.EVENT_READ)
        interrupt_log: list[str] = []
        execution_started = False
        deadline = time.monotonic() + 45
        try:
            while time.monotonic() < deadline:
                if not selector.select(timeout=0.2):
                    if interrupted.poll() is not None:
                        break
                    continue
                line = interrupted.stdout.readline()
                if not line:
                    break
                if len(interrupt_log) < 24:
                    interrupt_log.append(line.rstrip())
                if "Executing on local database DB" in line:
                    execution_started = True
                    time.sleep(0.25)
                    if interrupted.poll() is None:
                        os.killpg(interrupted.pid, signal.SIGKILL)
                    break
        finally:
            selector.close()
        if interrupted.poll() is None:
            os.killpg(interrupted.pid, signal.SIGKILL)
        interrupted.wait(timeout=15)
        assert execution_started, f"did not observe migration execution before timeout: {interrupt_log}"
        assert interrupted.returncode != 0, "process group was not interrupted during migration execution"

        interrupted_state = wrangler("execute", "DB", "--command", """
SELECT json_object(
  'table',(SELECT count(*) FROM sqlite_master WHERE type='table' AND name='_interruption_probe'),
  'ledger',(SELECT count(*) FROM d1_migrations WHERE name='0046_interruption_probe.sql'),
  'migration_rows',(SELECT count(*) FROM d1_migrations)
) AS proof;
""", "--json")
        json_start = interrupted_state.find("[\n")
        assert json_start >= 0, f"Wrangler did not return JSON after process termination: {interrupted_state[-1200:]}"
        interrupted_proof = json.loads(json.loads(interrupted_state[json_start:])[0]["results"][0]["proof"])
        assert interrupted_proof == {"table": 0, "ledger": 0, "migration_rows": 48}, (
            f"interrupted local D1 migration left partial state: {interrupted_proof}"
        )

        interruption_migration.write_text(
            "CREATE TABLE _interruption_probe(id INTEGER PRIMARY KEY, value TEXT);\n"
            "INSERT INTO _interruption_probe(id,value) VALUES (1,'recovered');\n",
            encoding="utf-8",
        )
        wrangler("migrations", "apply", "DB")
        retry_state = wrangler("execute", "DB", "--command", """
SELECT json_object(
  'row',(SELECT count(*) FROM _interruption_probe WHERE id=1 AND value='recovered'),
  'ledger',(SELECT count(*) FROM d1_migrations WHERE name='0046_interruption_probe.sql'),
  'migration_rows',(SELECT count(*) FROM d1_migrations)
) AS proof;
""", "--json")
        json_start = retry_state.find("[\n")
        assert json_start >= 0, f"Wrangler did not return JSON after interruption retry: {retry_state[-1200:]}"
        retry_proof = json.loads(json.loads(retry_state[json_start:])[0]["results"][0]["proof"])
        assert retry_proof == {"row": 1, "ledger": 1, "migration_rows": 49}, (
            f"interrupted migration retry did not commit exactly once: {retry_proof}"
        )
        print("PASS whole Wrangler/workerd process-group interruption leaves no partial DDL, rows, or ledger entry; corrected retry commits exactly once")
        print("LIMITATION these temporary-fixture checks do not reconcile the exact remote ledger or prove production backup restoration/cutover")


if __name__ == "__main__":
    main()
