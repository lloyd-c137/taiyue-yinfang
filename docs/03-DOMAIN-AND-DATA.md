# 03 · 正式数据模型和业务一致性

## 单一可信来源
只接受真正的持久化数据库及服务端业务逻辑。禁止本地存储作真实用户数据库、前端硬编码账户、凭空填充余额/订单、演示种子账户、静态 KPI。首次部署为空业务数据库（仅 schema/migrations），由部署所有者初始化唯一管理员。

## 核心实体
- users(id, login UNIQUE, password_hash, role, status, must_change_password, created_at)
- sessions(id, user_id, hashed_token, expires_at, revoked_at)
- classes, class_memberships（教师班级授权）
- password_resets(id, target_user_id, actor_user_id, token_hash, expires_at, used_at, reason)；凭据只显示一次
- wallets(user_id, balance_available, balance_held, version)
- point_transactions(id, user_id, kind, amount, balance_after, ref_type, ref_id, actor_id, idempotency_key UNIQUE, created_at)；追加写
- models(id, title, category, license_note, price_points, availability, source_ref, version), model_price_changes
- seal_designs（学生自定义参数、草稿、版本）、manufacturing_files（已校验可打印文件关联、hash、机型和切片配置）
- orders（成交价格/设计快照）、reservations、print_jobs（设备任务 ID、派发幂等键、回执、状态、版本）
- printers（真实 SN、网络状态、型号、最后一次确认时间）、safety_checks（当次作业人员确认与有效期）
- notifications、audit_logs。

## 事务和幂等
- GRANT/REVERSAL：教师真实发放/撤回，受班级和额度限制。
- HOLD：仅已满足真实打印下单准入的订单可以在单个原子事务中冻结积分并创建订单/任务。
- CAPTURE：只有真实设备已确认启动后才核销一次。
- RELEASE：启动前取消退回冻结余额。
- REFUND：已开始后符合政策的失败仅退款一次。
- 所有写接口必须带幂等键；余额、账本、订单和状态操作不可分裂为多次不一致写入。

## 不变量
1. 余额非负，重复发放/扣减/退款不重复结算。
2. 订单价格/设计快照不可被后续修改。
3. 每台物理打印机最多存在一个实际运行任务；必须针对设备和本任务确认清台。
4. 每次启动前设备与文件状态新鲜、权限有效、所有安全门禁通过。
5. 无回执时不得显示 PRINTING/COMPLETED，不可盲目再次发起启动。
6. 教师只能操作本人班级；学生仅可读取本人数据；后台所有越权路径强制 403。
7. 账户恢复令牌一次性、短期、哈希保存、使用后撤销其他会话。
8. 审计记录记录操作者及事件，不记录明文密码、恢复码、设备密钥或学生敏感材料。

## 数据迁移策略
线上部署的存储位置尚未核实。先定位源数据库和部署关系并加密备份、核查是否包含真实用户/订单。不要把“测试内容都是虚构”当作免备份授权。切换时使用独立、空白的正式数据库，并经迁移、最小权限及回滚演练验证；不能用未知的清库 SQL 直接删线上表。
