// Vérifie l'interaction en headless : parallaxe pointeur, drag avec inertie et retour au repos, yaw au scroll, pause hors écran, i/s.
import { launch, openPage, sleep } from "./shoot.mjs";
const browser = await launch();
try {
  const page = await openPage(browser, { name: "1440", width: 1440, height: 900 });
  const st = () => page.evaluate(() => window.__kairoStele.state());
  const box = await page.evaluate(() => { const r = document.getElementById("stele").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const s0 = await st();
  await sleep(1000);
  const s1 = await st();
  console.log("i/s au repos ≈", Math.round((s1.frames - s0.frames) / 1), "· yaw repos", s1.yaw.toFixed(3));
  await page.mouse.move(box.x + box.w * 0.9, box.y + box.h * 0.5, { steps: 10 });
  await sleep(700);
  const s2 = await st();
  console.log("pointeur à droite → yaw", s2.yaw.toFixed(3), "(attendu ≈ +0.10, amorti)");
  await page.mouse.move(box.x + box.w * 0.5, box.y + box.h * 0.5, { steps: 5 });
  await page.mouse.down();
  await page.mouse.move(box.x + box.w * 0.85, box.y + box.h * 0.5, { steps: 12 });
  await page.mouse.up();
  const s3 = await st();
  await sleep(1200);
  const s4 = await st();
  await sleep(2500);
  const s5 = await st();
  console.log("drag 180 px → dragYaw", s3.dragYaw.toFixed(3), "→ +1.2 s", s4.dragYaw.toFixed(3), "(inertie)", "→ +3.7 s", s5.dragYaw.toFixed(3), "(retour lent)");
  await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
  await sleep(900);
  const s6 = await st();
  console.log("scroll 500 px → progression", s6.scroll.toFixed(2), "· yaw scroll ≈", (s6.scroll * 0.42 * 180 / Math.PI).toFixed(1), "° (max 24°)");
  await page.evaluate(() => window.scrollTo({ top: 3000, behavior: "instant" }));
  await sleep(600);
  const s7 = await st();
  await sleep(1000);
  const s8 = await st();
  console.log("hors écran → running", s7.running, "· frames figées", s8.frames === s7.frames ? "✓" : "✗ " + (s8.frames - s7.frames));
  console.log("pixelRatio", s8.pixelRatio);
  await page.close();
} finally { await browser.close(); }
