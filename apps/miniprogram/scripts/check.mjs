import { readFileSync, existsSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (message) => { console.error(`小程序检查失败：${message}`); process.exitCode = 1; };
const readJson = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));

try {
  const app = readJson('app.json');
  readJson('project.config.json');
  readJson(app.sitemapLocation || 'sitemap.json');

  if (!Array.isArray(app.pages) || app.pages.length === 0) throw new Error('app.json 没有页面路由');
  const protectedPages = [
    'pages/account/index', 'pages/classroom/index', 'pages/delivery/index', 'pages/management/index',
    'pages/points/index', 'pages/schedule/index', 'pages/shop/index', 'pages/student-profile/index',
    'pages/teacher-profile/index', 'pages/tech-devices/index', 'pages/tech-modules/index', 'pages/tech-orders/index'
  ];
  for (const page of protectedPages) {
    if (!app.pages.includes(page)) fail(`受保护页面未注册：${page}`);
    const source = readFileSync(path.join(root, `${page}.js`), 'utf8');
    if (!source.includes('requireAuthenticated')) fail(`${page} 缺少服务端身份门禁`);
  }
  for (const page of app.pages) {
    const configPath = `${page}.json`;
    if (existsSync(path.join(root, configPath))) readJson(configPath);
    for (const ext of ['js', 'wxml', 'wxss']) {
      const file = `${page}.${ext}`;
      if (!existsSync(path.join(root, file))) fail(`缺少页面资源 ${file}`);
    }
    const source = path.join(root, `${page}.js`);
    const syntax = spawnSync(process.execPath, ['--check', source], { encoding: 'utf8' });
    if (syntax.error || syntax.status !== 0) fail(`${page}.js 语法检查失败：${syntax.stderr || syntax.error?.message || `exit ${syntax.status}`}`);
    if (existsSync(path.join(root, configPath)) && readJson(configPath).enablePullDownRefresh &&
        !/\bonPullDownRefresh\s*\(/.test(readFileSync(source, 'utf8'))) fail(`${configPath} 开启了下拉刷新，但页面未实现 onPullDownRefresh`);
  }
  for (const file of ['app.js', 'lib/business.js']) {
    const syntax = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
    if (syntax.error || syntax.status !== 0) fail(`${file} 语法检查失败：${syntax.stderr || syntax.error?.message || `exit ${syntax.status}`}`);
  }

  for (const tab of app.tabBar?.list || []) {
    if (!app.pages.includes(tab.pagePath)) fail(`tabBar 路由未注册：${tab.pagePath}`);
  }

  const apiSource = readFileSync(path.join(root, 'app.js'), 'utf8');
  const apiBase = apiSource.match(/\bconst\s+API_BASE\s*=\s*(['"])(.*?)\1/);
  if (!apiBase || apiBase[2] !== '') fail('API_BASE 必须保持为空，避免预览误写生产环境');

  const privacyInventory = path.resolve(root, '../../docs/miniprogram/PRIVACY-DATA-INVENTORY.md');
  if (!existsSync(privacyInventory)) fail('缺少小程序数据与隐私清单');
  const jsFiles = [
    'app.js', 'lib/auth.js', 'lib/business.js', 'lib/datetime.js',
    ...app.pages.map((page) => `${page}.js`)
  ];
  const sensitiveApi = /\bwx\.(?:getUserProfile|getUserInfo|getPhoneNumber|getLocation|chooseLocation|chooseAddress|chooseImage|chooseMedia|chooseVideo|startRecord|getRecorderManager|openBluetoothAdapter|requestSubscribeMessage|chooseMessageFile|saveImageToPhotosAlbum|getWeRunData)\s*\(/;
  for (const file of jsFiles) {
    const source = readFileSync(path.join(root, file), 'utf8');
    if (sensitiveApi.test(source)) fail(`${file} 新增了隐私敏感微信 API；先审核数据用途并更新 PRIVACY-DATA-INVENTORY.md`);
    for (const match of source.matchAll(/\brequire\(\s*(['"])(\.\.?\/[^'"]+)\1\s*\)/g)) {
      const target = path.resolve(root, path.dirname(file), match[2]);
      if (![`${target}.js`, path.join(target, 'index.js'), target].some(existsSync)) fail(`${file} 引用了不存在的本地模块 ${match[2]}`);
    }
  }

  for (const page of app.pages) {
    const wxml = readFileSync(path.join(root, `${page}.wxml`), 'utf8');
    const js = readFileSync(path.join(root, `${page}.js`), 'utf8');
    const handlers = new Set([...wxml.matchAll(/\b(?:bind|catch)[\w-]+\s*=\s*["']([A-Za-z_$][\w$]*)["']/g)].map((match) => match[1]));
    for (const handler of handlers) {
      if (!new RegExp(`\\b${handler}\\s*\\(`).test(js)) fail(`${page}.wxml 的事件 ${handler} 没有对应页面方法`);
    }
  }

  const bundledCompilers = '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec';
  const wcc = process.env.WECHAT_WCC_PATH || path.join(bundledCompilers, 'wcc');
  const wcsc = process.env.WECHAT_WCSC_PATH || path.join(bundledCompilers, 'wcsc');
  if (existsSync(wcc) && existsSync(wcsc)) {
    const outputDir = mkdtempSync(path.join(os.tmpdir(), 'taiyue-miniprogram-compile-'));
    try {
      const compile = (compiler, source, output) => {
        const result = spawnSync(compiler, ['-o', output, source], { encoding: 'utf8' });
        if (result.error || result.status !== 0) throw new Error(`${path.basename(compiler)} 编译失败：${result.stderr || result.error?.message || `exit ${result.status}`}`);
      };
      for (const page of app.pages) compile(wcc, path.join(root, `${page}.wxml`), path.join(outputDir, `${page.replaceAll('/', '-')}.wxml.js`));
      for (const file of [...app.pages.map((page) => path.join(root, `${page}.wxss`)), path.join(root, 'app.wxss')]) {
        compile(wcsc, file, path.join(outputDir, `${path.basename(path.dirname(file))}-${path.basename(file)}.js`));
      }
      console.log(`微信官方编译器检查通过：${app.pages.length} 个 WXML、${app.pages.length + 1} 个 WXSS。`);
    } finally {
      rmSync(outputDir, { recursive: true, force: true });
    }
  } else {
    console.log('微信官方编译器未找到；可通过 WECHAT_WCC_PATH 和 WECHAT_WCSC_PATH 指定 wcc/wcsc。');
  }

  if (!process.exitCode) console.log(`小程序检查通过：${app.pages.length} 个页面，JS 语法、tabBar 路由、页面资源、模板事件与安全默认值均有效。`);
} catch (error) {
  fail(error.message);
}
