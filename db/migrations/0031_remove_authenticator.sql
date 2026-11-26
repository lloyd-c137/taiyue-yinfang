-- 移除强制验证器登录：保留密码、会话和角色权限认证。
UPDATE sessions
SET mfa_pending = 0,
    ua = CASE WHEN ua LIKE 'totp-setup:%' THEN NULL ELSE ua END
WHERE mfa_pending <> 0 OR ua LIKE 'totp-setup:%';

UPDATE users
SET totp_secret_enc = NULL
WHERE totp_secret_enc IS NOT NULL;
