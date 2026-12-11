/**
 * Moteur commun des fonds de la connexion : un seul fragment shader plein écran en WebGL2, sans
 * dépendance (le triangle vient de gl_VertexID, aucun tampon). Chargé après le premier affichage
 * par chaque direction ; tant qu'il n'a pas rendu sa première image, le fond CSS tient la place.
 *
 * Uniformes communs (pixels du canevas, origine en bas à gauche) :
 *   u_res    taille du canevas            u_time  secondes depuis le départ
 *   u_px     pixels du canevas par px CSS u_mouse x, y, présence du pointeur (0 → 1, lissée)
 *   u_card   la carte (x0, y0, x1, y1)    u_text  le bloc de texte à garder lisible
 * Pause quand l'onglet est caché ; mouvement réduit = une seule image, sans pointeur.
 */

export type Values = Record<string, number | readonly number[]>;

type Options = {
  canvas: HTMLCanvasElement;
  /** Corps GLSL ES 3.00 : fonctions + main() qui écrit `o`. Le préambule ci-dessous le précède. */
  frag: string;
  /** Pixels de rendu par px CSS (avant le plafond du devicePixelRatio). */
  scale?: number;
  /** Plafond du devicePixelRatio (1,5 par défaut ; 2 quand le grain doit rester fin sur Retina). */
  maxRatio?: number;
  card: () => Element | null;
  text: () => Element | null;
  /** Valeurs propres à la direction, relues à chaque image. */
  values?: (time: number) => Values;
  still: boolean;
  /** Temps figé du mode immobile (une image choisie, pas la première venue). */
  stillTime?: number;
  onFirstFrame: () => void;
};

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_px;
uniform vec3 u_mouse;
uniform vec4 u_card;
uniform vec4 u_text;
out vec4 o;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}
// Grain au pixel : hachage entier (pas de motif de trame à grande coordonnée, contrairement à hash).
float grain(vec2 p) {
  uvec2 q = uvec2(ivec2(p) + 65536);
  uint h = q.x * 1664525u + q.y * 1013904223u;
  h ^= h >> 16; h *= 2246822519u; h ^= h >> 13; h *= 3266489917u; h ^= h >> 16;
  return float(h) / 4294967295.0;
}
// Distance signée à un rectangle (x0, y0, x1, y1), en pixels du canevas.
float sdRect(vec2 p, vec4 r) {
  vec2 c = 0.5 * (r.xy + r.zw), h = 0.5 * (r.zw - r.xy);
  vec2 d = abs(p - c) - h;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
// 1 sur le bloc de texte, 0 à « reach » px CSS de lui : là, le fond se tait.
float textMask(vec2 p, float reach) { return 1.0 - smoothstep(0.0, reach * u_px, sdRect(p, u_text)); }
`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    if (process.env.NODE_ENV !== "production") console.warn(gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

/** Lance le fond ; renvoie l'arrêt, ou null si WebGL2 manque (le fond CSS reste alors seul). */
export function startGl(opts: Options): (() => void) | null {
  const { canvas } = opts;
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, HEAD + opts.frag);
  if (!vs || !fs) return null;
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindVertexArray(gl.createVertexArray());

  const locs = new Map<string, WebGLUniformLocation | null>();
  const loc = (name: string) => {
    if (!locs.has(name)) locs.set(name, gl.getUniformLocation(prog, name));
    return locs.get(name)!;
  };
  const set = (name: string, v: number | readonly number[]) => {
    const l = loc(name);
    if (!l) return;
    if (typeof v === "number") gl.uniform1f(l, v);
    else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
    else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
    else gl.uniform4f(l, v[0], v[1], v[2], v[3]);
  };

  // Un téléphone ou un écran Retina n'ont pas besoin de plus de 1,5 pixel de rendu par px CSS.
  const ratio = Math.min(window.devicePixelRatio || 1, opts.maxRatio ?? 1.5) * (opts.scale ?? 1);
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const frameMs = coarse ? 1000 / 30 : 0; // 30 images/s sur téléphone : la batterie avant tout
  let w = 0;
  let h = 0;

  function resize() {
    const box = canvas.getBoundingClientRect();
    w = Math.max(1, Math.round(box.width * ratio));
    h = Math.max(1, Math.round(box.height * ratio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl!.viewport(0, 0, w, h);
    }
  }

  // Rectangle d'un élément en pixels du canevas, origine en bas à gauche.
  const canvasBox = { left: 0, top: 0 };
  function rectOf(el: Element | null): [number, number, number, number] {
    if (!el) return [-1e4, -1e4, -1e4 + 1, -1e4 + 1];
    const r = el.getBoundingClientRect();
    const x0 = (r.left - canvasBox.left) * ratio;
    const x1 = (r.right - canvasBox.left) * ratio;
    const y1 = h - (r.top - canvasBox.top) * ratio;
    const y0 = h - (r.bottom - canvasBox.top) * ratio;
    return [x0, y0, x1, y1];
  }

  // Pointeur : cible brute, valeur lissée dans la boucle.
  const target = { x: 0, y: 0, seen: 0 };
  const mouse = { x: 0, y: 0, p: 0 };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    target.x = (e.clientX - canvasBox.left) * ratio;
    target.y = h - (e.clientY - canvasBox.top) * ratio;
    if (!target.seen) {
      mouse.x = target.x;
      mouse.y = target.y;
    }
    target.seen = performance.now();
  };
  if (!opts.still) window.addEventListener("pointermove", onMove, { passive: true });

  let raf = 0;
  let start = 0;
  let last = 0;
  let first = true;
  let lost = false;

  function draw(now: number) {
    const box = canvas.getBoundingClientRect();
    canvasBox.left = box.left;
    canvasBox.top = box.top;
    resize();
    const t = opts.still ? (opts.stillTime ?? 0) : (now - start) / 1000;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    const k = 1 - Math.exp(-dt * 7);
    mouse.x += (target.x - mouse.x) * k;
    mouse.y += (target.y - mouse.y) * k;
    const present = target.seen && now - target.seen < 2600 ? 1 : 0;
    mouse.p += (present - mouse.p) * (1 - Math.exp(-dt * 3));
    set("u_res", [w, h]);
    set("u_time", t);
    set("u_px", ratio);
    set("u_mouse", [mouse.x, mouse.y, mouse.p]);
    set("u_card", rectOf(opts.card()));
    set("u_text", rectOf(opts.text()));
    const extra = opts.values?.(t);
    if (extra) for (const name in extra) set(name, extra[name]);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    if (first) {
      first = false;
      opts.onFirstFrame();
    }
  }

  function frame(now: number) {
    raf = 0;
    if (lost || document.hidden) return;
    if (!start) start = now;
    if (frameMs && last && now - last < frameMs - 2) {
      raf = requestAnimationFrame(frame);
      return;
    }
    draw(now);
    if (!opts.still) raf = requestAnimationFrame(frame);
  }

  function resume() {
    if (!raf && !lost && !document.hidden && (!opts.still || first)) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  // Mouvement réduit : l'image se redessine seulement quand la page change de taille.
  const ro = new ResizeObserver(() => {
    if (opts.still && !first) raf = requestAnimationFrame((n) => draw(n));
  });
  ro.observe(canvas);
  const onVisibility = () => resume();
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    canvas.dataset.lost = "";
  };
  document.addEventListener("visibilitychange", onVisibility);
  canvas.addEventListener("webglcontextlost", onLost);
  resume();

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener("pointermove", onMove);
    document.removeEventListener("visibilitychange", onVisibility);
    canvas.removeEventListener("webglcontextlost", onLost);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
