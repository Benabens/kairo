import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * E · L'heure — la lumière d'une fenêtre sur le mur, à l'heure de la personne. Le soleil se lève,
 * traverse et se couche (hauteur et course déduites de l'heure locale et du mois), le feuillage
 * bouge dans la tache, la carte y porte son ombre ; la nuit, la tache devient un clair de lune.
 */
const FRAG = /* glsl */ `
uniform vec4 u_sun; // hauteur 0..1, course 0..1, jour 0..1 (fondu au lever et au coucher), feuillage 0..1

float box(vec2 uv, float blur) {
  vec2 d = abs(uv) - 0.5;
  return 1.0 - smoothstep(-blur, blur, max(d.x, d.y));
}

void main() {
  float H = u_res.y;
  vec2 q = gl_FragCoord.xy / H;
  float aspect = u_res.x / u_res.y;
  float height = u_sun.x, travel = u_sun.y, day = u_sun.z;
  float t = u_time;

  // Le mur : bleu d'encre la nuit, taupe le jour, brique au lever et au coucher.
  vec3 wallNight = vec3(0.040, 0.047, 0.075);
  vec3 wallDusk = vec3(0.115, 0.072, 0.066);
  vec3 wallNoon = vec3(0.118, 0.106, 0.094);
  vec3 wall = mix(wallNight, mix(wallDusk, wallNoon, smoothstep(0.08, 0.45, height)), day);
  // Un léger dégradé vertical : le mur s'assombrit vers le haut, comme sous un plafond.
  wall *= mix(1.08, 0.82, q.y);

  // La tache : une fenêtre à deux battants et trois carreaux, projetée en parallélogramme.
  vec2 c = vec2(mix(aspect * 0.80, aspect * 0.22, travel), mix(0.66, 0.40, height));
  float ww = 0.46;
  float hh = mix(0.74, 0.40, height);
  float k = mix(-1.1, 1.1, travel) * (1.0 - 0.55 * height);
  vec2 d = q - c;
  vec2 uv = vec2((d.x - k * d.y) / ww, d.y / hh);
  float blur = 0.012 + 0.035 * (1.0 - height) + 0.03 * clamp(0.5 - uv.y, 0.0, 1.0);
  float pane = box(uv, blur);
  float bars = 1.0 - smoothstep(0.018 - blur, 0.018 + blur, abs(uv.x));
  bars = max(bars, 1.0 - smoothstep(0.022 - blur, 0.022 + blur, abs(abs(uv.y) - 0.1667)));
  float light = pane * (1.0 - 0.92 * bars);

  // Le feuillage devant la fenêtre : taches qui respirent avec un vent lent.
  vec2 wind = vec2(sin(t * 0.31) * 0.035 + sin(t * 0.83) * 0.008, cos(t * 0.27) * 0.025);
  float leaves = fbm(q * 3.6 + wind + 0.7 * fbm(q * 1.3 + vec2(t * 0.025, 0.0)));
  float shade = smoothstep(0.47, 0.60, leaves) * u_sun.w;
  light *= 1.0 - 0.72 * shade;

  // La carte posée sur le mur porte son ombre dans la tache, du côté opposé au soleil.
  vec4 card = u_card / H;
  vec2 off = vec2((travel - 0.5) * 0.07, -0.025 - 0.035 * (1.0 - height));
  float cs = 1.0 - smoothstep(-0.018, 0.018, sdRect(q - off, card));
  light *= 1.0 - 0.8 * cs;

  // Couleur de la lumière : orange rasant, blanc chaud à midi, bleu froid la nuit.
  vec3 sunCol = mix(vec3(1.0, 0.50, 0.26), vec3(1.0, 0.85, 0.66), smoothstep(0.04, 0.5, height));
  vec3 moonCol = vec3(0.56, 0.66, 1.0);
  vec3 col = mix(moonCol, sunCol, day);
  // La lune entre et sort en fondu : pas de saut quand la nuit commence ou finit.
  float edge = smoothstep(0.0, 0.06, travel) * smoothstep(1.0, 0.94, travel);
  float power = mix(0.27 * edge, mix(0.50, 0.62, height), day);

  // Le texte reste lisible : la tache s'éteint à moitié derrière lui.
  float quiet = 1.0 - 0.55 * textMask(gl_FragCoord.xy, 90.0);
  // Un halo large autour de la tache : l'air de la pièce.
  float halo = box(uv * 0.72, 0.22) * 0.10;
  vec3 rgb = wall + col * power * (light + halo) * quiet;

  // Vignette douce et grain de pellicule.
  vec2 v = (q - vec2(aspect * 0.5, 0.5)) / vec2(aspect, 1.0);
  rgb *= 1.0 - 0.55 * dot(v, v);
  rgb += (hash(gl_FragCoord.xy + fract(t * 7.0) * 91.0) - 0.5) * 0.028;
  o = vec4(rgb, 1.0);
}
`;

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Hauteur et course du soleil à une minute de la journée (heure locale), pour l'Europe à peu près :
 * midi solaire vers 12 h 30 (13 h 30 en heure d'été), jour court en hiver, long en été.
 */
export function sunAt(minutes: number, date: Date): [number, number, number] {
  const h = minutes / 60;
  const year = date.getFullYear();
  const dst = new Date(year, 0, 1).getTimezoneOffset() - date.getTimezoneOffset() > 0 ? 1 : 0;
  const start = new Date(year, 0, 0).getTime();
  const doy = (date.getTime() - start) / 86_400_000;
  const season = -Math.cos((2 * Math.PI * (doy + 10)) / 365); // −1 au solstice d'hiver, +1 en été
  const noon = 12.5 + dst;
  const half = 6 + 1.9 * season;
  const rise = noon - half;
  const span = 2 * half;
  const travelDay = (h - rise) / span;
  const peak = 0.55 + 0.3 * (season + 1) * 0.5;
  if (travelDay > -0.04 && travelDay < 1.04) {
    const tt = Math.min(1, Math.max(0, travelDay));
    const height = Math.sin(Math.PI * tt) * peak;
    const day = smooth(-0.04, 0.03, travelDay) * smooth(1.04, 0.97, travelDay);
    return [height, tt, day];
  }
  // La nuit : la lune fait le même chemin, plus bas.
  let n = (h - (rise + span)) / (24 - span);
  if (n < 0) n += 24 / (24 - span);
  n = Math.min(1, Math.max(0, n));
  return [Math.sin(Math.PI * n) * 0.45, n, 0];
}

export function startHeure(args: SceneArgs & { minutes: () => number }) {
  let shown = args.minutes();
  let last = 0;
  return startGl({
    ...args,
    frag: FRAG,
    scale: 0.75, // une lumière douce n'a pas besoin de tous les pixels
    stillTime: 3,
    values: (time) => {
      // Quand on fait glisser l'heure, la lumière suit sans sauter (par le plus court chemin).
      const target = args.minutes();
      const dt = Math.min(0.1, Math.max(0, time - last));
      last = time;
      let delta = target - shown;
      if (delta > 720) delta -= 1440;
      if (delta < -720) delta += 1440;
      shown = args.still ? target : (shown + delta * (1 - Math.exp(-dt * 6)) + 1440) % 1440;
      const [height, travel, day] = sunAt(shown, new Date());
      return { u_sun: [height, travel, day, 1] };
    },
  });
}
