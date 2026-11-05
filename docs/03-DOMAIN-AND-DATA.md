# 03 · 领域模型、持久化与业务一致性

## 1. 单一可信来源

**SQLite 为唯一业务状态来源。** React 只消费 API，所有改价、发积分、下单和调度通过服务端业务服务及数据库事务实施。模拟器写入同一数据库；禁止三角色独立伪造静态数据。

## 2. 最小实体

| 表 | 核心字段及约束 |
|---|---|
| `users` | id, login, password_hash, display_name, role, status, created_at；角色 STUDENT/TEACHER/ADMIN |
| `classes` / `class_memberships` | 班级，用户班级关系，教师仅授权班级 |
| `wallets` | user_id, balance_available, balance_held, version；非负 |
| `point_transactions` | id, user_id, kind, amount, balance_after, ref_type, ref_id, actor_id, reason, idempotency_key, timestamp；不可变唯一防重键 |
| `point_grant_batches` | id, teacher_id, class_id, reason, amount_per_student, total, status |
| `models` | id, title, category, description, image_ref, price_points, availability, license_note, version |
| `model_price_changes` | id, model_id, from_price, to_price, actor_id, batch_id, timestamp |
| `seal_designs` | id, owner_id, shape, shape_params_json, text, script_style, engraving_style, size_mm, layout, handle_style, preview_version, status |
| `orders` | id, student_id, item_type, item_ref, design_snapshot_json, price_points_snapshot, status, created_at |
| `reservations` | id, order_id, device_id, window_start, window_end, status |
| `print_jobs` | id, order_id, device_id, state, queue_rank, duration_est_sec, progress, started_at, finished_at, failure_code, revision |
| `printers` | id, name, kind, state, online, mock_mode, updated_at |
| `safety_checks` | id, job_id, device_id, phase, mock_conditions_json, bed_cleared_by, bed_cleared_at, result, expires_at |
| `notifications` | id, user_id, type, ref_id, message, read_at, created_at |
| `audit_logs` | id, actor_id, action, entity_type, entity_id, before_json, after_json, created_at |

可用/冻结余额是账本投影，`point_transactions` 是审计来源；两者在同一数据库事务更新。

## 3. 积分记账和幂等

- `GRANT` 教师发分：available += N，写不可变流水。
- `HOLD` 下单：available -= N，held += N，同事务建订单和任务。
- `CAPTURE` 成功开始：held -= N，记录积分消耗（一次）。
- `RELEASE` 启动前取消：held -= N，available += N。
- `REFUND` 开始后失败（Demo）：available += N 并记录退款；同一订单至多一次。
- `REVERSAL` 教师误发：反向记账；余额不足由管理员处理，不能负余额。

所有重要写入使用唯一幂等键（如 `order:{id}:hold`、`job:{id}:capture`、`job:{id}:refund`），重复提交不可重复记账。

## 4. 必守不变量

1. `wallet.available >= 0 && wallet.held >= 0`。
2. 一个订单只能合法消耗/释放/退款一次，重复 API 或事件不得改变结果。
3. 同一设备同时最多一个 STARTING/PRINTING/PAUSED 任务。
4. 没有与该任务绑定、有效且新鲜的清台确认，绝不允许 STARTING。
5. 订单成交价与设计快照不可因后台调价或草稿改变而被修改。
6. 教师权限通过 `class_memberships` 在服务端校验；学生仅自己的订单。
7. OrderStatus、PrintJobStatus、PrinterStatus 三类状态分别管理。
8. 涉及权益与设备状态的写操作必须经过认证、授权、审计与幂等检查。

## 5. 种子数据

参见 `data/demo-seed-spec.json`：1 管理员、2 教师、12 学生、2 班级、12 个模型、1 台 P2S Mock、历史订单和故障场景。所有指标从数据库聚合，不能写死在 Dashboard。
