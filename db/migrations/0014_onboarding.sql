-- V1.3 新手教程：每个账号看过哪些引导（跨设备记住，不用每台电脑重看）
-- 形如 {"t-welcome":"2026-11-26T08:00:00Z","t-grant":"..."}；重看教程时清空
ALTER TABLE users ADD COLUMN onboarding_json TEXT NOT NULL DEFAULT '{}';
