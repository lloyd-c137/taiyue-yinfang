# 05 · 打印流水线、调度与安全

## 1. 全流程

```mermaid
sequenceDiagram
 participant U as 学生/老师
 participant W as Worker+D1
 participant H as StoreHub(DO)
 participant G as 门店网关
 participant P as P2S
 U->>W: POST /tasks (冻结积分)
 W->>W: QUEUED (或 PENDING_REVIEW → 审核通过)
 W->>H: 通知网关有待准备任务
 H->>G: prepare(task, 快照, 产物上传URL)
 G->>G: 生成STL+校样(印章) / 取模型源文件
 G->>G: Bambu Studio CLI 切片 → .gcode.3mf
 G->>W: 上传产物到R2，回报 prepared(克重/时长/sha256)
 W->>W: READY
 Note over U,W: 管理员在调度页选任务+打印机
 U->>W: POST /admin/dispatch/start (清台确认)
 W->>W: PrinterLock 串行：全部检查通过 → STARTING，打印机 RESERVED
 W->>H: start 指令(带 commandId)
 H->>G: start
 G->>P: FTPS 上传 .gcode.3mf，校验大小
 G->>P: MQTT project_file 打印指令
 P-->>G: push_status: RUNNING
 G-->>H: started(commandId)
 H-->>W: PRINTING + CAPTURE 扣分 + 记录开始时间
 loop 每 2–5 秒
  P-->>G: 进度/层数/剩余时间/HMS
  G-->>H: telemetry
  H-->>U: 进度推送
 end
 P-->>G: FINISH
 G-->>W: COMPLETED，生成取件码，打印机 NEEDS_BED_CLEAR
 W-->>U: 通知「可以取件啦」
```

## 2. 准备阶段（QUEUED → PREPARING → READY）

- 网关在线且空闲时自动领取 `QUEUED` 任务（按 `queue_priority DESC, created_at ASC`），一次并发 1～2 个准备作业（可配）。
- **印章任务**：网关用快照中的 `design_json` + 字体文件运行引擎：`validate` → `stamp_mesh`（镜像）→ 有把手则同盘加入所选把手 STL → 生成 1600 px 校样 PNG。
- **模型任务**：直接使用该模型 `model_profiles.sliced_r2_key`（上传校验时已切好）；数量 > 1 时重新排布切片。
- 切片：Bambu Studio CLI，使用门店维护的 P2S 机器/工艺/耗材配置（版本化存 R2）；输出 `.gcode.3mf`，记录 SHA-256、克重、时长。
- 失败（缺字、几何不封闭、切片崩溃）→ `EXCEPTION`，`failure_code` 写明原因，积分仍冻结，等待管理员处理。
- 准备超过 15 分钟无回报 → Cron 标记为 `EXCEPTION(PREPARE_TIMEOUT)`。

## 3. 启动前检查（全部通过才允许 STARTING）

| # | 检查项 | 判定依据 | 不通过时 |
|---|---|---|---|
| 1 | 网关在线 | `gateways.last_seen_at` < 30 s | 红叉，提示检查网关电源/网络 |
| 2 | 打印机空闲 | `printers.status = IDLE` 且非维护 | 红叉 |
| 3 | 遥测新鲜 | `last_telemetry_at` < 10 s | 红叉，提示网关与打印机局域网连接 |
| 4 | 无故障码 | 最新遥测 HMS 列表中无严重级告警 | 红叉，列出故障码与说明 |
| 5 | 料盘匹配 | AMS 中存在与任务材料、颜色一致的料盘且余量非空；无 AMS 时外挂料盘类型匹配 | 黄/红：可换料后重新检查，或在面板中手动指定槽位 |
| 6 | 产物就绪 | `artifact_r2_key` 存在，SHA-256 与网关本地缓存一致 | 红叉，可「重新准备」 |
| 7 | 打印机型号匹配 | 产物切片机型 = 该打印机型号 | 红叉 |
| 8 | **平台已清空** | 管理员在本次启动操作中勾选「我已亲自确认打印平台清空」；系统同时要求打印机不处于 `NEEDS_BED_CLEAR` | 按钮不可点 |
| 9 | 任务仍有效 | 任务 `READY`、无取消申请、revision 未变 | 409，刷新 |

检查结果计算出快照哈希，`/admin/dispatch/start` 必须带上同一哈希；服务端在 `PrinterLock` 内**重新检查一遍**，不信任前端结果。

## 4. 启动的严格语义

1. `PrinterLock`（每台打印机一个 Durable Object）串行处理启动请求。
2. 在一个 D1 batch 中：任务 `READY → STARTING`（条件更新 revision）、打印机 `IDLE → RESERVED` 且 `current_task_id = task`（条件更新 + UNIQUE）、写 `gateway_commands(type=start)`、写审计。任一失败整批回滚。
3. 经 StoreHub 下发 `start` 指令（带 `commandId`）。网关先 FTPS 上传并核对文件大小，再发 MQTT 打印指令。
4. **只有**网关回报打印机遥测进入运行态（`gcode_state = RUNNING` 且任务名匹配），任务才进入 `PRINTING`，同一 batch 执行 `CAPTURE` 扣分并记录 `started_at`。
5. 120 秒内无运行回报：任务 `EXCEPTION(START_TIMEOUT)`，打印机标 `ERROR` 待人工确认。**系统绝不自动重发启动指令**——状态未知时盲目重发可能在有残留物的平台上二次开打。
6. 网关断线重连后先上报所有打印机真实状态，Worker 对账：运行中的任务按真实状态恢复；无法判定的进入人工处理。

## 5. 打印中操作

- 暂停 / 继续 / 停止：管理员发起，二次确认，经同一指令通道下发；停止后任务 `EXCEPTION(STOPPED_BY_ADMIN)`。
- 学生/老师「取消」打印中任务 → 只登记取消申请，管理员在异常/待办里决定「停止并退分」或「继续打印并驳回申请」。
- 打印机 HMS 严重告警或打印失败状态 → 任务 `EXCEPTION`，附故障码、发生层数、进度。

## 6. 完成与清台

- 回报 `FINISH`：任务 `COMPLETED`，生成取件码，通知学生与提交老师；打印机进入 `NEEDS_BED_CLEAR`。
- 工作人员取下成品、清理平台后，在打印机卡片点「已清台」→ 打印机回到 `IDLE`。**清台确认按次有效，不能跨任务继承**；启动时第 8 项检查再次人工确认。
- 失败任务同样要求清台后才能分配下一单。

## 7. 异常处理（A-08）

| 处理方式 | 数据动作 |
|---|---|
| 重新打印 | 原任务 `CLOSED(resolution=REPRINTED)`；新建任务 `reprint_of=原任务`，`points_total=0`，跳过审核直接 `QUEUED`；原任务若未 CAPTURE 则先 RELEASE |
| 退回积分 | 未扣：RELEASE；已扣：REFUND（每任务至多一次）；任务 `CLOSED(REFUNDED)` |
| 关闭任务 | 填理由；未扣则 CAPTURE（成品已交付等情况）或 RELEASE 由管理员选择；任务 `CLOSED(CLOSED)` |

所有处理写审计并通知学生与提交老师；关联问题工单同步 `RESOLVED`。

## 8. 安全制度（技术之外，上线前门店须签字确认）

1. 打印机放置在通风、远离易燃物处，配灭火器；打印期间营业时间内有人值守，非营业时间不启动新任务（系统设置「允许启动时段」，默认 9:00–20:00）。
2. 每次启动前由在场工作人员目视确认平台清空、无异物、喷嘴无残料。
3. 打印机固件与网关定期更新前先在 staging 验证。
4. 开发者模式会关闭 Bambu 云端与 Bambu Handy 远程控制，且 Bambu 官方对开发者模式下的使用不提供技术支持；门店需知情同意（见 09 风险）。
