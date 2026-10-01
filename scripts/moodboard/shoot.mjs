// Capture des vignettes du moodboard — puppeteer-core + Chrome local.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const OUT = new URL('./shots/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const list = JSON.parse(fs.readFileSync(new URL('./urls.json', import.meta.url)));
const only = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true, args: ['--hide-scrollbars', '--mute-audio'],
});
const HIDE = `[id*=cookie i],[class*=cookie i],[id*=consent i],[class*=consent i],[id*=onetrust i],[class*=onetrust i],[id*=didomi i],[class*=cky-],[id*=usercentrics i],[aria-label*=cookie i]{display:none!important}` + (process.env.DLG ? `[role=dialog],[aria-modal=true],.fc-consent-root,#qc-cmp2-container{display:none!important}body{overflow:auto!important}` : ``);
const jobs = list.filter(s => !only.length || only.includes(s.id));
let i = 0;
async function worker() {
  while (i < jobs.length) {
    const s = jobs[i++];
    const page = await browser.newPage();
    try {
      await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
      await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36');
      await page.goto(s.url, { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
      await page.addStyleTag({ content: HIDE }).catch(() => {});
      await new Promise(r => setTimeout(r, +(process.env.WAIT||4500)));
      await page.screenshot({ path: `${OUT}${s.id}.png`, clip: { x: 0, y: 0, width: 1440, height: 900 } });
      console.log('ok', s.id);
    } catch (e) { console.log('FAIL', s.id, e.message.slice(0, 80)); }
    await page.close().catch(() => {});
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
await browser.close();
