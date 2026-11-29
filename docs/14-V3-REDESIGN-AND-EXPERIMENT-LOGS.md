# 太悦印坊 · 产品架构收敛、实验数据记录与高级极简 UI/UX 改版设计方案

> **文档状态**：定型设计稿（待确认后切分支开发）  
> **审计基准**：`origin/main`（V2.1，`878f8ff`）  
> **参考输入**：《太悦印坊 · 数据埋点与 A/B 实验设计文档》、导师评审录音纪要、当前全栈代码审计

> [!WARNING]
> **工程前置提醒**：本地当前工作区停留在旧分支 `feat/tech-console-ui`（`409a1b5`，含 8 个未提交改动），而本文档所审计并基于的 V2.1 线上代码位于 `origin/main`（`878f8ff`）。正式开发前需先将当前未提交改动 `git stash` 保留，再基于 `origin/main` 切出新开发分支。

---

## 0. 核心改版目标

结合导师评审意见、埋点与 A/B 实验设计方案及现有代码审计，本次改版聚焦 **5 个核心目标**：

1. **TECH 后台去双状态**：彻底合并「技术员后台（`/tech/*`）」与「以技术员身份管理门店（`/a/*` + `.rootbar`）」两套割裂壳层，建立单壳分组控制台，并修复 `/tech/*` 下 WebSocket 断连问题。
2. **门店工作台合一且精确归因**：周老师（店长）与任课老师不再拆成两端，统一进入同一个极简「门店工作台」；**每人使用独立实名账号登录**，确保每一笔登分、兑换、发成品和埋点精确归因到具体老师（`actor_id` / `teacher_id`）。
3. **不确定/非核心模块全部可配置开关**：保留系统内登分，但把所有非核心或尚待门店验证的模块（排课、课包、跟进、新手练习、旧排版实验、门店数据页、老师端快录兴趣等）统一收敛到 TECH 后台「功能开关」，严格治理模块间强/弱依赖与优雅降级。
4. **新增 TECH 后台 Tab「实验数据记录（含建立数据基线）」**：围绕「积分兑换海报提升有效消课率」的 A/B 实验目的与分班上课结构，打造覆盖 **建立与锁定基线 → 周期消课录入 → 线下兴趣快录 → 护栏巡检与 DID 双重差分报告导出** 的完整录入分析工作台。
5. **UI/UX 极简化与高级感重塑**：压缩高频流程操作步数（如兑换下单由 4 步 8–11 次点击压至 1 屏 + 1 抽屉 3–4 次点击）；视觉全面告别低龄多邻国粗边撞色风，升级为「宣纸雅致 × 现代工艺感」设计语言，并配备全 GPU 合成层丝滑微动效与非阻塞视觉反馈。

---

## 1. 现状全栈审计发现（基于 `origin/main` V2.1）

| 审计维度 | 现状问题（代码级证据） | 业务与体验影响 |
|---|---|---|
| **TECH 双壳状态** | `TechShell`（`/tech/*`）与 `AdminShell`（`/a/*` + `.rootbar`）两套独立侧栏，靠「进入门店后台 / 回技术后台」来回切换 | 高频跨区操作心智割裂；`/tech/audit` 与 `/a/accounts?tab=audit` 入口重复；账户与新手引导分裂 |
| **实时推送断连 Bug** | `App.tsx` 中 `if (!isTechPath && ...)` 显式跳过 `/tech/*` 的 `connectRealtime()` | 技术员待在订单页无法实时收单，只能等 20–30 秒轮询，切到 `/a` 才恢复推送 |
| **门店两套端割裂** | 老师端 `/t/*`（固定手机窄栏 `.ty.phone`）与管理端 `/a/*`（桌面左侧栏 `.ty.adminshell`）完全分裂；管理端登分强塞 `.phone-embed` 模拟手机框 | iPad/PC 打开老师端缩成细长条；若门店共用店长端操作，无法分辨具体是哪位老师执行的操作 |
| **重型功能干扰主线** | 30+ 路由含排课、课包、跟进、8 个 `/practice/*` 隔离沙盒、4 套叠加新手引导组件 | 门店上手门槛高；导师明确指出“不能为了要埋点数据而毒害用户体验” |
| **高频路径步数冗余** | 兑换下单 `TeacherPrint` 强制 4 步跳页（选人→下一步→选模型→下一步→底座→下一步→选色确认→关全屏弹窗）；登分每次弹出全屏 `Feedback` 遮罩阻断连续操作 | 老师在课间 1 分钟内帮多个学生登分或兑换时操作拖沓、频繁被打断 |
| **视觉与门店调性冲突** | `styles.css` 通篇 `2px` 粗边框、`4px` 硬色块底部阴影（`0 4px 0`）、高饱和 5 色撞色、通篇 `font-weight: 800/900` | 偏儿童游戏风，与高档书法培训门店的品牌格调反差明显 |

---

## 2. 总体信息架构与页面层级设计

全站收敛为 **「2 个统一工作台 × 页面层级 ≤ 2 层」**，所有详情查看、参数配置与表单提交优先采用 **右侧滑出抽屉（桌面/iPad）/ 底部弹性抽屉（手机）** 完成，避免频繁整页跳转。

```mermaid
flowchart LR
    Login["统一登录页 /login"] --> Role{"按账号角色分流"}

    Role -->|"TEACHER / ADMIN (各自实名账号)"| Store["门店统一工作台 (响应式单壳)"]
    Role -->|"TECH (平台技术员)"| Tech["TECH 统一控制台 (合并单壳)"]

    Store --> S1["选品下单 (默认首页)"]
    Store --> S2["订单与发放"]
    Store --> S3["登分 (受 points 控制)"]
    Store --> S4["班级与学生"]
    Store --> S5["可开关扩展区 (排课/课包/跟进/数据)"]
    Store --> S6["店长专属 Tab (仅周老师: 图鉴定价/人员班级)"]

    Tech --> T1["生产交付 (打印订单 / 打印机与设置)"]
    Tech --> T2["门店运营 (商品图鉴 / 人员班级 / 已开模块)"]
    Tech --> T3["实验与数据 (实验数据记录 / 数据看板)"]
    Tech --> T4["平台治理 (功能开关 / 技术员账号 / 操作记录)"]
```

### 2.1 门店统一工作台（周老师 + 老师合一）
- **实名独立账号归因**：周老师和各位任课老师均使用各自实名账号登录，进入完全相同的界面布局；周老师账号带店长权限（`ADMIN`），在导航中多出 **「商品与定价」「人员与班级」** 两个管理 Tab。
- **公用设备防串人机制**：导航栏顶部常驻当前操作人标识（如 `当前操作：张老师`），提交下单/登分确认条回显经手老师姓名，并提供 1 步快捷切号入口，防止门店共用 iPad 导致操作归因错乱。
- **响应式单壳适配**：
  - 宽屏（桌面 / 横屏 iPad `>= 900px`）：左侧极简窄侧栏 + 主区自适应网格 + 右侧滑出抽屉；
  - 窄屏（手机 `< 900px`）：顶部轻栏 + 底部 3–4 个核心 Tab + 底部弹性抽屉。

### 2.2 TECH 统一控制台（彻底消除双状态）
- **移除双状态组件**：彻底删除 `AdminShell` 顶部的 `.rootbar`（“你正在以技术员身份管理门店 / 回技术后台”）及 `TechShell` 中的「进入门店后台」切换入口。
- **统一分组侧边栏**：
  - **生产交付**：`打印订单`（`/tech/orders`，带待处理角标）、`自动打印调度`（`/tech/print`，仅 `autoPrint=开` 显示）、`打印机与设置`（`/tech/printers`、`/tech/settings`）
  - **门店运营**：`今天`（`/a`）、`商品图鉴`（`/a/catalog`）、`人员与班级`（`/a/accounts`）、以及由功能开关启用的门店业务页（`学生`、`登分/积分`、`发成品`、`排课`、`课包`、`跟进`）
  - **实验与数据**：`实验数据记录`（`/tech/experiment-logs`，**核心新增**）、`数据看板`（`/a/data`）、`旧版课堂排版实验`（`/tech/experiments`，仅 `classroomExperiment=开` 显示）
  - **平台治理**：`功能开关`（`/tech/modules`，**核心新增**）、`技术员账号`（`/tech/accounts`）、`操作记录`（合并至 `/a/accounts?tab=audit`，旧 `/tech/audit` 自动重定向防 404）
- **修复实时连接**：`TECH` 在 `/tech/*` 与 `/a/*` 全路径保持 `connectRealtime()` 长连接，订单、状态与功能开关变更实时推送。

---

## 3. 核心操作流程极简重构

### 3.1 帮学生兑换下单（4 步向导 → 1 屏 + 1 抽屉）
- **原流程（8–11 次点击）**：`选学生 → 下一步 → 选把手 → 下一步 → 选底座 → 下一步 → 选颜色/数量 → 提交 → 关全屏弹窗`。
- **新流程（3–4 次点击）**：
  1. **顶部选人条**：进入「选品下单」页，顶部一行快捷选班/选学生（刚登过分的学生自动置顶高亮，免去整页选人步骤）；同时展示该学生可用积分与收藏的心愿目标。
  2. **实物图鉴墙**：主区高质感网格展示真实可 3D 打印成品照片、积分/贴纸标价、热门角标与收藏星标；支持一键筛选与搜索（保持前端静默埋点）。
  3. **右侧/底部定制抽屉**：点击任意模型立刻滑出抽屉，一屏完成：
     - 把手颜色色块点选；
     - 开关 **「定制专属姓名印章」**（受 `sealBase` 控制；开启后自动预填当前学生姓名 + 选择朱文/白文风格 + 实时动态落印预览）；
     - 底部固定主 CTA 按钮（`确认下单 · 消耗 XX 分` 或离线贴纸模式 `确认下单 · 线下核销 XX 贴纸`）。
  4. **非阻塞反馈**：点击提交后抽屉丝滑收起，底部浮出毛玻璃 Toast 提示已进入打印队列，不弹全屏遮罩，可立即为下一位学生操作。

### 3.2 老师登分（保留系统内登分，优化连续操作效率）
- 保留「登分」批量加分/扣分主页面（点选多名学生 + 分值预设 + 原因标签一键发放）。
- 在「班级与学生」列表中新增**行内快捷加分胶囊**（如 `+10`、`+20`），点选即刻生效。
- 取消提交后的全屏绿色遮罩弹窗，改为**学生余额数字平滑滚动上涨（Count-up）+ 底部 4 秒毛玻璃 Toast（内置「撤回」按钮）**，连续登分效率提升 3 倍。

### 3.3 TECH 接单打印与门店发成品
- **TECH「打印订单」**：订单卡片直接呈现实物缩略图、一句话摘要（造型 + 颜色 + 刻字内容）、主状态流转按钮（新订单：`开始打印`；打印中：`标记打好`），点击卡片空白处滑出右侧抽屉查看详细尺寸、下载 STL/3MF 模型、复制刻字参数或处理异常。
- **门店「订单与发放」**：合并原分散的订单进度、发成品与问题反馈，顶部按「待发放 / 制作中 / 已交付」分段胶囊筛选，待发放单 1 次点击完成交付确认。

---

## 4. TECH 后台「功能开关」系统与模块依赖治理

### 4.1 模块依赖关系图

```mermaid
flowchart TD
    Core["核心基座 (不可关闭): 账号分班学生 / 商品图鉴 / 兑换打印发放 / TECH实验记录"]

    Points["points: 系统内积分与登分"]
    Seal["sealBase: 印章底座定制"]
    Wish["wishlist: 学生收藏与心愿"]
    Sched["schedule: 排课与课堂点名"]
    Course["coursePackages: 课包与课时账本"]
    Follow["followups: 学生跟进与预警"]
    StoreData["storeAnalytics: 门店数据页"]
    Onboard["onboarding: 新手教程与练习"]
    AutoPrint["autoPrint: 自动连打印机"]
    OldExp["classroomExperiment: 旧课堂排版实验"]
    QuickInt["teacherQuickInterest: 老师1秒记兴趣"]

    Core --> Points
    Core --> Seal
    Core --> Wish
    Core --> Sched
    Core --> Course
    Core --> Follow
    Core --> StoreData
    Core --> Onboard
    Core --> AutoPrint
    Core --> QuickInt

    Sched ==>|"强依赖"| OldExp
    Points -.->|"弱依赖: 积分差额"| Wish
    Sched -.->|"弱依赖: 结课自动扣课"| Course
    Sched -.->|"弱依赖: 缺课预警"| Follow
    Course -.->|"弱依赖: 低课时预警"| Follow
    Points -.->|"弱依赖: 未登分预警"| Follow
    Sched -.->|"弱依赖: 课堂报表"| StoreData
    Points -.->|"弱依赖: 积分报表"| StoreData
```

### 4.2 11 个可开关模块规格与优雅降级规则

| 开关 Key | 模块名称 | 建议默认 | 依赖关系 | 关闭后的准确行为（前端 + 后端，历史数据不删） |
|---|---|---|---|---|
| `points` | 系统内积分与登分 | **开** | 无 | 隐藏登分/积分入口与流水；下单自动切换为「线下贴纸核销模式」（展示标价、不校验余额、不写扣款流水）；`wishlist` 隐藏“还差 N 分” |
| `sealBase` | 印章底座定制（刻字/字体） | **开** | 无 | 定制抽屉隐藏印章底座选项；隐藏字体管理；历史含底座订单照常展示 |
| `wishlist` | 学生收藏与心愿目标 | **开** | 弱依赖 `points` | 商城隐藏收藏/设为目标按钮；学生档案隐藏心愿条目；`points=关` 时仅记录收藏造型不计算分差 |
| `schedule` | 排课与课堂点名 | **关** | 无（`classroomExperiment` 强前置） | 隐藏排课/上课 Tab 及首页「今天的课」；**自动联动关闭** `classroomExperiment`；若 `coursePackages=开` 则退化为手动售课/手工核销 |
| `coursePackages` | 课包与课时账本 | **关** | 弱依赖 `schedule` | 隐藏课包 Tab 与学生课时余额；若 `schedule=开`，点名结课只记到课、**跳过自动扣课**（不弹缺课时提示）；实验消课率平滑切为人工台账录入 |
| `followups` | 学生跟进与预警 | **关** | 弱依赖 `schedule` / `coursePackages` / `points` | 隐藏跟进 Tab 及首页缺课预警卡；开启时仅渲染已开启数据源对应的预警项 |
| `storeAnalytics` | 门店经营数据页 | **关** | 弱依赖 `schedule` / `points` | 仅对门店隐藏数据页；**不影响前端自动埋点，不影响 TECH 后台分析与导出** |
| `onboarding` | 新手教程与隔离练习模式 | **关** | 弱依赖各业务模块 | 隐藏「帮助 / 重看教程」、不弹 `Welcome` 遮罩、`/practice/*` 重定向首页；开启时自动过滤已关闭模块的引导项 |
| `teacherQuickInterest` | 老师端「1 秒记兴趣」按钮 | **关** | 无 | 关闭时老师端零埋点录入负担，全由团队在 TECH 后台录入；开启后老师端浮现极简快捷录入按钮，直写同一实验事件表 |
| `classroomExperiment` | 旧版课堂排版实验 | **关** | **强依赖 `schedule`** | 隐藏旧排版实验入口，老师上课页不再拉取排版分组与上报曝光；`schedule=关` 时本项置灰锁定为关 |
| `autoPrint` | 自动连打印机（P2S 网关） | **关** | 仅 TECH 可见 | 映射现有 `printMode: MANUAL / AUTO`；关闭即手动打印模式，隐藏自动调度与网关断连警告条 |

### 4.3 开关治理与预设模板
- **配置存储与热生效**：写入 `settings` 表并记录 `audit_logs`；`/api/v1/auth/me` 下发 `modules` 对象；修改后由 `StoreHub` WebSocket 广播刷新，门店端无需重新登录实时生效。
- **前后端双守卫**：前端动态裁剪导航与路由重定向；后端对已关闭模块的门店写接口返回 `403 MODULE_DISABLED`，**TECH 后台历史查询、实验统计与导出永远放行**。
- **3 套一键预设（修改前预览差异再保存）**：
  - `海报实验起步版（推荐）`：开 `points` + `sealBase` + `wishlist`，其余门店重模块关闭；
  - `纯贴纸极简版`：仅开 `sealBase` + `wishlist`（关闭系统登分，切线下贴纸核销）；
  - `全功能教务版`：除 `classroomExperiment` 外业务模块全开。

---

## 5. 新增 Tab：「实验数据记录（含建立数据基线）」详细设计

紧扣《太悦印坊 · 数据埋点与 A/B 实验设计文档》的实验目的与门店「分班上课」结构：
- **实验假设路径**：`海报展示 → 产生兴趣 → 形成兑换目标 → 提高学习参与意愿 → 提高有效消课率`
- **北极星指标**：`有效消课率 = 实际有效消耗课时 ÷（期初可用课时 + 期间新增可用课时）× 100%`
- **评估方法**：双重差分（DID）描述性分析：`海报关联净变化 = (A 组干预期 − A 组基线期) − (B 组干预期 − B 组基线期)`，初步业务判断门槛 **+5 个百分点**。

### 5.1 页面结构（`/tech/experiment-logs`）
顶部为 **实验上下文选择栏**（切换实验 / 新建海报实验 / 显示当前状态：草稿 · 基线期 · 干预期 · 已结束 / 锁定学生数 / 数据完整率），下方通过丝滑滑动 Tab 切换 **4 个子模块**：

#### 子 Tab 1：建立数据基线（核心前置模块）
1. **实验与班级分组配对**：
   - 填写实验编号（如 `EXP-POSTER-01`）、实验名称、海报版本说明（如国风版/童趣版）；
   - 选择基线模式：`历史数据基线`（直接录入门店过去 4 周可靠台账）或 `实时观察基线`（设定 4 周基线期 + 4 周干预期起止日期）；
   - 按「分班上课」原则，分别选择 **A 组班级（展示海报）** 与 **B 组班级（无海报对照）**，并标注对应物理教室位置与学生年龄段，系统自动检测是否有学生在 A/B 组间跨班串组并预警。
2. **锁定参与实验学生名单（Cohort Snapshot）**：
   - 一键导入所选班级当前学生，同时支持批量粘贴/手工补录名单（兼容线下学生）；
   - 生成固定学生名单快照作为实验分母，后续新生插班或退班可标记状态，不污染原始口径。
3. **基线数据录入（支持「系统拉取 / 教室汇总 / 学生明细」三模式）**：
   - 若 `coursePackages` + `schedule` 开启，支持一键拉取系统历史课时与到课作为初值并允许核对修改；若未开，直接手工录入或按学生逐行填报自动求和；
   - 核心字段：`期初可用课时`、`基线期新增可用课时`、`基线期实际有效消耗课时`（实时算出 **基线有效消课率 %**）、`应到人次`、`实到人次`（实时算出 **基线到课率 %**）、`平均上课间隔（天）`（选填）；
   - 支持上传门店历史考勤表 / 贴纸本照片至 R2 作为原始凭证留档。
4. **自动基线平衡性检查 & 锁定基线**：
   - 自动比对 A 组与 B 组人数差、基线有效消课率差、基线到课率差；差值 ≤ 5 个百分点提示「基线均衡，可进入干预」，偏差较大时提示「存在基线差异，后续分析需依赖 DID 修正」；
   - 点击 **「锁定数据基线」** 固化基准值，后续任何修正必须填写原因并记入 `audit_logs`。

#### 子 Tab 2：周期消课与课时录入（干预期数据追踪）
- 按周或自定义周期录入 A/B 各班级的 `期初可用课时`、`新增可用课时`、`实际有效消耗课时`、`应到/实到人次`（同样支持一键从系统拉取 V2 课包数据，或上传门店线下考勤/贴纸本照片后手工核录）。
- 预留 **「AI 识别凭证预填」** 扩展位（后续可直接解析上传的贴纸本/签到表照片，自动填充表单行并由人工复核入库）。
- 录入后顶部卡片实时重算 **A/B 组最新有效消课率** 与 **DID 净变化**。

#### 子 Tab 3：线下兴趣与海报互动埋点（快捷连录）
- **关联维度（严格对齐埋点文档第 04 节）**：`实验 ID`、`班级（自动带出 A/B 分组，禁手改防错）`、`阶段（自动按日期判定基线/干预）`、`学生 ID（仅显示锁定名单，支持姓名/拼音搜索与多选）`、`教师 ID`、`发生时间`。
- **事件类型（7 项单选芯片）**：
  - `poster_view`（驻足看海报）
  - `poster_ask`（因海报主动提问）
  - `interest_express`（主动表达对印章/积分的兴趣 — A/B 组统一标准）
  - `goal_set`（明确说出想兑换的造型/设定目标）
  - `motivation_signal`（为攒积分主动练字/表现提升）
  - `parent_inquiry`（家长询问积分或印章活动）
  - `complaint_feedback`（学生/家长投诉或负面反馈）
- **防偏倚来源归因（默认强制选中 `UNKNOWN`）**：`UNKNOWN` 未知（默认） / `POSTER` 海报引发 / `PEER` 同学带动 / `TEACHER_MENTION` 老师提及 / `MALL_BROWSE` 商城浏览。
- **意向模型 / 自由词**：下拉关联现有 `models` 模型库，或输入未入库意向词（如「坦克」「奥特曼」），为后续模型库扩充提供依据；附现场备注。
- **2 秒连续快录**：勾选「提交后保留班级、老师与时间」，提交后仅清空学生选项，方便课后一次性快速录完多名学生。

#### 子 Tab 4：护栏巡检、DID 报告与 CSV 导出
- **护栏与执行巡检录入**：按课次/按日记录 A 组海报是否完好可见、B 组是否确认无海报串组污染、教师额外耗时（分钟/节）与负担感评分（1–5）、期间奖励/耗材成本（元）、交付异常或投诉摘要。
- **实时 A/B 对比与 DID 看板**：
  - 直观卡片展示：A 组（基线 → 干预，变化量）、B 组（基线 → 干预，变化量）、**DID 净变化（对照 +5pp 门槛）**、线下兴趣人数与兑换转化率、平均交付周期、教师额外耗时均值、数据完整率（已巡检课次 ÷ 应巡检课次），并附双教室探索性证据合规提示。
- **明细表与一键导出 CSV**：按类型/分组/阶段/班级/学生/日期筛选所有已录入记录，支持纠错编辑与**软删除作废（留审计日志）**；一键导出完整标准 CSV（含全部 7 个关联维度及 JSON 参数）。

### 5.2 数据库与 API 草案（独立迁移 `0042_poster_experiment_records.sql`）

不改动现有 `experiments`（旧课堂排版实验）和 `events`（匿名行为埋点），新增 5 张表（均带 `store_id` 隔离）：

| 表名 | 核心用途与关键字段 |
|---|---|
| `field_experiments` | 实验主表：`id, store_id, code, name, poster_variant, baseline_mode ('HISTORICAL'\|'LIVE'), baseline_start, baseline_end, intervention_start, intervention_end, baseline_locked_at, status ('DRAFT'\|'BASELINE'\|'INTERVENTION'\|'COMPLETED'), created_by, created_at` |
| `field_experiment_cohorts` | 班级分组表：`experiment_id, store_id, class_id, class_name, classroom_label, age_band, group_code ('A'\|'B'), teacher_id` |
| `field_experiment_participants` | 锁定学生快照表：`experiment_id, store_id, student_id, student_name, class_id, group_code, initial_credits, status ('LOCKED'\|'DROPPED'\|'LATE_JOIN'), locked_at` |
| `field_experiment_events` | 线下人工埋点事件表：`id, store_id, experiment_id, group_code, phase ('BASELINE'\|'INTERVENTION'), class_id, student_id, teacher_id, lesson_session_id, event_type, attribution_source ('UNKNOWN'\|'POSTER'\|'PEER'\|'TEACHER_MENTION'\|'MALL_BROWSE'), model_id, interest_keyword, params_json, note, occurred_at, recorded_by, voided_at, void_reason, created_at` |
| `field_experiment_snapshots` | 基线/周期消课与护栏巡检表：`id, store_id, experiment_id, kind ('BASELINE'\|'PERIOD_CREDIT'\|'GUARDRAIL'), group_code, phase, class_id, period_start, period_end, opening_credits, added_credits, consumed_credits, scheduled_attendances, actual_attendances, avg_gap_days, poster_intact, no_contamination, teacher_extra_minutes, workload_score, reward_cost_cents, complaint_count, data_source ('SYSTEM_PULL'\|'HISTORICAL_LEDGER'\|'MANUAL'), evidence_file_key, note, recorded_by, voided_at, created_at` |

**API 路由（挂载 `/api/v1/tech/experiment-logs/*`，`requireRole('TECH')`）**：
- `GET / POST / PATCH /experiments` — 实验建档、列表、状态流转
- `POST /experiments/:id/participants/lock` — 锁定参与实验学生快照与跨班串组检测
- `POST /experiments/:id/baseline/lock` — 基线平衡性校验与锁定基线（含审计修正接口）
- `GET /experiments/:id/system-metrics` — 在 `coursePackages`/`schedule` 开启时拉取真实系统消课与到课汇总
- `GET / POST / PATCH / DELETE /experiments/:id/events` — 线下兴趣事件批量快录、筛选、纠错与软作废
- `GET / POST / PATCH / DELETE /experiments/:id/snapshots` — 基线/周期消课与护栏巡检录入及凭证上传
- `GET /experiments/:id/summary` & `GET /experiments/:id/export` — 实时 DID 对比汇总与标准 CSV 导出

---

## 6. 高级感 UI 视觉系统与丝滑动效规范

### 6.1 视觉定位：「宣纸雅致 × Apple/Linear 现代工艺感」
兼顾**高端书法培训机构的文化气韵**与 **3D 打印定制的现代精密质感**，彻底移除通篇 `2px` 粗边框、`4px` 硬底边阴影、高饱和童趣 5 色撞色与全屏粗体 `800/900`。

### 6.2 核心 Design Tokens（CSS 变量规范）

```css
:root {
  /* 画布与表面：温润宣纸白 + 悬浮纯白 */
  --bg-canvas: #FAF9F6;
  --bg-surface: #FFFFFF;
  --bg-subtle: #F3F1EC;
  --bg-hover: #EFECE6;

  /* 墨色文字层级 */
  --ink-primary: #1C1917;
  --ink-secondary: #57534E;
  --ink-muted: #A8A29E;

  /* 唯一主品牌色：印泥朱砂红（克制点睛，占画面 <= 10%） */
  --brand-cinnabar: #C2352B;
  --brand-cinnabar-hover: #A82B22;
  --brand-cinnabar-soft: rgba(194, 53, 43, 0.08);

  /* 低饱和高级语义色 */
  --tone-jade: #1F7A4C;       /* 完成 / 在线 / 达标 */
  --tone-jade-soft: rgba(31, 122, 76, 0.09);
  --tone-amber: #B45309;      /* 积分 / 待办 / 预警 */
  --tone-amber-soft: rgba(180, 83, 9, 0.09);
  --tone-cobalt: #0369A1;     /* 打印中 / 进行中 */
  --tone-cobalt-soft: rgba(3, 105, 161, 0.09);

  /* 1px 极细暖墨描边 + 多层柔光环境阴影 */
  --border-hairline: rgba(28, 25, 23, 0.08);
  --border-strong: rgba(28, 25, 23, 0.16);
  --shadow-card: 0 1px 2px rgba(28, 25, 23, 0.04), 0 8px 24px -12px rgba(28, 25, 23, 0.08);
  --shadow-float: 0 4px 12px rgba(28, 25, 23, 0.06), 0 20px 44px -16px rgba(28, 25, 23, 0.16);

  /* 统一物理缓动与节奏 */
  --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
  --dur-press: 90ms;
  --dur-ui: 180ms;
  --dur-drawer: 260ms;
}
```

- **排版规范**：界面字重收敛为 `400 / 500 / 600`（主标题 `600` + `letter-spacing: -0.02em`）；所有积分、课时、消课率、DID 变化量、倒计时统一启用 `font-variant-numeric: tabular-nums`；印章预览区使用典雅篆/楷衬线字形；「印印熊」仅作为登录页和空状态的小尺寸精致点缀，不再出现在日常业务顶栏。

### 6.3 丝滑微动效与非阻塞反馈规范
所有动效严格只驱动 `transform` 和 `opacity`（GPU 合成层稳定 60/120fps），并全局响应 `@media (prefers-reduced-motion: reduce)`：

1. **触觉按压与悬停**：卡片与主按钮 hover 上浮 `-1px` + 柔光阴影展开（`180ms`）；按下微缩 `scale(0.97)`（`90ms`），释放平滑回弹。
2. **滑动 Tab 指示器（Sliding Pill）**：所有顶部 Tab、分段筛选与实验 4 子 Tab 采用弹性跟随滑块，消除生硬跳变。
3. **毛玻璃滑出抽屉**：模型定制、学生档案、订单详情统一使用右侧/底部弹性抽屉 + `backdrop-filter: blur(8px)` 轻遮罩，保留主区列表上下文。
4. **专属印章「落印」微动效**：输入刻字汉字或切换朱文/白文样式时，印章预览执行一次 `scale(1.06 → 0.98 → 1)` 的柔和落印回弹，强化专属定制的仪式感。
5. **非阻塞即时反馈**：用底部悬浮毛玻璃 Toast（内置描边 SVG 勾号绘制动画 + 4 秒一键「撤回」）取代全屏遮罩弹窗；登分和 DID 指标变化配合平滑数字滚动（Count-up）。
6. **微光骨架屏（Shimmer Skeleton）**：全站数据加载态统一使用与真实卡片等高的微光骨架屏，消除文字“加载中…”导致的高度跳动。

---

## 7. 门店沟通清单与分阶段落地计划

### 7.1 开工前可同步找周老师 / 博哥确认的 4 个问题
1. **历史基线数据源**：周老师能否提供两个实验班过去 4 周的考勤与剩余课时台账（有则直接历史建基线，无则走 4 周实时基线观察）？
2. **门店操作设备**：老师平时是用各自手机登录，还是前台共用一台 iPad？（决定是否把「顶部快捷切号」做到首页显眼位置。）
3. **海报定稿**：出 A2 尺寸「高端国风版」vs「活泼童趣版」给周老师二选一；同时确定上墙的 **4–6 个实测可稳定 3D 打印的真实模型** 与对应积分标价，并突出「**3D 打印**」与「**专属姓名印章**」两大核心卖点。
4. **线下交付周期（SLA）**：打印机不放门店后，学生下单后承诺几天内/下次上课前送到门店交付？

### 7.2 建议工程落地节奏（基于 `origin/main` 切新分支）

| 阶段 | 核心交付内容 | 验收标准 |
|---|---|---|
| **Phase 1：TECH 后台统一 + 功能开关体系** | 合并 TECH 双状态为单壳导航、修复 `/tech/*` WebSocket 实时推送、上线 `settings.modules` 11 开关 + 依赖联动 + 3 套预设 + 后端 `requireModule` 守卫 | TECH 全模块一屏可达、无 `.rootbar`；切换任意开关门店端热生效，关闭 `schedule` 自动级联关闭 `classroomExperiment`，历史数据完整可查 |
| **Phase 2：实验数据记录 Tab（含建立基线）** | 新增 D1 迁移 `0042`、`/api/v1/tech/experiment-logs/*` 全套 API、`/tech/experiment-logs` 4 子 Tab（建立与锁定基线、消课快照、2 秒兴趣快录、护栏巡检 & DID 对比导出） | 完整跑通「建实验 → 锁名单 → 建并锁基线 → 录干预期数据 → 自动算 DID → 导出 CSV」闭环，带后端单测 |
| **Phase 3：门店统一工作台 + 高级极简 UI/UX 重塑** | 合并周老师端与老师端为单响应式工作台（实名归因）、兑换下单压缩为「1 屏 + 1 抽屉」、全站切换宣纸高级 Design Tokens 与丝滑微动效反馈体系 | 桌面/iPad/手机均流畅美观；登分与下单零阻塞弹窗；所有单测、类型检查与端到端冒烟通过 |
