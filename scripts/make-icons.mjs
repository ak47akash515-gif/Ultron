// Orb icons (192 aur 512 px) banata hai.  Chalane ke liye:  node scripts/make-icons.mjs
import sharp from "sharp";
import { mkdirSync } from "node:fs";

mkdirSync("public", { recursive: true });

const svg = (size) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#e8743b" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#e8743b" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="orb" cx="38%" cy="32%" r="75%">
      <stop offset="0%" stop-color="#ffb184"/>
      <stop offset="45%" stop-color="#e8743b"/>
      <stop offset="100%" stop-color="#8a3510"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" fill="#121110"/>
  <circle cx="256" cy="256" r="240" fill="url(#glow)"/>
  <circle cx="256" cy="256" r="130" fill="url(#orb)"/>
</svg>`;

for (const size of [192, 512]) {
  await sharp(Buffer.from(svg(size))).png().toFile(`public/icon-${size}.png`);
  console.log(`public/icon-${size}.png ready`);
}
