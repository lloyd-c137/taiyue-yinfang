import { all, bad, id, now } from '../lib/core';

export async function validateActiveStoreClasses(db: D1Database, storeId: string, classIds: string[]) {
  const ids = [...new Set(classIds)];
  if (!ids.length) return ids;
  const classes = await all<{ id: string }>(db,
    `SELECT id FROM classes WHERE store_id=? AND status='ACTIVE' AND id IN (${ids.map(() => '?').join(',')})`, storeId, ...ids);
  if (classes.length !== ids.length) throw bad('班级不存在、已停用或不属于当前门店', 'ACCOUNT_CLASS_INVALID');
  return ids;
}

export function listStoreClasses(db: D1Database, storeId: string, actorId: string, isAdmin: boolean) {
  return isAdmin
    ? all(db, `SELECT c.id,c.name,
        (SELECT COUNT(*) FROM class_members m JOIN users s ON s.id=m.user_id AND s.store_id=c.store_id AND s.role='STUDENT' WHERE m.class_id=c.id AND m.member_role='STUDENT') AS students,
        (SELECT GROUP_CONCAT(u.display_name,'、') FROM class_members m JOIN users u ON u.id=m.user_id AND u.store_id=c.store_id
          WHERE m.class_id=c.id AND m.member_role='TEACHER') AS teachers
      FROM classes c WHERE c.store_id=? AND c.status='ACTIVE' ORDER BY c.name`, storeId)
    : all(db, `SELECT c.id,c.name,
        (SELECT COUNT(*) FROM class_members m JOIN users s ON s.id=m.user_id AND s.store_id=c.store_id AND s.role='STUDENT' WHERE m.class_id=c.id AND m.member_role='STUDENT') AS students
      FROM classes c JOIN class_members t ON t.class_id=c.id AND t.user_id=? AND t.member_role='TEACHER'
      WHERE c.store_id=? AND c.status='ACTIVE' ORDER BY c.name`, actorId, storeId);
}

export async function listAdminAccounts(db: D1Database, storeId: string, query: string, role?: string) {
  const args: unknown[] = [storeId];
  let sql = `SELECT u.id, u.login, u.display_name AS name, u.role, u.status, u.last_login_at AS lastLoginAt, u.must_change_password AS mustChange,
     (SELECT GROUP_CONCAT(cl.name,'、') FROM class_members m JOIN classes cl ON cl.id=m.class_id AND cl.store_id=u.store_id WHERE m.user_id=u.id) AS classes,
     (SELECT GROUP_CONCAT(m.class_id) FROM class_members m JOIN classes cl ON cl.id=m.class_id AND cl.store_id=u.store_id WHERE m.user_id=u.id) AS classIds
     FROM users u WHERE u.store_id=?`;
  if (role === 'DISABLED') sql += " AND u.status='DISABLED'";
  else if (role) { sql += ' AND u.role=?'; args.push(role); }
  if (query) {
    sql += ' AND (u.display_name LIKE ? OR u.login LIKE ? OR u.pinyin_initials LIKE ?)';
    args.push(`%${query}%`, `%${query}%`, `${query.toLowerCase()}%`);
  }
  sql += ' ORDER BY u.role, u.display_name LIMIT 500';
  return (await all<any>(db, sql, ...args)).map((row) => ({ ...row,
    classIds: row.classIds ? String(row.classIds).split(',') : [],
  }));
}

export async function replaceAccountMemberships(db: D1Database, input: {
  storeId: string; actorId: string; userId: string; role: string; classIds: string[]; timestamp?: string;
}) {
  const { storeId, actorId, userId, role, classIds } = input;
  const memberRole = role === 'TEACHER' ? 'TEACHER' : 'STUDENT';
  const targetClassIds = role === 'ADMIN' ? [] : await validateActiveStoreClasses(db, storeId, classIds);
  const timestamp = input.timestamp ?? now();
  const oldMemberships = await all<any>(db, `SELECT m.class_id,m.member_role FROM class_members m
    JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND c.store_id=?`, userId, storeId);
  const statements: D1PreparedStatement[] = targetClassIds.map((classId) => db.prepare(`INSERT INTO guard_fail(x)
    SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=? AND status='ACTIVE')`).bind(classId, storeId));
  statements.push(db.prepare(`DELETE FROM class_members WHERE user_id=?
    AND class_id IN (SELECT id FROM classes WHERE store_id=?)`).bind(userId, storeId));
  for (const old of oldMemberships) if (!targetClassIds.includes(old.class_id) || old.member_role !== memberRole) {
    statements.push(db.prepare(`UPDATE class_membership_history SET valid_until=?
      WHERE store_id=? AND class_id=? AND user_id=? AND member_role=? AND valid_until IS NULL`)
      .bind(timestamp, storeId, old.class_id, userId, old.member_role));
  }
  for (const classId of targetClassIds) {
    statements.push(db.prepare(`INSERT INTO class_members (class_id,user_id,member_role)
      SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=? AND status='ACTIVE')`)
      .bind(classId, userId, memberRole, classId, storeId));
    statements.push(db.prepare(`INSERT INTO class_membership_history(id,store_id,class_id,user_id,member_role,valid_from,source,created_by,created_at)
      SELECT ?,?,?,?,?,?,'V2',?,? WHERE EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=? AND status='ACTIVE')
      AND NOT EXISTS (SELECT 1 FROM class_membership_history WHERE store_id=? AND class_id=? AND user_id=? AND member_role=? AND valid_until IS NULL)`)
      .bind(id(), storeId, classId, userId, memberRole, timestamp, actorId, timestamp,
        classId, storeId, storeId, classId, userId, memberRole));
  }
  return statements;
}
