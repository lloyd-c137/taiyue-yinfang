# 04 · 技术架构与 API 设计

## 1. 首版架构

```text
Taiyue / pnpm workspace
├── apps/web           React + Vite + TypeScript + Router + Tailwind + shadcn/ui
├── apps/api           Fastify + Zod + session auth + services + mock simulator
├── packages/shared    TypeScript schemas, DTO, enums, price rules
├── packages/seal      seal parameters, layouts, SVG preview
├── data               SQLite migrations + fictional seed data
└── docs               PRD, UX, architecture, acceptance
```

Demo 在单实例 API 服务运行数据库写入、模拟器 tick、SSE 事件。采用 SQLite + Drizzle，不引入云服务、微服务、Redis、Kubernetes 或独立消息队列。前端通过 REST 读写，SSE 推送任务进度，断开时轮询回退。

## 2. 分层边界

```mermaid
flowchart TB
 UI[Web 学生教师管理员] --> API[Fastify REST + SSE]
 API --> AUTH[Auth + RBAC + 班级授权]
 API --> ORD[订单 / 积分 / 商城 / 印章设计]
 API --> SCHED[调度器 + 安全检查]
 ORD --> DB[(SQLite 单一可信状态)]
 SCHED --> DB
 SCHED --> PA[PrinterAdapter]
 PA --> MOCK[MockPrinterAdapter 仅 Demo]
 PA -.独立后续阶段.-> FLEET[FleetHubAdapter]
```

- 前端不可直接更改积分、价格、订单、设备状态。
- `packages/shared` 仅放共享 Schema 和类型，不维护第二份业务规则。
- `PrinterAdapter` 接口负责查询设备、提交/暂停/恢复/停止任务及状态变化，不暴露 MQTT 或 HTTP 细节。
- 排期、预约和安全放行属于 Scheduler 服务，不属于打印机适配器。
- Mock 模式禁止向任何真实打印机发起请求。真实适配器需额外配置、授权与管理开关。

## 3. API 草案，统一前缀 /api/v1

| 方法 / 端点 | 角色 | 作用 |
|---|---|---|
| POST `/auth/register` | Public | 仅学生注册/班级邀请 |
| POST `/auth/login`、`/auth/logout` | Public/All | 会话 |
| GET `/me` | All | 用户角色及班级 |
| GET `/wallet`、`/wallet/transactions` | Student | 本人积分与流水 |
| POST `/teacher/point-grants/preview` | Teacher | 发分前预览 |
| POST `/teacher/point-grants` | Teacher | 幂等单人/批量发分 |
| GET `/teacher/students` | Teacher | 授课班级学生 |
| GET `/models`、`/models/:id` | All | 模型浏览 |
| PATCH `/admin/models/:id` | Admin | 单模型编辑 |
| POST `/admin/models/bulk-price/preview` | Admin | 批量定价预览 |
| POST `/admin/models/bulk-price/commit` | Admin | 版本校验和批量确认 |
| POST `/seal-designs`、PATCH `/seal-designs/:id` | Student | 保存设计草稿 |
| POST `/quotes` | Student | 报价 |
| POST `/orders` | Student | 原子订单/积分冻结/预约 |
| POST `/orders/:id/cancel` | Owner/Admin | 合法取消和退款 |
| GET `/student/print-jobs` | Student | 本人打印任务 |
| GET `/admin/dashboard` | Admin | 聚合指标 |
| GET `/admin/print-jobs` | Admin | 全局队列 |
| POST `/admin/print-jobs/:id/reorder` | Admin | 队列调整 |
| POST `/admin/print-jobs/:id/bed-clearance` | Admin | 当前任务人工清台 |
| POST `/admin/print-jobs/:id/resolve` | Admin | 异常人工处理 |
| GET `/admin/printers` | Admin | Mock 设备 |
| POST `/admin/mock/control` | Admin, Demo Only | 故障注入和时间推进 |
| POST `/admin/mock/reset` | Admin, Demo Only | 重置数据 |
| GET `/events` | Authenticated | SSE 按权限订阅 |

## 4. 认证与防护

- 密码使用 argon2id 或等价安全哈希；即使是模拟账号也不存明文密码。
- HttpOnly、SameSite Cookie 会话；写接口 CSRF 防护、速率限制。
- 所有业务权限在服务端 RBAC + 班级和资源所有权校验。
- 演示账户快速切换只在 DEMO_MODE=true 可用，页面醒目标注 DEMO。
- 环境变量和未来的 Fleet Hub mTLS 私钥只在服务端，永不暴露浏览器。
- 输入、字体、SVG、上传文件大小和内容必须校验，阻止 XSS 和恶意文件。

## 5. 印章生成边界

规范化参数：`shape`、`shapeParams`、`text`、`engraving`、`sizeMm`、`layout`、`fontId`、`handleId`；2D 纸面印迹正向，3D 演示印面镜像。首版只保证 SVG 即时预览，缺字明确提示；不输出伪装为打印就绪的 STL/3MF。

后续开发真实印章时需要：已授权字体 → 字形轮廓 → 文字镜像 → 朱文/白文布尔几何 → 握柄/厚度/线宽校验 → STL/3MF → Bambu Studio 切片 → 实机试印。

## 6. Fleet Hub 后续接入

只保留 `FleetHubAdapter` 扩展契约；M5 才确认官方硬件/授权/固件/API 的实际可用性。真实自动打印须现场安全授权与实机验收，Mock 预检不能当作真正的安全检测。
