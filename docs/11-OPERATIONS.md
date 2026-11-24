# 11 · 部署与运维

## 1. Cloudflare 资源（每环境一套）

| 资源 | 名称（prod） | 说明 |
|---|---|---|
| Worker | `taiyue-api` | API + 静态资源 + DO + Queue 消费者 + Cron |
| D1 | `taiyue-prod` | 需 Workers Paid 套餐（单库 10 GB 上限、30 天时间点恢复） |
| R2 | `taiyue-files` | 前缀：`models/` `covers/` `fonts/` `designs/` `stl/` `sliced/` `proofs/` `issues/` `exports/` `backups/` `gateway-releases/` |
| Durable Objects | `StoreHub`、`PrinterLock` | SQLite 存储后端 |
| Queue | `taiyue-jobs` | 失败重试 3 次后进死信队列 `taiyue-jobs-dlq` |
| Cron | `* * * * *`、`0 19 * * *`（门店 03:00） | 巡检 / 对账与备份 |
| Secrets | `SESSION_PEPPER`、`DATA_KEY`（AES-GCM 主密钥）、`GATEWAY_SIGNING_SALT`、`TURNSTILE_SECRET`、`ALERT_WEBHOOK` | `wrangler secret put` |
| 域名 | `yinfang.<机构域名>` | Workers 自定义域，强制 HTTPS，HSTS |

## 2. 发布流程

1. PR → CI：typecheck、lint、单测、API 集成测试、Playwright（模拟打印机）、gateway pytest、构建；自动部署 PR 预览（staging 数据）。
2. 合并 main → 自动部署 staging → 冒烟测试。
3. 打 tag `vX.Y.Z` → 手动批准 → `wrangler d1 migrations apply taiyue-prod` → `wrangler deploy --env production`（灰度：Workers 渐进部署 10% → 100%）。
4. 迁移只做向前兼容的增量变更（先加列/表，代码兼容后再清理），保证可回滚到上一版 Worker。
5. 网关版本独立发布：签名包上传 R2，后台逐门店触发更新。

## 3. 备份与恢复

- D1 Time Travel：30 天内任意时间点恢复（演练每季度一次，恢复到 staging 验证）。
- 每晚导出 D1 到 R2 `backups/d1/YYYY-MM-DD.sql.gz`，保留 180 天；R2 开启对象版本控制，关键前缀（`stl/` `proofs/` `models/` `fonts/`）不设删除规则。
- 网关本地数据可随时重建（只是缓存与发件箱）。

## 4. 监控与告警

| 信号 | 阈值 | 通知 |
|---|---|---|
| Worker 5xx 比例 | > 1%（5 分钟） | 邮件 + 企业微信机器人 |
| API P95 延迟 | > 800 ms（10 分钟） | 同上 |
| 网关离线 | > 2 分钟 | 同上 + 后台红色横幅 |
| 打印机异常 | 任何任务进入 EXCEPTION | 后台待办 + 站内通知管理员 |
| 积分对账差异 | ≠ 0 | 立即告警，人工处理 |
| 队列死信 | > 0 | 告警 |
| D1 容量 | > 70% | 告警 |

应用诊断日志：TECH_OWNER 控制台「可观测性」页默认显示警告和错误，可筛选级别、API/Gateway/Web 来源，搜索请求 ID、错误码和路径；展开记录可查看脱敏异常上下文。API 请求完成/失败记录状态码、耗时和请求 ID；未处理 API 异常、Gateway 事件失败、连接诊断结果及已登录技术控制台的未处理前端异常会写入 D1 `app_logs`，保留 30 天并由夜间任务清理。请求正文、Authorization/Cookie、密码、P2S LAN 访问码及 Token 不记录。Cloudflare Workers Logs 仍是 D1 故障时的兜底运行日志；业务审计和任务事件继续保留在原表中。

## 5. 安全运维

- 管理员强制 TOTP；后台登录记录与异常地点提醒。
- 密钥轮换：`DATA_KEY` 支持双密钥解密（新旧并存）后重加密；网关令牌可一键轮换。
- 依赖：Renovate 每周更新，CI 运行 `npm audit` 与 `pip-audit`。
- Cloudflare WAF 托管规则开启；登录与写接口限流。
- 每半年做一次权限复核（停用离职老师账号）。

## 6. 个人信息保护（学生多为未成年人）

- 只收集完成服务所必需的字段：姓名、学号、班级、可选头像；不收集证件号、联系方式、精确位置。
- 账号开通前机构取得监护人同意（线下书面），后台记录同意日期。
- 访问控制：老师仅本班，管理员全量且全部访问写审计。
- 数据主体请求：后台提供「导出某学生全部数据」与「删除/匿名化」功能（积分流水与审计保留匿名化记录以保证账目完整）。
- 数据存储位置：Cloudflare D1/R2 可设置数据位置提示（jurisdiction / location hint）；按机构所在地法规（如中国《个人信息保护法》或新加坡 PDPA）在上线前确认并在隐私说明中写明。

## 7. 运行手册（摘要）

| 情况 | 处理 |
|---|---|
| 网关离线 | 检查主机电源与网线 → `systemctl status taiyue-gateway` → 查看日志 → 必要时重启；期间打印暂停分发，其他功能正常 |
| 打印机离线 | 检查打印机网络与 IP 是否变化 → 后台「测试连接」 |
| 启动超时 | 到打印机前确认真实状态：若在打印，后台「标记为打印中」（写审计）；若未打印，按异常处理 |
| 固件更新 | 先在 staging 打印机验证 → 用离线方式更新 → 后台测试连接 → 试打一单 |
| 积分对账差异 | 冻结相关账号写操作 → 按流水逐条核对 → 用冲正修正 → 记录事故报告 |
