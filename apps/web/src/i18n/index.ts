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
export const locales = ['zh-CN'] as const;
export type Locale = 'zh-CN';

export function validLocale(value: unknown): value is Locale { return locales.includes(value as Locale); }
export function initialLocale(): Locale { return 'zh-CN'; }

i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { common: commonZh, auth: authZh, student: studentZh, teacher: teacherZh, admin: adminZh, tech: techZh, devices: devicesZh, errors: errorsZh },
  },
  lng: initialLocale(), fallbackLng: 'zh-CN', supportedLngs: [...locales], ns: ['common', 'auth', 'student', 'teacher', 'admin', 'tech', 'devices', 'errors'], defaultNS: 'common',
  interpolation: { escapeValue: false }, returnNull: false,
});
i18n.on('languageChanged', (language) => { document.documentElement.lang = validLocale(language) ? language : 'zh-CN'; });
document.documentElement.lang = i18n.language;
try { localStorage.setItem('taiyue.locale', 'zh-CN'); localStorage.removeItem('taiyue.locale.pending-account-sync'); } catch { /* storage may be disabled */ }

export default i18n;
