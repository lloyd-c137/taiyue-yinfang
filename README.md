# 太悦印坊 · Taiyue Seal Studio

> 面向书法教育机构的「学习积分 × 印章创作 × 3D 打印排期」平台。

**项目状态：** Product / Architecture Proposal V0.1 · 2026-11-05  
**本轮交付：** 方案与 Demo 验收规范；不包含已实现应用、真实打印机接入或正式商用授权。

## 核心体验

1. 教师向学生发放学习积分；学生余额和积分明细实时更新。
2. 学生浏览模型、用积分兑换或设计专属书法印章（形状、文字、朱文/白文、尺寸）。
3. 用户预览印迹和模拟 3D 效果，选择可用打印时段，提交订单并冻结积分。
4. 系统模拟预检、排队、自动分配 P2S、启动打印、进度与异常处理；完成后通知学生取件。
5. 管理员跨班级查看统计、修改模型价格（包括批量）、管理队列和模拟设备安全状态。

## 角色

| Student 学生 | Teacher 教师 | Admin 管理员 |
|---|---|---|
| 注册/登录、积分与流水、模型探索、印章设计、兑换、预约、取件 | 管理本人班级的学生、积分发放/撤销、奖励模板与记录 | 全局仪表盘、用户/班级/角色、模型/价格、积分审计、排期/设备、异常与系统配置 |

## 设计文档索引

- [01 产品需求 PRD](docs/01-PRD.md)
- [02 页面与交互流程](docs/02-UX-FLOWS.md)
- [03 领域模型与数据规则](docs/03-DOMAIN-AND-DATA.md)
- [04 技术架构与接口](docs/04-ARCHITECTURE.md)
- [05 排期、安全与打印状态机](docs/05-SCHEDULER-AND-SAFETY.md)
- [06 Demo 验收标准](docs/06-DEMO-ACCEPTANCE.md)
- [07 开发里程碑](docs/07-ROADMAP.md)
- [08 Codex 实施提示词](docs/08-CODEX-PROMPT.md)
- [09 决策、假设和风险](docs/09-DECISIONS.md)
- [模拟数据约定](data/demo-seed-spec.json)

## 推荐技术栈（Demo）

- Web：React + Vite + TypeScript + Tailwind CSS + shadcn/ui + React Router。
- API：Node.js + Fastify + TypeScript + Zod。
- 存储：SQLite + Drizzle ORM；单台电脑即可启动，刷新页面和切换账户后数据保持一致。
- 设计器：SVG 2D 印迹即时预览；3D 效果为明确标注的模拟预览，首版**不宣称产物已可打印**。
- 模拟器：后端单实例可推进的确定性 `MockPrinterAdapter`，支持自动/手动快进时间、故障注入、人工清台确认。
- 后续设备接入：通过 `PrinterAdapter` 扩展官方 Fleet Hub；不在首版集成设备证书或真实控制 API。

## 本轮工程边界

**必须具备：** 三角色联动、持久化模拟数据库、价格快照、积分账本、端到端可演示的排期与安全流程、种子账户、重置数据功能、可靠的错误/取消处理。

**不做：** 真正的切片、物理打印、摄像头、MakerWorld 非公开接口、AI 图片识别、支付、家长端、多校区 SaaS、自动判断平台是否清空。

## GitHub

私有仓库：`lloyd-c137/taiyue-yinfang`。本仓库存放产品及 Demo 技术方案，后续将在此基础上开发。