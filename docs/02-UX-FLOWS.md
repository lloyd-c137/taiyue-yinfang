# 02 · 正式页面与交互

## 路由
公共：/login、/register（仅学生+班级邀请码）、/help/password-reset（说明联系老师或管理员，**不生成验证码**）、/change-password。
学生：/student/dashboard、/student/models、/student/seals/new、/student/designs、/student/orders、/student/wallet。
教师：/teacher/dashboard、/teacher/students、/teacher/points、/teacher/password-resets。
管理员：/admin/dashboard、/admin/users、/admin/classes、/admin/models、/admin/points、/admin/orders、/admin/print-queue、/admin/printers、/admin/password-resets、/admin/settings。

生产构建中**不得存在** /demo、演示账号一键登录、生成演示订单、时间快进、故障注入、模拟设备面板、数据库重置等入口，或基于环境变量意外打开的隐藏入口。

## 密码恢复（无邮件服务）
1. 学生联系本班老师或管理员；老师只能检索其授权班级。
2. 老师/管理员发起重置，填写原因，可选再次验证工作人员身份；API 校验授权。
3. 服务端签发短期一次性恢复凭据，**只向有权限的操作员展示一次**；只存哈希、失效时间和使用时间，不写明文日志。
4. 操作员通过受信渠道单独转交给用户；用户使用后必须设置新密码。恢复凭据一次即失效，同时撤销其他有效登录会话。
5. 管理员忘记密码由另一管理员处理；最后一个管理员只能由部署持有人执行受保护 CLI 恢复。禁止所有人通用的公开重置后门。

## 打印交互
- 未配置/离线/未授权的真实打印设备：商城与设计可读，**提交打印和冻结积分的动作禁用**，明确显示“暂不可提交打印订单”，不得显示虚构排队位置或进度。
- 印章只有预览、没有生产级有效 3MF/切片结果时，允许保存草稿，不允许进入真实打印任务。
- 设备已连通后：报价、校验、原子积分冻结与订单创建、预约、等待管理员针对该作业清台、预检、真实指令、真实回执、完成/失败/取件。
- 设备回执不明：显示“状态待核对”，禁止自动重发开始命令。

## 设计语言
朱砂红 #A9342E、宣纸白 #F6F0E4、墨黑 #242321、竹青 #426A5B、金砂 #C59B62。学生移动端优先，教师/管理员桌面清晰。失败、禁用及加载状态都要有文字说明。
