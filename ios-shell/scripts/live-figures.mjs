// Figur der Sportart (wie die Animation in der Navigation, app/src/lib/sportPose.ts) als Bilder für die Live-Aktivität:
// je Bewegung 8 Phasen, weiß (Abstufungen per Deckkraft – Hintergrund = gewählte App-Farbe), transparent; dazu je Bewegung das Icon (ico-*), je ≤ 4 KB (Grenze von iOS). Echte Animation erlaubt iOS dort nicht –
// die Hülle wechselt das Bild bei jeder ohnehin fälligen Aktualisierung (src/activity.ts), pausiert = Phase 0 (Ruhepose).
// Aufruf (aus app/, braucht Playwright + python3 mit Pillow):
//   node --experimental-strip-types --no-warnings ../ios-shell/scripts/live-figures.mjs [--preview <png>]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const { sportPose, iconShapes, MOTION, REST, GROUND, ICON_BOX } = await import(path.join(here, '../../app/src/lib/sportPose.ts'));
const { chromium } = createRequire(import.meta.url)('playwright');

export const FRAMES = 8;
const W = 56, H = 46, SCALE = 3;
// nur Weiß in Abstufungen (Deckkraft) → passt auf jede gewählte App-Farbe
const COLOR = '#ffffff', GEAR = 'rgba(255,255,255,0.72)', NEAR = 'rgba(255,255,255,0.86)';
const OUT = path.join(here, '..', 'assets', 'liveActivity');

function svg(pose) {
  const el = (sh) => {
    const c = sh.gear ? GEAR : COLOR;
    const o = sh.o != null ? ` opacity="${sh.o}"` : '';
    if (sh.cut) return `<path d="${sh.d}" fill="${NEAR}"/>`;
    return sh.fill ? `<path d="${sh.d}" fill="${c}"${o}/>` : `<path d="${sh.d}" fill="none" stroke="${c}" stroke-width="${sh.w}" stroke-linecap="round" stroke-linejoin="round"${o}/>`;
  };
  let bg = '', fixed = '', parts = '', run = '', far = false;
  const flush = () => { if (run) parts += far ? `<g opacity="0.45">${run}</g>` : `<g>${run}</g>`; run = ''; };
  for (const sh of pose.shapes) {
    if (sh.ic) continue;
    if (sh.bg) bg += el(sh);
    else if (sh.fixed) fixed += el(sh);
    else { if (!!sh.far !== far) { flush(); far = !!sh.far; } run += el(sh); }
  }
  flush();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W * SCALE}" height="${H * SCALE}" viewBox="0 0 ${W} ${H}">${bg}` +
    `<g transform="rotate(${pose.rot} ${W / 2} ${H / 2 + 6})"><line x1="-6" y1="${GROUND + 0.9}" x2="${W + 6}" y2="${GROUND + 0.9}" stroke="${GEAR}" stroke-opacity="0.35" stroke-width="0.8"/>` +
    fixed + (pose.tf ? `<g transform="${pose.tf}">${parts}</g>` : parts) + `</g></svg>`;
}

/** Sportart-Icon (Standbild wie SportGlyph in der App): weiß, quadratisch – iOS färbt es als Vorlage */
function iconSvg(m, px) {
  const pose = iconShapes(m);
  const [x, y, box] = ICON_BOX[m];
  const minW = (1.45 * box) / 24;
  const el = (sh) => {
    const o = sh.ic ? sh.o : sh.o != null && sh.o < 1 ? Math.max(sh.o, 0.6) : undefined;
    const op = o != null ? ` opacity="${o}"` : '';
    return sh.fill ? `<path d="${sh.d}" fill="#fff"${op}/>` : `<path d="${sh.d}" fill="none" stroke="#fff" stroke-width="${Math.max(sh.w ?? 1, sh.thin ? minW * 0.62 : minW)}" stroke-linecap="round" stroke-linejoin="round"${op}/>`;
  };
  const group = (items) => {
    let out = '', run = '', far = false;
    const flush = () => { if (run) out += `<g opacity="${far ? 0.34 : 1}">${run}</g>`; run = ''; };
    for (const sh of items) { if (!!sh.far !== far) { flush(); far = !!sh.far; } run += el(sh); }
    flush();
    return out;
  };
  const list = pose.shapes;
  const parts = group(list.filter((q) => !q.fixed));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="${x} ${y} ${box} ${box}">${group(list.filter((q) => q.bg))}` +
    `<g transform="rotate(${pose.rot} 28 29)">${group(list.filter((q) => q.fixed && !q.bg))}${pose.tf ? `<g transform="${pose.tf}">${parts}</g>` : parts}</g></svg>`;
}

const motions = [...new Set(Object.values(MOTION))];
const preview = process.argv.includes('--preview') ? process.argv[process.argv.indexOf('--preview') + 1] : null;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figs-'));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W * SCALE, height: H * SCALE } });
const files = [];
for (const m of motions)
  for (let i = 0; i < FRAMES; i++) {
    const p = REST[m] + i / FRAMES;
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg(sportPose(m, p, p))}</body></html>`);
    const f = path.join(tmp, `fig-${m}-${i}.png`);
    await page.screenshot({ path: f, omitBackground: true, clip: { x: 0, y: 0, width: W * SCALE, height: H * SCALE } });
    files.push(f);
  }
const ICON = 96;
await page.setViewportSize({ width: ICON, height: ICON });
for (const m of motions) {
  await page.setContent(`<html><body style="margin:0;background:transparent">${iconSvg(m, ICON)}</body></html>`);
  const f = path.join(tmp, `ico-${m}.png`);
  await page.screenshot({ path: f, omitBackground: true, clip: { x: 0, y: 0, width: ICON, height: ICON } });
  if (!preview) files.push(f);
}
await browser.close();
// verkleinern auf wenige Farben (≤ 4 KB), dann ablegen bzw. Vorschau auf Teal
const py = `
import sys, os
from PIL import Image
out, prev, files = sys.argv[1], sys.argv[2], sys.argv[3:]
big = []
for f in files:
    im = Image.open(f).convert('RGBA')
    q = im.quantize(colors=24, method=Image.Quantize.FASTOCTREE)
    dst = os.path.join(out, os.path.basename(f)) if prev == '-' else f
    q.save(dst, optimize=True)
    if os.path.getsize(dst) > 4096: big.append((os.path.basename(f), os.path.getsize(dst)))
    big.append(None)
if prev != '-':
    cols = 8; w, h = Image.open(files[0]).size
    sheet = Image.new('RGBA', (cols * w, (len(files) // cols) * h), (0x43, 0x84, 0x82, 255))
    for k, f in enumerate(files):
        im = Image.open(f).convert('RGBA'); sheet.alpha_composite(im, ((k % cols) * w, (k // cols) * h))
    sheet.save(prev)
over = [b for b in big if b]
print('zu groß:', over if over else 'keins')
`;
console.log(execFileSync('python3', ['-c', py, OUT, preview ?? '-', ...files], { encoding: 'utf8' }).trim());
console.log(preview ? `Vorschau: ${preview}` : `${files.length} Bilder → ${OUT}`);
