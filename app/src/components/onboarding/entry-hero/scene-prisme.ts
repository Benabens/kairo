import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * Fond 2, le prisme : la stèle du logo (carré arrondi, i gravé en réserve) taillée dans un verre
 * épais, qui tourne lentement derrière le titre. Derrière elle, une fente de lumière qu'on ne voit qu'à
 * travers elle ; le verre la plie et l'ouvre en spectre (pervenche → or : trois indices, un par couleur). Lancer de rayons sur
 * une distance signée, avec un plafond de pas : une seule réfraction d'entrée, une de sortie.
 */
export const FRAG_PRISME = /* glsl */ `
const vec3 BG = vec3(0.014, 0.016, 0.028);

mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }

float sdBox(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
float sdSlot(vec3 p, vec2 c, vec2 h) {
  // Une gravure : une gélule creusée dans la face avant.
  vec3 q = p - vec3(c, 0.17);
  return sdBox(q, vec3(h, 0.07), h.x * 0.98);
}

mat3 R;
float map(vec3 p) {
  vec3 q = R * p;
  float d = sdBox(q, vec3(0.5, 0.5, 0.17), 0.09);
  float g = min(sdSlot(q, vec2(0.0, 0.03), vec2(0.047, 0.0625)), sdSlot(q, vec2(0.0, -0.208), vec2(0.047, 0.115)));
  return max(d, -g);
}
vec3 normalAt(vec3 p) {
  vec2 e = vec2(0.0015, 0.0);
  return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx)));
}

// Ce qu'il y a derrière : la nuit, une fente de lumière verticale, une lueur basse.
float slit(vec3 d, float x, float w) { return exp(-pow((d.x - x) / w, 2.0)) * smoothstep(0.55, 0.05, abs(d.y + 0.02)); }
vec3 env(vec3 d, float direct) {
  vec3 c = BG + vec3(0.07, 0.08, 0.2) * exp(-dot(d.xy, d.xy) / 0.06);
  // Les fentes ne se voient qu'à travers le verre (direct = 0) : en face, seulement leur lueur.
  c += vec3(0.85, 0.9, 1.0) * 1.2 * slit(d, -0.035, 0.005) * direct;
  c += vec3(0.55, 0.6, 1.0) * mix(0.06, 0.5, direct) * slit(d, -0.035, 0.05);
  c += vec3(1.0, 0.78, 0.45) * 0.5 * slit(d, 0.11, 0.004) * direct;
  c += vec3(1.0, 0.75, 0.42) * 0.1 * exp(-pow(d.y + 0.32, 2.0) / 0.004) * exp(-pow(d.x / 0.4, 2.0));
  return c;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  // Sur téléphone, l'échelle suit la largeur : la stèle reste à la taille de l'écran.
  float s = min(u_res.y, 1.15 * u_res.x);
  // La stèle se tient entre la carte et le titre, à mi-hauteur.
  bool both = u_card.z > u_card.x + 1.0 && u_text.z > u_text.x + 1.0;
  vec2 cc = both ? vec2(mix(u_card.z, u_text.x, 0.45), 0.47 * u_res.y) : vec2(0.55 * u_res.x, 0.5 * u_res.y);
  // Téléphone (portrait) : la carte prend la largeur ; la stèle se pose sous son bord bas, à moitié
  // derrière le verre.
  if (both && u_res.x < u_res.y) cc = vec2(0.64 * u_res.x, u_card.y + 0.02 * s);
  vec2 p = (frag - cc) / s;
  float t = u_time;
  float mx = u_mouse.z * (u_mouse.x / u_res.x - 0.5);
  float my = u_mouse.z * (u_mouse.y / u_res.y - 0.5);
  R = rotX(-0.18 + 0.05 * sin(t * 0.13) - 0.25 * my) * rotY(0.62 + 0.32 * sin(t * 0.07) + 0.6 * mx);

  vec3 ro = vec3(0.0, 0.0, 3.4);
  vec3 rd = normalize(vec3(p, -0.95));
  vec3 col = env(rd, 0.0);

  // Lancer : une sphère englobante d'abord (rayon 0,8), sinon le fond.
  float b = dot(ro, rd), c = dot(ro, ro) - 0.64, h = b * b - c;
  if (h > 0.0) {
    float tt = -b - sqrt(h);
    bool hit = false;
    for (int i = 0; i < 64; i++) {
      float d = map(ro + rd * tt);
      if (d < 0.0008) { hit = true; break; }
      tt += d;
      if (tt > 4.6) break;
    }
    if (hit) {
      vec3 pos = ro + rd * tt;
      vec3 n = normalAt(pos);
      float fres = 0.04 + 0.96 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
      vec3 refl = env(reflect(rd, n), 0.35);
      // Dans le verre : on cherche la sortie en marchant sur la distance retournée.
      vec3 rIn = refract(rd, n, 1.0 / 1.5);
      vec3 q = pos - n * 0.004;
      float ti = 0.0;
      for (int i = 0; i < 40; i++) {
        float d = -map(q + rIn * ti);
        if (d < 0.0008) break;
        ti += max(d, 0.002);
      }
      vec3 pOut = q + rIn * ti;
      vec3 nOut = -normalAt(pOut);
      vec3 through;
      vec3 rr = refract(rIn, nOut, 1.47), rg = refract(rIn, nOut, 1.5), rb = refract(rIn, nOut, 1.535);
      vec3 rt = reflect(rIn, nOut);
      through.r = env(dot(rr, rr) > 0.0 ? rr : rt, 1.0).r;
      through.g = env(dot(rg, rg) > 0.0 ? rg : rt, 1.0).g;
      through.b = env(dot(rb, rb) > 0.0 ? rb : rt, 1.0).b;
      // Pas d'arc-en-ciel : l'écart des indices se lit en or d'un côté, en pervenche de l'autre.
      float L = dot(through, vec3(0.33));
      through = L * vec3(0.82, 0.86, 1.0) + max(through.r - through.b, 0.0) * vec3(1.0, 0.72, 0.38) + max(through.b - through.r, 0.0) * vec3(0.45, 0.52, 1.0);
      through *= vec3(0.92, 0.95, 1.08) * exp(-ti * 0.35);
      col = mix(through * 1.25, refl, fres) + vec3(0.035, 0.04, 0.075);
      // Le liseré des arêtes : là où la normale tourne vite.
      float edge = 1.0 - smoothstep(0.0, 0.5, length(fwidth(n)) * s * 0.02);
      col += vec3(0.75, 0.8, 1.0) * 0.18 * (1.0 - edge);
    }
  }

  col = mix(col, BG, 0.35 * textMask(frag, 40.0));
  col += (grain(floor(frag)) - 0.5) * 0.03;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function startPrisme(args: SceneArgs) {
  return startGl({ ...args, frag: FRAG_PRISME, maxRatio: 1.5, stillTime: 9 });
}
