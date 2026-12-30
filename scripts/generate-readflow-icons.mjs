import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

const repoRoot = path.resolve(import.meta.dirname, '..');
const appDir = path.join(repoRoot, 'apps', 'readest-app');
const iconsDir = path.join(repoRoot, 'data', 'icons');
const { chromium } = createRequire(path.join(appDir, 'package.json'))('@playwright/test');

async function renderSvgToPng(page, svgPath, outPath, size, { transparent = false, rounded = false, circle = false } = {}) {
  const svg = fs.readFileSync(svgPath, 'utf8');
  await page.setViewportSize({ width: size, height: size });
  const radius = circle ? '50%' : rounded ? `${Math.round(size * 0.2237)}px` : '0px';
  await page.setContent(`<!DOCTYPE html>
<html>
<head><style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${size}px; height: ${size}px; overflow: hidden; background: ${transparent ? 'transparent' : '#B64E27'}; }
  .wrap { width: ${size}px; height: ${size}px; overflow: hidden; border-radius: ${radius}; display: flex; }
  svg { width: ${size}px; height: ${size}px; display: block; }
</style></head>
<body><div class="wrap">${svg}</div></body>
</html>`, { waitUntil: 'load' });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await page.screenshot({ path: outPath, omitBackground: transparent });
}

async function renderContactSheet(page, iconSvgPath, markSvgPath, outPath) {
  const iconSvg = fs.readFileSync(iconSvgPath, 'utf8');
  const markSvg = fs.readFileSync(markSvgPath, 'utf8');
  await page.setViewportSize({ width: 1200, height: 600 });
  await page.setContent(`<!DOCTYPE html>
<html>
<head><style>
  * { margin: 0; padding: 0; box-sizing: border-box; font-family: system-ui, sans-serif; }
  body { background: #EFECE6; padding: 36px; display: flex; flex-direction: column; gap: 28px; }
  .row { display: flex; align-items: center; gap: 36px; }
  .card { display: flex; flex-direction: column; align-items: center; gap: 10px; font-size: 13px; color: #4A3D34; font-weight: 600; }
  .sq svg { width: 100%; height: 100%; display: block; }
  .squircle { border-radius: 22.37%; overflow: hidden; box-shadow: 0 12px 28px rgba(45,28,16,0.18); }
  .circle { border-radius: 50%; overflow: hidden; box-shadow: 0 10px 24px rgba(45,28,16,0.16); }
  .dark-band { background: #1C1917; border-radius: 20px; padding: 24px 36px; display: flex; align-items: center; gap: 40px; color: #E5DED5; }
  .dark-band .card { color: #E5DED5; }
</style></head>
<body>
  <div class="row">
    <div class="card"><div class="sq squircle" style="width:220px;height:220px">${iconSvg}</div><span>220px Squircle (iOS/macOS)</span></div>
    <div class="card"><div class="sq circle" style="width:160px;height:160px">${iconSvg}</div><span>160px Circle (Android)</span></div>
    <div class="card"><div class="sq" style="width:128px;height:128px;border-radius:16px;overflow:hidden">${iconSvg}</div><span>128px</span></div>
    <div class="card"><div class="sq" style="width:48px;height:48px;border-radius:8px;overflow:hidden">${iconSvg}</div><span>48px</span></div>
    <div class="card"><div class="sq" style="width:32px;height:32px;border-radius:6px;overflow:hidden">${iconSvg}</div><span>32px</span></div>
    <div class="card"><div class="sq" style="width:16px;height:16px;border-radius:3px;overflow:hidden">${iconSvg}</div><span>16px</span></div>
  </div>
  <div class="dark-band">
    <div class="card"><div class="sq squircle" style="width:140px;height:140px">${iconSvg}</div><span>Dark Mode Launcher</span></div>
    <div class="card"><div class="sq" style="width:140px;height:140px">${markSvg}</div><span>Android 12+ Dark Splash</span></div>
  </div>
</body>
</html>`, { waitUntil: 'load' });
  await page.screenshot({ path: outPath });
}

async function launchBrowser() {
  const candidates = [
    'C:/Program Files/Google/Chrome Beta/Application/chrome.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  for (const executablePath of candidates) {
    if (fs.existsSync(executablePath)) {
      return await chromium.launch({ executablePath, headless: true });
    }
  }
  return await chromium.launch({ headless: true });
}

async function main() {
  const browser = await launchBrowser();
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  const iconSvg = path.join(iconsDir, 'readflow-icon.svg');
  const bgSvg = path.join(iconsDir, 'readflow-android-bg.svg');
  const fgSvg = path.join(iconsDir, 'readflow-android-fg.svg');
  const monoSvg = path.join(iconsDir, 'readflow-monochrome.svg');
  const markSvg = path.join(iconsDir, 'readflow-mark.svg');

  // 1. Source 1024px PNGs for tauri icon manifest
  await renderSvgToPng(page, iconSvg, path.join(iconsDir, 'readflow-icon.png'), 1024, { transparent: false });
  await renderSvgToPng(page, bgSvg, path.join(iconsDir, 'readflow-android-bg.png'), 1024, { transparent: false });
  await renderSvgToPng(page, fgSvg, path.join(iconsDir, 'readflow-android-fg.png'), 1024, { transparent: true });
  await renderSvgToPng(page, monoSvg, path.join(iconsDir, 'readflow-monochrome.png'), 1024, { transparent: true });

  // Preview contact sheet for visual verification
  await renderContactSheet(page, iconSvg, markSvg, path.join(iconsDir, 'readflow-preview-sheet.png'));

  // 2. Run Tauri icon generator for desktop (.ico, .icns, Store tiles), iOS, and android base
  console.log('Running pnpm tauri icon...');
  execSync('pnpm.cmd tauri icon ../../data/icons/readflow-manifest.json', {
    cwd: appDir,
    stdio: 'inherit',
  });

  // 3. Explicitly regenerate ALL Android adaptive / monochrome (exact 108dp!) / legacy icons
  const androidDensities = [
    ['mdpi', 48, 108],
    ['hdpi', 72, 162],
    ['xhdpi', 96, 216],
    ['xxhdpi', 144, 324],
    ['xxxhdpi', 192, 432],
  ];
  const androidRoots = [
    path.join(appDir, 'src-tauri', 'icons', 'android'),
    path.join(appDir, 'src-tauri', 'gen', 'android', 'app', 'src', 'main', 'res'),
  ];
  for (const aRoot of androidRoots) {
    for (const [density, legacySize, adaptiveSize] of androidDensities) {
      const dir = path.join(aRoot, `mipmap-${density}`);
      if (!fs.existsSync(dir)) continue;
      await renderSvgToPng(page, iconSvg, path.join(dir, 'ic_launcher.png'), legacySize, { transparent: true, rounded: true });
      await renderSvgToPng(page, iconSvg, path.join(dir, 'ic_launcher_round.png'), legacySize, { transparent: true, circle: true });
      await renderSvgToPng(page, bgSvg, path.join(dir, 'ic_launcher_background.png'), adaptiveSize, { transparent: false });
      await renderSvgToPng(page, fgSvg, path.join(dir, 'ic_launcher_foreground.png'), adaptiveSize, { transparent: true });
      await renderSvgToPng(page, monoSvg, path.join(dir, 'ic_launcher_monochrome.png'), adaptiveSize, { transparent: true });
    }
  }

  // 4. Android splash icon (clean circular medallion, zero harsh white square on dark splash!)
  await renderSvgToPng(
    page,
    markSvg,
    path.join(appDir, 'src-tauri', 'gen', 'android', 'app', 'src', 'main', 'res', 'drawable', 'splash_icon.png'),
    512,
    { transparent: true },
  );

  // 5. Android TTS notification bar icon (crisp white monochrome silhouette)
  await renderSvgToPng(
    page,
    monoSvg,
    path.join(appDir, 'src-tauri', 'plugins', 'tauri-plugin-native-tts', 'android', 'src', 'main', 'res', 'drawable', 'notification_icon.png'),
    96,
    { transparent: true },
  );

  // 6. Web / PWA / public assets & copy to data/icons/readest-book.png
  // Full-bleed opaque squares satisfy PWA "any maskable" and avoid double-rounding inside rounded-xl/2xl in-app wrappers.
  await renderSvgToPng(page, iconSvg, path.join(appDir, 'public', 'icon.png'), 512, { transparent: false, rounded: false });
  await renderSvgToPng(page, iconSvg, path.join(appDir, 'public', 'icon-192.png'), 192, { transparent: false, rounded: false });
  await renderSvgToPng(page, iconSvg, path.join(appDir, 'public', 'icon-tiny.png'), 128, { transparent: true, rounded: true });
  await renderSvgToPng(page, iconSvg, path.join(appDir, 'public', 'apple-touch-icon.png'), 180, { transparent: false });
  fs.copyFileSync(path.join(appDir, 'src-tauri', 'icons', 'icon.ico'), path.join(appDir, 'public', 'favicon.ico'));
  fs.copyFileSync(path.join(iconsDir, 'readflow-icon.png'), path.join(iconsDir, 'readest-book.png'));

  // 7. Browser extension icons
  for (const s of [16, 32, 48, 128, 256]) {
    const extOut = path.join(appDir, 'extensions', 'send-to-readest', 'icons', `icon-${s}.png`);
    if (fs.existsSync(path.dirname(extOut))) {
      await renderSvgToPng(page, iconSvg, extOut, s, { transparent: true, rounded: true });
    }
  }

  // 8. Fastlane store icons
  for (const fl of [
    path.join(repoRoot, 'fastlane', 'metadata', 'android', 'en-US', 'images', 'icon.png'),
    path.join(repoRoot, 'fastlane', 'metadata-play', 'android', 'en-US', 'images', 'icon.png'),
  ]) {
    if (fs.existsSync(path.dirname(fl))) {
      await renderSvgToPng(page, iconSvg, fl, 512, { transparent: false });
    }
  }

  await browser.close();
  console.log('All ReadFlow Layered Paper Flow icons generated successfully.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
