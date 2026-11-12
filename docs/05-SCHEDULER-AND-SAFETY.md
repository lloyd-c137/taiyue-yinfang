# 05 · 真实设备排期、安全与状态机

## 设备不可用时
尚未获得可用的 P2S/Fleet Hub 授权接口、硬件凭据、LAN 网关、切片文件和现场测试结果时：
- 不创建可执行的 PRINTING 状态，不自动出现在打印队列，不扣减或冻结积分。
- 学生可以浏览、保存设计；订单提交按钮必须服务端强制拒绝（例如 503 DEVICE_NOT_READY），不能只在前端变灰。
- 管理员只可看到真实设备“未配置/未连接”；不得有创建虚拟打印机按钮。

## 真实打印最小流程
1. 学生取得有效报价；订单校验真实机器能力、已授权的可打印 gcode.3mf、窗口容量和积分。
2. 事务冻结积分并建立不可变订单快照和待处理任务。
3. Gateway 获取已授权任务并核对具体设备、文件 hash、状态和有效安全检查。
4. **本单、本设备、本次作业**的现场工作人员清台确认，必须是新鲜且在有效期内；物理安全项不满足时禁止启动。
5. 按设备接口提交真实任务，仅确认接受；接收到新鲜的设备 RUNNING 回报后才能核销积分并标记 PRINTING。
6. 仅收到实际完成回报才标记 COMPLETED；工作人员取出成品、再次清理平台，之后设备才可接下一单。
7. 断联、超时、未知回执进入 NEEDS_RECONCILIATION，并停止派发，等待真实设备对账或人工核实。

## 状态约束
订单：DRAFT → RESERVED → IN_PRODUCTION → READY_FOR_PICKUP → COLLECTED；取消/失败/退款是独立、受约束的转移。
作业：QUEUED → WAITING_WINDOW → PRECHECK → READY → DISPATCHING → PRINTING → COMPLETED；另有 BLOCKED、UNKNOWN、PAUSED、FAILED、CANCELLED。
打印机：UNCONFIGURED、OFFLINE、IDLE、RESERVED、RUNNING、PAUSED、WAITING_BED_CLEAR、ERROR。

严禁任意写状态、同设备双开、清台确认跨任务复用、失败自动无限重试、未知结果下二次下发启动指令。

## 官方接入条件
Fleet Hub 面向授权机构/企业，要求实际设备、开发者授权、客户端证书与 LAN 访问；P2S 机型和固件要按最新兼容矩阵核对。真实打印还必须有有效可切片文件，而不只是 SVG 预览。

**部署门禁：** 在真实设备成功、失败、断电、断线、重复请求、人工清台和恢复场景通过现场验收前，打印提交保持关闭。不能拿人工假定进度代替硬件回执。
