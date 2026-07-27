import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

mkdirSync('public', { recursive: true });

// 카메라 렌즈 모티프 — 어두운 라운드 사각 배경 + 흰 렌즈
const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="104" fill="#1a1a1a"/>
  <rect x="176" y="150" width="160" height="40" rx="14" fill="#ffffff"/>
  <circle cx="256" cy="286" r="118" fill="none" stroke="#ffffff" stroke-width="26"/>
  <circle cx="256" cy="286" r="50" fill="#ffffff"/>
</svg>`;
const buf = Buffer.from(svg);

await sharp(buf).resize(192, 192).png().toFile('public/icon-192.png');
await sharp(buf).resize(512, 512).png().toFile('public/icon-512.png');
// maskable: 배경이 꽉 차므로 그대로 사용 가능
await sharp(buf).resize(512, 512).png().toFile('public/icon-maskable-512.png');
console.log('icons written to public/');
