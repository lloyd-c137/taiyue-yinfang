import 'i18next';
import common from './locales/zh-CN/common.json';
import auth from './locales/zh-CN/auth.json';
import student from './locales/zh-CN/student.json';
import teacher from './locales/zh-CN/teacher.json';
import admin from './locales/zh-CN/admin.json';
import errors from './locales/zh-CN/errors.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: { common: typeof common; auth: typeof auth; student: typeof student; teacher: typeof teacher; admin: typeof admin; errors: typeof errors };
  }
}
