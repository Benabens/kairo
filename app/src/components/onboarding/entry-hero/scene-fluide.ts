import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * Le panneau des directions 1, 2 et 4 (famille Handhold) : un dégradé fluide par domain warping
 * (bruit replié trois fois sur lui-même), animé lentement, que la souris pousse doucement. Le grain
 * est celui de la référence : la valeur lue est secouée pixel par pixel, ce qui sable les
 * transitions et laisse les aplats lisses, plus un grain de luminance très fin. Grain fixe dans
 * l'écran (pas de neige qui grésille) ; rendu jusqu'à 2 pixels par px CSS pour qu'il reste fin.
 */
export type Tone = "sombre" | "clair";

type Rgb = readonly [number, number, number];
type Palette = { c0: Rgb; c1: Rgb; c2: Rgb; c3: Rgb; c4: Rgb; grain: number; lum: number; shade: number; bias: readonly [number, number] };

const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

// c0 fond · c1 voile clair · c2 pervenche · c3 bleu profond · c4 or
const PALETTES: Record<Tone, Palette> = {
  sombre: { c0: hex("#0d1240"), c1: hex("#c9ceff"), c2: hex("#7c86ff"), c3: hex("#3b45cf"), c4: hex("#f2c47e"), grain: 0.06, lum: 0.025, shade: 0.55, bias: [0.07, -0.15] },
  clair: { c0: hex("#fcf6ea"), c1: hex("#fffefb"), c2: hex("#4f64ff"), c3: hex("#93a2ff"), c4: hex("#f6cf94"), grain: 0.1, lum: 0.03, shade: 0, bias: [0.08, -0.06] },
};

export const FRAG_FLUIDE = /* glsl */ `
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec3 u_c4;
uniform float u_grain;
uniform float u_lum;
uniform float u_shade;
uniform vec2 u_bias; // décale les seuils : x > 0 = plus de bleu, y > 0 = plus de chaud

// Bruit lisse à grande échelle : deux octaves seulement, la matière reste en grandes nappes.
float soft(vec2 p) { return 0.68 * noise(p) + 0.32 * noise(p * 2.07 + 7.13); }

void main() {
  vec2 frag = gl_FragCoord.xy;
  float s = max(u_res.x, u_res.y);
  vec2 p = (frag - 0.5 * u_res) / s;
  float t = u_time * 0.045;

  // La souris pousse la matière : un tourbillon doux autour du pointeur.
  vec2 m = (u_mouse.xy - 0.5 * u_res) / s;
  vec2 d = p - m;
  float infl = u_mouse.z * exp(-dot(d, d) * 9.0);
  p += vec2(-d.y, d.x) * infl * 0.35;

  // Domain warping (deux replis) : des bandes longues qui serpentent, comme un marbrage.
  vec2 z = p * 2.7;
  vec2 q = vec2(soft(z + vec2(0.0, t)), soft(z + vec2(5.2, 1.3) - t));
  vec2 r = vec2(soft(z + 2.7 * q + vec2(1.7, 9.2) + t * 0.5), soft(z + 2.7 * q + vec2(8.3, 2.8) - t * 0.4));
  float a = soft(z * 0.9 + 3.0 * r);   // nappe bleue
  float b = r.y;                       // nappe chaude

  // Le grain : un tirage par pixel, fixe, qui secoue la frontière entre deux couleurs.
  vec2 cell = floor(frag);
  float ga = (hash(cell) - 0.5) * u_grain;
  float gb = (hash(cell + 37.0) - 0.5) * u_grain;
  a += ga + u_bias.x;
  b += gb + u_bias.y;

  vec3 col = u_c0;
  col = mix(col, u_c4, smoothstep(0.47, 0.60, b));                          // or / abricot
  col = mix(col, u_c1, smoothstep(0.40, 0.50, a) * 0.85);                  // la lumière autour du bleu
  col = mix(col, u_c3, smoothstep(0.50, 0.57, a));                          // bleu clair
  col = mix(col, u_c2, smoothstep(0.56, 0.63, a));                          // pervenche

  // Le bas s'assombrit (sombre) pour le titre.
  float low = smoothstep(0.15, -0.5, (frag.y - 0.5 * u_res.y) / u_res.y * 1.4);
  col = mix(col, u_c0 * 0.7, low * u_shade);

  col += (hash(cell + 53.0) - 0.5) * u_lum;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function startFluide(args: SceneArgs & { tone: Tone }) {
  const pal = PALETTES[args.tone];
  return startGl({
    canvas: args.canvas,
    frag: FRAG_FLUIDE,
    maxRatio: 2,
    card: () => null,
    text: () => null,
    still: args.still,
    stillTime: 34,
    onFirstFrame: args.onFirstFrame,
    values: () => ({ u_c0: pal.c0, u_c1: pal.c1, u_c2: pal.c2, u_c3: pal.c3, u_c4: pal.c4, u_grain: pal.grain, u_lum: pal.lum, u_shade: pal.shade, u_bias: pal.bias }),
  });
}
