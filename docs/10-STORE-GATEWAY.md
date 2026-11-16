# 10 · 门店网关（Store Gateway）

## 1. 职责

| 职责 | 说明 |
|---|---|
| 连接云端 | 主动出站 WSS 连接门店 StoreHub；门店无需公网 IP 或端口映射 |
| 印章生成 | 运行印章工坊引擎：校验设计、生成镜像 STL、校样 PNG、快接把手 |
| 切片 | Bambu Studio CLI 生成 `.gcode.3mf`，回报克重与时长 |
| 模型校验 | 新上传模型：读取尺寸、封闭性、试切片、推算单盘最大数量 |
| 打印机控制 | P2S 局域网 MQTT 订阅状态、FTPS 上传文件、下发打印/暂停/继续/停止 |
| 遥测上报 | 状态、进度、层数、剩余时间、温度、AMS 料盘、HMS 故障码 |

网关**不做业务决策**：是否允许启动、扣不扣分都由 Worker 决定；网关只执行带签名指令并如实回报。

## 2. 运行环境

- 硬件：x86-64 迷你主机（≥ 4 核、8 GB 内存、128 GB SSD），有线接入与打印机同一局域网；UPS 推荐。
- 系统：Ubuntu 24.04 LTS；网关以 systemd 服务 `taiyue-gateway` 运行，专用低权限用户。
- 依赖：Python 3.13 虚拟环境（Pillow、numpy、shapely≥2、trimesh、mapbox-earcut、manifold3d、paho-mqtt、websockets、httpx）；Bambu Studio（固定版本 AppImage，headless 运行）。
- 本地数据：`/var/lib/taiyue-gateway/`（SQLite 发件箱、字体缓存、切片配置、产物缓存，按 LRU 清理至 20 GB）。
- 更新：网关启动时上报版本；新版本以签名包发布到 R2，管理员在后台点击「更新网关」后网关下载、校验签名、重启；失败自动回滚。

## 3. 与云端的协议

WebSocket 文本帧，JSON；每条消息带 `id`（ULID）、`type`、`ts`。云端指令另带 `commandId` 与 HMAC 签名（网关令牌派生密钥），网关拒绝签名不符或过期（> 60 s）指令。

### 云 → 网关

| type | 内容 | 网关动作 |
|---|---|---|
| `hello.ok` | 门店配置、打印机列表（含解密后的访问码）、切片配置版本 | 建立打印机连接 |
| `task.prepare` | taskId、快照、字体 ID 列表、产物上传 URL | 生成/切片后上传，回 `task.prepared` 或 `task.prepare_failed` |
| `model.validate` | modelId、源文件下载 URL、产物上传 URL | 加装卡扣 → 校验 → 试切片，回 `model.validated`（含加装后 STL） |
| `printer.start` | commandId、printerId、taskId、产物 URL、sha256、AMS 映射 | 下载校验 → FTPS 上传 → MQTT 打印 → 回 `command.ack`，运行后回 `task.started` |
| `printer.pause` / `resume` / `stop` | commandId、printerId | 执行并回 `command.ack` |
| `printer.test` | printerId 或临时连接参数 | 回型号、固件、在线状态 |
| `gateway.update` | 版本、包 URL、签名 | 自更新 |

### 网关 → 云

| type | 内容 |
|---|---|
| `hello` | gatewayId、版本、各打印机连接状态、发件箱未送达数 |
| `telemetry` | printerId、状态、gcode_state、进度、层、剩余分钟、温度、AMS、HMS、任务名；变化时立即发，空闲时每 10 s 心跳 |
| `task.started` / `task.progress` / `task.finished` / `task.failed` | taskId、commandId、打印机原始状态摘要 |
| `command.ack` | commandId、结果、错误 |

所有网关 → 云事件先写本地 SQLite 发件箱，云端确认（`ack`）后删除；断线重连后按顺序补发。云端按 `id` 去重。

## 4. 印章引擎移植（来自「印章工坊 · 篆书快接版」）

保留：`core.py`（`validate`、`masks`、`impression`、`stamp_mesh`）、`templates.py`、`quickconnect.py`、`QD18-v1.scad`、接口说明与全部测试。删除：`web_app.py`（pywebview 桌面壳）、`ui.html`、Mac 构建脚本。

需要的改造（只做这些）：

1. **字体**：设计 JSON 的 `layers[].font` 从本机路径改为 `font_id`；新增 `resolve_font(font_id)` 从本地缓存取文件（缺失时用预签名 URL 下载并校验 SHA-256）。`validate` 中的 `Path(a['font']).is_file()` 改为字体 ID 存在性检查；删除系统字体扫描。
2. **缺字检测**：新增 `missing_glyphs(design)`，用 fontTools 读取 cmap，返回缺字列表；`validate` 遇缺字报错「字体缺少：X」。
3. **白文**：新增 `engraving: 'yang' | 'yin'`（默认 yang 兼容旧设计）。白文时印面浮雕 = 外形内缩边框后的区域 − 文字，即对 `ink` 在印面区域内反相，再走同样的镜像与挤出流程。
4. **尺寸收窄**：产品层校验 20～60 mm（引擎保留 15～100 的硬限制）。
5. **玩具把手加装卡扣**：新增 `attach_adapter(body_mesh)`：识别造型底部平面，将 `adapter()` 安装面中心对准，向造型内重叠 0.20 mm 后实体并集；校验单一实体、封闭、接口保留区未被占用、底面覆盖安装面。把手与底座作为同一 3MF 的两个对象交给切片器排布并各自绑定料槽（见 13 §4）。原圆柱/方柱/蘑菇三款作为基础把手预置进把手库。
6. **版本号**：引擎输出带 `engine_version`，写入任务快照，保证重打时可复现。
7. **测试**：保留原 `test_core.py`、`test_templates.py`、`test_quickconnect.py`；新增白文、缺字、字体 ID、尺寸边界、同盘把手测试；黄金样例（固定设计 → STL 体积与包围盒、校样感知哈希）防回归。

QD18-v1 接口尺寸不可缩放；三档配合偏置在门店实机试印后，把选定值写入 `settings.qd18_default_clearance`。

## 5. 切片

- 配置：P2S 机器配置、工艺配置（印章：0.12 mm 层高、细节优先；模型：0.2 mm 标准）、耗材配置（PLA、PETG，按颜色映射 AMS），存 R2 并版本化，网关缓存。
- 命令：`bambu-studio --slice 0 --load-settings "machine.json;process.json" --load-filaments "filament.json" --allow-newer-file --export-3mf out.gcode.3mf in.3mf`，超时 10 分钟，单并发。
- 校验：输出存在、可解压、含 `Metadata/plate_1.gcode`；读取克重与时长写回。
- 失败：保存 Studio 日志到 R2，任务异常 `SLICE_FAILED`，便于排查。

## 6. P2S 局域网驱动

前置：打印机屏幕「设置 → 网络」开启 LAN Only Mode，重启后开启 Developer Mode；记录 IP（路由器保留）、序列号、8 位访问码。

| 通道 | 参数 |
|---|---|
| MQTT | `mqtts://<ip>:8883`，用户名 `bblp`，密码 = 访问码；订阅 `device/<序列号>/report`，指令发 `device/<序列号>/request`；连接后发 `pushall` 拉全量状态 |
| FTPS | 隐式 TLS，端口 990，用户 `bblp` / 访问码；上传到打印机存储根目录，文件名 `TY-<taskNo>.gcode.3mf` |
| 证书 | 使用随 Gateway 发布的 Bambu CA 验证证书链；TLS SNI 使用设备序列号，并在 CA 验证成功后校验证书 CN/SAN 与序列号一致。再固定证书 SHA-256 指纹；指纹变化时拒绝连接。MQTTs 与 FTPS 均保持证书链校验开启。 |

正式 P2S 只允许 RFC1918 地址，或操作者明确加入的单 IP allowlist。`172.10.19.69` 不属于 RFC1918，不能直接登记：只有在现场确认该地址确为目标打印机并完成网络路由核验后，才可在 API 环境将 `P2S_ALLOWED_PUBLIC_IPS` 精确设为该 IP，并在 Gateway 主机 `/etc/taiyue-gateway/p2s.env` 设置 `TAIYUE_P2S_ALLOWED_IPS=172.10.19.69`。该文件只存 IP allowlist，不存访问码；访问码继续由 API 加密保存并仅下发给分配的 Gateway。修改后执行 `sudo systemctl daemon-reload && sudo systemctl restart taiyue-gateway`。不允许使用网段或通配符。

Tech Console 的「Add Printer → Test Connection」通过已分配的 Gateway 执行诊断，要求本轮实际的网络/TLS 设备身份/MQTT 认证/订阅/新 `pushall` 遥测结果。诊断复用 Gateway 当前在线 MQTT 会话，结果中会标记 `REUSED_LIVE_SESSION`；不会把旧遥测冒充本轮遥测。FTPS 仅登录并执行 `PWD`，不上传、下载或列目录。Gateway 重启后由 `hello.ok` 重新配置设备并自动连接；遥测时效基于最后一条真实打印机报告时间，断线事件不会刷新旧数据时间戳。

打印指令使用 `print.project_file`（指定 plate 1 的 gcode、文件 URL、`use_ams` 与 `ams_mapping`、校平开关），具体字段以选定固件版本**实机抓包验证**为准，写入驱动测试夹具。暂停/继续/停止分别为 `print.pause` / `print.resume` / `print.stop`。

状态映射（以 `gcode_state` 为主）：`IDLE`→IDLE；`PREPARE`/`RUNNING`→PRINTING（准备期计入启动中）；`PAUSE`→PAUSED；`FINISH`→完成事件；`FAILED`→失败事件；HMS 严重级→ERROR。

驱动接口 `PrinterDriver`：`connect / status / upload / start / pause / resume / stop / close`；另有 `SimulatedP2S` 实现供 CI 与 staging 使用。

## 7. 安全

- 网关令牌在后台生成、只显示一次，安装时写入 `/etc/taiyue-gateway/token`（权限 600）；可随时在后台轮换或吊销。
- 只出站：WSS 443 到 Cloudflare，HTTPS 到 R2 预签名地址；局域网到打印机 8883/990。主机防火墙拒绝所有入站。
- 访问码只在内存与加密本地配置中；日志脱敏。
- 指令签名 + 过期时间 + `commandId` 去重，防止重放。
