# 03 · 领域模型、数据与一致性

## 1. 单一可信来源

- **D1 是唯一业务状态来源。** 前端只通过 API 读写；网关只通过 WebSocket 上报事件与接收指令，由 Worker 写库。
- **R2 存文件**：模型源文件、封面、字体、印章 STL、切片产物 `.gcode.3mf`、校样 PNG、问题反馈照片。D1 只存 R2 key、大小、SHA-256。
- 所有时间存 UTC ISO-8601 字符串（毫秒）；展示按门店时区。
- 主键使用 ULID（可排序、无序号泄露）；对外任务号使用 `TY-YYMMDD-NNNN` 可读编号。

## 2. 实体与表结构（D1 / SQLite）

> 约束写在库里而不是只写在代码里：`CHECK`、`UNIQUE`、外键全部开启（`PRAGMA foreign_keys=ON` 由 D1 默认启用）。

### 2.1 身份与组织

| 表 | 关键字段 | 约束 |
|---|---|---|
| `stores` | id, name, timezone, pickup_location, pickup_hours | 首期 1 条 |
| `users` | id, store_id, login(学号/工号), display_name, pinyin_initials, avatar_r2_key, role(`STUDENT`/`TEACHER`/`ADMIN`), status(`ACTIVE`/`DISABLED`), password_hash, password_salt, password_iter, `must_change_password`（旧字段保留兼容，不再参与认证）, totp_secret_enc, failed_logins, locked_until, created_at, updated_at | `UNIQUE(store_id, login)` |
| `admin_permissions` | user_id, perm | 细分管理员权限（如 `dispatch`、`pricing`、`accounts`），首期管理员全权 |
| `classes` | id, store_id, name, status | |
| `class_members` | class_id, user_id, member_role(`STUDENT`/`TEACHER`) | `PRIMARY KEY(class_id,user_id,member_role)` |
| `sessions` | id(随机 256 bit 的 SHA-256), user_id, created_at, last_seen_at, expires_at, ip, ua, revoked_at | 改角色/停用/改密时整体吊销 |

### 2.2 积分

| 表 | 关键字段 | 约束 |
|---|---|---|
| `wallets` | user_id PK, balance, held, version, updated_at | `CHECK(balance >= 0)`、`CHECK(held >= 0)`、`CHECK(held <= balance)` |
| `point_ledger` | id, user_id, kind, amount(带符号), balance_after, held_after, reason_code, reason_text, actor_id, task_id, grant_batch_id, reverses_id, idempotency_key, created_at | `UNIQUE(idempotency_key)`；**只插入，不更新、不删除** |
| `grant_batches` | id, actor_id, direction(`ADD`/`DEDUCT`), amount_each, student_count, total, reason_code, reason_text, created_at | 批量登分的父记录 |
| `teacher_daily_quota` | teacher_id, date(门店时区), granted, limit_snapshot | `PRIMARY KEY(teacher_id,date)`、`CHECK(granted <= limit_snapshot)` |
| `reason_templates` | id, direction, label, default_amount, active | |

`kind` 取值与对钱包的作用：

| kind | 场景 | balance | held |
|---|---|---|---|
| `GRANT` | 老师/管理员加分 | +N | — |
| `DEDUCT` | 老师/管理员扣分 | −N | — |
| `HOLD` | 提交任务冻结 | — | +N |
| `RELEASE` | 开始前取消/驳回/超时释放 | — | −N |
| `CAPTURE` | 打印机回报运行中，正式扣除 | −N | −N |
| `REFUND` | 开始后失败，管理员选择退分 | +N | — |
| `REVERSAL` | 管理员冲正误操作 | ±N | — |

可用积分 `available = balance − held`。

### 2.3 模型、规则与设计

| 表 | 关键字段 |
|---|---|
| `models` | id, kind(`HANDLE`), title, category, description, adapter_version, adapter_applied_at, status(`DRAFT`/`VALIDATING`/`READY`/`LISTED`/`UNLISTED`/`INVALID`), source_r2_key, source_sha256, cover_r2_keys(JSON), size_x/y/z_mm, est_grams, est_seconds, max_per_plate, base_points(可空=按规则算), license_note, created_by, version |
| `model_profiles` | id, model_id, material(`PLA`/`PETG`), colors_allowed(JSON), sliced_r2_key, est_grams, est_seconds, printer_model | 每个模型的可选打印方案，上传后由网关试切片生成 |
| `pricing_rules` | id, version, rules_json, active_from, created_by | 只增不改；当前生效 = 最大 version |
| `model_price_changes` | id, model_id, from_points, to_points, rule_version, actor_id, batch_id, created_at | 价格审计 |
| `fonts` | id, name, family, style_tag(`篆`/`隶`/`楷`/`行`/`宋`/`黑`), r2_key, sha256, license_note, charset_r2_key, active | 字符集清单用于浏览器缺字检测 |
| `seal_designs` | id, owner_id, name, design_json, thumb_r2_key, status(`DRAFT`/`SAVED`), engine_version, updated_at | `design_json` 即印章工坊格式，但 `font` 由路径改为 `font_id` |

### 2.4 任务、打印与取件

| 表 | 关键字段 | 约束 |
|---|---|---|
| `print_tasks` | id, task_no, store_id, student_id, created_by, created_by_role, handle_model_id(非空), handle_color, base_design_id(可空), base_color, snapshot_json(把手版本+底座设计快照), quantity(套数), handle_points, base_points, points_total, rule_version, status, review_required, reviewed_by, reviewed_at, reject_reason, queue_priority, printer_id, artifact_r2_key(切片产物), proof_r2_key(校样), est_seconds, progress, started_at, finished_at, picked_up_at, picked_up_by, pickup_code, cancel_requested_at, cancel_reason, failure_code, failure_detail, resolution(`REPRINTED`/`REFUNDED`/`CLOSED`), reprint_of, revision, created_at, updated_at | `CHECK(quantity BETWEEN 1 AND 8)`；`CHECK((base_design_id IS NULL) = (base_color IS NULL))`（结构见 13）；`UNIQUE(store_id, pickup_code) WHERE status='COMPLETED'`（部分索引） |
| `task_events` | id, task_id, from_status, to_status, actor_type(`USER`/`GATEWAY`/`SYSTEM`), actor_id, note, payload_json, created_at | 时间线来源，只插入 |
| `issues` | id, task_id, reporter_id, type, description, photo_r2_keys, status(`OPEN`/`RESOLVED`), resolution_note, resolved_by, created_at | |
| `printers` | id, store_id, gateway_id, name, model, serial, lan_ip, access_code_enc, status, maintenance, current_task_id, ams_json, telemetry_json, last_telemetry_at, bed_clear_confirmed_at, bed_clear_confirmed_by | `UNIQUE(serial)`；`UNIQUE(current_task_id)` |
| `gateways` | id, store_id, name, token_hash, last_seen_at, version, status | 令牌只存哈希 |
| `gateway_commands` | id, gateway_id, printer_id, task_id, type, payload_json, status(`PENDING`/`SENT`/`ACKED`/`DONE`/`FAILED`/`EXPIRED`), attempts, created_at, acked_at, done_at, error | 指令发件箱，`UNIQUE(task_id, type, revision)` 防重复下发 |
| `notifications` | id, user_id, type, title, body, link, read_at, created_at | |
| `settings` | key, value_json, updated_by, updated_at | 审核模式、阈值、老师每日上限、取件提醒天数等 |
| `audit_logs` | id, actor_id, action, entity_type, entity_id, before_json, after_json, ip, created_at | 只插入；保留 3 年 |

## 3. 状态机

### 3.1 打印任务 `print_tasks.status`

```mermaid
stateDiagram-v2
 [*] --> PENDING_REVIEW: 提交且需审核
 [*] --> QUEUED: 提交免审核 / 老师创建
 PENDING_REVIEW --> QUEUED: 审核通过
 PENDING_REVIEW --> REJECTED: 驳回(释放积分)
 QUEUED --> PREPARING: 网关领取生成/切片
 PREPARING --> READY: 产物就绪
 PREPARING --> EXCEPTION: 生成或切片失败
 READY --> STARTING: 管理员确认启动
 STARTING --> PRINTING: 打印机回报 RUNNING(CAPTURE 扣分)
 STARTING --> EXCEPTION: 超时/拒绝(状态未知需人工)
 PRINTING --> PAUSED
 PAUSED --> PRINTING
 PRINTING --> COMPLETED: 打印机回报 FINISH(生成取件码)
 PRINTING --> EXCEPTION: 故障/人工停止
 PAUSED --> EXCEPTION: 人工停止
 COMPLETED --> PICKED_UP: 核销
 EXCEPTION --> CLOSED: 重打(新任务)/退分/关闭
 PENDING_REVIEW --> CANCELLED: 学生/老师取消(释放)
 QUEUED --> CANCELLED
 PREPARING --> CANCELLED
 READY --> CANCELLED
```

- 合法迁移写成代码中的显式表 `TRANSITIONS[from][event] = to`；任何接口不得直接写 status。
- 每次迁移：条件更新 `UPDATE print_tasks SET status=?, revision=revision+1 WHERE id=? AND status=? AND revision=?`，影响行数 0 即冲突（返回 409，前端刷新）。
- 同一 batch 内写 `task_events` 与相关积分流水。
- `STARTING/PRINTING/PAUSED` 状态下学生「取消」只设置 `cancel_requested_at`，不改状态，进入管理员待办。

### 3.2 打印机 `printers.status`

`OFFLINE` · `IDLE` · `RESERVED`（已绑定任务、正在下发）· `PRINTING` · `PAUSED` · `NEEDS_BED_CLEAR`（完成或失败后，人工清台前不可分配）· `ERROR`（有 HMS 故障码）· `MAINTENANCE`（管理员设置，优先级最高）。由网关遥测与管理员操作共同驱动，规则见 05 文档。

### 3.3 模型 `models.status`

`DRAFT`（已上传未校验）→ `VALIDATING`（网关试切片中）→ `READY`（可上架）/ `INVALID`（附错误原因）→ `LISTED` ⇄ `UNLISTED`。

## 4. 积分写入：D1 下的原子性

D1 不支持交互式事务，但 `db.batch([...])` 中的语句**作为一个事务整体提交或整体回滚**。设计据此：

1. 把业务规则尽量交给约束：余额、冻结的非负与上限靠 `wallets` 的 `CHECK`；违反则整批回滚。
2. 幂等靠 `point_ledger.idempotency_key UNIQUE`：重复请求在插入流水时冲突，整批回滚，接口按幂等键查回首次结果返回 200。
3. 一个业务动作 = 一个 batch，例如「学生提交任务」：

```sql
-- 1) 冻结（held 超过 balance 时 CHECK 失败 → 整批回滚 → 返回「积分不足」）
UPDATE wallets SET held = held + :pts, version = version + 1, updated_at = :now WHERE user_id = :sid;
-- 2) 流水（balance_after/held_after 读取刚更新后的值）
INSERT INTO point_ledger (id, user_id, kind, amount, balance_after, held_after, task_id, actor_id, idempotency_key, created_at)
  SELECT :lid, :sid, 'HOLD', :pts, balance, held, :tid, :actor, 'task:' || :tid || ':hold', :now FROM wallets WHERE user_id = :sid;
-- 3) 任务与时间线
INSERT INTO print_tasks (...) VALUES (...);
INSERT INTO task_events (...) VALUES (...);
INSERT INTO audit_logs (...) VALUES (...);
```

4. 幂等键约定：`grant:{batchId}:{studentId}`、`task:{id}:hold`、`task:{id}:release`、`task:{id}:capture`、`task:{id}:refund`、`reversal:{ledgerId}`。同一任务 `release`/`capture`/`refund` 各至多一次，且 `release` 与 `capture` 互斥（迁移表保证）。
5. 老师每日上限：登分 batch 的第一句为 `INSERT INTO teacher_daily_quota (teacher_id, date, granted, limit_snapshot) VALUES (:t, :d, :total, :limit) ON CONFLICT (teacher_id, date) DO UPDATE SET granted = granted + :total, limit_snapshot = :limit`；表上 `CHECK(granted <= limit_snapshot)`，超限则整批回滚，接口返回 422「今日可发积分剩余 X」。只统计加分，扣分不占额度。
6. 每晚 Cron 对账：`SUM(point_ledger)` 推导值与 `wallets` 比较，不一致立即告警（不自动修正）。

## 5. 不变量（测试必须覆盖）

1. `0 <= held <= balance`，任何时刻成立。
2. 每个任务至多一次 HOLD、至多一次 RELEASE/CAPTURE 二选一、至多一次 REFUND；REFUND 只在 CAPTURE 之后。
3. 一台打印机同时最多一个 `STARTING/PRINTING/PAUSED` 任务（`printers.current_task_id UNIQUE` + 条件更新）。
4. 没有当次有效的清台确认，任务不能进入 `STARTING`（见 05）。
5. 任务快照、积分、规则版本创建后不可修改。
6. 老师只能对任课班级学生登分、建任务、核销；学生只能读写本人数据。
7. 未领取任务的取件码在门店内唯一。
8. 审计日志、积分流水、任务事件只插入。

## 6. 数据保留

- 业务数据长期保留；停用账号数据保留，展示时可匿名化。
- 切片产物 `.gcode.3mf` 在任务结案 90 天后由 R2 生命周期规则删除；STL 与校样保留。
- D1 Time Travel 提供 30 天时间点恢复；另每日导出到 R2 冷备（见 11）。
