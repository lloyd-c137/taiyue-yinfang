import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import commonZh from './locales/zh-CN/common.json';
import authZh from './locales/zh-CN/auth.json';
import studentZh from './locales/zh-CN/student.json';
import teacherZh from './locales/zh-CN/teacher.json';
import adminZh from './locales/zh-CN/admin.json';
import techZh from './locales/zh-CN/tech.json';
import devicesZh from './locales/zh-CN/devices.json';
import errorsZh from './locales/zh-CN/errors.json';
import commonEn from './locales/en-US/common.json';
import authEn from './locales/en-US/auth.json';
import studentEn from './locales/en-US/student.json';
import teacherEn from './locales/en-US/teacher.json';
import adminEn from './locales/en-US/admin.json';
import techEn from './locales/en-US/tech.json';
import devicesEn from './locales/en-US/devices.json';
import errorsEn from './locales/en-US/errors.json';

export const locales = ['zh-CN', 'en-US'] as const;
export type Locale = (typeof locales)[number];
export const LOCALE_KEY = 'taiyue.locale';
export const LOCALE_PENDING_KEY = 'taiyue.locale.pending-account-sync';

export function validLocale(value: unknown): value is Locale { return locales.includes(value as Locale); }
export function initialLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_KEY);
    if (validLocale(stored)) return stored;
  } catch { /* storage may be disabled */ }
  return navigator.language.toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN';
}

i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { common: commonZh, auth: authZh, student: studentZh, teacher: teacherZh, admin: adminZh, tech: techZh, devices: devicesZh, errors: errorsZh },
    'en-US': { common: commonEn, auth: authEn, student: studentEn, teacher: teacherEn, admin: adminEn, tech: techEn, devices: devicesEn, errors: errorsEn },
  },
  lng: initialLocale(), fallbackLng: 'zh-CN', supportedLngs: [...locales], ns: ['common', 'auth', 'student', 'teacher', 'admin', 'tech', 'devices', 'errors'], defaultNS: 'common',
  interpolation: { escapeValue: false }, returnNull: false,
});
i18n.on('languageChanged', (language) => { document.documentElement.lang = validLocale(language) ? language : 'zh-CN'; });
document.documentElement.lang = i18n.language;

export async function syncLocaleForAccount(preferredLocale: unknown, kind: 'user' | 'tech') {
  const chosen = localStorage.getItem(LOCALE_KEY);
  if (localStorage.getItem(LOCALE_PENDING_KEY) === '1' && validLocale(chosen)) {
    try {
      const response = await fetch(kind === 'tech' ? '/api/v1/tech/auth/locale' : '/api/v1/auth/locale', {
        method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'taiyue' }, body: JSON.stringify({ locale: chosen }),
      });
      if (response.ok) localStorage.removeItem(LOCALE_PENDING_KEY);
    } catch { /* retain the pending preference and keep the local choice */ }
    return i18n.changeLanguage(chosen);
  }
  if (validLocale(preferredLocale)) {
    localStorage.setItem(LOCALE_KEY, preferredLocale);
    return i18n.changeLanguage(preferredLocale);
  }
}

export default i18n;
