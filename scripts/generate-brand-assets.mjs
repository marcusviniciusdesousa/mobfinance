import fs from 'node:fs';
import path from 'node:path';

const ASSETS_DIR = path.resolve('assets');
const BRAND_DIR = path.join(ASSETS_DIR, 'brand');
fs.mkdirSync(BRAND_DIR, { recursive: true });

// 1. Ícone principal (1024x1024)
const iconSvg = `<svg width="1024" height="1024" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="10" y1="6" x2="110" y2="114" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#7C52D9"/>
      <stop offset="0.55" stop-color="#5E35B1"/>
      <stop offset="1" stop-color="#3F1F88"/>
    </linearGradient>
    <linearGradient id="stroke" x1="28" y1="32" x2="92" y2="88" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="1" stop-color="#E9D8FD"/>
    </linearGradient>
    <linearGradient id="accent" x1="78" y1="20" x2="96" y2="36" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#6EE7B7"/>
      <stop offset="1" stop-color="#10B981"/>
    </linearGradient>
  </defs>
  <rect width="120" height="120" fill="url(#bg)"/>
  <rect x="27" y="44" width="13" height="46" rx="6.5" fill="url(#stroke)"/>
  <path d="M33.5 47.5L60 72.5L86.5 42.5" stroke="url(#stroke)" stroke-width="12.5" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="80" y="38" width="13" height="52" rx="6.5" fill="url(#stroke)"/>
  <circle cx="86.5" cy="26.5" r="6.5" fill="url(#accent)"/>
</svg>`;

// 2. Android Adaptive Foreground (respeitando safe-zone central de 66%)
const adaptiveForegroundSvg = `<svg width="1024" height="1024" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="stroke" x1="34" y1="38" x2="86" y2="84" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="1" stop-color="#EDE9FE"/>
    </linearGradient>
    <linearGradient id="accent" x1="74" y1="28" x2="88" y2="42" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#6EE7B7"/>
      <stop offset="1" stop-color="#10B981"/>
    </linearGradient>
  </defs>
  <g transform="translate(15, 15) scale(0.75)">
    <rect x="27" y="44" width="13" height="46" rx="6.5" fill="url(#stroke)"/>
    <path d="M33.5 47.5L60 72.5L86.5 42.5" stroke="url(#stroke)" stroke-width="12.5" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="80" y="38" width="13" height="52" rx="6.5" fill="url(#stroke)"/>
    <circle cx="86.5" cy="26.5" r="6.5" fill="url(#accent)"/>
  </g>
</svg>`;

// 3. Android Adaptive Background
const adaptiveBackgroundSvg = `<svg width="1024" height="1024" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#7C52D9"/>
      <stop offset="0.55" stop-color="#5E35B1"/>
      <stop offset="1" stop-color="#3F1F88"/>
    </linearGradient>
  </defs>
  <rect width="120" height="120" fill="url(#bg)"/>
</svg>`;

// 4. Android Adaptive Monochrome (Android 13+ themed icons)
const adaptiveMonochromeSvg = `<svg width="1024" height="1024" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
  <g transform="translate(15, 15) scale(0.75)">
    <rect x="27" y="44" width="13" height="46" rx="6.5" fill="#FFFFFF"/>
    <path d="M33.5 47.5L60 72.5L86.5 42.5" stroke="#FFFFFF" stroke-width="12.5" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="80" y="38" width="13" height="52" rx="6.5" fill="#FFFFFF"/>
    <circle cx="86.5" cy="26.5" r="6.5" fill="#FFFFFF"/>
  </g>
</svg>`;

// 5. Splash Icon (transparente para sobrepor #5E35B1)
const splashSvg = `<svg width="1024" height="1024" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="accent" x1="78" y1="20" x2="96" y2="36" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#6EE7B7"/>
      <stop offset="1" stop-color="#10B981"/>
    </linearGradient>
  </defs>
  <rect x="10" y="10" width="100" height="100" rx="28" fill="#FFFFFF" fill-opacity="0.12" stroke="#FFFFFF" stroke-opacity="0.24" stroke-width="1.5"/>
  <rect x="27" y="44" width="13" height="46" rx="6.5" fill="#FFFFFF"/>
  <path d="M33.5 47.5L60 72.5L86.5 42.5" stroke="#FFFFFF" stroke-width="12.5" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="80" y="38" width="13" height="52" rx="6.5" fill="#FFFFFF"/>
  <circle cx="86.5" cy="26.5" r="6.5" fill="url(#accent)"/>
</svg>`;

const svgFiles = {
  'mobfinance-icon.svg': iconSvg,
  'mobfinance-adaptive-foreground.svg': adaptiveForegroundSvg,
  'mobfinance-adaptive-background.svg': adaptiveBackgroundSvg,
  'mobfinance-adaptive-monochrome.svg': adaptiveMonochromeSvg,
  'mobfinance-splash.svg': splashSvg,
};

for (const [name, content] of Object.entries(svgFiles)) {
  fs.writeFileSync(path.join(BRAND_DIR, name), content, 'utf8');
}
console.log('SVGs salvos em assets/brand/');

// Converte SVGs para os PNGs definidos no app.json usando sharp (se disponível)
try {
  const { default: sharp } = await import('sharp');
  const outputs = [
    { svg: iconSvg, out: 'icon.png', size: 1024 },
    { svg: adaptiveForegroundSvg, out: 'android-icon-foreground.png', size: 1024 },
    { svg: adaptiveBackgroundSvg, out: 'android-icon-background.png', size: 1024 },
    { svg: adaptiveMonochromeSvg, out: 'android-icon-monochrome.png', size: 1024 },
    { svg: splashSvg, out: 'splash-icon.png', size: 1024 },
    { svg: iconSvg, out: 'favicon.png', size: 48 },
  ];

  for (const item of outputs) {
    await sharp(Buffer.from(item.svg))
      .resize(item.size, item.size)
      .png()
      .toFile(path.join(ASSETS_DIR, item.out));
    console.log(`Gerado: assets/${item.out} (${item.size}x${item.size})`);
  }
} catch {
  console.log(
    'Para gerar os PNGs automaticamente, instale sharp (npm i -D sharp) e rode novamente: node scripts/generate-brand-assets.mjs'
  );
}