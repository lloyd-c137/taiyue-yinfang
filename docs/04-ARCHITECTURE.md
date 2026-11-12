# 04 · 生产架构与接口边界

## 当前事实
2026-11-12 本仓库 main 没有 Web/API 源码、数据库迁移或 Cloudflare 发布设置。现网 taiyue-yinfang.pages.dev 的部署来源尚未建立映射，因此此处是**实现目标**而非已经部署的组件。

## 目标架构
- Web：现有 Cloudflare Pages 域名承载实际前端；前端只含公开资源，无数据库密钥、打印机凭据、管理后门。
- API：独立持久化服务。可采用 Cloudflare Workers + D1，或独立 Node API + 托管数据库；必须先读出现网源码再决定迁移，不允许在 Pages 静态构建中假设常驻 Fastify/本地 SQLite。
- DB：正式数据库只运行 schema/migrations，不导入任何演示用户、订单或设备。所有角色同一数据源。
- 身份认证：Argon2id/强安全哈希；HttpOnly Secure SameSite Cookie、CSRF、速率限制、会话吊销、登录审计；后端 RBAC + 资源授权。
- 订单/积分：服务端条件更新/事务/唯一键保证幂等与并发一致性。
- 事件：可从 API 拉取或认证 SSE；前端永远不自己制造设备进度。
- 审计/告警：敏感变更记录动作和关联 ID，系统异常有可调查轨迹，不泄漏凭据。

## 真实 P2S 设备桥
Cloudflare Pages/公网 API **不能直接连接门店内网的 P2S 或 Fleet Hub**。部署一台受管的门店 LAN Gateway：
1. Gateway 在内网通过已授权的 Fleet Hub mTLS HTTP API（优先）连接打印设备；其客户端私钥、Hub 凭据留在门店受控主机。
2. Gateway 使用单向出站认证通道与生产 API 同步待处理作业与签收回执，不把打印机 LAN API 暴露到互联网，不允许任意内网地址代理。
3. 只接收服务端已经检查所有权限、切片文件、机型、打印平台清理确认和状态的作业。有限重试时必须先核对真实设备任务 ID。
4. Gateway 断连或设备状态未知时默认拒绝启动；重连后按真实设备回执对账，禁止伪造 PRINTING。
5. 实际硬件、安全及场地操作规程通过独立实机验收后才解除打印入口关闭。

官方信息：https://bambulab.cn/zh-cn/fleet-hub/developer
白皮书：https://portal.bblmw.com/fleet-hub/wb76oog4i8k/Fleet%20Hub%20Technical%20White%20Paper%20EN%20v1.0.pdf

## 公开 API（建议前缀 /api/v1）
POST /auth/login, /auth/logout, /auth/change-password；GET /me。
受保护的 POST /staff/password-resets、POST /auth/redeem-reset。
GET /wallet、/wallet/transactions；POST /teacher/point-grants；GET /models；管理员批量改价。
GET/POST/PATCH /seal-designs；POST /quotes；POST /orders（受设备和制造文件准入门禁）。
GET /orders、GET /admin/print-jobs、POST /admin/print-jobs/:id/bed-clearance。
Gateway 使用**独立服务身份**访问 /internal/printer-bridge/*，只允许受授权设备及出站请求。
生产 API 中不得保留 /demo、/mock、/reset-database、/time-travel、/fault-injection 等调试路由。
