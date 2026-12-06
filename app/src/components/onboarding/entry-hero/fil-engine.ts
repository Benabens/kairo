/**
 * Moteur de « A · Le fil » : la lame d'acier et la bille dorée, en Canvas 2D (aucune dépendance).
 * Chargé après le premier affichage (hero-fil.tsx). La bille est tenue en équilibre par la lame, qui
 * corrige en s'inclinant (régulateur proportionnel-dérivé) contre une petite perturbation lente :
 * elle roule, la lame la rattrape, elle repart — jamais immobile, jamais hors de son étape.
 * Pause hors écran et onglet caché ; arrêt propre au démontage.
 */

type Options = {
  scene: HTMLElement;
  canvas: HTMLCanvasElement;
  rail: HTMLElement;
  steps: HTMLElement;
  step: number;
  onFirstFrame: () => void;
};

type Layout = { w: number; h: number; railY: number; pivotX: number; notches: number[]; mobile: boolean };

const OMEGA = 1.5; // pulsation propre (rad/s) : un aller-retour en ~4 s
const ZETA = 0.22; // amortissement
const TILT_MAX = 0.012; // inclinaison maximale de la lame (rad, ~0,7°)

function css(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

export function startFil({ scene, canvas, rail, steps, step, onFirstFrame }: Options): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const gold = {
    hi: css(scene, "--eh-gold-hi", "#fff0da"),
    mid: css(scene, "--eh-gold", "#d3b788"),
    lo: css(scene, "--eh-gold-lo", "#4e3b1f"),
  };

  let layout: Layout = { w: 0, h: 0, railY: 0, pivotX: 0, notches: [], mobile: false };
  let dpr = 1;

  function measure() {
    const box = scene.getBoundingClientRect();
    const r = rail.getBoundingClientRect();
    const items = [...steps.children] as HTMLElement[];
    const notches = items.map((li) => li.getBoundingClientRect().left - box.left);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(box.width);
    const h = Math.round(box.height);
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    layout = {
      w,
      h,
      railY: r.top + r.height / 2 - box.top,
      pivotX: notches[step] ?? w * 0.3,
      notches,
      mobile: w < 700,
    };
  }

  // État de la bille : s = écart le long de la lame depuis l'étape (px), v = vitesse (px/s).
  let s = 0;
  let v = -46; // une impulsion douce : la bille quitte sa place sans saut depuis le rendu serveur
  let tilt = 0;
  let roll = 0;
  let t = 0;
  let last = 0;
  let raf = 0;
  let visible = true;
  let first = true;

  function physics(dt: number) {
    const amp = layout.mobile ? 52 : 92;
    const push = amp * (Math.sin(0.37 * t) + 0.6 * Math.sin(0.91 * t + 1.3));
    const a = -OMEGA * OMEGA * s - 2 * ZETA * OMEGA * v + push;
    v += a * dt;
    s += v * dt;
    // La lame se penche du côté qui ramène la bille ; servo un peu en retard, d'où le balancement.
    const target = Math.max(-TILT_MAX, Math.min(TILT_MAX, s * 0.00021 + v * 0.00016));
    tilt += (target - tilt) * Math.min(1, dt * 6);
    roll += (v * dt) / (layout.mobile ? 8 : 10);
  }

  function draw() {
    const { w, railY, pivotX, notches, mobile } = layout;
    const c = ctx!;
    const r = mobile ? 13 : 22; // rayon de la bille
    const body = mobile ? 56 : 120; // hauteur visible du flanc de la lame
    const bev = mobile ? 3 : 5; // biseau
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, layout.h);
    c.translate(pivotX, railY);
    c.rotate(-tilt);
    const x0 = -pivotX - 60;
    const x1 = w - pivotX + 60;
    const bx = s;

    // La bille attrape la lumière : un halo très bas au-dessus du fil, coupé net par la lame.
    c.save();
    c.beginPath();
    c.rect(x0, -400, x1 - x0, 400);
    c.clip();
    const pool = c.createRadialGradient(bx, -r, 0, bx, -r, mobile ? 160 : 320);
    pool.addColorStop(0, "rgba(255, 240, 218, 0.07)");
    pool.addColorStop(1, "rgba(255, 240, 218, 0)");
    c.fillStyle = pool;
    c.fillRect(bx - 340, -400, 680, 400);
    c.restore();

    // Flanc de la lame : acier noir qui s'éteint vers le bas.
    const flank = c.createLinearGradient(0, bev, 0, bev + body);
    flank.addColorStop(0, "rgba(42, 42, 46, 0.96)");
    flank.addColorStop(0.35, "rgba(20, 20, 24, 0.9)");
    flank.addColorStop(1, "rgba(12, 12, 15, 0)");
    c.fillStyle = flank;
    c.fillRect(x0, bev, x1 - x0, body);

    // Lumière sur le flanc : plus vive autour de la bille, qui la renvoie.
    const sheen = c.createLinearGradient(bx - 380, 0, bx + 380, 0);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0)");
    sheen.addColorStop(0.5, "rgba(255, 236, 200, 0.07)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
    c.fillStyle = sheen;
    c.fillRect(x0, bev, x1 - x0, body * 0.5);

    // Biseau.
    const bevel = c.createLinearGradient(0, 0, 0, bev);
    bevel.addColorStop(0, "#4b4b53");
    bevel.addColorStop(1, "#18181c");
    c.fillStyle = bevel;
    c.fillRect(x0, 0, x1 - x0, bev);

    // Fil : un trait de lumière, chaud là où passe la bille, éteint aux deux bouts.
    const edge = c.createLinearGradient(x0, 0, x1, 0);
    const span = x1 - x0;
    const at = (x: number) => Math.max(0, Math.min(1, (x - x0) / span));
    edge.addColorStop(0, "rgba(214, 222, 236, 0)");
    edge.addColorStop(at(-pivotX + w * 0.12), "rgba(214, 222, 236, 0.42)");
    edge.addColorStop(at(bx - 160), "rgba(222, 228, 240, 0.6)");
    edge.addColorStop(at(bx), "rgba(255, 240, 218, 0.98)");
    edge.addColorStop(at(bx + 160), "rgba(222, 228, 240, 0.6)");
    edge.addColorStop(at(w - pivotX - w * 0.05), "rgba(214, 222, 236, 0.3)");
    edge.addColorStop(1, "rgba(214, 222, 236, 0)");
    c.fillStyle = edge;
    c.fillRect(x0, -0.75, span, 1.5);

    // Graduations : les quatre temps, entaillés dans le biseau.
    notches.forEach((nx, i) => {
      c.fillStyle = i === step ? "rgba(255, 238, 200, 0.75)" : "rgba(220, 226, 238, 0.28)";
      c.fillRect(nx - pivotX - 0.5, 0, 1, i === step ? bev + 10 : bev + 5);
    });

    // Reflet doré de la bille dans le flanc, puis son ombre de contact.
    c.save();
    c.translate(bx, bev + 8);
    c.scale(3.4, 1.1);
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, r * 1.4);
    glow.addColorStop(0, "rgba(255, 214, 138, 0.3)");
    glow.addColorStop(1, "rgba(255, 214, 138, 0)");
    c.fillStyle = glow;
    c.fillRect(-r * 1.4, -r * 1.4, r * 2.8, r * 2.8);
    c.restore();
    c.save();
    c.translate(bx, 0);
    c.scale(1.8, 0.45);
    const shade = c.createRadialGradient(0, 0, 0, 0, 0, r);
    shade.addColorStop(0, "rgba(0, 0, 0, 0.55)");
    shade.addColorStop(1, "rgba(0, 0, 0, 0)");
    c.fillStyle = shade;
    c.fillRect(-r, -r, r * 2, r * 2);
    c.restore();

    // La bille : lumière en haut à gauche, ombre propre, un méridien qui tourne avec elle.
    const cy = -r - 0.5;
    const ball = c.createRadialGradient(bx - r * 0.38, cy - r * 0.42, r * 0.05, bx, cy, r * 1.05);
    ball.addColorStop(0, gold.hi);
    ball.addColorStop(0.42, gold.mid);
    ball.addColorStop(1, gold.lo);
    c.beginPath();
    c.arc(bx, cy, r, 0, Math.PI * 2);
    c.fillStyle = ball;
    c.fill();
    c.save();
    c.clip();
    c.strokeStyle = "rgba(78, 59, 31, 0.35)";
    c.lineWidth = 0.8;
    c.beginPath();
    c.ellipse(bx, cy, Math.abs(Math.cos(roll)) * r, r, 0, 0, Math.PI * 2);
    c.stroke();
    const spec = c.createRadialGradient(bx - r * 0.4, cy - r * 0.45, 0, bx - r * 0.4, cy - r * 0.45, r * 0.42);
    spec.addColorStop(0, "rgba(255, 252, 240, 0.9)");
    spec.addColorStop(1, "rgba(255, 252, 240, 0)");
    c.fillStyle = spec;
    c.fillRect(bx - r, cy - r, r * 2, r * 2);
    c.restore();
  }

  function frame(now: number) {
    raf = 0;
    if (!visible) return;
    const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 0;
    last = now;
    t += dt;
    physics(dt);
    draw();
    if (first) {
      first = false;
      onFirstFrame();
    }
    raf = requestAnimationFrame(frame);
  }

  function resume() {
    if (!raf && visible && !document.hidden) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  measure();
  const ro = new ResizeObserver(() => {
    measure();
    if (!raf) draw();
  });
  ro.observe(scene);
  ro.observe(steps);
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    resume();
  });
  io.observe(scene);
  const onVisibility = () => resume();
  document.addEventListener("visibilitychange", onVisibility);
  resume();

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
