#!/usr/bin/env python3
"""Audit legacy TECH-console schema conflicts using isolated SQLite fixtures.

Uses only synthetic rows and in-memory SQLite. It reproduces migration hazards,
including the populated-model foreign-key failure, then runs a deliberately
FK-disabled schema comparison to identify duplicate DDL. This is not a D1
migration rehearsal or an online migration tool.
"""
from __future__ import annotations

import sqlite3
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
LEGACY_FIXTURES = ROOT / "scripts/fixtures/legacy-tech-migrations"
LEGACY_MIGRATIONS = [
    "0001_init.sql",
    "0002_tech_owner_console.sql",
    "0003_single_tech_owner.sql",
    "0004_i18n_p2s_onboarding.sql",
    "0005_node_gateway_pairing.sql",
    "0006_automatic_node_gateway_bootstrap.sql",
    "0007_application_diagnostics.sql",
    "0008_p2s_file_operations.sql",
    "0009_p2s_print_trial.sql",
    "0010_p2s_native_unknown_recovery.sql",
    "0011_p2s_trial_stopped.sql",
    "0012_student_favorites.sql",
]
SKIP_DUPLICATE_COLUMNS = {
    "0016_i18n_p2s_onboarding.sql": {"printers": {"gateway_id", "connection_status", "activation_level", "last_connection_test_at", "last_connection_error", "certificate_fingerprint", "firmware_version"}},
    "0018_automatic_node_gateway_bootstrap.sql": {"gateways": {"connector_id"}},
    "0021_p2s_print_trial.sql": {"printer_file_operations": {"metadata_json"}},
}
SKIP_DUPLICATE_TABLES = {
    "0016_i18n_p2s_onboarding.sql": {"printer_connection_tests"},
    "0019_application_diagnostics.sql": {"app_logs"},
    "0020_p2s_file_operations.sql": {"printer_file_operations"},
    "0021_p2s_print_trial.sql": {"printer_native_operations"},
}
SKIP_DUPLICATE_INDEXES = {
    "0016_i18n_p2s_onboarding.sql": {"idx_printer_connection_tests_printer", "idx_printer_connection_test_single_active"},
    "0018_automatic_node_gateway_bootstrap.sql": {"idx_gateways_store_connector"},
    "0019_application_diagnostics.sql": {"idx_app_logs_created", "idx_app_logs_level_created", "idx_app_logs_request", "idx_app_logs_service_created"},
    "0020_p2s_file_operations.sql": {"idx_printer_file_operations_printer", "idx_printer_file_operations_gateway_status"},
    "0021_p2s_print_trial.sql": {"idx_printer_native_operations_printer", "idx_printer_native_trial_active", "idx_printer_native_command_active"},
}


def scalar(db: sqlite3.Connection, sql: str, params=()):
    return db.execute(sql, params).fetchone()[0]


def apply_migration(db: sqlite3.Connection, sql: str) -> None:
    try:
        db.executescript("BEGIN IMMEDIATE;\n" + sql + "\nCOMMIT;")
    except Exception:
        if db.in_transaction:
            db.rollback()
        raise


def assert_populated_legacy_model_rebuild_blocker() -> None:
    """Reproduce main 0012's deferred-FK failure with a legacy order present."""
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys=ON")
    for migration in LEGACY_MIGRATIONS:
        apply_migration(db, (LEGACY_FIXTURES / migration).read_text(encoding="utf-8"))
    db.execute("INSERT INTO users(id,store_id,login,display_name,role,password_hash,password_salt,password_iter,created_at,updated_at,preferred_locale) VALUES ('admin','main','admin-fixture','Fixture Admin','ADMIN','hash','salt',210000,'2026-01-01','2026-01-01','en-US')")
    db.execute("INSERT INTO models(id,title,category,status,created_by,created_at,updated_at) VALUES ('model','Fixture Model','交通','LISTED','admin','2026-01-01','2026-01-01')")
    db.execute("INSERT INTO print_tasks(id,task_no,store_id,student_id,created_by,created_by_role,handle_model_id,handle_color,snapshot_json,quantity,handle_points,points_total,rule_version,status,status_changed_at,created_at,updated_at) VALUES ('task','FIXTURE-ORDER-1','main','admin','admin','ADMIN','model','red','{}',1,15,15,1,'PICKED_UP','2026-01-02','2026-01-01','2026-01-02')")
    try:
        apply_migration(db, (ROOT / "db/migrations/0012_teacher_only_makerworld.sql").read_text(encoding="utf-8"))
    except sqlite3.IntegrityError as exc:
        assert "FOREIGN KEY constraint failed" in str(exc), f"unexpected 0012 failure: {exc}"
        # SQLite reports no final FK mismatch: the failure is caused by the
        # deferred violation counter from dropping a referenced parent table.
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert db.execute("SELECT id FROM print_tasks WHERE id='task'").fetchone() == ("task",)
        print("CONFIRMED BLOCKER main 0012 models rebuild fails with FK enforcement when legacy print_tasks references a model")
    else:
        raise AssertionError("expected main 0012 to fail on the populated legacy FK fixture")


def statements(sql: str):
    pending = ""
    for line in sql.splitlines(keepends=True):
        pending += line
        if sqlite3.complete_statement(pending):
            if pending.strip():
                yield pending
            pending = ""
    if pending.strip():
        raise AssertionError(f"incomplete SQL statement: {pending[:100]}")


def normalized(sql: str) -> str:
    return re.sub(r"\s+", "", re.sub(r"--[^\n]*", "", sql)).rstrip(";").lower()


def check_constraints(sql: str) -> list[str]:
    checks = []
    for match in re.finditer(r"\bCHECK\s*\(", sql, re.I):
        start = sql.find("(", match.start())
        depth = 0
        quote = None
        for end in range(start, len(sql)):
            char = sql[end]
            if quote:
                if char == quote and (end + 1 >= len(sql) or sql[end + 1] != quote):
                    quote = None
                elif char == quote and end + 1 < len(sql) and sql[end + 1] == quote:
                    continue
            elif char in ("'", '"'):
                quote = char
            elif char == "(":
                depth += 1
            elif char == ")":
                depth -= 1
                if depth == 0:
                    checks.append(normalized(sql[start:end + 1]))
                    break
    return sorted(checks)


def foreign_keys(db: sqlite3.Connection, table: str) -> list[tuple]:
    return sorted(tuple(row[2:]) for row in db.execute(f"PRAGMA foreign_key_list({table})"))


def unique_indexes(db: sqlite3.Connection, table: str) -> list[tuple]:
    result = []
    for row in db.execute(f"PRAGMA index_list({table})"):
        if not row[2]:
            continue
        columns = tuple(item[2] for item in db.execute(f"PRAGMA index_xinfo({row[1]})") if item[5])
        sql = scalar(db, "SELECT sql FROM sqlite_master WHERE type='index' AND name=?", (row[1],))
        result.append((row[3], row[4], columns, normalized(sql) if sql else None))
    return sorted(result, key=repr)


def apply_compatible_migration(db: sqlite3.Connection, name: str, sql: str) -> tuple[int, int]:
    """Apply a main migration while skipping only audited equivalent legacy DDL."""
    applied = skipped = 0
    try:
        db.execute("BEGIN IMMEDIATE")
        for statement in statements(sql):
            executable = re.sub(r"^(?:\s*--[^\n]*\n)+", "", statement).strip()
            column = re.match(r"ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(\w+)", executable, re.I)
            if column and column.group(2) in SKIP_DUPLICATE_COLUMNS.get(name, {}).get(column.group(1), set()):
                existing = {row[1] for row in db.execute(f"PRAGMA table_info({column.group(1)})")}
                assert column.group(2) in existing, f"expected legacy column missing: {column.group(1)}.{column.group(2)}"
                if column.group(2) == "gateway_id":
                    assert any(row[2] == "gateways" and row[3] == "gateway_id" and row[4] == "id" for row in db.execute("PRAGMA foreign_key_list(printers)"))
                skipped += 1
                continue

            table = re.match(r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)", executable, re.I)
            if table and table.group(1) in SKIP_DUPLICATE_TABLES.get(name, set()):
                expected_columns = re.findall(r"^\s{2}(\w+)\s+[A-Z]", executable, re.I | re.M)
                actual_columns = {row[1] for row in db.execute(f"PRAGMA table_info({table.group(1)})")}
                assert set(expected_columns) <= actual_columns, f"legacy {table.group(1)} lacks main columns"
                if table.group(1) == "printer_native_operations":
                    sql_text = scalar(db, "SELECT sql FROM sqlite_master WHERE type='table' AND name='printer_native_operations'")
                    assert "STOPPED" in sql_text, "legacy native-operation table must retain STOPPED support"
                skipped += 1
                continue

            index = re.match(r"CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)", executable, re.I)
            if index and index.group(1) in SKIP_DUPLICATE_INDEXES.get(name, set()):
                actual = scalar(db, "SELECT sql FROM sqlite_master WHERE type='index' AND name=?", (index.group(1),))
                if name == "0021_p2s_print_trial.sql" and index.group(1) == "idx_printer_native_command_active":
                    # The legacy index is already stricter than main 0021; main 0022
                    # reapplies this no-UNKNOWN predicate immediately afterwards.
                    assert "UNKNOWN" not in actual.upper(), "legacy native command index must not permit UNKNOWN retries"
                else:
                    assert normalized(actual) == normalized(executable), f"legacy index definition differs: {index.group(1)}"
                skipped += 1
                continue

            db.execute(statement)
            applied += 1
        db.commit()
    except Exception:
        if db.in_transaction:
            db.rollback()
        raise
    return applied, skipped


def main() -> None:
    db = sqlite3.connect(":memory:")
    # Wrangler applies D1 migrations with FK validation performed after each file;
    # leave SQLite's connection-level immediate FK enforcement off and assert the
    # resulting database explicitly with pragma_foreign_key_check below.
    for migration in LEGACY_MIGRATIONS:
        apply_migration(db, (LEGACY_FIXTURES / migration).read_text(encoding="utf-8"))

    # Synthetic representatives only; never copy account or device data from D1.
    db.execute("INSERT INTO users(id,store_id,login,display_name,role,password_hash,password_salt,password_iter,created_at,updated_at,preferred_locale) VALUES ('admin','main','admin-fixture','Fixture Admin','ADMIN','hash','salt',210000,'2026-01-01','2026-01-01','en-US')")
    db.execute("INSERT INTO users(id,store_id,login,display_name,role,password_hash,password_salt,password_iter,created_at,updated_at,preferred_locale) VALUES ('teacher','main','teacher-fixture','Fixture Teacher','TEACHER','hash','salt',210000,'2026-01-01','2026-01-01','zh-CN')")
    db.execute("INSERT INTO users(id,store_id,login,display_name,role,password_hash,password_salt,password_iter,created_at,updated_at,preferred_locale) VALUES ('student','main','student-fixture','Fixture Student','STUDENT','hash','salt',210000,'2026-01-01','2026-01-01','zh-CN')")
    db.execute("INSERT INTO wallets(user_id,balance,held,version,updated_at) VALUES ('student',17,2,4,'2026-01-01')")
    db.execute("INSERT INTO point_ledger(id,user_id,kind,amount,balance_after,held_after,reason_text,actor_id,idempotency_key,created_at) VALUES ('point','student','GRANT',17,17,0,'fixture grant','teacher','point-key','2026-01-01')")
    db.execute("INSERT INTO models(id,title,category,status,source_key,points,created_by,created_at,updated_at) VALUES ('model','Fixture Model','交通','UNLISTED','models/fixture/source.stl',15,'admin','2026-01-01','2026-01-01')")
    db.execute("INSERT INTO print_tasks(id,task_no,store_id,student_id,created_by,created_by_role,handle_model_id,handle_color,snapshot_json,quantity,handle_points,points_total,rule_version,status,status_changed_at,created_at,updated_at) VALUES ('task','FIXTURE-ORDER-1','main','student','teacher','TEACHER','model','red','{\"handle\":{\"title\":\"Fixture Model\"}}',1,15,15,1,'PICKED_UP','2026-01-02','2026-01-01','2026-01-02')")
    db.execute("INSERT INTO sessions(id,user_id,created_at,last_seen_at,expires_at) VALUES ('user-session','teacher','2026-01-01','2026-01-01','2030-01-01')")
    db.execute("INSERT INTO tech_owners(id,login,display_name,password_hash,password_salt,password_iter,created_at,updated_at) VALUES ('legacy-tech','legacy-tech-fixture','Fixture Tech','legacy-hash','legacy-salt',210000,'2026-01-01','2026-01-01')")
    db.execute("INSERT INTO tech_sessions(id,tech_owner_id,created_at,last_seen_at,expires_at) VALUES ('legacy-session','legacy-tech','2026-01-01','2026-01-01','2030-01-01')")
    db.execute("INSERT INTO gateways(id,store_id,name,token_hash,sign_key_enc,created_at) VALUES ('gateway','main','Fixture Gateway','token-hash','encrypted-sign-key','2026-01-01')")
    db.execute("INSERT INTO printers(id,store_id,name,serial,lan_ip,gateway_id,created_at,updated_at) VALUES ('printer','main','Fixture P2S','SERIAL-FIXTURE','192.0.2.10','gateway','2026-01-01','2026-01-01')")
    db.execute("INSERT INTO app_logs(id,level,service,event,context_json,created_at) VALUES ('log','INFO','fixture','test','{}','2026-01-01')")
    db.execute("INSERT INTO student_favorites(user_id,model_id,created_at) VALUES ('student','model','2026-01-01')")
    db.execute("INSERT INTO gateway_commands(id,gateway_id,printer_id,type,dedupe_key,payload_json,status,created_at) VALUES ('command','gateway','printer','printer.probe','probe-fixture','{}','PENDING','2026-01-01')")

    legacy_locales = {row[0]: row[1] for row in db.execute("SELECT id,preferred_locale FROM users")}
    for migration in ("0012_teacher_only_makerworld.sql", "0013_analytics.sql", "0014_onboarding.sql", "0015_tech_role.sql"):
        apply_migration(db, (ROOT / "db/migrations" / migration).read_text(encoding="utf-8"))

    role_sql = scalar(db, "SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
    assert "'TECH'" in role_sql, "main 0015 must grant TECH in the unified users role constraint"
    assert scalar(db, "SELECT count(*) FROM users WHERE id IN ('admin','student')") == 2
    assert scalar(db, "SELECT count(*) FROM tech_owners WHERE id='legacy-tech'") == 1
    assert scalar(db, "SELECT count(*) FROM tech_sessions WHERE id='legacy-session'") == 1
    assert scalar(db, "SELECT count(*) FROM printers WHERE id='printer' AND gateway_id='gateway'") == 1
    assert scalar(db, "SELECT balance || ':' || held || ':' || version FROM wallets WHERE user_id='student'") == '17:2:4'
    assert scalar(db, "SELECT kind || ':' || amount || ':' || reason_text FROM point_ledger WHERE id='point'") == 'GRANT:17:fixture grant'
    assert scalar(db, "SELECT task_no || ':' || status || ':' || json_extract(snapshot_json,'$.handle.title') FROM print_tasks WHERE id='task'") == 'FIXTURE-ORDER-1:PICKED_UP:Fixture Model'
    assert scalar(db, "SELECT category || ':' || status || ':' || source_key FROM models WHERE id='model'") == '交通和太空:UNLISTED:models/fixture/source.stl'
    assert scalar(db, "SELECT count(*) FROM sessions WHERE id='user-session' AND user_id='teacher'") == 1

    # Main 0015 rebuilds users without preferred_locale; this detects the data loss
    # before main 0016 can recreate the field with its default.
    cols = {row[1] for row in db.execute("PRAGMA table_info(users)")}
    assert "preferred_locale" not in cols, "expected current main 0015 locale-loss hazard to remain visible"

    # Main 0016 cannot run on this legacy lineage because printers.gateway_id already exists.
    # Verify this on a disposable clone so the fixture itself remains auditable.
    clone = sqlite3.connect(":memory:")
    db.backup(clone)
    try:
        apply_migration(clone, (ROOT / "db/migrations/0016_i18n_p2s_onboarding.sql").read_text(encoding="utf-8"))
    except sqlite3.OperationalError as exc:
        assert "duplicate column name: gateway_id" in str(exc), f"unexpected first migration conflict: {exc}"
    else:
        raise AssertionError("expected main 0016 to conflict with legacy printers.gateway_id")
    assert "preferred_locale" not in {row[1] for row in clone.execute("PRAGMA table_info(users)")}, "failed migration must roll back its earlier locale ALTER"
    assert scalar(clone, "SELECT count(*) FROM printers WHERE id='printer' AND gateway_id='gateway'") == 1

    # Exercise a guarded compatibility replay on a second clone. This is a test
    # harness for the audited duplicate DDL only; it does not mutate D1 or claim
    # that Wrangler's migration ledger has been reconciled.
    db.commit()
    compatible = sqlite3.connect(":memory:")
    db.backup(compatible)
    compatible.commit()
    assert not compatible.in_transaction
    replay_counts = {}
    for migration in sorted(p.name for p in (ROOT / "db/migrations").glob("*.sql") if int(p.name[:4]) >= 16):
        applied, skipped = apply_compatible_migration(
            compatible, migration, (ROOT / "db/migrations" / migration).read_text(encoding="utf-8")
        )
        replay_counts[migration] = (applied, skipped)
        if migration == "0016_i18n_p2s_onboarding.sql":
            for user_id, locale in legacy_locales.items():
                compatible.execute("UPDATE users SET preferred_locale=? WHERE id=?", (locale, user_id))
            compatible.commit()

    assert scalar(compatible, "SELECT preferred_locale FROM users WHERE id='admin'") == "en-US"
    assert scalar(compatible, "SELECT store_id FROM gateway_commands WHERE id='command'") == "main"
    assert scalar(compatible, "SELECT count(*) FROM student_favorites WHERE user_id='student' AND model_id='model'") == 1
    assert "TECH" in scalar(compatible, "SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
    assert "STOPPED" in scalar(compatible, "SELECT sql FROM sqlite_master WHERE type='table' AND name='printer_native_operations'")
    assert scalar(compatible, "SELECT count(*) FROM pragma_foreign_key_check") == 0
    assert scalar(compatible, "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='course_packages'") == 1
    assert replay_counts["0016_i18n_p2s_onboarding.sql"][1] == 10
    assert scalar(compatible, "SELECT count(*) FROM tech_owners WHERE id='legacy-tech'") == 1
    assert scalar(compatible, "SELECT count(*) FROM tech_sessions WHERE id='legacy-session'") == 1

    # Build the canonical current schema from scratch and compare all shared table
    # columns and target indexes against the guarded legacy replay.
    fresh = sqlite3.connect(":memory:")
    for migration_path in sorted((ROOT / "db/migrations").glob("*.sql")):
        apply_migration(fresh, migration_path.read_text(encoding="utf-8"))
    legacy_only = {"tech_owners", "tech_sessions", "tech_auth_limits", "student_favorites"}
    fresh_tables = {row[0] for row in fresh.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    compat_tables = {row[0] for row in compatible.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    for table_name in fresh_tables:
        fresh_columns = [tuple(row[1:6]) for row in fresh.execute(f"PRAGMA table_info({table_name})")]
        compat_columns = [tuple(row[1:6]) for row in compatible.execute(f"PRAGMA table_info({table_name})")]
        assert fresh_columns == compat_columns, f"column schema mismatch for {table_name}: fresh={fresh_columns} compat={compat_columns}"
        fresh_sql = scalar(fresh, "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table_name,))
        compat_sql = scalar(compatible, "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table_name,))
        assert check_constraints(fresh_sql) == check_constraints(compat_sql), f"CHECK constraint mismatch for {table_name}"
        assert foreign_keys(fresh, table_name) == foreign_keys(compatible, table_name), f"foreign key mismatch for {table_name}"
        assert unique_indexes(fresh, table_name) == unique_indexes(compatible, table_name), f"unique constraint mismatch for {table_name}"
    fresh_indexes = {row[0]: normalized(row[1]) for row in fresh.execute("SELECT name,sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL")}
    compat_indexes = {row[0]: normalized(row[1]) for row in compatible.execute("SELECT name,sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL")}
    for index_name, definition in fresh_indexes.items():
        assert compat_indexes.get(index_name) == definition, f"index schema mismatch for {index_name}"
    assert compat_tables - fresh_tables <= legacy_only, f"unexpected legacy-only tables: {compat_tables - fresh_tables - legacy_only}"

    # Main migrations do not convert standalone TECH_OWNER identities or sessions.
    assert scalar(db, "SELECT count(*) FROM users WHERE role='TECH'") == 0
    assert scalar(db, "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='sessions'") == 1
    assert scalar(db, "SELECT count(*) FROM pragma_foreign_key_check") == 0
    print("PASS reconstructed all 12 pinned legacy migration fixtures")
    print("PASS synthetic users, balances/ledger, model/order, sessions, legacy TECH_OWNER/session, Gateway/printer, and diagnostics survive main 0012-0015")
    print("CONFIRMED BLOCKER main 0015 drops preferred_locale values during users rebuild")
    print("CONFIRMED BLOCKER main 0016 duplicates legacy printers.gateway_id")
    print("PASS guarded isolated replay skips only audited duplicate device schema, restores locale, and applies main 0016-0044")
    print("PASS shared table columns and main indexes match a fresh database upgraded through all main migrations")
    print("PASS guarded replay preserves balances, ledger, model/order, Gateway command ownership, legacy favorites, and auth separation")
    print("PASS no legacy TECH_OWNER was silently promoted in the FK-disabled schema-comparison simulation")
    assert_populated_legacy_model_rebuild_blocker()
    print("LIMITATION schema-comparison replay disables connection-level FK enforcement and is not D1 migration proof")


if __name__ == "__main__":
    main()
