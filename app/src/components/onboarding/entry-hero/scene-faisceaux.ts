import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * Direction 3 (famille Raycast) : sept grands rubans de lumière en diagonale derrière la carte,
 * rangés en losange, au cœur plein et aux flancs nets, avec un pli plus sombre ; seuls leurs bouts
 * se défont en grain (un tirage par pixel contre la densité, jamais une trame), en virant à
 * l'indigo avec de rares grains d'or. Autour, quelques fils fins. Lente respiration.
 */
export const FRAG_FAISCEAUX = /* glsl */ `
uniform vec3 u_core;
uniform vec3 u_hi;
uniform vec3 u_edge;
uniform vec3 u_bg;
uniform vec3 u_warm;

void main() {
  vec2 frag = gl_FragCoord.xy;
  float s = u_res.y * 1.15;   // l'échelle : le groupe déborde un peu de la hauteur de l'écran
  float px = 1.0 / s;
    // Le groupe se tient entre le titre et la carte : le titre passe dessus, la carte en verre devant.
  vec2 cc = u_card.z > u_card.x + 1.0 ? 0.5 * (u_card.xy + u_card.zw) : 0.5 * u_res;
  if (u_text.z > u_text.x + 1.0) cc = mix(0.5 * (u_text.xy + u_text.zw), cc, 0.42);
  cc.x -= 0.05 * s;
  vec2 p = (frag - cc) / s;
  float t = u_time;
  // La souris décale à peine le groupe.
  p -= (u_mouse.xy / u_res - 0.5) * u_mouse.z * vec2(0.02, 0.015);

  vec2 along = normalize(vec2(1.0, -1.2));    // de haut gauche à bas droite
  vec2 across = vec2(-along.y, along.x);
  float u = dot(p, along);
  float v = dot(p, across);

  vec2 cell = floor(frag);
  float g = hash(cell);
  float g2 = hash(cell + 19.0);

  vec3 col = u_bg;

  // Fils lointains : de longues lignes fines, à peine visibles.
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float k = fi < 4.0 ? fi - 7.0 : fi + 1.0;            // -7..-4 et 5..8 : de part et d'autre du groupe
    float c = k * 0.074 + 0.004 * sin(t * 0.2 + fi);
    float len = 0.55 + 0.12 * sin(fi * 2.3);
    float u0 = k * 0.012;
    float line = 1.0 - smoothstep(0.6 * px, 1.8 * px, abs(v - c));
    float fade = 1.0 - smoothstep(len * 0.3, len, abs(u - u0));
    col = mix(col, u_edge * 1.6, line * fade * step(g, 0.75) * 0.55);
  }

  // Les rubans : cœur plein, flancs nets, un pli plus sombre ; les bouts se défont en grain.
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float k = fi - 3.0;
    float breath = sin(t * 0.35 + fi * 1.7);
    float w = (0.046 + 0.006 * sin(fi * 2.9)) * (1.0 + 0.05 * breath);
    float c = k * 0.074 + 0.012 * sin(fi * 2.3) + 0.003 * sin(t * 0.23 + fi * 1.3);
    float len = (0.36 - 0.03 * abs(k) + 0.06 * sin(fi * 1.9)) * (1.0 + 0.06 * sin(t * 0.27 + fi * 2.2));
    float u0 = k * 0.012 + 0.03 * sin(fi * 3.1);
    float dv = v - c;
    float du = u - u0;

    float side = 1.0 - smoothstep(w - 1.2 * px, w + 1.2 * px, abs(dv));
    if (side <= 0.0) continue;
    // Le bout se défait : densité qui tombe sur les 45 % extrêmes, bord mordu par un bruit lent.
    float bite = (noise(vec2(dv * 60.0 + fi * 7.0, t * 0.2)) - 0.5) * 0.08;
    float e = clamp((abs(du) + bite - len * 0.55) / (len * 0.45), 0.0, 1.0);
    float dens = 1.0 - e;
    float lit = step(g, dens * dens * (3.0 - 2.0 * dens));
    if (lit <= 0.0) continue;

    float across01 = dv / w;                                  // -1 … 1 d'un flanc à l'autre
    float shade = mix(0.74, 1.06, smoothstep(-1.0, 0.6, across01));
    float crease = 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.18, abs(across01 + 0.55)));
    vec3 body = mix(u_core, u_hi, smoothstep(0.1, 1.0, across01) * 0.55) * shade * crease;
    // En se défaisant, la couleur passe à l'indigo, avec de rares grains d'or.
    vec3 frayed = mix(u_edge, u_warm, step(g2, 0.06) * smoothstep(0.4, 0.9, e));
    vec3 c3 = mix(body, frayed, smoothstep(0.05, 0.55, e));
    col = mix(col, c3, side * lit);
  }

  // Sous le titre, la lumière se retire un peu : le texte reste lisible.
  col = mix(col, u_bg, 0.5 * textMask(frag, 50.0));
  col += (hash(cell + 53.0) - 0.5) * 0.025;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const hex = (h: string) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255] as const;

export function startFaisceaux(args: SceneArgs) {
  const core = hex("#5560f2");
  const hi = hex("#9aa3ff");
  const edge = hex("#231c78");
  const bg = hex("#05060b");
  const warm = hex("#f2c47e");
  return startGl({
    canvas: args.canvas,
    frag: FRAG_FAISCEAUX,
    maxRatio: 2,
    card: args.card,
    text: args.text,
    still: args.still,
    stillTime: 6,
    onFirstFrame: args.onFirstFrame,
    values: () => ({ u_core: core, u_hi: hi, u_edge: edge, u_bg: bg, u_warm: warm }),
  });
}
