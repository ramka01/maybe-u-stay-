/* The line the night folds into, the moment it tears, and the dust that stays afterwards. */
"use strict";

function createDust(canvas, { isCalm, tearCount, floatCount }) {
  const ctx = canvas.getContext("2d");
  const SHUTTER = 1 / 48; // motion blur of a film camera: fast grains leave short streaks

  // Silver, pale moon dust, ash, cold shadow. Nothing warmer, nothing brighter.
  const TONES = [[217, 220, 224], [236, 240, 246], [150, 160, 178], [104, 119, 148]];

  let width = 0;
  let height = 0;
  let ratio = 1;
  let grains = [];
  let shreds = [];
  let floats = [];
  let tornFor = Infinity; // seconds since the line gave way
  let clean = true;


  /* ---------------------------------------------------------------- sprites */

  const mote = paintMote();

  // Cold halation: light bleeding into the film around something too bright.
  const halo = paint(document.createElement("canvas"), 420, 180, (px, py, out) => {
    const u = (px / 419) * 2 - 1, v = Math.abs((py / 179) * 2 - 1);
    const ends = Math.max(0, 1 - u * u) ** 1.3;
    const near = Math.exp(-v * v * 210), wide = Math.exp(-v * 7.5) * (1 - smooth(0.6, 1, v));
    const cool = smooth(0, 0.35, v);
    out[0] = mix(202, 84, cool);
    out[1] = mix(211, 108, cool);
    out[2] = mix(228, 156, cool);
    out[3] = 255 * ends * (near * 0.42 + wide * 0.36) + (Math.random() - 0.5) * 3 * ends;
  });

  // The cloud that the blow lifts: the finest dust, too small to see as grains.
  const mists = [3.1, 27.4].map((seed) => paint(document.createElement("canvas"), 320, 160, (px, py, out) => {
    const u = (px / 319) * 2 - 1, v = (py / 159) * 2 - 1;
    const body = Math.max(0, 1 - u * u) ** 1.2 * Math.exp(-v * v * 5.5) * (1 - smooth(0.6, 1, Math.abs(v)));
    const veil = smooth(0.24, 0.8, cloudNoise(u * 6.5 + seed, v * 4.2 + seed, seed)) * mix(0.7, 1.15, noise(u * 34, v * 21, seed));
    const cool = smooth(0, 0.7, Math.abs(v));
    out[0] = mix(158, 78, cool);
    out[1] = mix(174, 98, cool);
    out[2] = mix(204, 138, cool);
    out[3] = 255 * body * clamp(mix(0.06, 1, veil)) + (Math.random() - 0.5) * 8 * body;
  }));

  // A grain as an open shutter sees it: a soft head and the path it has just flown.
  const streaks = TONES.map((tone) => paint(document.createElement("canvas"), 48, 6, (px, py, out) => {
    const u = px / 47, v = (py / 5) * 2 - 1;
    [out[0], out[1], out[2]] = tone;
    out[3] = 255 * Math.exp(-v * v * 4.5) * smooth(0, 0.92, u) ** 1.5 * (1 - smooth(0.93, 1, u) * 0.6);
  }));

  // Flakes of ash: a few torn shapes, turned and scaled later.
  const flakes = TONES.slice(0, 3).flatMap((tone, t) => [0, 1, 2].map((n) => {
    const random = seeded(71 + t * 17 + n * 5);
    const shape = document.createElement("canvas");
    shape.width = shape.height = 40;
    const pen = shape.getContext("2d");
    pen.translate(20, 20);
    pen.scale(1, 0.45 + random() * 0.4);
    pen.fillStyle = `rgb(${tone.join()})`;
    pen.beginPath();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2, r = 8 + random() * 10;
      pen.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    pen.fill();
    return shape;
  }));

  // A grain too close to the lens: no edge at all, only a breath of light.
  const blur = paint(document.createElement("canvas"), 96, 96, (px, py, out) => {
    const r = Math.hypot(px - 47.5, py - 47.5) / 47.5;
    out[0] = 178; out[1] = 190; out[2] = 212;
    out[3] = 255 * Math.exp(-r * r * 3.6) * (1 - smooth(0.6, 1, r)) + (Math.random() - 0.5) * 2;
  });


  /* ------------------------------------------------------------------- size */

  const measure = () => {
    const { clientWidth, clientHeight } = canvas;
    // As sharp as the screen, but never more pixels than one 4K frame.
    const nextRatio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(8.3e6 / (clientWidth * clientHeight || 1)));
    if (clientWidth === width && clientHeight === height && nextRatio === ratio) return;
    width = clientWidth;
    height = clientHeight;
    ratio = nextRatio;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    clean = true;

    const share = clamp((width * height) / (1440 * 900), 0.4, 1.3);
    floats = Array.from({ length: Math.round(floatCount * share) }, (_, i) => {
      const near = i % 8 === 0;
      return {
        near,
        x: Math.random() * width, y: Math.random() * height,
        size: near ? between(12, 26) : between(2.2, 4.8),
        light: near ? between(0.03, 0.07) : between(0.22, 0.6),
        vx: between(-3.6, 2.2) * (near ? 1.8 : 1), vy: between(-3.8, 0.4) * (near ? 1.8 : 1),
        depth: near ? between(0.16, 0.26) : between(0.03, 0.1),
        sway: between(4, 14), phase: Math.random() * 6.28, pace: between(0.08, 0.26),
        delay: Math.random() * 1.6,
      };
    });
  };


  /* --------------------------------------------------------------- the line */

  // glow: the halation around it. line: the razor itself. reach: its half length, 0..1.
  // bloom: how far the glow has opened once the line is gone.
  const drawLine = ({ glow, line, reach, bloom }) => {
    const y = Math.round((height / 2) * ratio) / ratio;
    const half = (width / 2) * reach;
    const x = width / 2;

    if (glow > 0.002) {
      const tall = Math.min(260, height * 0.26) * (1 + bloom * 1.8);
      ctx.globalAlpha = clamp(glow);
      ctx.drawImage(halo, x - half * 1.06, y - tall / 2, half * 2.12, tall);
    }
    if (line > 0.002) {
      const light = ctx.createLinearGradient(x - half, 0, x + half, 0);
      light.addColorStop(0, "rgba(217,220,224,0)");
      light.addColorStop(0.16, "rgba(217,220,224,.75)");
      light.addColorStop(0.5, "rgba(247,249,252,1)");
      light.addColorStop(0.84, "rgba(217,220,224,.75)");
      light.addColorStop(1, "rgba(217,220,224,0)");
      const thin = Math.max(1, Math.round(ratio)) / ratio;
      ctx.fillStyle = light;
      ctx.globalAlpha = clamp(line) * 0.2;
      ctx.fillRect(x - half, y - thin * 1.5, half * 2, thin * 4);
      ctx.globalAlpha = clamp(line);
      ctx.fillRect(x - half, y, half * 2, thin);
    }
  };


  /* --------------------------------------------------------------- the tear */

  // The line gives way in a few places at once. Pieces of it whip outwards and what it
  // was made of flies mostly along the tear, then the air stops it.
  const tear = (reach) => {
    if (isCalm()) return;
    tornFor = 0;
    const half = (width / 2) * reach;
    const scale = clamp(width / 1440, 0.55, 1.5);
    const breaks = [-0.62, -0.27, 0.04, 0.33, 0.68].map((at) => at + between(-0.09, 0.09));

    shreds = [-1, ...breaks].map((from, i) => {
      const to = i < breaks.length ? breaks[i] : 1;
      const middle = (from + to) / 2;
      return {
        x: width / 2 + middle * half, y: height / 2,
        half: ((to - from) / 2) * half * 0.9,
        vx: middle * between(420, 760) * scale, vy: between(-70, 70) * scale,
        angle: 0, spin: between(-0.34, 0.34),
        age: 0, life: between(0.18, 0.36),
        light: 1 - Math.abs(middle) * 0.4,
      };
    });

    const share = clamp((width * height) / (1440 * 900), 0.55, 1);
    grains = Array.from({ length: Math.round(tearCount * share) }, () => {
      // Denser around the breaks, thinner towards the ends of the line.
      const u = Math.random() < 0.5
        ? clamp(breaks[Math.floor(Math.random() * breaks.length)] + between(-1, 1) ** 3 * 0.34, -1, 1)
        : between(-1, 1);
      const nearest = breaks.reduce((a, b) => (Math.abs(b - u) < Math.abs(a - u) ? b : a));
      const outward = Math.random() < 0.76 ? Math.sign(u || between(-1, 1)) : Math.sign(u - nearest || 1);
      const fan = 0.4 + 0.6 * Math.abs(u); // the cloud opens towards the edges of the frame
      const either = Math.random() < 0.5 ? -1 : 1;

      const kind = Math.random();
      const grain = {
        near: false, ash: false,
        x: width / 2 + u * half, y: height / 2 + between(-1.2, 1.2),
        tone: Math.floor(Math.random() ** 1.7 * TONES.length),
        flake: Math.floor(Math.random() * flakes.length),
        angle: between(0, 6.28), spin: between(-5, 5), phase: between(0, 6.28), age: 0,
      };
      let along, across;

      if (kind < 0.56) {        // moon dust thrown along the tear
        along = 110 + 2500 * Math.random() ** 2.6;
        across = (30 + 1500 * Math.random() ** 2.2) * fan;
        Object.assign(grain, {
          size: 0.8 + 1.5 * Math.random() ** 1.6, light: 0.42 + 0.58 * Math.random(),
          drag: between(2.1, 4.6), fall: between(-8, 6), life: 0.9 + 2.4 * Math.random() ** 1.4,
        });
      } else if (kind < 0.82) { // a veil that the blow lifts and leaves hanging
        along = between(10, 420);
        across = 90 + 2100 * Math.random() ** 1.7;
        Object.assign(grain, {
          size: between(0.8, 1.6), light: between(0.36, 0.9),
          drag: between(3, 5.4), fall: between(-5, 9), life: between(1.8, 4),
        });
      } else if (kind < 0.96) { // ash: heavier, tumbling
        along = 60 + 1500 * Math.random() ** 2;
        across = (40 + 1050 * Math.random() ** 1.8) * fan;
        Object.assign(grain, {
          ash: true, size: between(2.6, 7), light: between(0.5, 0.95),
          drag: between(2.4, 3.6), fall: between(8, 26), life: between(1.4, 3.6),
        });
      } else {                  // rare, out of focus, passing close to the lens
        along = 200 + 1500 * Math.random();
        across = between(60, 640);
        Object.assign(grain, {
          near: true, size: between(26, 90), squash: between(0.45, 0.9), light: between(0.07, 0.2),
          drag: between(1.5, 2.2), fall: 0, life: between(1, 2.2),
        });
      }
      grain.vx = outward * along * scale;
      grain.vy = either * across * scale;
      return grain;
    });
  };

  const drawShreds = (dt) => {
    ctx.lineCap = "round";
    for (const s of shreds) {
      s.age += dt;
      const t = s.age / s.life;
      if (t >= 1) continue;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.angle += s.spin * dt;
      const x = Math.cos(s.angle) * s.half * (1 - t * 0.7), y = Math.sin(s.angle) * s.half;
      ctx.globalAlpha = s.light * (1 - t) ** 1.5;
      ctx.strokeStyle = "rgb(242,245,250)";
      ctx.lineWidth = mix(1.5, 0.4, t);
      ctx.beginPath();
      ctx.moveTo(s.x - x, s.y - y);
      ctx.lineTo(s.x + x, s.y + y);
      ctx.stroke();
    }
    shreds = shreds.filter((s) => s.age < s.life);
  };

  // A sprite laid along a direction. anchor: which part of its length sits on the point.
  const lay = (sprite, x, y, cos, sin, long, thick, anchor) => {
    const sx = (ratio * long) / sprite.width, sy = (ratio * thick) / sprite.height;
    ctx.setTransform(cos * sx, sin * sx, -sin * sy, cos * sy, x * ratio, y * ratio);
    ctx.drawImage(sprite, -sprite.width * anchor, -sprite.height / 2);
  };

  // Opens at once and hangs, the way dust does in a beam of light.
  const drawMist = (dt) => {
    tornFor += dt;
    if (tornFor > 3) return;
    const open = 1 - Math.exp(-tornFor * 3.4);
    const born = Math.min(1, tornFor / 0.05);
    mists.forEach((mist, i) => {
      const wide = width * mix(0.86, 1.16 + i * 0.1, open), tall = height * mix(0.05, 1.1 - i * 0.55, open);
      const drift = (i ? 1 : -1) * open * height * 0.018;
      ctx.globalAlpha = born * (i ? 0.7 : 0.5) * Math.exp(-tornFor * (i ? 2.5 : 1.7)) * (1 - smooth(2, 3, tornFor));
      ctx.drawImage(mist, (width - wide) / 2, (height - tall) / 2 + drift, wide, tall);
    });
  };

  const drawGrains = (time, dt) => {
    for (const g of grains) {
      g.age += dt;
      const t = g.age / g.life;
      if (t >= 1) continue;
      const brake = Math.exp(-g.drag * dt);
      g.vx *= brake;
      g.vy = g.vy * brake + g.fall * (1 - brake);
      // What the air does to dust once the blow is over.
      const loose = Math.min(1, g.age * 1.4) * 13;
      g.x += (g.vx + Math.sin(time * 1.1 + g.phase + g.y * 0.012) * loose) * dt;
      g.y += (g.vy + Math.cos(time * 0.9 + g.phase * 1.7 + g.x * 0.009) * loose * 0.7) * dt;

      const light = g.light * Math.min(1, g.age / 0.03) * (1 - t * t) ** 1.5;
      if (light < 0.004) continue;
      const speed = Math.hypot(g.vx, g.vy) || 0.001;
      const cos = g.vx / speed, sin = g.vy / speed;
      const streak = speed * SHUTTER;

      if (g.near) {
        ctx.globalAlpha = light;
        lay(blur, g.x, g.y, cos, sin, g.size + streak, g.size * g.squash, 0.5);
        continue;
      }
      // A flake is a streak while it flies and a tumbling scrap once the air has stopped it.
      const flying = g.ash ? smooth(g.size * 0.5, g.size * 1.5, streak) : 1;
      if (flying > 0) {
        const body = g.ash ? g.size * 0.5 : g.size;
        // The same light spread over a longer path.
        ctx.globalAlpha = light * flying * clamp((body * 5) / (body + streak) + 0.3);
        lay(streaks[g.tone], g.x, g.y, cos, sin, body * 2 + streak, body * 2.4, 0.9);
      }
      if (flying < 1) {
        g.angle += g.spin * dt * brake;
        ctx.globalAlpha = light * (1 - flying);
        const tumble = 0.35 + 0.65 * Math.abs(Math.cos(g.angle * 1.3 + g.phase));
        lay(flakes[g.flake], g.x, g.y, Math.cos(g.angle), Math.sin(g.angle), g.size, g.size * tumble, 0.5);
      }
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    grains = grains.filter((g) => g.age < g.life);
  };


  /* ---------------------------------------------------------- floating dust */

  let settled = 0; // seconds since the tear

  // light 0..1, pulse is the bass, travel is how far the story has been scrolled,
  // drift is how fast the air moves: 1 as usual, 0 it holds its breath.
  const drawFloats = (time, dt, { light, pulse, travel, drift }) => {
    const calm = isCalm();
    settled += dt;
    const tall = height + 60, wide = width + 60;
    for (const f of floats) {
      if (!calm) {
        const push = (1 + pulse * 1.6) * drift;
        f.x += f.vx * dt * push;
        f.y += f.vy * dt * push;
      }
      f.phase -= (1 - drift) * f.pace * dt; // the swaying slows down together with it
      const sway = calm ? 0 : Math.sin(time * f.pace + f.phase) * f.sway;
      const x = ((((f.x + sway + 30) % wide) + wide) % wide) - 30;
      const y = ((((f.y - (calm ? 0 : travel * f.depth) + 30) % tall) + tall) % tall) - 30;
      const born = smooth(f.delay, f.delay + 2.4, settled);
      const size = f.size * (1 + pulse * 0.16);
      ctx.globalAlpha = clamp(f.light * light * born * (1 + pulse * 0.55));
      ctx.drawImage(f.near ? blur : mote, x - size / 2, y - size / 2, size, size);
    }
  };


  /* ------------------------------------------------------------------ frame */

  const draw = (time, dt, { glow = 0, line = 0, reach = 1, bloom = 0, light = 0, pulse = 0, travel = 0, drift = 1 }) => {
    const busy = glow > 0.002 || line > 0.002 || light > 0.002 || grains.length || shreds.length || tornFor < 3;
    if (!busy && clean) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    clean = !busy;
    if (tornFor < 3) drawMist(dt);
    if (light > 0.002) drawFloats(time, dt, { light, pulse, travel, drift });
    drawLine({ glow, line, reach, bloom });
    if (shreds.length) drawShreds(dt);
    if (grains.length) drawGrains(time, dt);
    ctx.globalAlpha = 1;
  };

  const reset = () => {
    grains = [];
    shreds = [];
    tornFor = Infinity;
    settled = 0;
  };

  return { measure, tear, draw, reset, get flying() { return grains.length; } };
}
