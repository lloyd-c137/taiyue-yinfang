-- 数据埋点：老师/管理员在页面上的操作（商城曝光、点开、搜索、各步进入等）
-- 上课记录不单独建表：「上课」= 当天被老师登过分（加分或扣分，不含已撤回），由 point_ledger 实时推算，历史数据自动可用
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  session_id TEXT,              -- 一次「帮兑换」流程一个 ID，用来算漏斗
  name TEXT NOT NULL,
  student_id TEXT,
  model_id TEXT,
  props_json TEXT NOT NULL DEFAULT '{}',
  client_ts TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_events_name_time ON events(name, created_at);
CREATE INDEX idx_events_model ON events(model_id, name);
CREATE INDEX idx_events_session ON events(session_id);
CREATE INDEX idx_ledger_kind_time ON point_ledger(kind, created_at);
CREATE INDEX idx_tasks_model_time ON print_tasks(handle_model_id, created_at);
CREATE INDEX idx_tasks_student_time ON print_tasks(student_id, created_at);
