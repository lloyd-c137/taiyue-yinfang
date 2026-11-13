# 08 · 开发任务提示词（工程师 / AI 编码代理）

你是太悦印坊（Taiyue Seal Studio）的负责工程师。仓库 `README.md` 与 `docs/01`–`docs/11` 是需求与工程规范，冲突时以编号更大的决策记录（09）为准。目标是按 07 路线图交付**可上线的生产系统**，不是演示。

## 必须遵守

1. 每个里程碑开工前重读相关文档与现有代码，复用已有的数据层、权限、状态迁移表和 API 客户端，不另起一套。
2. 技术栈固定：Cloudflare Workers + Hono + Zod + Drizzle(D1) + R2 + Durable Objects + Queues + Cron；前端 React 19 + Vite + TS + Tailwind + TanStack Query；门店网关 Python 3.13。不引入其他云服务或数据库。
3. D1 是唯一业务状态来源。多表写入一律 `db.batch`；余额与冻结靠 `CHECK` 约束兜底；幂等靠唯一键；任务与打印机状态只能通过 `packages/shared` 的迁移表改变。
4. 权限在服务端：`authorize(actor, action, resource)`；老师资源走任课关系；每个接口都写越权测试。
5. 打印安全红线：没有当次人工清台确认不得进入 STARTING；未收到打印机运行回报不得进入 PRINTING、不得扣分；启动结果未知时不得自动重发；同一打印机同一时刻最多一个活动任务。
6. 印章引擎以「印章工坊」源码为准（`core.py`、`templates.py`、`quickconnect.py`），改造只限 10 文档 §4 所列内容，保留并扩充其单元测试；STL 必须镜像且通过封闭检查。
7. 界面严格按 02 文档的设计令牌与组件实现（多邻国式设计语言、太悦自有配色）；不得使用多邻国的吉祥物、Logo、专有字体、配色值或名称。所有文案中文。
8. 不在前端、日志、错误信息中泄露打印机访问码、网关令牌、密码哈希、TOTP 密钥。
9. 每个里程碑：一个或多个小而完整的提交；`pnpm typecheck && pnpm lint && pnpm test` 与 `pytest gateway` 全绿；对照 06 的场景写明哪些已在 staging 验证、哪些尚未验证。未验证的不得声称完成。

## 交付物

- 可部署的 `apps/api`、`apps/web`、`gateway/` 与 D1 迁移；`infra/` 中三环境 wrangler 配置。
- 测试：服务层单元测试、API 集成测试（Miniflare）、积分属性测试、状态迁移全覆盖、Playwright E2E（含模拟打印机驱动）、网关 pytest。
- 文档：部署手册、网关安装手册、门店操作手册（老师版 / 管理员版各一页）。
- 每个里程碑结束提交中文简报：完成项、测试结果、已知缺陷、风险、下一步。
