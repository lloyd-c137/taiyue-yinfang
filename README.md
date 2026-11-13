# 太悦印坊 · Taiyue Seal Studio

> 书法培训机构的「学习积分 × 书法印章定制 × 3D 打印」一体化平台。每件作品由**玩具造型把手（必选）**和**印章底座（可选）**组成，卡槽连接、把手可换。老师登分、学生用积分换打印，系统自动生成可打印的印章模型，经门店网关直连 Bambu Lab P2S 打印，完成后凭取件码领取。

**文档版本：** V1.0 生产设计规格 · 2026-11-13（取代 V0.1 Mock Demo 方案）
**当前阶段：** M0 设计评审。本轮交付设计文档与高保真页面设计稿，评审通过后按 [07 路线图](docs/07-ROADMAP.md) 开发。

## 一句话架构

```text
浏览器 (React SPA，多邻国式界面)
   │ HTTPS / WebSocket
Cloudflare Workers ── D1 (业务数据) ── R2 (模型/字体/STL/封面) ── Durable Objects (实时 + 网关连接) ── Queues/Cron
   │ 网关主动出站 WebSocket (TLS)
门店网关 (店内常开的小主机，Python)
   ├─ 印章引擎：复用「印章工坊」core.py / quickconnect.py 生成 STL + 校样 PNG
   ├─ 切片：Bambu Studio CLI → .gcode.3mf
   └─ 打印机：局域网 MQTT(8883/TLS) + FTPS(990) ── Bambu Lab P2S（LAN Only + Developer Mode）
```

## 三个角色

| 学生 | 老师 | 管理员 |
|---|---|---|
| 登录、看积分与明细、逛模型库、设计印章、提交打印申请、看进度、取消打印、凭取件码取件 | 登录、找学生、登分（增减积分）、替学生创建打印任务、看进度、反馈打印问题、确认取件 | 登录、账号管理、模型上传、价格与积分规则、积分管理、任务调度与启动打印、打印机管理、异常处理、取件核销、数据看板 |

完整功能清单（需求中的 24 项 + 印章设计器，逐项带验收标准）见 [01 PRD](docs/01-PRD.md)。

## 文档索引

| # | 文档 | 内容 |
|---|---|---|
| 01 | [产品需求 PRD](docs/01-PRD.md) | 产品定义、24 项功能 + 印章设计器、业务规则 |
| 02 | [页面、交互与视觉规范](docs/02-UX-FLOWS.md) | 路由表、逐页说明、多邻国式设计语言与组件规范 |
| 03 | [领域模型与数据](docs/03-DOMAIN-AND-DATA.md) | D1 表结构、积分账本、状态机、一致性规则 |
| 04 | [技术架构与 API](docs/04-ARCHITECTURE.md) | Cloudflare 部署拓扑、模块边界、REST/WS 接口 |
| 05 | [打印流水线、调度与安全](docs/05-SCHEDULER-AND-SAFETY.md) | 任务全流程、启动前检查、清台、异常与恢复 |
| 06 | [验收标准](docs/06-ACCEPTANCE.md) | 端到端场景、非功能指标、上线检查单 |
| 07 | [开发路线图](docs/07-ROADMAP.md) | M0–M6 里程碑与关卡 |
| 08 | [开发任务提示词](docs/08-CODEX-PROMPT.md) | 交给工程师 / AI 编码代理的实现指令 |
| 09 | [决策、开放问题与风险](docs/09-DECISIONS.md) | D-001～D-024、待定问题、风险矩阵 |
| 10 | [门店网关](docs/10-STORE-GATEWAY.md) | 网关职责、协议、印章引擎移植、P2S 直连 |
| 11 | [部署与运维](docs/11-OPERATIONS.md) | 环境、发布、备份、监控、安全与隐私 |
| 12 | [易用性审计](docs/12-UX-AUDIT.md) | 零学习成本标准 U1–U10、逐页问题与修正 |
| 13 | [产品结构](docs/13-PRODUCT-STRUCTURE.md) | 玩具把手（必选）+ 印章底座（可选），卡槽互换、制造与定价 |
| — | [页面设计稿（画布）](https://claude.ai/artifact/1wwxFq2GzT5ZK17a7zFrDt) | V1.2：原则 + 产品结构图 + 设计语言 + 学生 10 页 + 老师 5 页 + 管理员 10 页 + 5 个可交互动效原型（生成器源码在 `design/canvas-generator/`） |
| — | [上线初始配置](data/initial-config.json) | 门店、打印机、价格规则、取件设置的初始值 |
| — | [预发环境演示数据](data/demo-seed-spec.json) | 仅 staging 使用的虚构数据规格 |

## 技术栈

- **前端：** React 19 + Vite + TypeScript + React Router + TanStack Query + Tailwind CSS；自建多邻国式组件库（不依赖 shadcn 默认外观）；Workers Static Assets 托管。
- **API：** Cloudflare Workers + Hono + Zod；Drizzle ORM（D1 方言）；会话 Cookie 鉴权。
- **数据：** D1（业务数据，单一可信来源）、R2（文件）、Durable Objects（实时推送、网关连接、按打印机串行化指令）、Queues（异步任务）、Cron Triggers（超时巡检、对账、清理）。
- **门店网关：** Python 3.13；复用印章工坊引擎（Pillow / shapely / manifold3d / trimesh）；Bambu Studio CLI 切片；paho-mqtt + ftplib(FTPS) 直连 P2S；systemd 常驻 + 本地 SQLite 发件箱。

## 本期边界

**做：** 上述 24 项功能与印章设计器全部上线；印章设计器与真实 STL 生成；P2S 局域网自动下发、进度回传、暂停/继续/停止；积分账本；审计；生产部署、备份与监控。

**不做：** 真钱支付（只用积分）、家长端、多门店 SaaS、摄像头 AI 判定清台、手写字转字形、MakerWorld 抓取、微信/短信推送（预留接口，见 09 开放问题）。

## 仓库

私有仓库 `lloyd-c137/taiyue-yinfang`。印章引擎源码来自「印章工坊 · 篆书快接版」，开发阶段将并入 `gateway/stamp_engine/`。
