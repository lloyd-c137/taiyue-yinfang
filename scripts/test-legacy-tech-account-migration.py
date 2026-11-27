#!/usr/bin/env python3
"""Test the account migration against pinned legacy and current main schemas."""
from __future__ import annotations

import base64
import hashlib
import importlib.util
import json
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load(name: str, path: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


upgrade = load("legacy_upgrade", "scripts/test-legacy-tech-upgrade.py")
migrator = load("tech_migrator", "scripts/migrate-legacy-tech-accounts.py")


def seed_owner(db, account_id: str, login: str, status: str = "ACTIVE"):
    salt = bytes(range(16))
    digest = hashlib.pbkdf2_hmac("sha256", b"synthetic-only", salt, 210_000, 32)
    db.execute("""INSERT INTO tech_owners
      (id,login,display_name,password_hash,password_salt,password_iter,status,created_at,updated_at)
      VALUES (?,?,?,?,?,210000,?,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')""",
      (account_id, login, f"Fixture {account_id}", base64.b64encode(digest).decode(), base64.b64encode(salt).decode(), status))


def fresh_db():
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    for migration in sorted((ROOT / "db/migrations").glob("*.sql")):
        upgrade.apply_migration(db, migration.read_text(encoding="utf-8"))
    for name in ("0002_tech_owner_console.sql", "0003_single_tech_owner.sql"):
        upgrade.apply_migration(db, (upgrade.LEGACY_FIXTURES / name).read_text(encoding="utf-8"))
    db.execute("INSERT INTO users(id,store_id,login,display_name,role,status,password_hash,password_salt,password_iter,must_change_password,created_at,updated_at) VALUES ('admin','main','admin','Fixture Admin','ADMIN','ACTIVE','main-hash','main-salt',210000,0,'2026-01-01','2026-01-01')")
    db.execute("INSERT INTO stores(id,name) VALUES ('other','Other Store')")
    db.commit()
    return db


def approval(owner: str, ref: str, store: str = "main"):
    return {"legacyAccountId": owner, "storeId": store, "approvedBy": "admin", "approvedAt": "2026-11-27T00:01:00Z", "approvalRef": ref}


def main() -> None:
    db = fresh_db()
    seed_owner(db, "old-active", "legacy-login")
    db.execute("INSERT INTO tech_sessions(id,tech_owner_id,created_at,last_seen_at,expires_at) VALUES ('old-session','old-active','2026-01-01','2026-01-01','2030-01-01')")
    db.commit()
    approvals = [approval("old-active", "AUTH-2026-001")]
    plan = migrator.build_plan(db, approvals)
    assert [row["decision"] for row in plan] == ["MIGRATE"]
    assert db.execute("SELECT count(*) FROM users").fetchone()[0] == 1
    assert db.execute("SELECT count(*) FROM legacy_account_mappings").fetchone()[0] == 0

    try:
        migrator.build_plan(db, [approval("old-active", "AUTH-OTHER-001", "other")])
    except migrator.MigrationError as exc:
        assert "approval" in str(exc)
    else:
        raise AssertionError("cross-store approval must be rejected")
    try:
        migrator.apply_plan(db, [{**approvals[0], "approvedBy": "missing-admin"}], "2026-11-27T00:02:00Z")
    except migrator.MigrationError:
        pass
    else:
        raise AssertionError("unverified approver must be rejected")
    assert db.execute("SELECT count(*) FROM users").fetchone()[0] == 1
    assert db.execute("SELECT count(*) FROM legacy_account_mappings").fetchone()[0] == 0

    db.commit()
    result = migrator.apply_plan(db, approvals, "2026-11-27T00:02:00Z")
    assert [row["decision"] for row in result] == ["MIGRATED"]
    migrated = db.execute("SELECT * FROM users WHERE login='legacy-login' AND store_id='main'").fetchone()
    assert migrated and migrated["role"] == "TECH" and migrated["status"] == "ACTIVE"
    assert migrated["password_iter"] == 210_000 and migrated["must_change_password"] == 1
    assert migrated["failed_logins"] == 0 and migrated["locked_until"] is None and migrated["last_login_at"] is None
    assert migrated["password_hash"] == db.execute("SELECT password_hash FROM tech_owners WHERE id='old-active'").fetchone()[0]
    assert db.execute("SELECT count(*) FROM sessions WHERE user_id=?", (migrated["id"],)).fetchone()[0] == 0
    assert db.execute("SELECT count(*) FROM tech_sessions WHERE tech_owner_id='old-active'").fetchone()[0] == 1
    assert db.execute("SELECT count(*) FROM tech_owners").fetchone()[0] == 1
    assert db.execute("SELECT count(*) FROM audit_logs WHERE action='legacy.tech_owner.migrate'").fetchone()[0] == 1
    audit = db.execute("SELECT detail_json FROM audit_logs WHERE action='legacy.tech_owner.migrate' LIMIT 1").fetchone()[0]
    assert "password" not in audit.lower() and "hash" not in audit.lower()
    try:
        db.execute("UPDATE legacy_account_mappings SET approval_ref='tampered' WHERE source_account_id='old-active'")
    except sqlite3.IntegrityError:
        db.rollback()
    else:
        raise AssertionError("mapping audit rows must be immutable")
    try:
        db.execute("DELETE FROM legacy_account_mappings WHERE source_account_id='old-active'")
    except sqlite3.IntegrityError:
        db.rollback()
    else:
        raise AssertionError("mapping audit rows must not be deletable")
    assert all(row["decision"] == "ALREADY_RECORDED" for row in migrator.apply_plan(db, approvals, "2026-11-27T00:03:00Z"))

    # Exercise the command-line guard: default is read-only and writes require --apply.
    with tempfile.TemporaryDirectory(prefix="taiyue-account-migration-") as directory:
        local_path = Path(directory) / "rehearsal.sqlite"
        local_db = fresh_db()
        seed_owner(local_db, "cli-owner", "cli-login")
        local_db.commit()
        target = sqlite3.connect(local_path)
        local_db.backup(target)
        target.close()
        local_db.close()
        mapping_path = Path(directory) / "mapping.json"
        mapping_path.write_text(json.dumps({"mappings": [approval("cli-owner", "AUTH-CLI-001")]}) + "\n", encoding="utf-8")
        base = [sys.executable, str(ROOT / "scripts/migrate-legacy-tech-accounts.py"), "--database", str(local_path), "--mapping", str(mapping_path)]
        dry_run = subprocess.run(base, capture_output=True, text=True, check=True)
        assert json.loads(dry_run.stdout) == {"mode": "READ_ONLY_PLAN", "count": 1, "decisions": {"MIGRATE": 1}}
        local_db = sqlite3.connect(local_path)
        assert local_db.execute("SELECT count(*) FROM users").fetchone()[0] == 1
        local_db.close()
        subprocess.run(base + ["--apply"], capture_output=True, text=True, check=True)
        local_db = sqlite3.connect(local_path)
        assert local_db.execute("SELECT count(*) FROM users WHERE login='cli-login' AND role='TECH' AND must_change_password=1").fetchone()[0] == 1
        local_db.close()

    collision_db = fresh_db()
    collision_db.execute("INSERT INTO users(id,store_id,login,display_name,role,status,password_hash,password_salt,password_iter,must_change_password,created_at,updated_at) VALUES ('collision','main','existing','Existing Main User','TEACHER','ACTIVE','keep-hash','keep-salt',100000,0,'2026-01-01','2026-01-01')")
    seed_owner(collision_db, "old-collision", "existing")
    collision_db.commit()
    collision_result = migrator.apply_plan(collision_db, [approval("old-collision", "AUTH-2026-002")], "2026-11-27T00:02:00Z")
    assert collision_result[0]["decision"] == "MAIN_ACCOUNT_WINS"
    assert tuple(collision_db.execute("SELECT id,role,password_hash,must_change_password FROM users WHERE login='existing'").fetchone()) == ("collision", "TEACHER", "keep-hash", 0)
    assert tuple(collision_db.execute("SELECT user_id,outcome FROM legacy_account_mappings WHERE source_account_id='old-collision'").fetchone()) == (None, "MAIN_ACCOUNT_WINS")

    disabled_db = fresh_db()
    seed_owner(disabled_db, "old-disabled", "disabled-login", "DISABLED")
    disabled_db.commit()
    disabled_result = migrator.apply_plan(disabled_db, [approval("old-disabled", "AUTH-2026-003")], "2026-11-27T00:02:00Z")
    assert disabled_result[0]["decision"] == "MIGRATED"
    assert tuple(disabled_db.execute("SELECT status,must_change_password FROM users WHERE login='disabled-login'").fetchone()) == ("DISABLED", 1)
    print("PASS: explicit local mapping, same-store approver, collision policy, disabled state, forced password change, no session transfer, legacy preservation, audit, and idempotency.")


if __name__ == "__main__":
    main()
