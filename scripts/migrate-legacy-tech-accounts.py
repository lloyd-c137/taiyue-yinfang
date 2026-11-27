#!/usr/bin/env python3
"""Explicit, auditable conversion of legacy TECH_OWNER rows in a local SQLite copy.

The default mode is read-only. --apply writes only the supplied local database
file; the tool has no Wrangler, Cloudflare, network, or remote-D1 integration.
"""
from __future__ import annotations

import argparse
import base64
import json
import re
import secrets
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
REQUIRED_MAPPING_KEYS = {"legacyAccountId", "storeId", "approvedBy", "approvedAt", "approvalRef"}


class MigrationError(Exception):
    pass


def ulid() -> str:
    value = (int(datetime.now(timezone.utc).timestamp() * 1000) << 80) | secrets.randbits(80)
    chars = []
    for _ in range(26):
        chars.append(CROCKFORD[value & 31])
        value >>= 5
    return "".join(reversed(chars))


def unused_user_id(db: sqlite3.Connection) -> str:
    for _ in range(5):
        candidate = ulid()
        if not db.execute("SELECT 1 FROM users WHERE id=?", (candidate,)).fetchone():
            return candidate
    raise MigrationError("could not allocate a unique unified account ID")


def parse_approval(value: object) -> str:
    if not isinstance(value, str) or len(value) > 120:
        raise MigrationError("approval timestamp is invalid")
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise MigrationError("approval timestamp is invalid") from exc
    if dt.tzinfo is None or dt > datetime.now(timezone.utc):
        raise MigrationError("approval timestamp must include timezone and cannot be in the future")
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def check_schema(db: sqlite3.Connection) -> None:
    required = {"users", "stores", "tech_owners", "tech_sessions", "legacy_account_mappings", "audit_logs"}
    tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if not required.issubset(tables):
        raise MigrationError("database must contain the migrated main schema and preserved legacy TECH tables")
    users_sql = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").fetchone()[0]
    if "'TECH'" not in users_sql:
        raise MigrationError("main users.role schema does not support TECH")
    for table, columns in {
        "users": {"id", "store_id", "login", "display_name", "role", "status", "password_hash", "password_salt", "password_iter", "must_change_password", "created_at", "updated_at"},
        "tech_owners": {"id", "login", "display_name", "password_hash", "password_salt", "password_iter", "status", "created_at", "updated_at"},
        "legacy_account_mappings": {"source_system", "source_account_id", "user_id", "store_id", "outcome", "approval_ref", "approved_by", "approved_at", "created_at"},
    }.items():
        actual = {row[1] for row in db.execute(f"PRAGMA table_info({table})")}
        if not columns.issubset(actual):
            raise MigrationError(f"database {table} schema is incomplete")


def validate_mappings(mappings: object) -> list[dict[str, str]]:
    if not isinstance(mappings, list) or not mappings:
        raise MigrationError("provide one or more explicit account-to-store approval mappings")
    normalized = []
    seen = set()
    for item in mappings:
        if not isinstance(item, dict) or set(item) != REQUIRED_MAPPING_KEYS:
            raise MigrationError("each approval mapping must contain exactly the required fields")
        values = {key: item[key] for key in REQUIRED_MAPPING_KEYS}
        if any(not isinstance(value, str) or not value.strip() for value in values.values()):
            raise MigrationError("approval mapping fields cannot be empty")
        for key in ("legacyAccountId", "storeId", "approvedBy"):
            if len(values[key]) > 128 or any(ord(ch) < 32 for ch in values[key]):
                raise MigrationError("approval mapping identity is invalid")
        if values["legacyAccountId"] in seen:
            raise MigrationError("duplicate legacy account mapping")
        seen.add(values["legacyAccountId"])
        if not re.fullmatch(r"[A-Za-z0-9._:/-]{3,200}", values["approvalRef"]):
            raise MigrationError("approval reference format is invalid")
        values["approvedAt"] = parse_approval(values["approvedAt"])
        normalized.append(values)
    return normalized


def valid_legacy_hash(row: sqlite3.Row) -> None:
    try:
        digest = base64.b64decode(row["password_hash"], validate=True)
        salt = base64.b64decode(row["password_salt"], validate=True)
    except (ValueError, TypeError) as exc:
        raise MigrationError("legacy password verifier format is invalid") from exc
    if len(digest) != 32 or len(salt) != 16 or not isinstance(row["password_iter"], int) or not 1 <= row["password_iter"] <= 1_000_000:
        raise MigrationError("legacy password verifier parameters are outside the supported bounds")


def build_plan(db: sqlite3.Connection, mappings: object) -> list[dict[str, str]]:
    check_schema(db)
    approvals = validate_mappings(mappings)
    plans = []
    claimed_logins: set[tuple[str, str]] = set()
    for approval in approvals:
        owner = db.execute("SELECT * FROM tech_owners WHERE id=?", (approval["legacyAccountId"],)).fetchone()
        if not owner:
            raise MigrationError("a mapped legacy account does not exist")
        if owner["status"] not in ("ACTIVE", "DISABLED"):
            raise MigrationError("a legacy account has an unknown enabled state")
        store = db.execute("SELECT id FROM stores WHERE id=?", (approval["storeId"],)).fetchone()
        if not store:
            raise MigrationError("an approved target store does not exist")
        approver = db.execute("SELECT id FROM users WHERE id=? AND store_id=? AND role IN ('ADMIN','TECH') AND status='ACTIVE'", (approval["approvedBy"], approval["storeId"])).fetchone()
        if not approver:
            raise MigrationError("approval must be recorded by an active ADMIN or TECH in the target store")
        previous = db.execute("SELECT store_id,approval_ref,approved_by,outcome FROM legacy_account_mappings WHERE source_system='TECH_OWNER' AND source_account_id=?", (owner["id"],)).fetchone()
        if previous:
            expected = (approval["storeId"], approval["approvalRef"], approval["approvedBy"])
            if tuple(previous[:3]) != expected:
                raise MigrationError("an existing account mapping conflicts with this approval")
            plans.append({"legacyAccountId": owner["id"], "decision": "ALREADY_RECORDED"})
            continue
        key = (approval["storeId"], owner["login"])
        if key in claimed_logins:
            raise MigrationError("multiple legacy accounts map to the same store login")
        claimed_logins.add(key)
        collision = db.execute("SELECT id FROM users WHERE store_id=? AND login=?", key).fetchone()
        if collision:
            plans.append({"legacyAccountId": owner["id"], "decision": "MAIN_ACCOUNT_WINS"})
            continue
        if not isinstance(owner["login"], str) or not owner["login"] or len(owner["login"]) > 64 or any(ord(ch) < 32 for ch in owner["login"]):
            raise MigrationError("legacy login is invalid for the unified account")
        valid_legacy_hash(owner)
        plans.append({"legacyAccountId": owner["id"], "decision": "MIGRATE_DISABLED" if owner["status"] == "DISABLED" else "MIGRATE"})
    return plans


def apply_plan(db: sqlite3.Connection, mappings: object, recorded_at: str | None = None) -> list[dict[str, str]]:
    timestamp = recorded_at or datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    db.execute("BEGIN IMMEDIATE")
    try:
        approvals = validate_mappings(mappings)
        plan = build_plan(db, approvals)
        by_id = {approval["legacyAccountId"]: approval for approval in approvals}
        outcomes = []
        for item in plan:
            if item["decision"] == "ALREADY_RECORDED":
                outcomes.append(item)
                continue
            approval = by_id[item["legacyAccountId"]]
            owner = db.execute("SELECT * FROM tech_owners WHERE id=?", (item["legacyAccountId"],)).fetchone()
            target_id = None
            outcome = "MAIN_ACCOUNT_WINS"
            if item["decision"].startswith("MIGRATE"):
                target_id = unused_user_id(db)
                status = "DISABLED" if owner["status"] == "DISABLED" else "ACTIVE"
                db.execute("""INSERT INTO users
                  (id,store_id,login,display_name,role,status,password_hash,password_salt,password_iter,must_change_password,failed_logins,locked_until,last_login_at,created_at,updated_at)
                  VALUES (?,?,?,?, 'TECH', ?,?,?,?,1,0,NULL,NULL,?,?)""",
                  (target_id, approval["storeId"], owner["login"], owner["display_name"], status, owner["password_hash"], owner["password_salt"], owner["password_iter"], owner["created_at"], timestamp))
                outcome = "MIGRATED"
            db.execute("""INSERT INTO legacy_account_mappings
              (source_system,source_account_id,user_id,store_id,outcome,approval_ref,approved_by,approved_at,created_at)
              VALUES ('TECH_OWNER',?,?,?,?,?,?,?,?)""",
              (owner["id"], target_id, approval["storeId"], outcome, approval["approvalRef"], approval["approvedBy"], approval["approvedAt"], timestamp))
            detail = json.dumps({"sourceSystem": "TECH_OWNER", "outcome": outcome, "approvalRef": approval["approvalRef"]}, separators=(",", ":"))
            db.execute("INSERT INTO audit_logs (id,actor_id,action,entity_type,entity_id,detail_json,created_at) VALUES (?,?,?,?,?,?,?)",
                       (ulid(), approval["approvedBy"], "legacy.tech_owner.migrate", "legacy_account_mapping", owner["id"], detail, timestamp))
            outcomes.append({"legacyAccountId": owner["id"], "decision": outcome})
        violations = list(db.execute("PRAGMA foreign_key_check"))
        if violations:
            raise MigrationError("foreign-key validation failed; transaction rolled back")
        db.commit()
        return outcomes
    except Exception:
        db.rollback()
        raise


def open_local_db(path: Path, writable: bool) -> sqlite3.Connection:
    if path.is_symlink() or not path.is_file() or path.suffix.lower() not in {".db", ".sqlite", ".sqlite3"}:
        raise MigrationError("database must be an existing local .db/.sqlite/.sqlite3 file; remote URLs are unsupported")
    mode = "rw" if writable else "ro"
    db = sqlite3.connect(f"{path.resolve().as_uri()}?mode={mode}", uri=True)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", required=True, type=Path, help="Local SQLite copy containing main and legacy tables")
    parser.add_argument("--mapping", required=True, type=Path, help="JSON file containing explicit account/store approvals")
    parser.add_argument("--apply", action="store_true", help="Apply to this local SQLite file; default is read-only review")
    args = parser.parse_args()
    try:
        mappings = json.loads(args.mapping.read_text(encoding="utf-8"))
        if not isinstance(mappings, dict) or set(mappings) != {"mappings"}:
            raise MigrationError("mapping file must contain exactly a mappings array")
        db = open_local_db(args.database, args.apply)
        try:
            decisions = apply_plan(db, mappings["mappings"]) if args.apply else build_plan(db, mappings["mappings"])
        finally:
            db.close()
        counts: dict[str, int] = {}
        for item in decisions:
            counts[item["decision"]] = counts.get(item["decision"], 0) + 1
        print(json.dumps({"mode": "LOCAL_APPLY" if args.apply else "READ_ONLY_PLAN", "count": len(decisions), "decisions": counts}, ensure_ascii=False))
        return 0
    except (OSError, json.JSONDecodeError, MigrationError, sqlite3.Error) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
