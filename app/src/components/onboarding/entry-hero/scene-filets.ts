import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * Fond 4, les filets : des fils de lumière très fins qui partent de la droite (de partout, hors
 * champ) et se resserrent vers la carte, comme les offres qui viennent à toi. Chaque fil est une
 * courbe douce ; une impulsion lente y glisse vers la carte. Près de la carte, ils se rejoignent en
 * un faisceau serré qui allume son bord droit. Aucune particule : des traits d'un pixel, grainés.
 */
export const FRAG_FILETS = /* glsl */ `
const vec3 BG = vec3(0.013, 0.015, 0.027);
const vec3 LINE = vec3(0.55, 0.62, 1.0);
const vec3 GOLD = vec3(1.0, 0.78, 0.47);
const int N = 26;

void main() {
  vec2 frag = gl_FragCoord.xy;
  float s = u_res.y;
  float px = 1.0 / s;
  float t = u_time;
  // Le point d'arrivée : le bord droit de la carte, à mi-hauteur (à défaut, le tiers gauche).
  bool hasCard = u_card.z > u_card.x + 1.0;
  vec2 target = hasCard ? vec2(u_card.z, 0.5 * (u_card.y + u_card.w)) : vec2(0.33 * u_res.x, 0.5 * u_res.y);
  float cardH = hasCard ? (u_card.w - u_card.y) / s : 0.6;
  vec2 p = (frag - target) / s;                    // origine sur le bord de la carte
  // Jusqu'au bord droit de l'écran ; sur téléphone (pas de place à droite), la courbe file hors
  // champ et les fils se lisent surtout sous la carte, floutés par le verre.
  float span = max((u_res.x - target.x) / s + 0.1, 0.6);
  float mx = u_mouse.z * (u_mouse.y / u_res.y - 0.5);

  vec3 col = BG;
  float x = clamp(p.x / span, 0.0, 1.0);
  float under = 1.0 - smoothstep(-0.02, 0.0, p.x);   // sous la carte : le faisceau serré           // 0 à la carte, 1 au bord droit
  // Les fils passent sous la carte (le verre les floute) et s'éteignent avant son bord gauche.
  float cardW = hasCard ? (u_card.z - u_card.x) / s : 0.4;
  float side = smoothstep(-cardW * 0.85, -cardW * 0.2, p.x);
  float g = grain(floor(frag));

  for (int i = 0; i < N; i++) {
    float fi = float(i);
    float h1 = hash(vec2(fi, 3.1)), h2 = hash(vec2(fi, 7.7)), h3 = hash(vec2(fi, 11.3));
    // Hauteur de départ (à droite), d'arrivée (sur le bord de la carte, dans sa hauteur).
    float y0 = (h1 - 0.5) * 1.3 + 0.12 * sin(t * 0.05 + fi) + 0.08 * mx;
    float y1 = (h2 - 0.5) * cardH * 0.3;
    // Courbe : on garde la hauteur de départ longtemps, puis on plonge vers la carte.
    float k = smoothstep(0.0, 1.0, pow(x, 0.75 + 0.6 * h3));
    float y = mix(y1, y0, k) + 0.015 * sin(x * 7.0 + fi * 2.3 + t * 0.15) * x;
    float d = abs(p.y - mix(y, y1 * 0.6, under));
    // La pente locale garde une épaisseur constante à l'écran.
    float w = (0.5 + 0.5 * h3) * px * (1.0 + 0.8 * (1.0 - x) * (1.0 - x));
    float line = exp(-pow(d / w, 2.0));
    // L'impulsion : une lueur qui glisse vers la carte, chaque fil à son rythme.
    float ph = fract(-t * (0.035 + 0.03 * h1) + h2);
    float pulse = exp(-pow((x - ph) / 0.06, 2.0));
    float base = 0.22 + 0.28 * h3;
    float near = 0.3 * (1.0 - x) * (1.0 - x);
    float a = line * (base + near + 1.6 * pulse) * side;
    vec3 c = mix(LINE, GOLD, step(0.9, h3) * 0.8);
    col += c * a;
    // Un halo très doux autour de l'impulsion.
    col += c * 0.05 * exp(-pow(d / (14.0 * px), 2.0)) * pulse * side;
  }
  // Là où ils arrivent : le bord droit de la carte s'allume, un liseré qui respire.
  col += LINE * 0.07 * exp(-length(p * vec2(1.0, 2.2)) / 0.18) * side;

  // Grain : les fils se défont en points sur leurs bords, rien ne reste lisse.
  col *= 0.88 + 0.24 * g;
  col = mix(col, BG, 0.4 * textMask(frag, 60.0));
  col += (grain(floor(frag) + 17.0) - 0.5) * 0.026;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function startFilets(args: SceneArgs) {
  return startGl({ ...args, frag: FRAG_FILETS, maxRatio: 2, stillTime: 11 });
}
