# 05 · 打印调度、预检与安全状态机

## 1. 三类状态独立

**OrderStatus：** PENDING → RESERVED → IN_PRODUCTION → READY_FOR_PICKUP → COLLECTED；允许 CANCELLED、REFUNDED、FAILED。

**PrintJobStatus：** QUEUED → WAITING_WINDOW → PRECHECK → BLOCKED | READY → STARTING → PRINTING → COMPLETED；同时处理 PAUSED、FAILED、CANCELLED。BLOCKED 必须重新预检后才能 READY，FAILED 不能无限自动重试。

**PrinterStatus：** OFFLINE | IDLE | RESERVED | PREPARING | RUNNING | PAUSED | WAITING_BED_CLEAR | ERROR | MAINTENANCE。

必须使用显式允许的迁移表，禁止任何 API 任意写状态枚举。

## 2. 预约和队列

- 学生选择期望时间窗口或「下一可用」；系统估算开始/结束时间，不承诺精确启机。
- 单设备时段不可重复占用；容量不足给出替代窗口。
- 默认调度优先级为预约窗口开始时间、管理员优先级、提交时间的稳定排序；管理员调整优先级需审计。
- 使用服务端虚拟时钟推进 Demo，以几分钟演示数小时排队过程。

## 3. 启动前全部必须满足的检查

| 条件 | Demo 处理 | 真实机要求 |
|---|---|---|
| 设备在线且空闲 | 模拟状态 | 真实且新鲜的遥测 |
| 平台已清空 | **工作人员确认当前任务清台** | 禁止凭未验证 AI 自动判定 |
| 无致命故障 | 可注入的模拟条件 | 真实告警和硬性阻断 |
| 耗材/切片配置匹配 | 模拟检查 | 配置和实机校验 |
| 打印文件可用 | 模拟检查 | 切片、校验和、机型验证 |
| 允许自动运行 | 管理开关 + 当前操作者确认 | 店铺消防/通风/值守制度 |
| 预检结果有效 | task-bound 检查、有效期 | 断线/重启/异常必须失效 |

**任意条件失败：转为 BLOCKED，不得启动。** Demo 中“模拟安全检查”必须明确标注，不能声称来自 P2S 传感器。

## 4. 自动启动的严格语义

1. 预约时间窗到达，调度器选中合法的排队任务。
2. 对该任务完成全部预检，并核对当前任务人工清台确认仍在有效期内。
3. 通过数据库条件更新抢占设备 IDLE → RESERVED，避免并发双开。
4. 调用 MockPrinterAdapter.start(job)，接收 accepted 才进入 STARTING。
5. 仅收到设备模拟器 RUNNING 回报，才允许任务进入 PRINTING 并扣除冻结积分。
6. 若超时/断联，进入未知或阻断状态等待人工处理，不能盲目重发开始命令。
7. 打印结束后设备变为 WAITING_BED_CLEAR，在作品取走并清台前禁止启动下一单。

## 5. 模拟器控制面板

- `tick(virtualSeconds)`：推进虚拟时间，更新进度、队列和状态。
- `setCondition(name, true|false)`：切换网络/材料/安全等**模拟**条件。
- `confirmBedClear(jobId, operatorId)`：指定本任务、记录操作人和时间的清台确认。
- `injectFault(jobId, kind)`：脱机、材料不足、故障、取消。
- `pause/resume/stop`：只执行允许的模拟状态迁移。
- `reset()`：重置确定性的用户、模型、积分、时间、任务和通知。

## 6. 取消、故障、恢复

- 启动前取消：释放冻结积分，取消预约/队列，不保留孤儿任务。
- 开始后失败：停止模拟进度，写异常及通知，按 Demo 规则全额退款，一次且仅一次。
- 服务重启：对账未完成任务并恢复模拟器；STARTING 的未知结果不可盲目认定 FAILED 或自动再次启动。
- 所有管理员异常介入写入审计日志。
