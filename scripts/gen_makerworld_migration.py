#!/usr/bin/env python3
"""把 data/makerworld-models.csv（MakerWorld 选品清单）生成为 D1 迁移。

用法：python3 scripts/gen_makerworld_migration.py
输出：db/migrations/0012_teacher_only_makerworld.sql

迁移做三件事：
1. 学生不再登录：作废所有学生会话。
2. 重建 models 表：分类改为 MODEL_CATEGORIES，新增「缺文件 NEEDS_FILE」状态、年级档、来源链接等字段；
   旧把手全部下架（商城整体换成清单里的模型）。
3. 导入清单里的每一个模型，状态为 NEEDS_FILE（只有名称和链接，管理员下载文件后在后台补上）。
"""
import csv
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'data' / 'makerworld-models.csv'
OUT = ROOT / 'db' / 'migrations' / '0012_teacher_only_makerworld.sql'
TS = '2026-11-19T00:00:00.000Z'

GRADE = {'1-2年级': 'LOW', '4-6年级': 'HIGH', '两档都适合': 'BOTH'}

# 顺序有意义：先匹配到的分类优先（孩子按「是什么」挑，所以动物排在机关前面）
RULES = [
    ('恐龙和龙', r'恐龙|龙|蛇|蟒|蛟|翼龙'),
    ('交通和太空', r'车|船|火箭|飞船|卫星|宇航|太空|航天|飞机|直升机|UFO|空间站|望远镜|星球|月球|战舰|舰|跃迁|推进器|叉车|宇宙|星环|行星|登月'),
    ('动物', r'猫|喵|狗|犬|兔|鸭|鸡|羊|马|猪|鲨|龟|熊|狐|鸟|鹰|鹅|鼠|鹿|象|鲸|虎|狮|豚|卡皮巴拉|驼|章鱼|蟹|蜥蜴|蝴蝶|蜻蜓|海星|毛毛虫|水母|鹦鹉|企鹅|鳄鱼|柯基|比熊|萨摩耶|贵宾|博美|泰迪|蝙蝠|鱼|凤凰|生肖|豹|独角兽|金毛|仓鼠|鹦'),
    ('机关玩具', r'不倒翁|解压|齿轮|陀飞轮|擒纵|机械|手摇|平衡|摇摆|按压|滑块|弹簧|萝卜塔|机构|自动机|发动机|引擎|翻页|贪婪杯|机器人|机械手|机械臂|摇头|旋转|可动|活动关节|铰链|转头|摇柄|翻转|扭|传动|伸缩'),
]


def category(title: str) -> str:
    for name, pat in RULES:
        if re.search(pat, title, re.I):
            return name
    return '摆件'


def q(v) -> str:
    if v is None or v == '':
        return 'NULL'
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def main() -> None:
    rows = list(csv.DictReader(SRC.open(encoding='utf-8-sig')))
    seen: set[str] = set()
    values = []
    for r in rows:
        url = r['链接'].strip()
        mw_id = url.rstrip('/').split('/')[-1]
        if not mw_id.isdigit() or mw_id in seen:
            continue
        seen.add(mw_id)
        title = re.sub(r'\s+', ' ', r['模型名称']).strip()[:80]
        rating = r['加权评分'].strip()
        author = r['作者'].strip()
        values.append('(' + ', '.join([
            q(f'mw-{mw_id}'), q(title), q(category(title)), q('NEEDS_FILE'),
            q(f'MakerWorld · {author}'[:100]), q(GRADE.get(r['年级档'].strip(), 'BOTH')),
            q(url), q(author), q(r['分类'].strip()), q(float(rating)) if rating else 'NULL', q(int(r['档内排名'])),
            q('system'), q(TS), q(TS),
        ]) + ')')

    sql = [
        '-- 由 scripts/gen_makerworld_migration.py 生成，不要手改',
        '-- 1) 学生不登录：老师代为兑换',
        "UPDATE sessions SET revoked_at = '%s' WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE role = 'STUDENT');" % TS,
        "UPDATE users SET must_change_password = 0 WHERE role = 'STUDENT';",
        '',
        '-- 2) 重建 models：新分类、缺文件状态、年级档、来源',
        'PRAGMA defer_foreign_keys = on;',
        '''CREATE TABLE models_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'HANDLE' CHECK (kind IN ('HANDLE')),
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('动物','恐龙和龙','交通和太空','机关玩具','摆件')),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','NEEDS_FILE','VALIDATING','READY','LISTED','UNLISTED','INVALID')),
  source_key TEXT,
  handle_stl_key TEXT,
  cover_key TEXT,
  size_x_mm REAL, size_y_mm REAL, size_z_mm REAL,
  est_grams REAL, est_seconds INTEGER,
  points INTEGER,
  license_note TEXT NOT NULL DEFAULT '',
  invalid_reason TEXT,
  adapter_version TEXT,
  grade_band TEXT NOT NULL DEFAULT 'BOTH' CHECK (grade_band IN ('LOW','HIGH','BOTH')),
  source_url TEXT,
  source_author TEXT,
  source_category TEXT,
  source_rating REAL,
  source_rank INTEGER,
  auto_list INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);''',
        '''INSERT INTO models_new (id, kind, title, category, status, source_key, handle_stl_key, cover_key, size_x_mm, size_y_mm, size_z_mm,
  est_grams, est_seconds, points, license_note, invalid_reason, adapter_version, created_by, version, created_at, updated_at)
SELECT id, kind, title,
  CASE category WHEN '交通' THEN '交通和太空' WHEN '动物' THEN '动物' ELSE '摆件' END,
  CASE WHEN status = 'LISTED' THEN 'UNLISTED' ELSE status END,
  source_key, handle_stl_key, cover_key, size_x_mm, size_y_mm, size_z_mm,
  est_grams, est_seconds, points, license_note, invalid_reason, adapter_version, created_by, version, created_at, updated_at
FROM models;''',
        'DROP TABLE models;',
        'ALTER TABLE models_new RENAME TO models;',
        'CREATE UNIQUE INDEX idx_models_source_url ON models(source_url) WHERE source_url IS NOT NULL;',
        'CREATE INDEX idx_models_status ON models(status, grade_band);',
        '',
        f'-- 3) 导入 MakerWorld 清单：{len(values)} 个，等管理员补文件',
    ]
    cols = '(id, title, category, status, license_note, grade_band, source_url, source_author, source_category, source_rating, source_rank, created_by, created_at, updated_at)'
    for i in range(0, len(values), 50):
        sql.append(f'INSERT INTO models {cols} VALUES\n' + ',\n'.join(values[i:i + 50]) + ';')
    OUT.write_text('\n'.join(sql) + '\n', encoding='utf-8')
    counts: dict[str, int] = {}
    for r in rows:
        c = category(r['模型名称'])
        counts[c] = counts.get(c, 0) + 1
    print(f'{OUT.relative_to(ROOT)}: {len(values)} models', counts)


if __name__ == '__main__':
    main()
