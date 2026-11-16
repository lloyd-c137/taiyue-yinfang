import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n, { LOCALE_KEY, LOCALE_PENDING_KEY, type Locale, validLocale } from '../i18n';

export function LanguageSwitcher({ account }: { account?: 'user' | 'tech' }) {
  const { t } = useTranslation('common');
  const [error, setError] = useState(false);
  async function change(value: string) {
    if (!validLocale(value)) return;
    setError(false);
    await i18n.changeLanguage(value as Locale);
    localStorage.setItem(LOCALE_KEY, value);
    if (!account) {
      localStorage.setItem(LOCALE_PENDING_KEY, '1');
      return;
    }
    try {
      const res = await fetch(account === 'tech' ? '/api/v1/tech/auth/locale' : '/api/v1/auth/locale', {
        method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'taiyue' }, body: JSON.stringify({ locale: value }),
      });
      if (!res.ok) throw new Error('preference-save-failed');
      localStorage.removeItem(LOCALE_PENDING_KEY);
      } catch { localStorage.setItem(LOCALE_PENDING_KEY, '1'); setError(true); }
  }
  return <label className="ty-language-switcher" title={t('language')}>
    <span className="sr">{t('language')}</span>
    <select value={i18n.language} onChange={(event) => void change(event.target.value)} aria-label={t('language')}>
      <option value="zh-CN">简体中文</option><option value="en-US">English</option>
    </select>
    {error && <span role="status">{i18n.language.startsWith('en') ? 'Could not save language preference' : '语言偏好保存失败'}</span>}
  </label>;
}
