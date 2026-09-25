import { execFileSync } from "node:child_process";
import { access, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { build } from "esbuild";
import { PNG } from "pngjs";
import puppeteer from "puppeteer-core";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "../..");
const FRAMES_DIR = path.join(SCRIPT_DIR, ".frames");
const PREVIEW_DIR = path.join(SCRIPT_DIR, ".preview");
const VERIFY_DIR = path.join(SCRIPT_DIR, ".verification");
const OUTPUT_DIR = path.join(ROOT_DIR, "app/public/landing");
const HTML_PATH = path.join(SCRIPT_DIR, "render.html");
const BUNDLE_PATH = path.join(SCRIPT_DIR, "render.bundle.js");
const MEASUREMENTS_PATH = path.join(SCRIPT_DIR, "angle-measurements.json");
const VIDEO_PATH = path.join(OUTPUT_DIR, "kairo-object.mp4");
const POSTER_PATH = path.join(OUTPUT_DIR, "kairo-object-poster.jpg");
const FRAME_COUNT = 300;
const FPS = 30;
const RENDER_SIZE = 1600;
const OUTPUT_SIZE = 400;
const CHECK_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];
// Lisibilité du mouvement : écart moyen absolu par pixel d'objet entre deux
// angles consécutifs. En dessous, la rotation ne se voit pas.
const MOTION_THRESHOLD = 12;
const preview = process.argv.includes("--preview");
const angleDirectory = preview ? PREVIEW_DIR : VERIFY_DIR;

function run(command, args, { capture = false, ...options } = {}) {
  return execFileSync(command, args, {
    cwd: ROOT_DIR,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    ...options,
  });
}

async function executable(pathname) {
  try {
    await access(pathname, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (await executable(candidate)) return candidate;
  }
  throw new Error("Aucune installation locale de Chrome/Chromium trouvée. Définir CHROME_PATH.");
}

async function resetDirectory(directory) {
  const relative = path.relative(SCRIPT_DIR, directory);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refus de nettoyer un dossier hors de render-object: ${directory}`);
  }
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
}

function framePath(directory, index) {
  return path.join(directory, `frame-${String(index).padStart(3, "0")}.png`);
}

function anglePath(directory, angle) {
  return path.join(directory, `angle-${String(angle).padStart(3, "0")}.png`);
}

async function capture(chromePath) {
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    defaultViewport: { width: RENDER_SIZE, height: RENDER_SIZE, deviceScaleFactor: 1 },
    args: [
      "--allow-file-access-from-files",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--enable-gpu-rasterization",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--use-angle=metal",
      "--no-first-run",
    ],
  });
  const errors = [];
  const blockedRequests = [];

  try {
    const page = await browser.newPage();
    page.on("pageerror", (error) => errors.push(error.stack || error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
    });
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const url = request.url();
      if (/^(file|data|blob):/.test(url)) request.continue();
      else {
        blockedRequests.push(url);
        request.abort();
      }
    });

    await page.goto(pathToFileURL(HTML_PATH).href, { waitUntil: "load", timeout: 60_000 });
    await page.waitForFunction(
      () => window.renderReady === true || Boolean(window.renderFailure),
      { timeout: 180_000 },
    );
    const failure = await page.evaluate(() => window.renderFailure || null);
    if (failure) throw new Error(`La scène n'a pas pu être initialisée:\n${failure}`);
    const info = await page.evaluate(() => window.renderInfo);
    console.log(`WebGL: ${info.webglRenderer}`);
    console.log(`Proportions: ${JSON.stringify(info.proportions)}`);

    if (!preview) {
      console.log(`Capture vidéo: ${FRAME_COUNT} frames à ${info.width}x${info.height}`);
      for (let index = 0; index < FRAME_COUNT; index += 1) {
        await page.evaluate((frameIndex) => window.renderFrame(frameIndex), index);
        await page.screenshot({
          path: framePath(FRAMES_DIR, index),
          type: "png",
          captureBeyondViewport: false,
        });
        if ((index + 1) % 10 === 0 || index === 0) console.log(`Frames: ${index + 1}/${FRAME_COUNT}`);
      }
    }

    console.log("Capture des huit angles de contrôle");
    for (const angle of CHECK_ANGLES) {
      await page.evaluate((degrees) => window.renderAngle(degrees), angle);
      await page.screenshot({
        path: anglePath(angleDirectory, angle),
        type: "png",
        captureBeyondViewport: false,
      });
    }

    if (blockedRequests.length > 0) {
      throw new Error(`Requête réseau interdite détectée: ${blockedRequests.join(", ")}`);
    }
    if (errors.length > 0) throw new Error(`Erreur(s) navigateur:\n${errors.join("\n")}`);
  } finally {
    await browser.close();
  }
}

function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function hsv(r, g, b) {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let hue = 0;
  if (delta > 0) {
    if (max === red) hue = 60 * (((green - blue) / delta) % 6);
    else if (max === green) hue = 60 * ((blue - red) / delta + 2);
    else hue = 60 * ((red - green) / delta + 4);
  }
  if (hue < 0) hue += 360;
  return { hue, saturation: max === 0 ? 0 : delta / max, value: max };
}

function backgroundOf(png) {
  const cornerSize = Math.min(32, png.width, png.height);
  const background = [0, 0, 0];
  let cornerPixels = 0;
  for (let y = 0; y < cornerSize; y += 1) {
    for (let x = 0; x < cornerSize; x += 1) {
      const offset = (y * png.width + x) * 4;
      background[0] += png.data[offset];
      background[1] += png.data[offset + 1];
      background[2] += png.data[offset + 2];
      cornerPixels += 1;
    }
  }
  return background.map((channel) => channel / cornerPixels);
}

function bandsOf(png, background) {
  const rowBounds = Array.from({ length: png.height }, () => ({ minX: png.width, maxX: -1, count: 0 }));
  let ySum = 0;
  let yMax = 0;
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const offset = (y * png.width + x) * 4;
      const r = png.data[offset];
      const g = png.data[offset + 1];
      const b = png.data[offset + 2];
      const pixelY = luminance(r, g, b);
      ySum += pixelY;
      yMax = Math.max(yMax, pixelY);
      const colorDistance = Math.hypot(r - background[0], g - background[1], b - background[2]);
      if (colorDistance > 14) {
        rowBounds[y].count += 1;
        rowBounds[y].minX = Math.min(rowBounds[y].minX, x);
        rowBounds[y].maxX = Math.max(rowBounds[y].maxX, x);
      }
    }
  }

  const activeRows = rowBounds.map((row) => row.count >= 8);
  const detectedBands = [];
  let start = -1;
  let lastActive = -1;
  for (let y = 0; y <= activeRows.length; y += 1) {
    if (y < activeRows.length && activeRows[y]) {
      if (start < 0) start = y;
      lastActive = y;
    }
    const gap = start >= 0 && (y === activeRows.length || y - lastActive > 6);
    if (gap) {
      let minX = png.width;
      let maxX = -1;
      for (let row = start; row <= lastActive; row += 1) {
        minX = Math.min(minX, rowBounds[row].minX);
        maxX = Math.max(maxX, rowBounds[row].maxX);
      }
      detectedBands.push({
        minX,
        maxX,
        minY: start,
        maxY: lastActive,
        width: maxX - minX + 1,
        height: lastActive - start + 1,
      });
      start = -1;
      lastActive = -1;
    }
  }

  // Le rai au sol est volontairement beaucoup plus large que les trois volumes.
  // On mesure exclusivement les trois bandes compactes de la marque.
  return {
    bands: detectedBands.filter((band) => band.width < png.width * 0.35 && band.height >= 45),
    ySum,
    yMax,
  };
}

// Masque des pixels de l'objet : dans une des trois bandes, et distinct du fond.
function objectMaskOf(png, background, bands) {
  const mask = new Uint8Array(png.width * png.height);
  for (const band of bands) {
    for (let y = band.minY; y <= band.maxY; y += 1) {
      for (let x = band.minX; x <= band.maxX; x += 1) {
        const index = y * png.width + x;
        const offset = index * 4;
        const colorDistance = Math.hypot(
          png.data[offset] - background[0],
          png.data[offset + 1] - background[1],
          png.data[offset + 2] - background[2],
        );
        if (colorDistance > 6) mask[index] = 1;
      }
    }
  }
  return mask;
}

async function readAngle(directory, angle) {
  const png = PNG.sync.read(await readFile(anglePath(directory, angle)));
  const background = backgroundOf(png);
  const { bands, ySum, yMax } = bandsOf(png, background);
  return { angle, png, background, bands, ySum, yMax, mask: objectMaskOf(png, background, bands) };
}

function measureImage({ angle, png, bands, ySum, yMax, mask }) {
  let objectPixels = 0;
  let stonePixels = 0;
  let stoneSaturationSum = 0;
  let indigoPixels = 0;
  const stoneLuminances = [];
  for (const band of bands) {
    for (let y = band.minY; y <= band.maxY; y += 1) {
      for (let x = band.minX; x <= band.maxX; x += 1) {
        const index = y * png.width + x;
        if (mask[index] === 0) continue;
        const offset = index * 4;
        const r = png.data[offset];
        const g = png.data[offset + 1];
        const b = png.data[offset + 2];
        const color = hsv(r, g, b);
        const isIndigo =
          color.hue >= 220 &&
          color.hue <= 290 &&
          color.saturation >= 0.16 &&
          color.value >= 0.12;
        objectPixels += 1;
        if (isIndigo) indigoPixels += 1;
        else {
          stonePixels += 1;
          stoneSaturationSum += color.saturation;
          stoneLuminances.push(luminance(r, g, b));
        }
      }
    }
  }

  stoneLuminances.sort((a, b) => a - b);
  const percentile = (amount) =>
    stoneLuminances[Math.floor((stoneLuminances.length - 1) * amount)] ?? 0;
  const p10 = percentile(0.1);
  const p90 = percentile(0.9);
  const stoneLuminanceMean =
    stoneLuminances.reduce((sum, value) => sum + value, 0) /
    Math.max(stoneLuminances.length, 1);
  const stoneLuminanceVariance =
    stoneLuminances.reduce(
      (sum, value) => sum + (value - stoneLuminanceMean) ** 2,
      0,
    ) / Math.max(stoneLuminances.length, 1);

  const distinct =
    bands.length === 3 &&
    bands.every((band) => band.width >= 45 && band.height >= 45) &&
    bands[1].minY - bands[0].maxY >= 12 &&
    bands[2].minY - bands[1].maxY >= 12;
  return {
    angle,
    yavg: Number((ySum / (png.width * png.height)).toFixed(4)),
    ymax: Number(yMax.toFixed(4)),
    stoneSaturationAvg: Number(((stoneSaturationSum / Math.max(stonePixels, 1)) * 100).toFixed(4)),
    indigoPercent: Number(((indigoPixels / Math.max(objectPixels, 1)) * 100).toFixed(4)),
    stoneP10: Number(p10.toFixed(4)),
    stoneP90: Number(p90.toFixed(4)),
    stoneDecileContrast: Number((p90 - p10).toFixed(4)),
    stoneLuminanceStdDev: Number(Math.sqrt(stoneLuminanceVariance).toFixed(4)),
    distinct,
    bands,
  };
}

// Lisibilité du mouvement : écart moyen absolu par pixel entre deux angles
// consécutifs, restreint à l'union des pixels d'objet des deux images. Un objet
// axisymétrique et lisse tourne sans rien changer à l'image : cette mesure est
// la seule qui le dise.
function motionBetween(first, second) {
  let sum = 0;
  let pixels = 0;
  for (let index = 0; index < first.mask.length; index += 1) {
    if (first.mask[index] === 0 && second.mask[index] === 0) continue;
    const offset = index * 4;
    sum += Math.abs(first.png.data[offset] - second.png.data[offset]);
    sum += Math.abs(first.png.data[offset + 1] - second.png.data[offset + 1]);
    sum += Math.abs(first.png.data[offset + 2] - second.png.data[offset + 2]);
    pixels += 1;
  }
  return {
    pair: `${first.angle}→${second.angle}`,
    pixels,
    mae: Number((sum / Math.max(pixels * 3, 1)).toFixed(4)),
  };
}

async function measureAngles() {
  const measurements = [];
  const motion = [];
  let first = null;
  let previous = null;
  for (const angle of CHECK_ANGLES) {
    const frame = await readAngle(angleDirectory, angle);
    measurements.push(measureImage(frame));
    if (previous) motion.push(motionBetween(previous, frame));
    if (!first) first = frame;
    previous = frame;
  }
  motion.push(motionBetween(previous, first));

  console.table(
    measurements.map(({ angle, yavg, ymax, stoneSaturationAvg, indigoPercent, stoneDecileContrast, stoneLuminanceStdDev, distinct, bands }) => ({
      angle,
      YAVG: yavg,
      YMAX: ymax,
      "SAT pierre %": stoneSaturationAvg,
      "Indigo %": indigoPercent,
      "Δ P90-P10": stoneDecileContrast,
      "σ pierre": stoneLuminanceStdDev,
      distinct,
      widths: bands.map((band) => band.width).join("/"),
      gaps: bands.length === 3
        ? `${bands[1].minY - bands[0].maxY}/${bands[2].minY - bands[1].maxY}`
        : "—",
    })),
  );
  console.table(motion.map(({ pair, mae, pixels }) => ({ paire: pair, "MAE /255": mae, pixels })));
  await writeFile(MEASUREMENTS_PATH, `${JSON.stringify({ angles: measurements, motion }, null, 2)}\n`);

  const summary = {
    lowestYavg: measurements.reduce((lowest, current) =>
      current.yavg < lowest.yavg ? current : lowest),
    maxStoneSaturation: measurements.reduce((highest, current) =>
      current.stoneSaturationAvg > highest.stoneSaturationAvg ? current : highest),
    minIndigoPercent: measurements.reduce((lowest, current) =>
      current.indigoPercent < lowest.indigoPercent ? current : lowest),
    maxIndigoPercent: measurements.reduce((highest, current) =>
      current.indigoPercent > highest.indigoPercent ? current : highest),
    minDecileContrast: measurements.reduce((lowest, current) =>
      current.stoneDecileContrast < lowest.stoneDecileContrast ? current : lowest),
    minLuminanceStdDev: measurements.reduce((lowest, current) =>
      current.stoneLuminanceStdDev < lowest.stoneLuminanceStdDev ? current : lowest),
    minMotion: motion.reduce((lowest, current) => (current.mae < lowest.mae ? current : lowest)),
  };

  console.log(`YAVG_MIN ${summary.lowestYavg.yavg} @ ${summary.lowestYavg.angle}°`);
  console.log(
    `SATURATION_PIERRE_MAX ${summary.maxStoneSaturation.stoneSaturationAvg}% @ ${summary.maxStoneSaturation.angle}°`,
  );
  console.log(
    `INDIGO ${summary.minIndigoPercent.indigoPercent}% @ ${summary.minIndigoPercent.angle}° → ${summary.maxIndigoPercent.indigoPercent}% @ ${summary.maxIndigoPercent.angle}°`,
  );
  console.log(
    `CONTRASTE_DECILE_MIN ${summary.minDecileContrast.stoneDecileContrast} @ ${summary.minDecileContrast.angle}°`,
  );
  console.log(
    `ECART_TYPE_MIN ${summary.minLuminanceStdDev.stoneLuminanceStdDev} @ ${summary.minLuminanceStdDev.angle}°`,
  );
  console.log(`MOUVEMENT_MIN ${summary.minMotion.mae}/255 sur la paire ${summary.minMotion.pair}°`);

  const failures = measurements.filter(
    (measurement) =>
      !measurement.distinct ||
      measurement.stoneSaturationAvg >= 18 ||
      measurement.indigoPercent < 3.5 ||
      measurement.indigoPercent > 5 ||
      measurement.stoneDecileContrast <= 90 ||
      measurement.stoneLuminanceStdDev <= 38,
  );
  const motionFailures = motion.filter((pair) => pair.mae <= MOTION_THRESHOLD);
  if (failures.length > 0 || motionFailures.length > 0) {
    throw new Error(
      [
        failures.length > 0
          ? `Contrôle visuel hors limites aux angles: ${failures.map(({ angle }) => angle).join(", ")}`
          : null,
        motionFailures.length > 0
          ? `Mouvement illisible (MAE ≤ ${MOTION_THRESHOLD}/255) sur: ${motionFailures.map(({ pair, mae }) => `${pair}° = ${mae}`).join(", ")}`
          : null,
      ].filter(Boolean).join("\n"),
    );
  }
  return summary;
}

async function encodeOutputs() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  run("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-framerate", String(FPS), "-start_number", "0",
    "-i", path.join(FRAMES_DIR, "frame-%03d.png"),
    "-frames:v", String(FRAME_COUNT),
    "-vf", `scale=${OUTPUT_SIZE}:${OUTPUT_SIZE}:flags=lanczos`,
    "-c:v", "libx264", "-preset", "slow", "-profile:v", "high",
    "-pix_fmt", "yuv420p", "-crf", "22", "-movflags", "+faststart", "-an",
    VIDEO_PATH,
  ]);
  run("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-i", framePath(FRAMES_DIR, 0),
    "-vf", `scale=${OUTPUT_SIZE}:${OUTPUT_SIZE}:flags=lanczos`,
    "-frames:v", "1", "-q:v", "2", "-an", POSTER_PATH,
  ]);
}

function probeVideo() {
  const raw = run(
    "ffprobe",
    [
      "-v", "error", "-count_frames",
      "-show_entries", "format=duration:stream=index,codec_type,codec_name,profile,width,height,pix_fmt,nb_read_frames",
      "-of", "json", VIDEO_PATH,
    ],
    { capture: true },
  );
  return JSON.parse(raw);
}

async function extractVideoFrame(index, destination) {
  run("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error", "-i", VIDEO_PATH,
    "-vf", `select=eq(n\\,${index})`, "-fps_mode", "vfr", "-frames:v", "1", destination,
  ]);
}

async function meanAbsolutePixelError(firstPath, secondPath) {
  const [first, second] = await Promise.all([
    readFile(firstPath).then((buffer) => PNG.sync.read(buffer)),
    readFile(secondPath).then((buffer) => PNG.sync.read(buffer)),
  ]);
  if (first.width !== second.width || first.height !== second.height) {
    throw new Error("Les images de comparaison n'ont pas les mêmes dimensions.");
  }
  let sum = 0;
  for (let offset = 0; offset < first.data.length; offset += 4) {
    sum += Math.abs(first.data[offset] - second.data[offset]);
    sum += Math.abs(first.data[offset + 1] - second.data[offset + 1]);
    sum += Math.abs(first.data[offset + 2] - second.data[offset + 2]);
  }
  return sum / (first.width * first.height * 3);
}

async function verifyOutputs() {
  const firstSmall = path.join(VERIFY_DIR, "frame-000-400.png");
  const lastSmall = path.join(VERIFY_DIR, "frame-299-400.png");
  await extractVideoFrame(0, firstSmall);
  await extractVideoFrame(FRAME_COUNT - 1, lastSmall);
  const loopMae = await meanAbsolutePixelError(firstSmall, lastSmall);
  const probe = probeVideo();
  const videoStreams = probe.streams.filter((stream) => stream.codec_type === "video");
  const audioStreams = probe.streams.filter((stream) => stream.codec_type === "audio");
  const video = videoStreams[0];
  const duration = Number(probe.format.duration);
  const frames = Number(video?.nb_read_frames);
  if (
    videoStreams.length !== 1 || audioStreams.length !== 0 ||
    video.width !== OUTPUT_SIZE || video.height !== OUTPUT_SIZE ||
    frames !== FRAME_COUNT || Math.abs(duration - FRAME_COUNT / FPS) > 0.0001 ||
    video.profile !== "High" || video.pix_fmt !== "yuv420p"
  ) {
    throw new Error(`ffprobe non conforme:\n${JSON.stringify(probe, null, 2)}`);
  }
  const videoStats = await stat(VIDEO_PATH);
  return {
    width: video.width,
    height: video.height,
    frames,
    duration,
    audioStreams: audioStreams.length,
    profile: video.profile,
    pixelFormat: video.pix_fmt,
    loopMae,
    sizeKiB: videoStats.size / 1024,
  };
}

async function main() {
  const chromePath = await findChrome();
  console.log(`Chrome: ${chromePath}`);
  await build({
    entryPoints: [path.join(SCRIPT_DIR, "scene.js")],
    outfile: BUNDLE_PATH,
    bundle: true,
    minify: true,
    format: "iife",
    platform: "browser",
    sourcemap: false,
  });
  await resetDirectory(angleDirectory);
  if (!preview) await resetDirectory(FRAMES_DIR);
  await capture(chromePath);
  const angleChecks = await measureAngles();
  if (preview) {
    console.log(`Prévisualisations: ${PREVIEW_DIR}`);
    return;
  }
  const frameFiles = (await readdir(FRAMES_DIR)).filter((name) => /^frame-\d{3}\.png$/.test(name));
  if (frameFiles.length !== FRAME_COUNT) {
    throw new Error(`${frameFiles.length} frames trouvées, ${FRAME_COUNT} attendues.`);
  }
  await encodeOutputs();
  const verification = await verifyOutputs();
  console.log(`VERIFICATION ${JSON.stringify({ ...verification, angleChecks })}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
