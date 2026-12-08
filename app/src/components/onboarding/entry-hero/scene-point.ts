import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * F · La mise au point — le marché est un bruit tramé (trame de Bayer 8 × 8, gros points) ; là où
 * Kairo fait la mise au point, autour de la carte et sous la loupe, la trame devient fine et le
 * bruit se range en lignes nettes : ta file. Sans souris (téléphone), la loupe se promène seule.
 */
const FRAG = /* glsl */ `
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

// Le marché : un bruit qui coule lentement, en nappes.
float market(vec2 p, float t) {
  vec2 flow = vec2(t * 7.0, -t * 3.0);
  float warp = fbm(p * 0.0021 + vec2(t * 0.018, 0.0));
  float n = fbm((p + flow) * 0.0046 + vec2(0.0, warp * 1.7));
  return smoothstep(0.30, 0.78, n);
}

// La file : des rangées nettes (une pastille, un intitulé, une note), ancrées à la page.
float file(vec2 p) {
  float row = floor(p.y / 28.0);
  float y = fract(p.y / 28.0);
  float lx = mod(p.x + hash(vec2(row, 1.3)) * 40.0, 780.0);
  float band = step(0.38, y) * step(y, 0.62);
  float dot_ = step(6.0, lx) * step(lx, 13.0);
  float len = 150.0 + hash(vec2(row, 5.7)) * 330.0;
  float title = step(26.0, lx) * step(lx, 26.0 + len);
  float note = step(560.0, lx) * step(lx, 560.0 + 18.0 + hash(vec2(row, 9.1)) * 30.0);
  return band * max(dot_, max(title, note * 0.7));
}

void main() {
  vec2 p = gl_FragCoord.xy / u_px;
  vec2 res = u_res / u_px;
  float t = u_time;

  // La loupe : le pointeur s'il est là, sinon une promenade lente sur la page.
  vec2 roam = res * vec2(0.36 + 0.20 * sin(t * 0.11), 0.52 + 0.26 * sin(t * 0.173 + 1.1));
  vec2 m = mix(roam, u_mouse.xy / u_px, u_mouse.z);
  float r = clamp(res.x * 0.12, 120.0, 190.0);
  float lens = 1.0 - smoothstep(r * 0.55, r, length(p - m));
  // Sur téléphone, la carte prend presque toute la largeur : sa zone nette reste serrée.
  float cardF = 1.0 - smoothstep(0.0, clamp(res.x * 0.1, 36.0, 150.0), sdRect(gl_FragCoord.xy, u_card) / u_px);
  float f = clamp(max(lens, cardF * 0.9), 0.0, 1.0);

  // Taille du point choisie pixel par pixel, en trame elle aussi : la frontière fourmille au lieu de trancher.
  float fine = step(1.0 - f, bayer4(p * 0.5) * 0.98 + 0.01);
  float cell = mix(5.0, 2.0, fine);
  vec2 pc = (floor(p / cell) + 0.5) * cell;
  float v = mix(market(pc, t) * 0.62, file(pc), f);
  float lit = step(bayer8(pc / cell) + 0.001, v);

  vec3 bg = vec3(0.040, 0.042, 0.050);
  vec3 grain = vec3(0.60, 0.62, 0.68);
  vec3 accent = vec3(0.63, 0.67, 1.0);
  float quiet = 1.0 - 0.86 * textMask(gl_FragCoord.xy, 56.0);
  float alpha = mix(0.34, 0.92, f) * quiet;
  vec3 rgb = mix(bg, mix(grain, accent, f), lit * alpha);
  // Un souffle de lumière sous la loupe, pour que la netteté se lise aussi en valeur.
  rgb += accent * 0.025 * lens * quiet;
  o = vec4(rgb, 1.0);
}
`;

export function startPoint(args: SceneArgs) {
  // Une trame se rend au pixel près : un pixel de rendu par px CSS, agrandi sans lissage.
  return startGl({ ...args, frag: FRAG, scale: 1 / Math.min(window.devicePixelRatio || 1, 1.5), stillTime: 21 });
}
