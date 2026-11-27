# 04 · 技术架构与 API

## 1. 部署拓扑

```mermaid
flowchart TB
 subgraph Browser[浏览器 · 学生/老师/管理员]
  SPA[React SPA]
 end
 subgraph CF[Cloudflare]
  W[Worker: taiyue-api<br/>Hono 路由 + 静态资源]
  D1[(D1: taiyue-prod)]
  R2[(R2: taiyue-files)]
  HUB[Durable Object: StoreHub<br/>每门店一个]
  PQ[Durable Object: PrinterLock<br/>每打印机一个]
  Q[[Queues: taiyue-jobs]]
  CRON[Cron Triggers]
  RL[Rate Limiting binding]
 end
 subgraph Store[门店局域网]
  GW[门店网关 Python]
  P1[Bambu P2S #1]
  P2[Bambu P2S #2...]
 end
 SPA -- HTTPS REST --> W
 SPA -- WSS 订阅 --> HUB
 W --> D1
 W --> R2
 W --> HUB
 W --> PQ
 W --> Q
 Q --> W
 CRON --> W
 GW -- WSS 出站长连接 --> HUB
 GW -- 预签名 URL 上传/下载 --> R2
 GW -- MQTT 8883 TLS / FTPS 990 --> P1
 GW --> P2
```

**为什么需要门店网关：** Workers 运行在 Cloudflare 边缘，无法访问门店内网的打印机；P2S 在局域网 + 开发者模式下只在本地开放 MQTT/FTP。网关是店内常开小主机，主动向外连接 Cloudflare（门店无需公网 IP、无需开放端口），同时承担 Workers 不适合的重计算：STL 生成（manifold3d）与切片（Bambu Studio CLI）。

## 2. 代码仓库结构

```text
taiyue-yinfang/
├── apps/
│   ├── web/                 React 19 + Vite + TS + Tailwind，三角色前端
│   └── api/                 Cloudflare Worker：Hono 路由、服务层、DO、Queue 消费者、Cron
├── packages/
│   ├── shared/              Zod schema、DTO、枚举、状态迁移表、价格计算（前后端共用纯函数）
│   ├── ui/                  多邻国式组件库（Button3D、Card、ChoiceCard、ProgressBar、StatusPill、Sheet、Toast…）
│   └── seal-preview/        浏览器端印章预览：opentype.js 取字形 → Canvas 渲染，与引擎排版规则一致
├── gateway/                 门店网关（Python 3.13）
│   ├── stamp_engine/        来自「印章工坊」的 core.py / templates.py / quickconnect.py（改造见 10 文档）
│   ├── slicer/              Bambu Studio CLI 封装与打印方案配置
│   ├── printers/            P2S MQTT/FTPS 驱动
│   ├── link/                与 StoreHub 的 WebSocket 协议、发件箱
│   └── tests/
├── db/migrations/           D1 SQL 迁移（drizzle-kit 生成 + 手写约束）
├── infra/                   wrangler.jsonc（dev/staging/prod）、R2 生命周期、告警
└── docs/
```

## 3. 后端分层（Worker）

| 层 | 职责 |
|---|---|
| 路由 `routes/*` | Hono 路由、Zod 校验入参、调用服务；不写业务逻辑 |
| 中间件 | 会话解析、CSRF（双提交 + `Origin` 校验）、角色守卫、限流、请求 ID、错误归一 |
| 服务 `services/*` | `AuthService` `AccountService` `PointService` `CatalogService` `PricingService` `DesignService` `TaskService` `DispatchService` `PickupService` `IssueService` `PrinterService` `ReportService` `AuditService` |
| 仓储 `repo/*` | Drizzle 查询；所有多表写入通过 `db.batch` |
| 实时 `do/StoreHub` | 维护网关连接与浏览器订阅（WebSocket Hibernation API）；按用户权限过滤推送 |
| 串行 `do/PrinterLock` | 同一打印机的「绑定任务/下发启动/释放」串行执行，避免双开（D1 条件更新为第二道保险） |
| 异步 `queue/*` | 通知扇出、CSV 导出、模型校验派发、超时巡检 |
| 定时 `cron/*` | 每分钟：启动超时、遥测超时、网关离线；每晚：积分对账、取件超期提醒、D1 导出冷备 |

## 4. 认证与安全

- **密码**：PBKDF2-HMAC-SHA256（WebCrypto），每用户 16 字节盐，迭代次数存库可升级（初始 210,000）；登录成功时若迭代数低于当前标准则透明重哈希。
- **会话**：256 位随机令牌放在 `__Host-ty_sid` Cookie（HttpOnly、Secure、SameSite=Lax、Path=/），库中只存 SHA-256；空闲超时：学生/老师 7 天、管理员 8 小时；绝对超时 30 天。
- **管理员 TOTP**：RFC 6238，密钥 AES-GCM 加密存储（主密钥在 Worker Secret）；提供 10 个一次性恢复码。
- **登录防护**：Rate Limiting binding 按 IP 与账号限流；连续 5 次失败锁 15 分钟；失败 3 次后要求 Cloudflare Turnstile。
- **授权**：每个服务方法入口调用 `authorize(actor, action, resource)`，规则集中在 `packages/shared/permissions.ts`；老师资源检查走 `class_members`。
- **敏感数据**：打印机访问码、网关令牌明文只在创建时出现一次；访问码 AES-GCM 加密后存 D1，仅下发给所属网关。
- **输入与文件**：Zod 严格模式；上传走 R2 预签名 URL，限制类型与大小，网关二次校验文件内容；SVG 不接受上传；用户文本输出全部转义；CSP `default-src 'self'`。
- **审计**：所有写操作写 `audit_logs`（前后值 diff）。

## 5. 实时通道

- 浏览器连接 `wss://…/api/v1/realtime`，Worker 校验会话后转给门店 `StoreHub`。
- 主题：`task:{id}`、`user:{id}`（积分、通知）、`printers`（管理员）、`dispatch`（管理员）。服务端按角色决定可订阅主题。
- 消息只携带「变更了什么 + 新版本号」，前端据此让 TanStack Query 失效重取，避免推送与数据库不一致。
- 断线自动重连（指数退避），重连后全量刷新当前页数据。

## 6. REST API（前缀 `/api/v1`，JSON，错误格式 `{code, message, details}`）

所有写接口要求 `Idempotency-Key` 请求头（前端生成 ULID），服务端以「用户 + 键」缓存首次结果 24 小时。

### 6.1 认证与个人

| 方法 路径 | 角色 | 说明 |
|---|---|---|
| POST `/auth/login` | 公开 | 账号+密码；管理员返回 `mfa_required`（T-01/S-01/A-01） |
| POST `/auth/mfa` | 公开(半登录) | TOTP 验证 |
| POST `/auth/logout` | 全部 | |
| POST `/auth/password` | 已登录用户 | 用户主动修改密码；首次登录不强制 |
| GET `/me` | 全部 | 用户、角色、班级、未读通知数 |
| GET `/notifications` · POST `/notifications/read` | 全部 | |

### 6.2 学生与积分

| 方法 路径 | 角色 | 说明 |
|---|---|---|
| GET `/students?q=&classId=` | 老师(本班)/管理员 | 搜索：姓名、学号、拼音首字母（T-02） |
| GET `/students/:id` | 老师(本班)/管理员 | 学生概要与可用积分 |
| GET `/wallet` · GET `/wallet/ledger` | 学生 | 本人余额与流水（S-02） |
| GET `/students/:id/ledger` | 老师(本班)/管理员 | |
| POST `/points/grants/preview` | 老师/管理员 | 人数、合计、扣后余额、额度剩余 |
| POST `/points/grants` | 老师/管理员 | 单人/批量增减（T-03/A-05） |
| POST `/points/reversals` | 管理员 | 冲正某条流水 |
| GET `/points/ledger?from=&to=&classId=&studentId=&actorId=` | 管理员 | 全局流水 |
| GET/PUT `/reason-templates` | 读:老师 写:管理员 | |

### 6.3 模型、规则、字体、设计

| 方法 路径 | 角色 | 说明 |
|---|---|---|
| GET `/models?q=&category=&affordable=` · GET `/models/:id` | 全部 | 学生/老师只见 `LISTED`（S-03） |
| POST `/admin/models` | 管理员 | 创建草稿，返回源文件与封面的 R2 预签名上传 URL（A-03） |
| POST `/admin/models/:id/validate` | 管理员 | 触发网关校验与试切片 |
| PATCH `/admin/models/:id` · POST `/admin/models/:id/list` · `/unlist` | 管理员 | 编辑、上架、下架 |
| POST `/admin/models/bulk-price/preview` · `/commit` | 管理员 | 批量调价（带版本校验） |
| GET `/pricing` · POST `/admin/pricing/preview` · PUT `/admin/pricing` | 读:全部 写:管理员 | 规则版本化（A-04） |
| GET `/fonts` · POST `/admin/fonts` | 读:全部 写:管理员 | 字体库与字符集 |
| GET/POST `/designs` · GET/PUT/DELETE `/designs/:id` | 学生(本人)；老师可读本班 | 印章设计（S-08） |
| POST `/quotes` | 学生/老师 | 输入物品+参数+数量，返回积分明细（纯函数，与提交共用） |

### 6.4 任务

| 方法 路径 | 角色 | 说明 |
|---|---|---|
| POST `/tasks` | 学生(本人)/老师(本班学生)/管理员 | 创建并冻结积分（S-04/T-04） |
| GET `/tasks?status=&q=&studentId=&classId=&printerId=` | 按角色过滤 | 列表（S-05/T-05） |
| GET `/tasks/:id` · GET `/tasks/:id/events` | 按角色 | 详情与时间线 |
| POST `/tasks/:id/cancel` | 学生本人/本班老师/管理员 | 开始前直接取消；开始后转取消申请（S-06） |
| POST `/tasks/:id/review` | 本班老师/管理员 | `approve` / `reject` + 理由 |
| POST `/tasks/:id/issues` · GET `/issues` | 老师/管理员 | 问题反馈（T-06） |
| GET `/tasks/:id/pickup` | 学生本人 | 取件码、二维码数据、地点（S-07） |
| POST `/pickups/lookup` | 老师/管理员 | 取件码 → 核对信息（A-09） |
| POST `/pickups/confirm` | 本班老师/管理员 | 单个或批量核销（T-07/A-09） |

### 6.5 调度、打印机、异常

| 方法 路径 | 角色 | 说明 |
|---|---|---|
| GET `/admin/dispatch` | 管理员 | 待开始任务 + 打印机实时状态 |
| POST `/admin/dispatch/check` | 管理员 | 指定任务+打印机，返回逐项启动前检查结果 |
| POST `/admin/dispatch/start` | 管理员 | 携带 `bedClearConfirmed: true` 与检查快照哈希；见 05（A-06） |
| POST `/admin/tasks/:id/priority` | 管理员 | 调整队列优先级 |
| POST `/admin/printers/:id/pause` · `/resume` · `/stop` | 管理员 | 二次确认，写审计 |
| POST `/admin/printers/:id/bed-clear` | 管理员 | 清台确认（NEEDS_BED_CLEAR → IDLE） |
| GET/POST `/admin/printers` · PATCH `/admin/printers/:id` · POST `/admin/printers/:id/maintenance` | 管理员 | 打印机管理（A-07） |
| POST `/admin/printers/:id/test` | 管理员 | 网关测试连接 |
| GET/POST `/admin/gateways` · POST `/admin/gateways/:id/rotate` | 管理员 | 网关注册与令牌轮换 |
| GET `/admin/exceptions` · POST `/admin/tasks/:id/resolve` | 管理员 | `reprint` / `refund` / `close` + 原因（A-08） |
| POST `/admin/tasks/:id/cancel-request/resolve` | 管理员 | 处理打印中的取消申请 |

### 6.6 账号、设置、报表

| 方法 路径 | 角色 | 说明 |
|---|---|---|
| GET/POST `/admin/accounts` · PATCH `/admin/accounts/:id` | 管理员 | 新建、改角色、停用/启用（A-02） |
| POST `/admin/accounts/:id/reset-password` | 管理员 | 返回一次性临时密码 |
| POST `/admin/accounts/import` | 管理员 | CSV 批量导入学生（先预览后提交） |
| GET/POST `/admin/classes` · PUT `/admin/classes/:id/members` | 管理员 | 班级与任课老师 |
| GET/PUT `/admin/settings` | 管理员 | 审核模式、阈值、额度、取件设置 |
| GET `/admin/reports/summary?from=&to=&classId=&studentId=&printerId=` | 管理员 | KPI 与图表数据（A-10） |
| POST `/admin/reports/export` | 管理员 | 异步生成 CSV 到 R2，完成后通知下载 |
| GET `/admin/audit` | 管理员 | 审计查询 |

### 6.7 网关通道

`GET /gateway/connect`（WebSocket，`Authorization: Bearer <网关令牌>`）。消息协议见 10 文档。

## 7. 前端架构

- 路由按角色分包懒加载；`RequireRole` 守卫只做体验，安全以服务端为准。
- 数据层：TanStack Query（缓存键按资源），写操作统一 `useMutation` + 幂等键 + 失败回滚。
- 表单：React Hook Form + 共享 Zod schema。
- 组件库 `packages/ui` 实现 02 文档的令牌与组件；Storybook 作为视觉回归基线。
- PWA：可「添加到主屏幕」，缓存静态资源；不做离线写入。

## 8. 环境

| 环境 | 用途 | 资源 |
|---|---|---|
| `dev` | 本地 `wrangler dev` + 本地 D1/R2 模拟；网关接「模拟打印机」驱动 | 本机 |
| `staging` | 预发，演示数据，接一台测试 P2S 或模拟驱动 | 独立 D1/R2/DO 命名空间 |
| `production` | 正式 | 独立 D1/R2，自定义域名 `yinfang.<机构域名>` |
