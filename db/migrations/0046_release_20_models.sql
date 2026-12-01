-- 从 3MF archive (2026-12-01) 筛选 20 个优质儿童友好 3D 模型上架到选品商城
INSERT OR REPLACE INTO models (
  id, kind, title, category, status, cover_key, est_grams, est_seconds, points,
  license_note, grade_band, source_rank, auto_list, created_by, version, created_at, updated_at
) VALUES
  ('rel3mf-177020',  'HANDLE', '可爱迷你章鱼',     '动物',       'LISTED', '/catalog/3mf/octopus.png',        10, 1052,  30, '3MF精选归档 · MakerWorld #177020',  'LOW',  6,  1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-2301405', 'HANDLE', '加水小鸟口哨',     '动物',       'LISTED', '/catalog/3mf/bird-whistle.png',   18, 2700,  45, '3MF精选归档 · MakerWorld #2301405', 'LOW',  7,  1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-2920014', 'HANDLE', '可爱萌粒猫咪',     '动物',       'LISTED', '/catalog/3mf/cute-cat.png',       20, 3000,  50, '3MF精选归档 · MakerWorld #2920014', 'LOW',  8,  1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-559182',  'HANDLE', '风吹潦草小狗',     '动物',       'LISTED', '/catalog/3mf/windy-dog.png',      23, 4056,  55, '3MF精选归档 · MakerWorld #559182',  'BOTH', 9,  1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),

  ('rel3mf-1067007', 'HANDLE', '可动关节迷你小龙', '恐龙和龙',   'LISTED', '/catalog/3mf/mini-dragon.png',    12, 2502,  40, '3MF精选归档 · MakerWorld #1067007', 'BOTH', 10, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-126857',  'HANDLE', '东方可动水龙',     '恐龙和龙',   'LISTED', '/catalog/3mf/water-dragon.png',   77, 15090, 95, '3MF精选归档 · MakerWorld #126857',  'HIGH', 11, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-248461',  'HANDLE', '萌趣小恐龙',       '恐龙和龙',   'LISTED', '/catalog/3mf/little-dino.png',    17, 3941,  45, '3MF精选归档 · MakerWorld #248461',  'LOW',  12, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-409456',  'HANDLE', '摇摆恐龙钥匙扣',   '恐龙和龙',   'LISTED', '/catalog/3mf/flexi-rex.png',      12, 3320,  35, '3MF精选归档 · MakerWorld #409456',  'LOW',  13, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),

  ('rel3mf-1045615', 'HANDLE', 'Mini Cooper 拼装车', '交通和太空', 'LISTED', '/catalog/3mf/mini-cooper.png',    21, 9439,  60, '3MF精选归档 · MakerWorld #1045615', 'HIGH', 14, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-122293',  'HANDLE', '惊喜蛋微型挖掘机', '交通和太空', 'LISTED', '/catalog/3mf/mini-excavator.png', 15, 4291,  45, '3MF精选归档 · MakerWorld #122293',  'LOW',  15, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-122559',  'HANDLE', '口袋直升机',       '交通和太空', 'LISTED', '/catalog/3mf/pocket-heli.png',    16, 3513,  45, '3MF精选归档 · MakerWorld #122559',  'LOW',  16, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-2184019', 'HANDLE', '流隼创意滑翔机',   '交通和太空', 'LISTED', '/catalog/3mf/swift-falcon.png',   8,  1500,  30, '3MF精选归档 · MakerWorld #2184019', 'BOTH', 17, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),

  ('rel3mf-1157408', 'HANDLE', '22关节可动机器人M', '机关玩具',  'LISTED', '/catalog/3mf/robot-m.png',        25, 4800,  65, '3MF精选归档 · MakerWorld #1157408', 'HIGH', 18, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-721663',  'HANDLE', '18关节可动机器人C', '机关玩具',  'LISTED', '/catalog/3mf/robot-c.png',        12, 2707,  45, '3MF精选归档 · MakerWorld #721663',  'BOTH', 19, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-1045596', 'HANDLE', '解压咔哒旋转盘',   '机关玩具',   'LISTED', '/catalog/3mf/clicker-disc.png',   15, 2480,  40, '3MF精选归档 · MakerWorld #1045596', 'BOTH', 20, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-2606127', 'HANDLE', '螺旋按压减压球',   '机关玩具',   'LISTED', '/catalog/3mf/helix-core.png',     22, 3600,  55, '3MF精选归档 · MakerWorld #2606127', 'BOTH', 21, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),

  ('rel3mf-1014649', 'HANDLE', '红帽皮卡丘拼装版', '摆件',       'LISTED', '/catalog/3mf/pikachu-cap.png',    18, 5877,  55, '3MF精选归档 · MakerWorld #1014649', 'LOW',  22, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-509020',  'HANDLE', '宝可梦耿鬼（免AMS）', '摆件',    'LISTED', '/catalog/3mf/gengar.png',         35, 6500,  75, '3MF精选归档 · MakerWorld #509020',  'BOTH', 23, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-655760',  'HANDLE', '哆啦A梦分色拼装版', '摆件',      'LISTED', '/catalog/3mf/doraemon.png',       55, 10800, 85, '3MF精选归档 · MakerWorld #655760',  'BOTH', 24, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z'),
  ('rel3mf-1838853', 'HANDLE', '洋葱头梦幻城堡',   '摆件',       'LISTED', '/catalog/3mf/onion-castle.png',   45, 9000,  80, '3MF精选归档 · MakerWorld #1838853', 'HIGH', 25, 1, 'system', 1, '2026-12-01T07:20:00.000Z', '2026-12-01T07:20:00.000Z');
