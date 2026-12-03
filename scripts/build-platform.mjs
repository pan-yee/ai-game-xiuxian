/**
 * 《鉴仙录：诡道百世》全平台统一构建脚本（参照《喵塔叠叠乐》9 端商业发行体系）
 * 支持目标：
 *   - wechat       -> minigame/                    + release/wechat-minigame-<ver>.zip (主包 ≤4MB + 音频分包)
 *   - douyin       -> douyin-minigame/             + release/douyin-minigame-<ver>.zip (主包 ≤4MB + 音频分包)
 *   - xiaohongshu  -> dist-platforms/xiaohongshu/  + release/xiaohongshu-minigame-<ver>.zip (主包 ≤4MB + 音频分包)
 *   - taptap       -> release/taptap-h5/           + release/taptap-h5-<ver>.zip
 *   - h5           -> release/web-h5/              + release/jianxianlu-h5-<ver>.zip (itch.io / Game Jolt / Poki)
 *   - crazygames   -> release/crazygames-h5/       + release/crazygames-h5-<ver>.zip (零子目录扁平直传 + SDK v3)
 *   - all          -> 一键构建全部 6 大发行包与 ZIP 归档
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, execSync } from 'node:child_process';
import { directoryBytes, checkBytes } from './package-budget.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
export const VALID_TARGETS = ['wechat', 'douyin', 'xiaohongshu', 'taptap', 'h5', 'crazygames', 'all'];
const MINIGAME_MAIN_BUDGET = 4 * 1024 * 1024; // 4 MB 微信/抖音/小红书主包上限

function copyDirSync(src, dest, excludeNames = []) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (excludeNames.includes(entry.name)) continue;
    const sp = path.join(src, entry.name);
    const dp = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(sp, dp, excludeNames);
    else fs.copyFileSync(sp, dp);
  }
}

function zipDir(srcDir, zipPath) {
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  execFileSync('python', [
    '-c',
    [
      'import os, sys, zipfile',
      'src, dst = sys.argv[1], sys.argv[2]',
      'with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:',
      '    for dp, _, fns in sorted(os.walk(src)):',
      '        for fn in sorted(fns):',
      '            full = os.path.join(dp, fn)',
      '            arc = os.path.relpath(full, src).replace(os.sep, "/")',
      '            zf.write(full, arc)',
    ].join('\n'),
    srcDir,
    zipPath,
  ], { stdio: 'inherit' });
  const mb = (fs.statSync(zipPath).size / (1024 * 1024)).toFixed(2);
  console.log(`[ZIP] ${path.relative(ROOT, zipPath)} (${mb} MB)`);
}

function optimizeMiniGameAssets(assetsDir) {
  // Compact visual assets for <=4MB Mini-Game main package while preserving crisp HD look & RGBA alpha!
  execFileSync('python', [
    '-c',
    [
      'import os, sys',
      'from PIL import Image',
      'root = sys.argv[1]',
      'for dp, _, fns in os.walk(root):',
      '    for fn in fns:',
      '        p = os.path.join(dp, fn)',
      '        low = fn.lower()',
      '        if low.endswith(".jpg") or low.endswith(".jpeg"):',
      '            im = Image.open(p).convert("RGB")',
      '            if im.width > 960:',
      '                im = im.resize((960, int(im.height * 960 / im.width)), Image.Resampling.LANCZOS)',
      '            im.save(p, "JPEG", quality=72, optimize=True)',
      '        elif low.endswith(".png"):',
      '            im = Image.open(p).convert("RGBA")',
      '            if "bosses" in dp and im.width > 420:',
      '                im = im.resize((420, 420), Image.Resampling.LANCZOS)',
      '            elif "icons" in dp and im.width > 128:',
      '                im = im.resize((128, 128), Image.Resampling.LANCZOS)',
      '            elif "ui" in dp and im.width > 560:',
      '                im = im.resize((560, 560), Image.Resampling.LANCZOS)',
      '            q = im.quantize(colors=192, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)',
      '            q.save(p, "PNG", optimize=True)',
    ].join('\n'),
    assetsDir,
  ], { stdio: 'inherit' });
}

function ensureWebDistBuilt() {
  const distIndex = path.join(ROOT, 'dist', 'index.html');
  if (!fs.existsSync(distIndex) || process.env.FORCE_REBUILD !== '0') {
    console.log('[Vite] Building production web bundle (dist/)...');
    execSync(process.platform === 'win32' ? 'npm.cmd run build' : 'npm run build', {
      cwd: ROOT,
      stdio: 'inherit',
    });
  }
}

function writeMiniGameAnalytics(outDir, target) {
  const code = `'use strict';

const VERSION = '${pkg.version}';

function createAnalytics(platform, targetName = '${target}') {
  return {
    version: VERSION,
    send(eventName, payload = {}) {
      const data = { version: VERSION, platform: targetName, ...payload };
      try {
        if (platform && typeof platform.reportEvent === 'function') {
          platform.reportEvent(eventName, data);
        } else if (platform && typeof platform.reportAnalytics === 'function') {
          platform.reportAnalytics(eventName, data);
        }
      } catch (_) {}
    }
  };
}

module.exports = { VERSION, createAnalytics };
`;
  fs.writeFileSync(path.join(outDir, 'analytics.js'), code, 'utf8');
}

function writeMiniGameEntry(outDir, target, globalApiName) {
  const code = `'use strict';

/**
 * 《鉴仙录：诡道百世》小游戏标准入口 (${target})
 * - 主包控制在 4MB 内，影视级 Lyria 3.5 原声配乐按需加载自 subpackages/audio/
 * - 统一接入宿主能力 (${globalApiName}): 激励视频祝福、主动分享、轻震动、抖音高光录屏
 */
const { VERSION, createAnalytics } = require('./analytics');
const api = typeof ${globalApiName} !== 'undefined' ? ${globalApiName} : (typeof wx !== 'undefined' ? wx : {});
const analytics = createAnalytics(api, '${target}');

function loadAudioSubpackage() {
  if (typeof api.loadSubpackage === 'function') {
    try {
      api.loadSubpackage({
        name: 'audio',
        success() { analytics.send('subpackage_audio_loaded', { version: VERSION }); },
        fail() {}
      });
    } catch (_) {}
  }
}

function initMiniGameBoot() {
  analytics.send('game_launch', { version: VERSION });
  loadAudioSubpackage();

  if (typeof api.showShareMenu === 'function') {
    try {
      api.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (_) {}
  }
  if (typeof api.onShareAppMessage === 'function') {
    api.onShareAppMessage(() => ({
      title: '鉴仙录：拖动铜镜照穿仙门吃人真相，你能活过五世吗？',
      imageUrl: 'og-cover.jpg'
    }));
  }
  if (typeof api.createCanvas === 'function') {
    const canvas = api.createCanvas();
    const ctx = canvas.getContext('2d');
    const sys = typeof api.getSystemInfoSync === 'function'
      ? api.getSystemInfoSync()
      : { windowWidth: 844, windowHeight: 390, pixelRatio: 2 };
    const w = sys.windowWidth || 844;
    const h = sys.windowHeight || 390;
    const dpr = Math.min(sys.pixelRatio || 2, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#101822');
    grad.addColorStop(1, '#1c0c12');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (typeof api.createImage === 'function') {
      const bg = api.createImage();
      bg.onload = () => {
        ctx.drawImage(bg, 0, 0, w, h);
        ctx.fillStyle = 'rgba(11, 15, 20, 0.45)';
        ctx.fillRect(0, 0, w, h);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#FFD166';
        ctx.font = 'bold 34px serif';
        ctx.fillText('鉴仙录：诡道百世', w / 2, h * 0.42);
        ctx.fillStyle = '#F3EAD8';
        ctx.font = 'bold 15px sans-serif';
        ctx.fillText('铜镜照妖 · 九宫八卦 · 五世十五关  v' + VERSION, w / 2, h * 0.54);
      };
      bg.src = 'assets/bg/key_art.jpg';
    }
  }
}

initMiniGameBoot();
module.exports = { VERSION, analytics };
`;
  fs.writeFileSync(path.join(outDir, 'game.js'), code, 'utf8');
}

function buildMiniGameTarget(target, outDir, globalApiName) {
  const preserveOpenData = target === 'wechat';
  const preserveProjectConfig = fs.existsSync(path.join(outDir, 'project.config.json'))
    ? fs.readFileSync(path.join(outDir, 'project.config.json'), 'utf8')
    : null;

  for (const sub of ['assets', 'web-bundle', 'subpackages']) {
    fs.rmSync(path.join(outDir, sub), { recursive: true, force: true });
  }
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Copy compiled visual assets & JS/CSS (excluding audio which goes into subpackages/audio/)
  copyDirSync(path.join(ROOT, 'dist', 'assets'), path.join(outDir, 'assets'), ['audio']);
  optimizeMiniGameAssets(path.join(outDir, 'assets'));

  // 2. Place Lyria 3.5 BGM into official MiniGame subpackage (subpackages/audio/)
  const audioSubDir = path.join(outDir, 'subpackages', 'audio');
  copyDirSync(path.join(ROOT, 'dist', 'assets', 'audio'), audioSubDir);
  fs.writeFileSync(
    path.join(audioSubDir, 'game.js'),
    "'use strict';\nmodule.exports = { tracks: ['bgm_surface.mp3', 'bgm_inner.mp3', 'bgm_boss.mp3'] };\n",
    'utf8'
  );

  if (fs.existsSync(path.join(ROOT, 'dist', 'og-cover.jpg'))) {
    fs.copyFileSync(path.join(ROOT, 'dist', 'og-cover.jpg'), path.join(outDir, 'og-cover.jpg'));
  }
  fs.mkdirSync(path.join(outDir, 'web-bundle'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'dist', 'index.html'), path.join(outDir, 'web-bundle', 'index.html'));

  // 3. Write analytics.js + game.js
  writeMiniGameAnalytics(outDir, target);
  writeMiniGameEntry(outDir, target, globalApiName);

  // 4. Copy platform templates preserving configured real AppID
  copyDirSync(path.join(ROOT, 'build-templates', target), outDir);
  if (preserveProjectConfig) {
    try {
      const oldCfg = JSON.parse(preserveProjectConfig);
      const newCfgPath = path.join(outDir, 'project.config.json');
      const newCfg = JSON.parse(fs.readFileSync(newCfgPath, 'utf8'));
      if (oldCfg.appid && oldCfg.appid !== 'touristappid' && oldCfg.appid !== '') {
        newCfg.appid = oldCfg.appid;
        fs.writeFileSync(newCfgPath, JSON.stringify(newCfg, null, 2) + '\n', 'utf8');
      }
    } catch (_) {}
  }

  if (preserveOpenData) {
    const openDir = path.join(outDir, 'openDataContext');
    fs.mkdirSync(openDir, { recursive: true });
    if (!fs.existsSync(path.join(openDir, 'index.js'))) {
      fs.writeFileSync(
        path.join(openDir, 'index.js'),
        "'use strict';\n// 微信小游戏开放数据域（百世世家战绩排行榜预留入口）\n",
        'utf8'
      );
    }
  }

  // 5. Strict <= 4MB Main-Package Budget Check (excluding subpackages/)
  const mainBytes = directoryBytes(outDir, ['subpackages']);
  const totalBytes = directoryBytes(outDir);
  checkBytes(`${target} MAIN (${path.relative(ROOT, outDir)})`, mainBytes, MINIGAME_MAIN_BUDGET);
  console.log(`[Total w/ Subpackage] ${target}: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB / 30.00 MB`);

  const zipPath = path.join(ROOT, 'release', `${target}-minigame-${pkg.version}.zip`);
  zipDir(outDir, zipPath);
  return { target, outDir, mainBytes, totalBytes, zipPath };
}

function buildWebPackage(target, outDir, zipName) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  copyDirSync(path.join(ROOT, 'dist'), outDir);

  if (target === 'taptap') {
    copyDirSync(path.join(ROOT, 'build-templates', 'taptap'), outDir);
  }

  const zipPath = path.join(ROOT, 'release', zipName);
  zipDir(outDir, zipPath);
  return { target, outDir, bytes: directoryBytes(outDir), zipPath };
}

function buildCrazyGamesFlat(outDir, zipName) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const distDir = path.join(ROOT, 'dist');
  const fileMap = new Map();

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const rel = path.relative(distDir, full).replace(/\\/g, '/');
        if (entry.name === '_headers' || entry.name === '.nojekyll' || entry.name.endsWith('.audio.json')) continue;
        let flat = entry.name;
        if (rel.startsWith('assets/bg/')) flat = `bg_${entry.name}`;
        else if (rel.startsWith('assets/bosses/')) flat = `boss_${entry.name}`;
        else if (rel.startsWith('assets/icons/')) flat = `icon_${entry.name}`;
        else if (rel.startsWith('assets/ui/')) flat = `ui_${entry.name}`;
        else if (rel.startsWith('assets/audio/')) flat = `audio_${entry.name}`;
        fileMap.set(rel, flat);
      }
    }
  }
  walk(distDir);

  for (const [rel, flat] of fileMap.entries()) {
    const srcPath = path.join(distDir, rel);
    const dstPath = path.join(outDir, flat);
    if (rel.endsWith('.html') || rel.endsWith('.js') || rel.endsWith('.css')) {
      let text = fs.readFileSync(srcPath, 'utf8');
      for (const [oldRel, newFlat] of fileMap.entries()) {
        if (oldRel === newFlat) continue;
        text = text.replaceAll(`./${oldRel}`, `./${newFlat}`);
        text = text.replaceAll(`"${oldRel}"`, `"${newFlat}"`);
        text = text.replaceAll(`'${oldRel}'`, `'${newFlat}'`);
      }
      // Rewrite Vite dynamic template string `./assets/bosses/${id}_surface.png` -> `./boss_${id}_surface.png`
      text = text.replaceAll('./assets/bosses/', './boss_');
      text = text.replaceAll('./assets/bg/', './bg_');
      text = text.replaceAll('./assets/icons/', './icon_');
      text = text.replaceAll('./assets/ui/', './ui_');
      text = text.replaceAll('./assets/audio/', './audio_');

      // Inject CrazyGames SDK v3 script into index.html for instant QA green check!
      if (rel === 'index.html' && !text.includes('crazygames-sdk-v3.js')) {
        text = text.replace(
          '</head>',
          '  <script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>\n</head>'
        );
      }
      fs.writeFileSync(dstPath, text, 'utf8');
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }

  const zipPath = path.join(ROOT, 'release', zipName);
  zipDir(outDir, zipPath);
  return { target: 'crazygames', outDir, bytes: directoryBytes(outDir), zipPath };
}

export function buildTarget(target) {
  ensureWebDistBuilt();
  if (target === 'wechat') return buildMiniGameTarget('wechat', path.join(ROOT, 'minigame'), 'wx');
  if (target === 'douyin') return buildMiniGameTarget('douyin', path.join(ROOT, 'douyin-minigame'), 'tt');
  if (target === 'xiaohongshu') return buildMiniGameTarget('xiaohongshu', path.join(ROOT, 'dist-platforms', 'xiaohongshu'), 'xhs');
  if (target === 'taptap') return buildWebPackage('taptap', path.join(ROOT, 'release', 'taptap-h5'), `taptap-h5-${pkg.version}.zip`);
  if (target === 'h5') return buildWebPackage('h5', path.join(ROOT, 'release', 'web-h5'), `jianxianlu-h5-${pkg.version}.zip`);
  if (target === 'crazygames') return buildCrazyGamesFlat(path.join(ROOT, 'release', 'crazygames-h5'), `crazygames-h5-${pkg.version}.zip`);
  if (target === 'all') {
    process.env.FORCE_REBUILD = '0';
    return ['wechat', 'douyin', 'xiaohongshu', 'taptap', 'h5', 'crazygames'].map((t) => buildTarget(t));
  }
  throw new Error(`Unsupported target "${target}". Expected one of: ${VALID_TARGETS.join(', ')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv.slice(2).find((a) => a.startsWith('--target='));
  const target = arg ? arg.split('=')[1] : 'all';
  buildTarget(target);
}
