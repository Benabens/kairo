// Captures pleine page (plafonnées) pour les breakdowns.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const OUT = new URL('./full/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const list = JSON.parse(fs.readFileSync(new URL('./urls.json', import.meta.url))).filter(s => process.argv.slice(2).includes(s.id));
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--hide-scrollbars', '--mute-audio'] });
const HIDE = `[id*=cookie i],[class*=cookie i],[id*=consent i],[class*=consent i],[id*=onetrust i],[class*=onetrust i],[role=dialog],[aria-modal=true]{display:none!important}`;
let i = 0;
async function worker() {
  while (i < list.length) {
    const s = list[i++]; const page = await browser.newPage();
    try {
      await page.setViewport({ width: 1440, height: 900 });
      await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36');
      await page.goto(s.url, { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
      await page.addStyleTag({ content: HIDE }).catch(() => {});
      await new Promise(r => setTimeout(r, 3000));
      for (let y = 0; y < 7200; y += 600) { await page.evaluate(v => window.scrollTo(0, v), y); await new Promise(r => setTimeout(r, 350)); }
      await page.evaluate(() => window.scrollTo(0, 0)); await new Promise(r => setTimeout(r, 1200));
      const h = Math.min(7200, await page.evaluate(() => document.documentElement.scrollHeight));
      await page.setViewport({ width: 1440, height: h }); await new Promise(r => setTimeout(r, 1500));
      await page.screenshot({ path: `${OUT}${s.id}.jpg`, type: 'jpeg', quality: 60, clip: { x: 0, y: 0, width: 1440, height: h } });
      console.log('ok', s.id, h);
    } catch (e) { console.log('FAIL', s.id, e.message.slice(0, 80)); }
    await page.close().catch(() => {});
  }
}
await Promise.all([worker(), worker(), worker()]);
await browser.close();
