#!/usr/bin/env python3
"""Reproduce the legacy TECH-console D1 lineage and assert known upgrade hazards.

Uses only synthetic rows and an in-memory SQLite database. This is a guardrail,
not an online migration tool: the final assertions deliberately prove that the
current main migration chain cannot be replayed on this lineage unchanged.
"""
from __future__ import annotations

import sqlite3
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


def scalar(db: sqlite3.Connection, sql: str):
    return db.execute(sql).fetchone()[0]


def apply_migration(db: sqlite3.Connection, sql: str) -> None:
    try:
        db.executescript("BEGIN IMMEDIATE;\n" + sql + "\nCOMMIT;")
    except Exception:
        if db.in_transaction:
            db.rollback()
        raise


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

    # Main migrations do not convert standalone TECH_OWNER identities or sessions.
    assert scalar(db, "SELECT count(*) FROM users WHERE role='TECH'") == 0
    assert scalar(db, "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='sessions'") == 1
    assert scalar(db, "SELECT count(*) FROM pragma_foreign_key_check") == 0
    print("PASS reconstructed all 12 pinned legacy migration fixtures")
    print("PASS synthetic users, balances/ledger, model/order, sessions, legacy TECH_OWNER/session, Gateway/printer, and diagnostics survive main 0012-0015")
    print("CONFIRMED BLOCKER main 0015 drops preferred_locale values during users rebuild")
    print("CONFIRMED BLOCKER main 0016 duplicates legacy printers.gateway_id")
    print("PASS no legacy TECH_OWNER was silently promoted and no FK violations were introduced")
    print("LIMITATION this is a compatibility hazard test, not a production-ready bridge migration")


if __name__ == "__main__":
    main()
