/* Shared helpers: easing, seeded noise, per-pixel painting, film grain. */
"use strict";

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const between = (a, b) => a + Math.random() * (b - a);

// Frame-rate independent approach: how far to move this frame.
const ease = (dt, seconds) => 1 - Math.exp(-dt / seconds);

// Seeded, so everything painted looks the same on every visit.
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Smooth 3D value noise, 0..1.
const noise = (() => {
  const random = seeded(1147);
  const values = Float32Array.from({ length: 256 }, random);
  const perm = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }

  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const w = zf * zf * (3 - 2 * zf);
    const a = perm[xi & 255] + yi, b = perm[(xi + 1) & 255] + yi;
    const aa = perm[a & 255] + zi, ab = perm[(a + 1) & 255] + zi;
    const ba = perm[b & 255] + zi, bb = perm[(b + 1) & 255] + zi;
    const near = mix(
      mix(values[perm[aa & 255]], values[perm[ba & 255]], u),
      mix(values[perm[ab & 255]], values[perm[bb & 255]], u), v);
    const far = mix(
      mix(values[perm[(aa + 1) & 255]], values[perm[(ba + 1) & 255]], u),
      mix(values[perm[(ab + 1) & 255]], values[perm[(bb + 1) & 255]], u), v);
    return mix(near, far, w);
  };
})();

const cloudNoise = (x, y, z) =>
  noise(x, y, z) * 0.55 + noise(x * 2.1, y * 2.1, z + 7) * 0.3 + noise(x * 4.3, y * 4.3, z + 19) * 0.15;

// Paint a canvas pixel by pixel. `shade(x, y, out)` fills out with r, g, b, a.
const paint = (canvas, width, height, shade) => {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(width, height);
  const out = [0, 0, 0, 0];
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      shade(x, y, out);
      image.data[i] = out[0];
      image.data[i + 1] = out[1];
      image.data[i + 2] = out[2];
      image.data[i + 3] = out[3];
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
};

const SILVER = [217, 220, 224];
const SHADOW = [42, 51, 66];
const AIR = [10, 16, 29];

// A round mote of light, soft to the edge.
const paintMote = () => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d");
  const light = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  light.addColorStop(0, "rgba(217,220,224,1)");
  light.addColorStop(0.28, "rgba(217,220,224,.5)");
  light.addColorStop(1, "rgba(217,220,224,0)");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 32, 32);
  return canvas;
};

// Moonlit mist falling from above the frame.
const paintHaze = (canvas) =>
  paint(canvas, 260, 260, (px, py, out) => {
    const x = (px / 259 - 0.5) * 1.5, y = py / 259 + 0.12;
    const fall = Math.exp(-(x * x * 1.5 + y * y * 2.6)) * (1 - smooth(0.62, 1.1, y));
    const mist = mix(0.42, 1, smooth(0.26, 0.76, cloudNoise(x * 1.7 + 9.4, y * 5.4 + x * 0.5, 11.5)));
    const cool = smooth(0, 0.8, y);
    for (let c = 0; c < 3; c++) out[c] = mix(SILVER[c], SHADOW[c] * 2.2, cool);
    out[3] = 255 * fall * mist * 0.36 + (Math.random() - 0.5) * 3;
  });

// Smoke behind the words of the song: slate, uneven, with no edge anywhere. It is laid with
// `darken`, so it swallows what is bright and leaves the night as it is.
const paintVeil = (canvas) =>
  paint(canvas, 240, 150, (px, py, out) => {
    const x = (px / 239) * 2 - 1, y = (py / 149) * 2 - 1;
    const body = Math.exp(-(x * x * 1.5 + y * y * 2.1)) * (1 - smooth(0.82, 1.3, Math.hypot(x, y)));
    const smoke = mix(0.86, 1, smooth(0.2, 0.8, cloudNoise(x * 1.5 + 4.1, y * 1.3 + 8.3, 3.7)));
    out[0] = 34;
    out[1] = 42;
    out[2] = 58;
    out[3] = 255 * body * smoke + (Math.random() - 0.5) * 4 * body;
  });

// The light of a moving picture without the picture: shrunk step by step and spread back out,
// which blurs it for almost nothing and in every browser. With `onlyBright` just the highlights
// are left, in silver: that is what bleeds on film. One size for all layers keeps it on the GPU.
const createLight = (canvas, { onlyBright = false } = {}) => {
  const W = 384, H = 216;
  const LEVELS = [[192, 108, 0], [96, 54, 192], [48, 27, 288], [24, 14, 336]]; // width, height, left edge
  let ctx = null, steps = null, pen = null, next = 0;

  const pour = (video, time, every) => {
    if (video.readyState < 2 || (time < next && next - time < 1)) return;
    next = time + every;
    if (!ctx) {
      canvas.width = W;
      canvas.height = H;
      ctx = canvas.getContext("2d");
      steps = document.createElement("canvas");
      steps.width = W;
      steps.height = H;
      pen = steps.getContext("2d");
      pen.globalCompositeOperation = "copy";
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "copy";
    if (onlyBright) {
      ctx.drawImage(video, 0, 0, W, H);
      ctx.globalCompositeOperation = "saturation";
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "multiply"; // v, v2, v4: only what is bright survives
      ctx.drawImage(canvas, 0, 0);
      ctx.drawImage(canvas, 0, 0);
    } else {
      // Fill the frame with the middle of the picture, whatever its shape is.
      const { videoWidth: w, videoHeight: h } = video;
      const share = Math.min(w / W, h / H), sw = W * share, sh = H * share;
      ctx.drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, W, H);
    }

    // Down the stairs and back up, adding a wider and softer light on every step.
    pen.globalCompositeOperation = "source-over";
    pen.clearRect(0, 0, W, H);
    let from = [canvas, 0, W, H];
    for (const [w, h, x] of LEVELS) {
      pen.drawImage(from[0], from[1], 0, from[2], from[3], x, 0, w, h);
      from = [steps, x, w, h];
    }
    for (let i = LEVELS.length - 1; i > 0; i--) {
      const [w, h, x] = LEVELS[i], [W2, H2, x2] = LEVELS[i - 1];
      pen.globalAlpha = onlyBright ? 0.55 : 0.75;
      pen.drawImage(steps, x, 0, w, h, x2, 0, W2, H2);
      pen.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(steps, 0, 0, LEVELS[0][0], LEVELS[0][1], 0, 0, W, H);
  };

  return { pour };
};

// One tile of film grain, printed at device resolution so the crystals stay sharp.
// Its strength on the page is --grain-opacity, its size is --grain-size.
const paintGrain = (element) => {
  const ratio = Math.min(devicePixelRatio || 1, 3);
  const size = ratio > 1 ? 512 : 320;
  const random = seeded(511);
  let field = Float32Array.from({ length: size * size }, () => random() + random() + random() - 1.5);

  // Blur along x, then y, wrapping at the edges: crystals about 0.8 px wide.
  const sigma = Math.max(0.42, 0.36 * ratio);
  const reach = Math.ceil(sigma * 2.5);
  const kernel = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
  const gain = 1 / Math.sqrt(kernel.reduce((sum, k) => sum + k * k, 0)); // same contrast at any size
  for (const step of [1, size]) {
    const next = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let v = 0;
      for (let k = -reach; k <= reach; k++) {
        v += kernel[k + reach] * (step === 1
          ? field[y * size + ((x + k + size) % size)]
          : field[((y + k + size) % size) * size + x]);
      }
      next[y * size + x] = v * gain;
    }
    field = next;
  }

  const tile = paint(document.createElement("canvas"), size, size, (x, y, out) => {
    const v = field[y * size + x];
    out[0] = out[1] = out[2] = v > 0 ? 226 : 0;
    out[3] = Math.min(255, Math.abs(v) * (v > 0 ? 26 : 40));
  });
  tile.toBlob((blob) => {
    element.style.backgroundImage = `url(${URL.createObjectURL(blob)})`;
    element.style.setProperty("--grain-tile", `${size / ratio}px`);
  });
};
