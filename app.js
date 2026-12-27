(() => {
  "use strict";

  /* ------------------------------------------------------------------ setup */

  const root = document.documentElement;
  const $ = (selector) => document.querySelector(selector);

  const { gsap, ScrollTrigger, Lenis } = window;
  const hasMotion = Boolean(gsap && ScrollTrigger); // false when the CDN is unreachable
  if (hasMotion) {
    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.config({ ignoreMobileResize: true });
  }

  const calmQuery = matchMedia("(prefers-reduced-motion: reduce)");
  const isCalm = () => calmQuery.matches;

  const el = {
    story: $("#story"),
    sky: $(".sky"),
    haze: $(".haze"),
    moon: $(".moon"),
    air: $(".moon-air"),
    disc: $(".moon-disc"),
    glow: $(".moon-glow"),
    grain: $(".grain"),
    title: $(".title"),
    enter: $(".enter"),
    word: $(".enter-word"),
    lit: document.querySelectorAll(".lit"),
  };

  // Everything the timelines move and the render loop reads.
  const state = {
    exposure: 0, // 0 black frame, 1 the Moon at full light
    lift: 0,     // the Moon drifting up by itself after the tap
    leave: 0,    // 0..1, scrolling away from the Moon
  };

  root.classList.add("is-locked");
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  scrollTo(0, 0);


  /* ---------------------------------------------------------------- helpers */

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const between = (a, b) => a + Math.random() * (b - a);

  // Seeded, so it is the same Moon on every visit.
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


  /* --------------------------------------------------------------- the Moon */

  const SILVER = [217, 220, 224];
  const SHADOW = [42, 51, 66];
  const AIR = [10, 16, 29];

  // Light comes from the upper right, a little in front of the Moon: almost full.
  const SUN = (() => {
    const v = [0.47, 0.25, 0.85];
    const n = Math.hypot(...v);
    return v.map((c) => c / n);
  })();

  const SUN_FLAT = Math.hypot(SUN[0], SUN[1]);

  const TILT = -0.42; // the face leans, as it does over the horizon

  const onSphere = (lat, lon) => {
    const a = (lat * Math.PI) / 180, b = (lon * Math.PI) / 180;
    const x = Math.cos(a) * Math.sin(b), y = Math.sin(a);
    return [
      x * Math.cos(TILT) - y * Math.sin(TILT),
      x * Math.sin(TILT) + y * Math.cos(TILT),
      Math.cos(a) * Math.cos(b),
    ];
  };

  // The seas roughly where they really are, so the eye recognises the Moon and
  // not a planet. Latitude, longitude, radius in degrees, depth.
  const SEAS = [
    [33, -16, 19, 0.95], [28, 17, 11.5, 0.95], [8.5, 30, 14, 1], [17, 59, 8, 1],
    [-6, 51, 11, 0.8], [-15, 35, 6, 0.8], [-20, -16, 11, 0.8], [-24, -39, 7, 0.95],
    [22, -52, 15, 0.8], [5, -52, 14, 0.85], [-8, -47, 9, 0.7], [-10, -23, 8, 0.75],
    [7, -31, 9, 0.7], [13, 4, 5, 0.6], [57, -24, 7, 0.55], [57, 2, 7, 0.55], [55, 26, 6, 0.45],
    [-5, -68, 4, 0.8],
  ].map(([lat, lon, r, depth]) => ({ at: onSphere(lat, lon), r: (r * Math.PI) / 180, depth }));

  // Young bright craters: latitude, longitude, radius, light, rays.
  const CRATERS = [
    [-43, -11, 3.2, 0.3, 1], [10, -20, 3, 0.26, 0.45], [8, -38, 2, 0.22, 0.35],
    [24, -47, 1.8, 0.28, 0.2], [16, 47, 1.6, 0.2, 0.25], [-9, 61, 2.6, 0.14, 0.1], [-32, 54, 2.2, 0.14, 0.2],
  ].map(([lat, lon, r, light, rays]) => ({ at: onSphere(lat, lon), r: (r * Math.PI) / 180, light, rays }));

  const paintMoon = (size) => {
    const canvas = document.createElement("canvas");
    const speck = seeded(88);
    const R = size / 2 - 2;
    const soft = Math.max(1.1, size * 0.0045); // a lens edge, not a vector one

    return paint(canvas, size, size, (px, py, out) => {
      const x = (px + 0.5 - size / 2) / R;
      const y = -(py + 0.5 - size / 2) / R;
      const r = Math.sqrt(x * x + y * y);
      // Crisp on the lit side; the dark limb melts into the night, no outline.
      const side = (x * SUN[0] + y * SUN[1]) / (Math.max(r, 0.01) * SUN_FLAT);
      const edge = smooth(1 + soft / R, 1 - mix(0.16, soft / R, smooth(-0.95, -0.1, side)), r);
      if (edge <= 0) { out[3] = 0; return; }

      const k = r > 0.999 ? 0.999 / r : 1;
      const nx = x * k, ny = y * k;
      const nz = Math.sqrt(1 - nx * nx - ny * ny);

      // Bend the coordinates so that the shores are uneven.
      const bend = (o) =>
        (noise(nx * 4.2 + o, ny * 4.2, nz * 4.2) - 0.5) * 0.2 +
        (noise(nx * 10 + o, ny * 10, nz * 10) - 0.5) * 0.11 +
        (noise(nx * 24 + o, ny * 24, nz * 24) - 0.5) * 0.05;
      const wx = nx + bend(0), wy = ny + bend(40);

      // Neighbouring seas add up and flow into each other.
      let sea = 0;
      for (const s of SEAS) {
        const d2 = ((wx - s.at[0]) ** 2 + (wy - s.at[1]) ** 2 + (nz - s.at[2]) ** 2) / (s.r * s.r);
        if (d2 < 6) sea += s.depth * Math.exp(-d2 * 0.85);
      }

      const coarse = noise(nx * 7 + 3, ny * 7, nz * 7) - 0.5;
      const fine = noise(nx * 19, ny * 19 + 9, nz * 19) - 0.5;
      const tiny = noise(nx * 43, ny * 43, nz * 43 + 5) - 0.5;
      const land = 1 - smooth(0.2, 0.78, sea) * (0.86 + coarse * 0.7);
      let albedo = mix(0.49, 0.9, land) + coarse * 0.12 + fine * mix(0.07, 0.11, land) + tiny * mix(0.03, 0.055, land);

      for (const c of CRATERS) {
        const dx = nx - c.at[0], dy = ny - c.at[1];
        const dz = nz - c.at[2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        albedo += c.light * Math.exp(-((d / c.r) ** 2));
        if (c.rays && d < 1.1) {
          const angle = Math.atan2(dy, dx);
          const ray = smooth(0.5, 0.86, noise(Math.cos(angle + 0.6) * 4.3 + 20.37, Math.sin(angle + 0.6) * 4.3 + 8.61, c.r * 90 + 0.5));
          albedo += ray * c.rays * 0.2 * Math.exp(-d * 3.1) * smooth(c.r * 0.6, c.r * 1.8, d);
        }
      }

      const facing = nx * SUN[0] + ny * SUN[1] + nz * SUN[2] + (coarse * 0.1 + fine * 0.13 + tiny * 0.08);
      const lit = smooth(-0.1, 0.5, facing);
      const limb = mix(0.86, 1, smooth(0, 0.55, nz));
      const light = clamp(albedo * limb * mix(0.55, 1, lit) * 1.03, 0, 1.08);
      const dark = 0.42 + 0.24 * albedo;
      const dust = (speck() + speck() - 1) * 7; // grain in the print itself

      for (let c = 0; c < 3; c++) out[c] = mix(SHADOW[c] * dark, SILVER[c] * light, lit) + dust * (0.35 + 0.65 * lit);
      out[3] = edge * 255;
    });
  };

  // Canvas widths, in Moon diameters.
  const GLOW_SPAN = 4.2;
  const AIR_SPAN = 11;

  // Tight bloom around the lit side. Lies over the disc, as it would on film.
  const paintGlow = (canvas, size) => {
    const R = size / GLOW_SPAN / 2;
    const reach = GLOW_SPAN - 0.02;
    paint(canvas, size, size, (px, py, out) => {
      const x = (px + 0.5 - size / 2) / R, y = -(py + 0.5 - size / 2) / R;
      const r = Math.sqrt(x * x + y * y);
      const side = 0.54 + 0.46 * ((x * SUN[0] + y * SUN[1]) / (Math.max(r, 0.2) * SUN_FLAT));
      const d = Math.abs(r - 1);
      const body = r < 1
        ? 0.07 + 0.2 * Math.exp(-d * 9)
        : 0.17 * Math.exp(-d * 7) + 0.1 * Math.exp(-d * 1.9);
      const alpha = body * clamp(side, 0.08, 1) * (1 - smooth(reach * 0.55, reach, r));
      out[0] = SILVER[0]; out[1] = SILVER[1]; out[2] = SILVER[2];
      out[3] = alpha * 255 + Math.random() * 1.6 - 0.8;
    });
  };

  // Wide air: silver near the Moon, cooling into the night. Noise breaks banding.
  const paintAir = (canvas, size) => {
    const reach = AIR_SPAN / 2; // in Moon diameters
    paint(canvas, size, size, (px, py, out) => {
      const x = px + 0.5 - size / 2, y = py + 0.5 - size / 2;
      const r = Math.sqrt(x * x + y * y) * (AIR_SPAN / size);
      const fade = 1 - smooth(0.05, 1, r / reach);
      const silver = 0.1 * Math.exp(-r * 1.05) * fade;
      const air = 0.95 * fade ** 1.35;
      const alpha = silver + air * (1 - silver);
      for (let c = 0; c < 3; c++) out[c] = alpha > 0 ? (SILVER[c] * silver + AIR[c] * air * (1 - silver)) / alpha : 0;
      out[3] = alpha * 255 + (Math.random() - 0.5) * 34 * Math.min(1, fade * 6);
    });
  };

  // Moonlit mist falling from above the frame, once the Moon has left it.
  const paintHaze = (canvas) =>
    paint(canvas, 260, 260, (px, py, out) => {
      const x = (px / 259 - 0.5) * 1.5, y = py / 259 + 0.12;
      const fall = Math.exp(-(x * x * 1.5 + y * y * 2.6)) * (1 - smooth(0.62, 1.1, y));
      const mist = mix(0.42, 1, smooth(0.26, 0.76, cloudNoise(x * 1.7 + 9.4, y * 5.4 + x * 0.5, 11.5)));
      const cool = smooth(0, 0.8, y);
      for (let c = 0; c < 3; c++) out[c] = mix(SILVER[c], SHADOW[c] * 2.2, cool);
      out[3] = 255 * fall * mist * 0.2 + (Math.random() - 0.5) * 2.4;
    });

  // One long soft cloud that slides across the disc.
  const paintCloud = () =>
    paint(document.createElement("canvas"), 280, 150, (px, py, out) => {
      const u = px / 279, v = py / 149;
      const body = smooth(0, 0.34, u) * smooth(1, 0.66, u);
      const puff = smooth(0.2, 0.72, cloudNoise(u * 5, v * 3.2, 2.5));
      out[0] = 9; out[1] = 13; out[2] = 22;
      out[3] = 255 * body * mix(0.42, 1, puff);
    });

  let moonPrint = null;
  let cloudPrint = null;
  let moonPx = 0;

  const buildMoon = () => {
    const size = el.moon.clientWidth;
    const px = Math.round(clamp(size * Math.min(devicePixelRatio || 1, 3), 200, 560));
    if (Math.abs(px - moonPx) < 2 && el.disc.dataset.size === String(size)) return;

    if (Math.abs(px - moonPx) >= 2) moonPrint = paintMoon(px);
    moonPx = px;
    el.disc.width = el.disc.height = px;
    el.disc.dataset.size = String(size);

    if (!cloudPrint) {
      cloudPrint = paintCloud();
      paintGlow(el.glow, 460);
      paintAir(el.air, 440);
      paintHaze(el.haze);
    }

    const place = (canvas, span) => {
      canvas.style.width = canvas.style.height = `${size * span}px`;
      canvas.style.margin = `${(size * span) / -2}px 0 0 ${(size * span) / -2}px`;
    };
    place(el.disc, 1);
    place(el.glow, GLOW_SPAN);
    place(el.air, AIR_SPAN);
    drawDisc(-1, 0);
  };

  // progress < 0: clear sky. 0..1: the cloud is passing.
  const drawDisc = (progress, depth) => {
    const ctx = el.disc.getContext("2d");
    const s = moonPx;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, s, s);
    ctx.drawImage(moonPrint, 0, 0);
    if (progress < 0) return;

    ctx.globalCompositeOperation = "source-atop";
    ctx.globalAlpha = clamp(depth * 1.55);
    const w = s * 2.7, h = s * 1.45;
    ctx.translate(s / 2, s / 2);
    ctx.rotate(-0.16);
    ctx.drawImage(cloudPrint, mix(-s * 0.55 - w, s * 0.55, progress), -h / 2, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };


  /* -------------------------------------------------------------- the cloud */

  // Every 6–10 s, start to start, never the same beat twice.
  const cloud = {
    startsAt: Infinity,
    length: 3.6,
    depth: 0.34,
    gap: 0,

    schedule(at) {
      this.startsAt = at;
      this.length = between(3.2, 4.4);
      this.depth = between(0.3, 0.4);
    },

    // How much light is missing at this moment, and where the cloud is.
    read(now) {
      const p = (now - this.startsAt) / this.length;
      if (!(p >= 0)) return { dip: 0, progress: -1 };
      if (p >= 1) {
        let gap;
        do gap = between(6, 10); while (Math.abs(gap - this.gap) < 1);
        this.gap = gap;
        this.schedule(Math.max(now + 1.6, this.startsAt + gap));
        return { dip: 0, progress: -1 };
      }
      const shade = smooth(0.08, 0.46, p) * smooth(0.97, 0.52, p);
      return { dip: shade * this.depth, progress: p };
    },
  };


  /* ---------------------------------------------------------- stars and dust */

  const sky = { width: 0, height: 0, ratio: 1, stars: [], dust: [] };

  const mote = (() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d");
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(217,220,224,1)");
    g.addColorStop(0.28, "rgba(217,220,224,.5)");
    g.addColorStop(1, "rgba(217,220,224,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    return canvas;
  })();

  const buildSky = () => {
    const { clientWidth: width, clientHeight: height } = el.sky;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (width === sky.width && height === sky.height && ratio === sky.ratio) return;
    Object.assign(sky, { width, height, ratio });
    el.sky.width = Math.round(width * ratio);
    el.sky.height = Math.round(height * ratio);

    const random = seeded(23);
    const span = (a, b) => a + random() * (b - a);
    const area = width * height;

    sky.stars = Array.from({ length: Math.round(clamp(area / 17000, 18, 64)) }, () => ({
      x: random() * width, y: random() * height,
      size: span(1.8, 3.2), light: span(0.3, 0.85) * span(0.6, 1),
      phase: random() * 6.28, pace: span(0.16, 0.42),
    }));

    // A few motes sit close to the lens: larger, softer, dimmer.
    sky.dust = Array.from({ length: Math.round(clamp(area / 15000, 20, 58)) }, (_, i) => {
      const near = i % 7 === 0;
      return {
        x: random() * width, y: random() * height,
        size: near ? span(10, 20) : span(2.4, 5),
        light: near ? span(0.05, 0.1) : span(0.28, 0.62),
        vx: span(-3.4, 1.2) * (near ? 1.7 : 1), vy: span(-3.6, -0.7) * (near ? 1.7 : 1),
        sway: span(3, 11), phase: random() * 6.28, pace: span(0.1, 0.3),
      };
    });
  };

  const drawSky = (time, dt, light, moonAt) => {
    const ctx = el.sky.getContext("2d");
    const { width, height, ratio } = sky;
    const calm = isCalm();
    const reach = Math.max(width, height) * 0.62;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    for (const s of sky.stars) {
      // Stars fade out next to the Moon: its light washes them away.
      const d = Math.hypot(s.x - moonAt.x, s.y - moonAt.y);
      const clear = smooth(moonAt.size * 0.62, moonAt.size * 1.9, d);
      const flicker = calm ? 0.85 : 0.78 + 0.22 * Math.sin(time * s.pace * 6.28 + s.phase);
      ctx.globalAlpha = s.light * clear * flicker * state.exposure;
      ctx.drawImage(mote, s.x - s.size / 2, s.y - s.size / 2, s.size, s.size);
    }

    for (const m of sky.dust) {
      if (!calm) {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.x < -20) m.x = width + 20; else if (m.x > width + 20) m.x = -20;
        if (m.y < -20) m.y = height + 20;
      }
      const x = m.x + (calm ? 0 : Math.sin(time * m.pace + m.phase) * m.sway);
      // Dust is only visible because the Moon lights it.
      const d = Math.hypot(x - moonAt.x, m.y - moonAt.y);
      ctx.globalAlpha = clamp(m.light * (0.24 + 0.95 * (1 - smooth(0, reach, d))) * light);
      ctx.drawImage(mote, x - m.size / 2, m.y - m.size / 2, m.size, m.size);
    }
    ctx.globalAlpha = 1;
  };


  /* ------------------------------------------------------------- film grain */

  // coarse: 1 is 35 mm. Chapter 2 will ask for something close to 1.8 (16 mm).
  // Printed at device resolution, so the crystals stay sharp on Retina.
  const setGrain = ({ coarse = 1, strength = 1 } = {}) => {
    const ratio = Math.min(devicePixelRatio || 1, 3);
    const size = ratio > 1 ? 512 : 320;
    const random = seeded(511);
    let field = Float32Array.from({ length: size * size }, () => random() + random() + random() - 1.5);

    // Blur along x, then y, wrapping at the edges: crystals about 0.8 px wide.
    const sigma = Math.max(0.42, 0.36 * ratio * coarse);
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
      out[3] = Math.min(255, Math.abs(v) * (v > 0 ? 13 : 20) * strength);
    });
    tile.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      el.grain.style.backgroundImage = `url(${url})`;
      el.grain.style.backgroundSize = `${size / ratio}px`;
    });
  };

  let grainAt = 0;
  const moveGrain = (time) => {
    if (isCalm() || time - grainAt < 1 / 12) return;
    grainAt = time;
    el.grain.style.transform = `translate3d(${Math.round(between(-130, 130))}px, ${Math.round(between(-130, 130))}px, 0)`;
  };


  /* ------------------------------------------------------------ render loop */

  const geometry = { x: 0, y: 0, size: 0 };

  const measure = () => {
    buildMoon();
    buildSky();
    geometry.x = el.moon.offsetLeft + el.moon.clientWidth / 2;
    geometry.y = el.moon.offsetTop + el.moon.clientHeight / 2;
    geometry.size = el.moon.clientWidth;
  };

  let last = 0;
  let clouded = false;

  const render = (ms) => {
    requestAnimationFrame(render);
    const time = ms / 1000;
    const dt = Math.min(0.05, time - last);
    last = time;
    const calm = isCalm();

    // Two slow waves that never quite meet, about ten seconds each.
    const breath = calm ? 0 : Math.sin(time * 0.604) * 0.7 + Math.sin(time * 0.371 + 1.3) * 0.3;
    const { dip, progress } = cloud.read(time);
    const light = state.exposure * (1 - dip);

    // Scrolling away: the Moon climbs out of the frame, its light stays above.
    const top = -geometry.y - geometry.size * 0.72;
    const y = calm
      ? Math.max(top, -scrollY)
      : mix(-geometry.size * 0.16 * state.lift, top, state.leave);
    const away = clamp(y / top);
    el.moon.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;

    el.disc.style.opacity = state.exposure * (calm ? 1 - dip : 1 - dip * 0.35);
    el.glow.style.opacity = clamp(light * (0.86 + breath * 0.13) * (1 - dip * 0.45));
    el.glow.style.transform = `scale(${(1 + breath * 0.018).toFixed(4)})`;
    el.air.style.opacity = clamp(state.exposure * (1 - dip * 0.55) * (0.93 + breath * 0.06));
    el.air.style.transform = `scale(${(1 + breath * 0.012 + away * 0.5).toFixed(4)})`;

    const drift = calm ? 0 : Math.sin(time * 0.055) * 7;
    el.haze.style.opacity = (smooth(0.3, 1, away) * light * (0.92 + breath * 0.08)).toFixed(3);
    el.haze.style.transform = `translate3d(${drift.toFixed(3)}%, 0, 0)`;

    if (!calm && progress >= 0) {
      drawDisc(progress, dip);
      clouded = true;
    } else if (clouded) {
      drawDisc(-1, 0);
      clouded = false;
    }

    // The words are lit by the same Moon.
    if (!entered) for (const node of el.lit) node.style.opacity = (1 - dip * 0.95).toFixed(3);

    drawSky(time, dt, light, { x: geometry.x, y: geometry.y + y, size: geometry.size });
    moveGrain(time);
  };


  /* ----------------------------------------------------------------- scenes */

  // One function per [data-scene] section, called once when the section opens.
  // Chapters: remove `hidden` in index.html and add the scene here.
  const scenes = {
    night(section) {
      if (!hasMotion) {
        const follow = () => { state.leave = clamp(scrollY / section.offsetHeight); };
        addEventListener("scroll", follow, { passive: true });
        return;
      }
      ScrollTrigger.create({
        trigger: section,
        start: "top bottom",
        end: "bottom bottom",
        onUpdate: (self) => { state.leave = self.progress; },
      });
    },
    // room(section) {}      1. the video, held in frame
    // remains(section) {}   2. stills and lines, drifting; setGrain({ coarse: 1.8 })
    // void(section) {}      3. the window
    // again(section) {}     4. back to the Moon
  };


  /* --------------------------------------------------------- the way inside */

  let entered = false;
  let intro = null;
  let lenis = null;

  const openStory = () => {
    // Keep the frame at its current height while the address bar folds.
    root.style.setProperty("--frame", `${el.story.querySelector(".opening").offsetHeight}px`);
    el.enter.hidden = true;
    $(".night").hidden = false;
    root.classList.remove("is-locked");
    el.story.focus({ preventScroll: true });

    // Lenis smooths the wheel only. Touch keeps native iOS scrolling, no snapping.
    if (Lenis && hasMotion && !isCalm()) {
      lenis = new Lenis({ lerp: 0.075, wheelMultiplier: 0.85, syncTouch: false });
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add((time) => lenis.raf(time * 1000));
      gsap.ticker.lagSmoothing(0);
    }

    document.querySelectorAll("[data-scene]:not([hidden])").forEach((section) => {
      scenes[section.dataset.scene]?.(section);
    });
    if (hasMotion) ScrollTrigger.refresh();
  };

  const enter = () => {
    if (entered || state.exposure < 0.55) return;
    entered = true;

    // Runs inside the user's gesture. Audio and video must start from a listener
    // of this event: iOS allows sound only here.
    document.dispatchEvent(new CustomEvent("story:enter"));

    if (!hasMotion) {
      el.title.style.opacity = el.word.style.opacity = 0;
      openStory();
      return;
    }

    intro?.kill();
    if (cloud.startsAt === Infinity) cloud.schedule(performance.now() / 1000 + 4); // tapped before the first one
    gsap.timeline()
      .to(state, { exposure: 1, duration: 1, ease: "sine.out" }, 0)
      .to(el.word, { opacity: 0, duration: 0.5, ease: "power2.out" }, 0)
      .to(el.title, { opacity: 0, duration: 1.7, ease: "sine.inOut" }, 0.1)
      .to(state, { lift: 1, duration: 3.4, ease: "sine.inOut" }, 0.3)
      .call(openStory, null, 1.3);
  };

  const playIntro = () => {
    const now = performance.now() / 1000;
    if (!hasMotion) {
      state.exposure = 1;
      el.title.style.opacity = el.word.style.opacity = 1;
      cloud.schedule(now + 3);
      return;
    }
    // The Moon, the line, the first cloud, and `tap` as the light comes back.
    intro = gsap.timeline()
      .to(state, { exposure: 1, duration: 3.4, ease: "sine.inOut" }, 0.4)
      .to(el.title, { opacity: 1, duration: 2.2, ease: "sine.inOut" }, 2.7)
      .call(() => cloud.schedule(performance.now() / 1000), null, 4.7)
      .to(el.word, { opacity: 1, duration: 1.8, ease: "sine.inOut" }, 6.7);
  };


  /* ------------------------------------------------------------------ start */

  el.enter.addEventListener("click", enter);
  addEventListener("keydown", (event) => {
    if (event.target === document.body && (event.key === "Enter" || event.key === " ")) enter();
  });

  // A folding address bar only changes the height: ignore that after the tap.
  let lastWidth = innerWidth;
  addEventListener("resize", () => {
    if (entered && innerWidth === lastWidth) return;
    lastWidth = innerWidth;
    if (entered) {
      root.style.removeProperty("--frame");
      root.style.setProperty("--frame", `${innerHeight}px`);
    }
    measure();
    if (hasMotion) ScrollTrigger.refresh();
  });

  setGrain();
  measure();
  requestAnimationFrame(render);

  // Let the typeface arrive first, but never keep the frame waiting for long.
  const typeReady = document.fonts
    ? Promise.all([document.fonts.load("300 32px 'Cormorant Garamond'"), document.fonts.load("300 14px Inter")])
    : Promise.resolve();
  Promise.race([typeReady, new Promise((done) => setTimeout(done, 1500))]).catch(() => {}).then(playIntro);
})();
