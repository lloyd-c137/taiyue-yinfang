-- 商城精选 5 款唯一可兑换物品：清理其余历史预置模型，仅保留并上架这 5 款实物图鉴

-- 1) 删除所有未被引用的旧模型（保留有历史订单外键引用的行，但设为 UNLISTED 避免破坏历史记录）
DELETE FROM student_wishlists
WHERE model_id NOT IN (
  'curated-wukong',
  'curated-border-collie',
  'curated-spiderman-2099',
  'curated-starfighter',
  'curated-supercar'
);

DELETE FROM models
WHERE id NOT IN (
  'curated-wukong',
  'curated-border-collie',
  'curated-spiderman-2099',
  'curated-starfighter',
  'curated-supercar'
)
AND id NOT IN (SELECT DISTINCT handle_model_id FROM print_tasks)
AND id NOT IN (SELECT DISTINCT model_id FROM field_experiment_events WHERE model_id IS NOT NULL);

UPDATE models
SET status = 'UNLISTED', updated_at = '2026-11-29T12:40:00.000Z'
WHERE id NOT IN (
  'curated-wukong',
  'curated-border-collie',
  'curated-spiderman-2099',
  'curated-starfighter',
  'curated-supercar'
);

-- 2) 上架 5 款唯一可兑换物品（封面静态资源打包在 /catalog/*）
INSERT OR REPLACE INTO models (
  id, kind, title, category, status, cover_key, est_grams, est_seconds, points,
  license_note, grade_band, source_rank, auto_list, created_by, version, created_at, updated_at
) VALUES
  ('curated-wukong', 'HANDLE', '齐天大圣·孙悟空', '摆件', 'LISTED', '/catalog/wukong.png', 35, 7200, 100, '太悦印坊精选实物模型', 'BOTH', 1, 1, 'system', 1, '2026-11-29T12:40:00.000Z', '2026-11-29T12:40:00.000Z'),
  ('curated-border-collie', 'HANDLE', '可爱边牧小狗', '动物', 'LISTED', '/catalog/border-collie.png', 28, 5400, 80, '太悦印坊精选实物模型', 'BOTH', 2, 1, 'system', 1, '2026-11-29T12:40:00.000Z', '2026-11-29T12:40:00.000Z'),
  ('curated-spiderman-2099', 'HANDLE', '暗夜蜘蛛侠 2099', '摆件', 'LISTED', '/catalog/spiderman-2099.jpg', 35, 7200, 100, '太悦印坊精选实物模型', 'BOTH', 3, 1, 'system', 1, '2026-11-29T12:40:00.000Z', '2026-11-29T12:40:00.000Z'),
  ('curated-starfighter', 'HANDLE', '星际未来战机', '交通和太空', 'LISTED', '/catalog/starfighter.jpg', 30, 6000, 90, '太悦印坊精选实物模型', 'BOTH', 4, 1, 'system', 1, '2026-11-29T12:40:00.000Z', '2026-11-29T12:40:00.000Z'),
  ('curated-supercar', 'HANDLE', '极速超跑模型', '交通和太空', 'LISTED', '/catalog/supercar.jpg', 30, 6000, 90, '太悦印坊精选实物模型', 'BOTH', 5, 1, 'system', 1, '2026-11-29T12:40:00.000Z', '2026-11-29T12:40:00.000Z');
