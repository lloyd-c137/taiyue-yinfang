# 太悦印坊 · Taiyue Seal Studio

> 书法培训机构的「学习积分 × 书法印章定制 × 3D 打印」一体化平台。每件作品由**玩具造型把手（必选）**和**印章底座（可选）**组成，卡槽连接、把手可换。老师登分；学生不登录，想兑换模型就找老师，老师用学生的积分代为兑换，**提交即扣分**。订单进入**技术员后台**（平台开发者），由技术员看详情、下载模型、手动打印（也可切换为门店网关直连 Bambu Lab P2S 自动打印），做好后由老师或管理员当面交给学生。把手库来自 MakerWorld 选品清单（491 个，按年级分档）。

**文档版本：** V1.0 生产设计规格 · 2026-11-13（取代 V0.1 Mock Demo 方案）
**当前阶段：** V1.3（人工打印 + 技术员后台、下单即扣分、学生档案、撤回登分、把手积分表、新手教程，见 [16](docs/16-V1.3-CORE-LOOP.md)）。V1.0 代码完成（前端、Workers 后端、门店网关、印章引擎），本地端到端测试全部通过；待在 Cloudflare 与门店 P2S 实机上验收（见下文「上线前还要做的」）。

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

## 四个身份（V1.3）

| 学生（不登录） | 老师 | 门店管理员 | 技术员（平台开发者） |
|---|---|---|---|
| 只是积分账户，没有密码、没有页面 | 登分（可撤回）、学生档案、帮学生兑换、取消、反馈问题、发成品 | 账号、班级、学生、积分（可撤回）、把手库与把手积分、计价规则、发成品、数据 | 技术员后台：接订单、下载模型、手动打印、重打/退分；调试（打印方式、打印机和网关、操作记录、技术员账号） |

老师和门店管理员的页面不出现任何打印、打印机信息；这些只在技术员后台。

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
| 09 | [决策、开放问题与风险](docs/09-DECISIONS.md) | D-001～D-028、待定问题、风险矩阵 |
| 10 | [门店网关](docs/10-STORE-GATEWAY.md) | 网关职责、协议、印章引擎移植、P2S 直连 |
| 11 | [部署与运维](docs/11-OPERATIONS.md) | 环境、发布、备份、监控、安全与隐私 |
| 12 | [易用性审计](docs/12-UX-AUDIT.md) | 零学习成本标准 U1–U10、逐页问题与修正 |
| 13 | [产品结构](docs/13-PRODUCT-STRUCTURE.md) | 玩具把手（必选）+ 印章底座（可选），卡槽互换、制造与定价 |
| 14 | [学生不登录与 MakerWorld 把手库](docs/14-TEACHER-ONLY-AND-MAKERWORLD.md) | V1.1：取消学生端、老师代办兑换、491 个模型导入与补文件流程 |
| 15 | [数据与埋点](docs/15-ANALYTICS.md) | V1.2：上课记录与间隔、兑换记录、商城热度角标、埋点事件、后台数据页 |
| 16 | [V1.3 核心闭环](docs/16-V1.3-CORE-LOOP.md) | 人工打印 + 技术员后台、下单即扣分、措辞规则、学生档案、撤回登分、把手积分表、新手教程 |
| — | [页面设计稿（画布）](https://claude.ai/artifact/1wwxFq2GzT5ZK17a7zFrDt) | V1.2：原则 + 产品结构图 + 设计语言 + 学生 10 页 + 老师 5 页 + 管理员 10 页 + 5 个可交互动效原型（生成器源码在 `design/canvas-generator/`）。V1.1 起学生页面已取消，设计稿中的学生页仅作参考 |
| — | [MakerWorld 选品清单](data/makerworld-models.csv) | 把手库的 491 个模型；`scripts/gen_makerworld_migration.py` 生成迁移 0012 |
| — | [上线初始配置](data/initial-config.json) | 门店、打印机、价格规则、取件设置的初始值 |
| — | [预发环境演示数据](data/demo-seed-spec.json) | 仅 staging 使用的虚构数据规格 |

## 技术栈

- **前端：** React 19 + Vite + TypeScript + React Router + TanStack Query + Tailwind CSS；自建多邻国式组件库（不依赖 shadcn 默认外观）；Workers Static Assets 托管。
- **API：** Cloudflare Workers + Hono + Zod；Drizzle ORM（D1 方言）；会话 Cookie 鉴权。
- **数据：** D1（业务数据，单一可信来源）、R2（文件）、Durable Objects（实时推送、网关连接、按打印机串行化指令）、Queues（异步任务）、Cron Triggers（超时巡检、对账、清理）。
- **门店网关：** Python 3.13；复用印章工坊引擎（Pillow / shapely / manifold3d / trimesh）；Bambu Studio CLI 切片；paho-mqtt + ftplib(FTPS) 直连 P2S；systemd 常驻 + 本地 SQLite 发件箱。

## 本期边界

**做：** 上述 24 项功能与印章设计器全部上线；印章设计器与真实 STL 生成；P2S 局域网自动下发、进度回传、暂停/继续/停止；积分账本；审计；生产部署、备份与监控。

**不做：** 真钱支付（只用积分）、家长端、多门店 SaaS、摄像头 AI 判定清台、手写字转字形、MakerWorld 自动下载（清单只导入名称和链接，文件由管理员手动下载上传）、微信/短信推送（预留接口，见 09 开放问题）。

## 仓库

私有仓库 `lloyd-c137/taiyue-yinfang`。印章引擎源码来自「印章工坊 · 篆书快接版」，开发阶段将并入 `gateway/stamp_engine/`。

## 代码结构

```text
apps/web        React 前端（老师 / 管理员两端，多邻国式交互；学生不登录）
apps/api        Cloudflare Worker：Hono API、StoreHub Durable Object、Cron
packages/shared 前后端共用：状态机、价格计算、印章版式、请求校验
db/migrations   D1 结构与约束
gateway         门店网关（Python）：印章引擎、把手卡扣、切片、P2S 局域网 / 模拟驱动
scripts         dev-reset.sh、e2e.py（接口端到端）、ui_smoke.py（浏览器端到端）
design          设计画布生成器
```

## 本地运行

```bash
pnpm install
pip install -r gateway/requirements.txt
pnpm build                       # 构建前端到 apps/web/dist
scripts/dev-reset.sh             # 清空本地 D1/R2，迁移，启动 Worker（http://localhost:8787）
python3 scripts/e2e.py --keep-gateway   # 建管理员/班级/学生、给一个清单模型补文件、模拟打印机并跑接口检查，留下一个模拟网关
python3 scripts/ui_smoke.py      # 用 Chrome 走三端主流程，截图在 test-results/ui/
```

本地管理员：`admin` / `admin-pass-123`（二次验证密钥在 `.e2e-admin-totp`）；本地技术员：`dev1` / `tech-pass-1234`（密钥在 `.e2e-tech-totp`，打开 `/tech`）。前端热更新开发用 `pnpm dev:web`（代理到 8787）。

## 测试

| 命令 | 内容 |
|---|---|
| `pnpm --filter @taiyue/shared test` | 状态机、价格、印章版式单测 |
| `pnpm -r typecheck` | 前端、API、共享包类型检查 |
| `cd gateway && python3 -m pytest tests` | 印章引擎、白文、缺字、把手卡扣、同盘排版（32 项） |
| `scripts/e2e.py` | 接口端到端 118 项（自动模式：真实网关 + 模拟 P2S；人工模式：技术员订单全流程、下单即扣分、撤回登分、学生档案、批量调价、身份隔离） |
| `scripts/ui_smoke.py` | 浏览器端到端 48 项（三个身份的新手教程、登分/撤回、帮兑换、技术员订单、管理员页面不出现「打印」、把手积分表） |

## 部署到 Cloudflare

1. `wrangler d1 create taiyue-prod`、`wrangler r2 bucket create taiyue-files`，把 D1 的 id 填进 `apps/api/wrangler.jsonc` 的 production 段。
2. `wrangler secret put DATA_KEY --env production`（32 字节随机数 base64：`head -c 32 /dev/urandom | base64`）；`wrangler secret put SETUP_TOKEN --env production`。
3. `pnpm --filter @taiyue/api exec wrangler d1 migrations apply DB --env production --remote`
4. `pnpm deploy:production`
5. 建第一个技术员（平台开发者）：`curl -X POST https://<域名>/api/v1/auth/setup-tech -H 'content-type: application/json' -d '{"token":"<SETUP_TOKEN>","login":"dev1","displayName":"开发者","password":"<至少10位>"}'`；之后的技术员在技术员后台里加。
6. 打开网站前先建第一个管理员：`curl -X POST https://<域名>/api/v1/auth/setup -H 'content-type: application/json' -d '{"token":"<SETUP_TOKEN>","login":"admin","displayName":"管理员","password":"<至少10位>"}'`，然后删除 SETUP_TOKEN secret。
7. 管理员登录 → 绑定手机验证器 → 按「今天」上的开店清单建班、加老师和学生、补把手文件。（只有要自动打印时：技术员后台「打印机和网关」生成网关令牌 → 在门店电脑运行 `sudo gateway/deploy/install.sh <令牌> https://<域名>` → 加打印机，再在「打印设置」切到自动。）

## 上线前还要做的（本地无法验证）

- **P2S 实机联调**：`gateway/taiyue_gateway/printers/p2s_lan.py` 按公开的局域网协议编写，尚未连真机；需要在开发者模式下抓包核对打印指令字段与料槽映射。
- **切片**：安装固定版本 Bambu Studio，放入实机验证过的机器/工艺/耗材配置；没配置切片器时网关只能驱动模拟打印机。
- **QD18-v1 试印**：三档配合偏置试印、50 次装卸测试，选定值写入设置。
- **给把手库补文件**：491 个 MakerWorld 模型导入后都是「缺文件」，老师那边看不到；管理员在「模型和价格 → 把手」逐个下载、上传（带照片）后才会出现。很多是完整玩具或多零件，底部不平的会被检查拦下，需要换文件或下架。
- **在 Cloudflare 上跑一遍**：本地用 wrangler 的本地模式（workerd + 本地 D1/R2/DO）测试，云端环境需再跑一次 `e2e.py --api https://<预发域名>`。
