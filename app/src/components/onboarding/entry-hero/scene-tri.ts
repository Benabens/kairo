import type { SceneArgs } from "./backdrop";

/**
 * H · Le tri — des intitulés de stage, de toutes les langues, passent un à un sous le titre ; chacun
 * se défait en poussière, de gauche à droite, et la poussière remonte se poser dans la phrase, qui
 * s'éclaire à chaque arrivée. Huit passages, puis plus rien ne bouge. Canvas 2D, sans dépendance.
 * Les intitulés sont des exemples de métiers, sans entreprise ni nombre : rien n'est présenté comme une offre réelle.
 */
const LINES = [
  "Software Engineering Intern · Zürich",
  "Werkstudent Data Science · München",
  "Stage ingénieur logiciel · Lausanne",
  "Quantitative Research Intern · Amsterdam",
  "Stagiaire en recherche · Genève",
  "Machine Learning Intern · Paris",
  "Tirocinio sviluppo software · Milano",
  "Summer Analyst · London",
];

const START = 0.5; // s avant le premier intitulé
const PERIOD = 2.3; // un intitulé toutes les…
const SHOW = 0.3; // apparition
const HOLD = 1.0; // lecture
const SWEEP = 0.6; // le temps que la poussière balaie la ligne
const BUCKETS = 10; // teintes de la poussière (un tracé chacune)

type Grain = {
  x: number; // départ (px de l'écran)
  y: number;
  cx: number; // point de contrôle de la courbe, relatif au départ
  cy: number;
  tx: number; // arrivée, en fraction du bloc du titre
  ty: number;
  t0: number; // libération (s)
  dur: number;
  seed: number;
  px: number; // position à l'image d'avant (traînée)
  py: number;
};

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

/** Les lignes du titre à l'écran (une par ligne de texte) : la poussière s'y pose, pas à côté. */
function lineBoxes(el: Element): DOMRect[] {
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = [...range.getClientRects()].filter((r) => r.width > 2 && r.height > 2);
  return rects.length ? rects : [el.getBoundingClientRect()];
}

export function startTri(args: SceneArgs & { slot: () => HTMLElement | null; title: () => HTMLElement | null }) {
  const { canvas } = args;
  const ctx = canvas.getContext("2d");
  if (!ctx || args.still) return null; // mouvement réduit : le titre seul, immobile
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const grains: Grain[] = [];
  let index = -1; // dernier intitulé réduit en poussière
  let glow = 0;
  let raf = 0;
  let start = 0;
  let last = 0;
  let first = true;
  let done = false;
  let titleRects: DOMRect[] = [];
  let titleBox = new DOMRect();

  function fontOf(el: HTMLElement): string {
    const s = getComputedStyle(el);
    return `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  }

  /** Taille du texte qui tient dans la case (les intitulés longs rétrécissent un peu). */
  function fit(text: string, slot: HTMLElement): { font: string; size: number } {
    const s = getComputedStyle(slot);
    let size = parseFloat(s.fontSize);
    const width = slot.clientWidth;
    ctx!.font = fontOf(slot);
    const w = ctx!.measureText(text).width;
    if (w > width) size = Math.max(11, (size * width) / w);
    return { font: `${s.fontWeight} ${size}px ${s.fontFamily}`, size };
  }

  /** La ligne en grains : un point tous les 2 px de son dessin. */
  function shatter(text: string, slot: HTMLElement, now: number) {
    const { font, size } = fit(text, slot);
    const box = slot.getBoundingClientRect();
    const off = document.createElement("canvas");
    const ow = Math.ceil(box.width);
    const oh = Math.ceil(size * 1.6);
    off.width = ow;
    off.height = oh;
    const o = off.getContext("2d", { willReadFrequently: true })!;
    o.font = font;
    o.textBaseline = "middle";
    o.fillStyle = "#fff";
    o.fillText(text, 0, oh / 2);
    const data = o.getImageData(0, 0, ow, oh).data;
    const lines = titleRects;
    const tb = titleBox;
    for (let y = 0; y < oh; y += 2) {
      for (let x = 0; x < ow; x += 2) {
        if (data[(y * ow + x) * 4 + 3] < 110) continue;
        const r = lines[Math.floor(Math.random() * lines.length)];
        // Arrivée : un point de la ligne du titre, en fraction du bloc (il peut bouger au défilement).
        const ax = r.left + Math.random() * r.width;
        const ay = r.top + r.height * (0.25 + Math.random() * 0.55);
        grains.push({
          x: box.left + x,
          y: box.top + (box.height - oh) / 2 + y,
          cx: 70 + Math.random() * 280,
          cy: -50 - Math.random() * 170,
          tx: (ax - tb.left) / Math.max(1, tb.width),
          ty: (ay - tb.top) / Math.max(1, tb.height),
          t0: now + (x / ow) * SWEEP + Math.random() * 0.12,
          dur: 1.0 + Math.random() * 0.9,
          seed: Math.random() * 6.28,
          px: NaN,
          py: NaN,
        });
      }
    }
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
  }

  function frame(ms: number) {
    raf = 0;
    if (document.hidden) return;
    if (!start) start = ms;
    // Onglet caché puis revenu : le récit reprend où il en était, sans rattraper le temps perdu.
    if (last && ms - last > 200) start += ms - last - 16;
    const t = (ms - start) / 1000;
    const dt = last ? Math.min(0.05, (ms - last) / 1000) : 0;
    last = ms;
    const slot = args.slot();
    const title = args.title();
    if (!slot || !title) return;
    resize();
    titleBox = title.getBoundingClientRect();
    titleRects = lineBoxes(title);
    const c = ctx!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);

    // L'intitulé en cours : il apparaît, se lit, puis se défait de gauche à droite.
    const k = Math.floor((t - START) / PERIOD);
    const local = t - START - k * PERIOD;
    if (k >= 0 && k < LINES.length) {
      const text = LINES[k];
      const box = slot.getBoundingClientRect();
      const { font } = fit(text, slot);
      if (local >= SHOW + HOLD && index < k) {
        index = k;
        shatter(text, slot, t);
      }
      const sweep = local < SHOW + HOLD ? -1 : (local - SHOW - HOLD) / SWEEP;
      const alpha = Math.min(1, local / SHOW);
      if (sweep < 1.05) {
        c.save();
        if (sweep >= 0) {
          c.beginPath();
          c.rect(box.left + sweep * box.width, box.top - 20, box.width * 2, box.height + 40);
          c.clip();
        }
        c.font = font;
        c.textBaseline = "middle";
        c.fillStyle = `rgba(150, 153, 170, ${alpha * 0.95})`;
        c.fillText(text, box.left, box.top + box.height / 2 + (1 - alpha) * 6);
        c.restore();
      }
    }

    // La poussière : courbe de Bézier vers le titre, un léger tremblé, une traînée, plus claire en
    // arrivant. Les traits sont groupés par teinte : un seul tracé par groupe, pas un par grain.
    let arrived = 0;
    const buckets: number[][] = Array.from({ length: BUCKETS }, () => []);
    for (let i = grains.length - 1; i >= 0; i--) {
      const g = grains[i];
      if (t < g.t0) continue;
      const u = (t - g.t0) / g.dur;
      if (u >= 1) {
        arrived++;
        grains[i] = grains[grains.length - 1];
        grains.pop();
        continue;
      }
      const e = ease(u);
      const ex = titleBox.left + g.tx * titleBox.width;
      const ey = titleBox.top + g.ty * titleBox.height;
      const mx = g.x + g.cx;
      const my = g.y + g.cy;
      const a = 1 - e;
      const wob = Math.sin(t * 3 + g.seed) * 7 * Math.sin(Math.PI * e);
      const x = a * a * g.x + 2 * a * e * mx + e * e * ex + wob;
      const y = a * a * g.y + 2 * a * e * my + e * e * ey;
      // La traînée suit le grain, jamais plus de 9 px (une image lente ne doit pas tirer un trait).
      let fromX = Number.isNaN(g.px) ? x - 0.5 : g.px;
      let fromY = Number.isNaN(g.py) ? y : g.py;
      const len = Math.hypot(x - fromX, y - fromY);
      if (len > 9) {
        fromX = x + ((fromX - x) * 9) / len;
        fromY = y + ((fromY - y) * 9) / len;
      }
      g.px = x;
      g.py = y;
      buckets[Math.min(BUCKETS - 1, Math.floor(u * BUCKETS))].push(fromX, fromY, x, y);
    }
    c.globalCompositeOperation = "lighter";
    c.lineCap = "round";
    for (let b = 0; b < BUCKETS; b++) {
      const seg = buckets[b];
      if (!seg.length) continue;
      const u = (b + 0.5) / BUCKETS;
      const e = ease(u);
      // Gris de l'intitulé → pervenche claire de l'app ; s'efface juste avant d'entrer dans le titre.
      const r = Math.round(150 + 36 * e);
      const gg = Math.round(153 + 37 * e);
      const bl = Math.round(170 + 85 * e);
      c.strokeStyle = `rgba(${r}, ${gg}, ${bl}, ${0.9 * (1 - Math.pow(u, 5))})`;
      c.lineWidth = 1 + 0.6 * Math.sin(Math.PI * u);
      c.beginPath();
      for (let j = 0; j < seg.length; j += 4) {
        c.moveTo(seg[j], seg[j + 1]);
        c.lineTo(seg[j + 2], seg[j + 3]);
      }
      c.stroke();
    }
    c.globalCompositeOperation = "source-over";

    // Le titre s'éclaire à chaque arrivée, puis retombe.
    glow = Math.min(1, glow * Math.exp(-dt * 2.2) + arrived * 0.0016);
    title.style.setProperty("--eh-tri-glow", glow.toFixed(3));

    if (first) {
      first = false;
      args.onFirstFrame();
    }
    done = k >= LINES.length && grains.length === 0 && glow < 0.01;
    if (done) {
      title.style.setProperty("--eh-tri-glow", "0");
      c.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  const onVisibility = () => {
    if (!document.hidden && !raf && !done) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  // La police du titre doit être là avant de dessiner les intitulés avec elle.
  document.fonts.ready.then(() => {
    if (!done) raf = requestAnimationFrame(frame);
  });

  return () => {
    done = true;
    cancelAnimationFrame(raf);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
