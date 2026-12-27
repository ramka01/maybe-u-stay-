/* Everything you hear: the street, the riser, the silence, the drop, the song.

     street, riser, tear ── gate ─┐
     drop ────────────────────────┼─ bus ── limiter ── master ── speakers
     song ────────────────────────┘

   The gate belongs to one run of chapter 0. Closing it is what makes the silence absolute. */
"use strict";

function createSound(song, options) {
  // From file:// the browser hands Web Audio a silent song, so there it plays directly.
  const canRoute = location.protocol !== "file:";
  const STREET_FILE = "./assets/audio/street.mp3";
  const MASTER = 0.88; // the limiter adds a little make-up gain of its own
  const STREET = 0.45; // so that ambientVolume 0.5 is a quiet night, well under the song
  const DECLICK = 0.006;

  let ctx = null;
  let bus = null;
  let master = null;
  let hall = null;
  let night = null; // the street and the riser of the current run
  let drop = null;
  let songLevel = null;
  let analyser = null;
  let muted = false;


  /* ------------------------------------------------------------ small parts */

  const gain = (value, to) => {
    const node = new GainNode(ctx, { gain: value });
    if (to) node.connect(to);
    return node;
  };
  const filter = (type, frequency, Q, to) => {
    const node = new BiquadFilterNode(ctx, { type, frequency, Q });
    if (to) node.connect(to);
    return node;
  };
  const stereo = (pan, to) => {
    const node = new StereoPannerNode(ctx, { pan });
    node.connect(to);
    return node;
  };
  const glide = (param, value, seconds = 0.03) => param.setTargetAtTime(value, ctx.currentTime, seconds);

  // points: [seconds after `at`, value]. The first rise is linear, the rest exponential.
  const shape = (param, at, points) => {
    param.setValueAtTime(points[0][1], at + points[0][0]);
    points.slice(1).forEach(([t, v], i) => {
      if (i === 0) param.linearRampToValueAtTime(v, at + t);
      else param.exponentialRampToValueAtTime(Math.max(v, 1e-4), at + t);
    });
  };

  // Sources that live and die together. Nothing keeps ringing after `stop`.
  const cast = (onEmpty) => {
    const live = new Set();
    return {
      live,
      play(node, at = 0, offset) {
        node.addEventListener("ended", () => {
          live.delete(node);
          node.disconnect();
          if (!live.size) onEmpty?.();
        }, { once: true });
        if (offset === undefined) node.start(at); else node.start(at, offset);
        live.add(node);
        return node;
      },
      stop(at = 0) {
        for (const node of live) node.stop(at);
      },
    };
  };


  /* ---------------------------------------------------------- raw materials */

  // Noise that loops without a seam: its tail is folded into its head.
  const noiseLoop = (seconds, colour) => {
    const rate = 44100;
    const length = Math.floor(seconds * rate);
    const fold = Math.floor(rate * 0.4);
    const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: rate });
    for (let c = 0; c < 2; c++) {
      const raw = new Float32Array(length + fold);
      let b0 = 0, b1 = 0, b2 = 0, last = 0, power = 0;
      for (let i = 0; i < raw.length; i++) {
        const white = Math.random() * 2 - 1;
        if (colour === "white") raw[i] = white;
        else if (colour === "pink") {
          b0 = 0.99765 * b0 + white * 0.099046;
          b1 = 0.963 * b1 + white * 0.2965164;
          b2 = 0.57 * b2 + white * 1.0526913;
          raw[i] = b0 + b1 + b2 + white * 0.1848;
        } else {
          last = (last + 0.02 * white) / 1.02;
          raw[i] = last;
        }
        power += raw[i] * raw[i];
      }
      const level = 0.2 / Math.sqrt(power / raw.length);
      const data = buffer.getChannelData(c);
      for (let i = 0; i < length; i++) {
        const t = i / fold;
        data[i] = level * (t < 1 ? raw[i] * Math.sqrt(t) + raw[length + i] * Math.sqrt(1 - t) : raw[i]);
      }
    }
    return buffer;
  };

  // Made up front, while the screen is still black, so the first tap costs nothing.
  const noises = { white: noiseLoop(2, "white"), pink: noiseLoop(7, "pink"), brown: noiseLoop(9, "brown") };

  // A long dark hall: high frequencies die first.
  const hallImpulse = () => {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * 2.8);
    const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: rate });
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let last = 0;
      for (let i = 0; i < length; i++) {
        const t = i / rate;
        last += (Math.random() * 2 - 1 - last) * mix(0.5, 0.05, Math.min(1, t / 1.6));
        data[i] = last * Math.exp(-t * 2.4) * Math.min(1, t / 0.012);
      }
    }
    return buffer;
  };

  // Film pulled through a broken gate: grit in short uneven bursts, and the shape of those bursts.
  const tornFilm = () => {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * 1.3);
    const make = () => new AudioBuffer({ numberOfChannels: 1, length, sampleRate: rate });
    const grit = make(), edge = make();
    const g = grit.getChannelData(0), e = edge.getChannelData(0);
    let level = 0, fall = 0, next = 0;
    for (let i = 0; i < length; i++) {
      if (i >= next) {
        level = 0.25 + 0.75 * Math.random() ** 2;
        fall = Math.exp(-1 / (rate * between(0.0025, 0.009)));
        next = i + rate * between(0.008, 0.028);
      }
      level *= fall;
      const seam = Math.min(1, i / (rate * 0.01), (length - i) / (rate * 0.01));
      e[i] = level * seam;
      g[i] = (Math.random() * 2 - 1) * level * seam;
    }
    return { grit, edge };
  };

  // Soft saturation: gives the sub a few harmonics that small speakers can play.
  const warmth = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 1.7) / Math.tanh(1.7));


  /* ----------------------------------------------------------------- unlock */

  // Asked for once, early and quietly. The slot in the repository is an empty file,
  // so there is no 404; a real recording uploaded over it replaces the synthesis.
  const streetFile = !canRoute ? Promise.resolve(null) : fetch(STREET_FILE)
    .then((reply) => (reply.ok ? reply.arrayBuffer() : null))
    .then((bytes) => (bytes && bytes.byteLength > 2048 ? bytes : null))
    .catch(() => null);
  let street = null; // decoded recording, if there is one

  // Call inside a user gesture. Safe to call again.
  const unlock = () => {
    if (!ctx && window.AudioContext) {
      try {
        ctx = new AudioContext({ latencyHint: "interactive" });
      } catch {
        ctx = null; // no Web Audio: the film goes on, the song plays directly
      }
      if (ctx) build();
      primeSong();
    }
    resume();
  };

  // Also the second chance: if the browser refused the song, the next gesture starts it.
  const resume = () => {
    if (ctx && ctx.state !== "running" && ctx.state !== "closed") ctx.resume().catch(() => {});
    if (wanted && song.paused) song.play().catch(() => {});
  };

  const build = () => {
    master = gain(MASTER, ctx.destination);
    const limiter = new DynamicsCompressorNode(ctx, {
      threshold: options.masterLimiterThreshold, knee: 6, ratio: 12, attack: 0.003, release: 0.15,
    });
    limiter.connect(master);
    bus = gain(1, limiter);

    hall = hallImpulse();

    if (canRoute) {
      const source = new MediaElementAudioSourceNode(ctx, { mediaElement: song });
      songLevel = gain(0, bus);
      source.connect(songLevel);

      // Only 40-120 Hz reaches the analyser, before volume and mute.
      analyser = new AnalyserNode(ctx, { fftSize: 512 });
      source.connect(filter("highpass", 40, 0.7, filter("lowpass", 120, 0.7, analyser)));
    }
  };

  // Browsers let a media element start by itself later only if a gesture touched it once.
  const primeSong = () => {
    song.preload = "auto";
    song.muted = true;
    song.play().then(() => {
      song.pause();
      song.currentTime = 0;
    }).catch(() => {}).finally(() => { song.muted = false; });
  };


  /* ----------------------------------------------------------------- street */

  const openStreet = async (fadeSeconds) => {
    if (!ctx || night) return;
    const run = cast(() => run.gate.disconnect());
    night = run;

    run.dip = 0;
    run.gate = gain(1, bus);
    run.level = gain(0, run.gate);
    run.level.gain.setValueAtTime(0, ctx.currentTime);
    run.level.gain.linearRampToValueAtTime(options.ambientVolume * STREET, ctx.currentTime + fadeSeconds);

    // Dry in front of you, wet far away: the charge moves the wind from one to the other.
    run.breeze = gain(1);
    run.dry = gain(1, run.level);
    run.wet = gain(0.12, run.level);
    const far = new ConvolverNode(ctx, { buffer: hall });
    run.breeze.connect(run.dry);
    run.breeze.connect(far).connect(run.wet);
    run.tone = filter("lowpass", 9000, 0.4, run.breeze);
    run.far = new ConvolverNode(ctx, { buffer: hall });
    run.far.connect(gain(0.5, run.gate));

    const bytes = await Promise.race([streetFile, new Promise((done) => setTimeout(done, 600, null))]);
    if (bytes && !street) street = await ctx.decodeAudioData(bytes.slice(0)).catch(() => null);
    if (night !== run) return; // already over
    if (street) recordedStreet(run); else emptyStreet(run);
  };

  // A real recording, looped with a long overlap of two takes.
  const recordedStreet = (run) => {
    const overlap = Math.min(4, street.duration / 3);
    const lap = (at, first) => {
      if (night !== run) return;
      if (ctx.state !== "running") { // the tab is hidden and the clock stands still
        run.timer = setTimeout(lap, 500, at, first);
        return;
      }
      const level = gain(0, run.tone);
      const take = run.play(new AudioBufferSourceNode(ctx, { buffer: street }), at);
      const end = at + street.duration;
      level.gain.setValueAtTime(first ? 1 : 0, at);
      level.gain.linearRampToValueAtTime(1, at + overlap);
      level.gain.setValueAtTime(1, end - overlap);
      level.gain.linearRampToValueAtTime(0, end);
      take.connect(level);
      run.timer = setTimeout(lap, (street.duration - overlap) * 1000 - 500, end - overlap);
    };
    lap(ctx.currentTime + 0.02, true);
  };

  // No recording: wind through an empty street and a city far below hearing.
  const emptyStreet = (run) => {
    const loop = (buffer, to) =>
      run.play(new AudioBufferSourceNode(ctx, { buffer, loop: true }), 0, Math.random() * buffer.duration).connect(to);
    const wander = (param, depth, hz) => {
      for (const [rate, share] of [[hz, 0.66], [hz * 1.618, 0.34]]) {
        run.play(new OscillatorNode(ctx, { frequency: rate })).connect(gain(depth * share)).connect(param);
      }
    };

    // Two bodies of air that never swell together.
    for (const [buffer, side, centre, swing, q, amount, hz] of [
      [noises.brown, -0.35, 210, 95, 0.6, 1.15, 0.047],
      [noises.pink, 0.4, 540, 240, 0.8, 0.42, 0.031],
    ]) {
      const level = gain(amount, stereo(side, run.tone));
      const band = filter("bandpass", centre, q, level);
      wander(band.frequency, swing, hz);
      wander(level.gain, amount * 0.6, hz * 1.43);
      loop(buffer, band);
    }

    // The city: two close tones that beat once in a second and a half, and their dust.
    const city = gain(0.5, run.tone);
    wander(city.gain, 0.12, 0.06);
    for (const [frequency, amount] of [[51.9, 0.16], [52.55, 0.13], [103.8, 0.03]]) {
      run.play(new OscillatorNode(ctx, { frequency })).connect(gain(amount, city));
    }
    loop(noises.brown, filter("lowpass", 95, 0.5, gain(0.35, city)));

    // Now and then the street answers with one breath of air, in the key of the song.
    const sigh = () => {
      run.timer = setTimeout(sigh, between(9, 19) * 1000);
      if (ctx.state !== "running") return; // hidden tab: they must not pile up and go off together
      const at = ctx.currentTime + 0.05;
      const [tone, side] = [[554.37, 739.99, 932.33][Math.floor(Math.random() * 3)], between(-0.7, 0.7)];
      const swell = between(2.2, 3.4), fall = between(3.5, 5);
      const level = gain(0, stereo(side, run.far));
      level.gain.setValueAtTime(0, at);
      level.gain.linearRampToValueAtTime(options.ambientVolume * between(0.18, 0.3), at + swell);
      level.gain.linearRampToValueAtTime(0, at + swell + fall);
      const breath = new AudioBufferSourceNode(ctx, { buffer: noises.pink, loop: true });
      for (const [ratio, share] of [[1, 1], [1.5, 0.45], [2.003, 0.2]]) {
        breath.connect(filter("bandpass", tone * ratio, 38, gain(share, level)));
      }
      run.play(breath, at, Math.random() * 8).stop(at + swell + fall + 0.1);
    };
    run.timer = setTimeout(sigh, between(3, 6) * 1000);
  };

  // The same wind that carries the clouds: it lifts when one crosses the Moon.
  const breeze = (dip) => {
    if (!night || Math.abs(dip - night.dip) < 0.01) return;
    night.dip = dip;
    glide(night.breeze.gain, 1 + dip * 1.5, 0.25);
  };


  /* ------------------------------------------------------------------ riser */

  // Shepard tone: five voices an octave apart climb together, quiet at both ends of
  // the range, so the ear hears an endless rise that never becomes shrill.
  const VOICES = 5;
  const FLOOR = 61.735;    // B1
  const TURN = 2.5;        // octaves per charge: ends on E#, the note that leans into the song

  const openRiser = (run) => {
    const riser = cast(() => riser.out.disconnect());
    riser.out = gain(1, run.gate);
    riser.out.connect(run.far);
    riser.tone = filter("lowpass", 500, 0.6, riser.out);

    riser.voices = Array.from({ length: VOICES }, (_, i) => {
      const bell = gain(0, stereo((i - 2) * 0.24, riser.tone));
      const main = riser.play(new OscillatorNode(ctx, { type: i % 2 ? "sine" : "triangle", frequency: FLOOR }));
      const twin = riser.play(new OscillatorNode(ctx, { type: "sine", frequency: FLOOR, detune: 9 }));
      main.connect(bell);
      twin.connect(gain(0.5, bell));
      return { bell, tones: [main, twin], place: i / VOICES };
    });

    const loop = (buffer, to) => {
      const node = riser.play(new AudioBufferSourceNode(ctx, { buffer, loop: true }), riser.startsAt);
      node.connect(to);
      return node;
    };
    riser.startsAt = ctx.currentTime + 0.01;

    // The air being drawn in.
    riser.sweepLevel = gain(0, riser.out);
    riser.sweep = filter("bandpass", 250, 1.3, riser.sweepLevel);
    loop(noises.white, riser.sweep);

    // The film tearing: gritty resonances and a careful FM squeal, both under one low ceiling.
    const film = tornFilm();
    riser.tearLevel = gain(0, riser.out);
    const round = filter("lowpass", 5200, 0.5, riser.tearLevel);
    const grit = loop(film.grit, filter("bandpass", 2700, 3, gain(1.1, round)));
    grit.connect(filter("bandpass", 1650, 6, gain(0.8, round)));
    const chirp = gain(0, filter("bandpass", 2500, 1.2, gain(0.22, round)));
    const edge = loop(film.edge, chirp.gain);
    riser.squeal = riser.play(new OscillatorNode(ctx, { frequency: 1700 }));
    riser.squeal.connect(chirp);
    riser.play(new OscillatorNode(ctx, { frequency: 487 })).connect(gain(620)).connect(riser.squeal.frequency);
    riser.reel = [grit, edge];
    return riser;
  };

  // p follows the hand: 0 is the open street, 1 is the line.
  const charge = (position) => {
    if (!night) return;
    const p = clamp(position);
    if (!night.riser) {
      if (p < 0.001) return;
      night.riser = openRiser(night);
    }
    const riser = night.riser;
    const now = ctx.currentTime;
    const loud = options.riserVolume;

    riser.voices.forEach((voice, i) => {
      const place = ((i + p * TURN) % VOICES) / VOICES;
      const frequency = FLOOR * 2 ** (place * VOICES);
      const wrapped = Math.abs(place - voice.place) > 0.5;
      for (const tone of voice.tones) {
        // At either end of the range the voice is silent: that is where it jumps.
        if (wrapped) tone.frequency.setValueAtTime(frequency, now);
        tone.frequency.setTargetAtTime(frequency, now, 0.025);
      }
      glide(voice.bell.gain, Math.sin(Math.PI * place) ** 2 * 0.34 * loud * p ** 0.75);
      voice.place = place;
    });
    glide(riser.tone.frequency, 500 * 6 ** p);

    glide(riser.sweep.frequency, 250 * (3800 / 250) ** p);
    glide(riser.sweepLevel.gain, loud * 0.95 * p ** 1.5);

    const tear = clamp((p - 0.85) / 0.15);
    glide(riser.tearLevel.gain, loud * 2.2 * tear ** 1.2, 0.015);
    glide(riser.squeal.frequency, mix(1700, 3100, tear), 0.02);
    for (const node of riser.reel) glide(node.playbackRate, mix(0.8, 1.6, tear));

    // The street narrows and sinks into the distance.
    glide(night.tone.frequency, 9000 * (150 / 9000) ** (p ** 0.8), 0.04);
    glide(night.dry.gain, 1 - 0.75 * p, 0.05);
    glide(night.wet.gain, mix(0.12, 0.6, p), 0.05);
  };

  // The hand let go and everything has come back.
  const discharge = () => {
    if (!night?.riser) return;
    charge(0);
    night.riser.stop(ctx.currentTime + 0.4);
    night.riser = null;
  };


  /* ------------------------------------------------------- silence and drop */

  const closeNight = (cut = DECLICK) => {
    if (!night) return;
    const run = night;
    const at = ctx.currentTime;
    night = null;
    clearTimeout(run.timer);
    run.gate.gain.setValueAtTime(1, at);
    run.gate.gain.linearRampToValueAtTime(0, at + cut);
    run.riser?.stop(at + cut + 0.05);
    if (run.live.size) run.stop(at + cut + 0.05); else run.gate.disconnect();
  };

  // Cuts everything to digital zero, then drops exactly gapSeconds later on the audio clock.
  // Returns how long the picture has to wait so that both land together.
  const silenceThenDrop = (gapSeconds) => {
    if (!ctx) return gapSeconds;
    const at = ctx.currentTime + DECLICK + gapSeconds;
    closeNight();
    openDrop(at);
    return DECLICK + gapSeconds + Math.min(0.3, ctx.outputLatency || ctx.baseLatency || 0);
  };

  const openDrop = (at) => {
    const hit = cast(() => {
      hit.out.disconnect();
      if (drop === hit) drop = null;
    });
    drop = hit;
    hit.out = gain(options.impactVolume, bus);

    const tone = (type, from, to, seconds, points, target) => {
      const osc = new OscillatorNode(ctx, { type, frequency: from });
      osc.frequency.setValueAtTime(from, at);
      osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
      const level = gain(0, target);
      shape(level.gain, at, points);
      hit.play(osc, at).connect(level);
      osc.stop(at + points[points.length - 1][0] + 0.05);
    };
    const air = (buffer, to, points, target) => {
      const level = gain(0, target);
      shape(level.gain, at, points);
      const node = hit.play(new AudioBufferSourceNode(ctx, { buffer, loop: true }), at, Math.random() * 2);
      node.connect(to).connect(level);
      node.stop(at + points[points.length - 1][0] + 0.05);
    };

    // The fall itself, and its second harmonic 10 dB under it for speakers without a sub.
    const warm = new WaveShaperNode(ctx, { curve: warmth, oversample: "2x" });
    warm.connect(filter("lowpass", 1400, 0.5, gain(0.86, hit.out)));
    tone("sine", 115, 32, 1.4, [[0, 0], [0.005, 0.8], [0.45, 0.66], [2.7, 0]], warm);
    tone("triangle", 230, 64, 1.4, [[0, 0], [0.006, 0.253], [0.4, 0.18], [1.9, 0]], warm);

    // A dull knock on the attack, gone in sixty milliseconds.
    const knock = filter("lowpass", 1200, 0.6);
    knock.frequency.setValueAtTime(1200, at);
    knock.frequency.exponentialRampToValueAtTime(170, at + 0.06);
    air(noises.white, knock, [[0, 0], [0.0015, 1.5], [0.065, 0]], hit.out);
    tone("sine", 180, 62, 0.05, [[0, 0], [0.002, 0.5], [0.085, 0]], hit.out);

    // The room answers.
    const space = new ConvolverNode(ctx, { buffer: hall });
    space.connect(gain(0.9, hit.out));
    const pressure = filter("lowpass", 420, 0.5);
    pressure.frequency.setValueAtTime(420, at);
    pressure.frequency.exponentialRampToValueAtTime(70, at + 2.2);
    air(noises.brown, pressure, [[0, 0], [0.03, 0.75], [2.6, 0]], space);

    // Dust flying to both sides, barely there.
    for (const side of [-1, 1]) {
      const pan = stereo(side * 0.1, hit.out);
      pan.pan.setValueAtTime(side * 0.1, at);
      pan.pan.linearRampToValueAtTime(side * 0.9, at + 0.5);
      air(noises.white, filter("bandpass", 4600, 0.7), [[0, 0], [0.02, 0.05], [1.2, 0]], pan);
    }
  };

  const cancelDrop = () => {
    if (!drop) return;
    const at = ctx.currentTime;
    drop.out.gain.cancelScheduledValues(at);
    glide(drop.out.gain, 0, 0.02);
    drop.stop(at + 0.15);
    drop = null;
  };


  /* ------------------------------------------------------------------- song */

  let wanted = false;  // should it be running, whatever the element is doing this instant
  let songTimer = 0;
  let fade = null;     // only used when the song is not routed through Web Audio

  // The last ramp, remembered here: not every browser can say where a parameter is halfway.
  let ramp = { from: 0, to: 0, start: 0, end: 1 };

  const songTo = (level, seconds, delay = 0) => {
    if (songLevel) {
      const now = ctx.currentTime;
      const from = mix(ramp.from, ramp.to, clamp((now - ramp.start) / (ramp.end - ramp.start)));
      ramp = { from, to: level, start: now + delay, end: now + delay + seconds };
      songLevel.gain.cancelScheduledValues(now);
      songLevel.gain.setValueAtTime(from, now);
      songLevel.gain.setValueAtTime(from, ramp.start);
      songLevel.gain.linearRampToValueAtTime(level, ramp.end);
    } else {
      fade?.kill();
      fade = gsap.to(song, { volume: clamp(level), duration: seconds, delay, ease: "none" });
    }
  };

  const playSong = (fadeSeconds = 0.25, delay = 0) => {
    clearTimeout(songTimer);
    if (!songLevel && song.paused) song.volume = 0;
    wanted = true;
    songTo(options.musicVolume, fadeSeconds, delay);
    resume();
  };

  const pauseSong = (fadeSeconds = 0.12) => {
    wanted = false;
    songTo(0, fadeSeconds);
    clearTimeout(songTimer);
    songTimer = setTimeout(() => song.pause(), fadeSeconds * 1000 + 20);
  };

  // A jump inside the song goes through a short breath, so nothing clicks.
  const seekSong = (time) => {
    if (!wanted) {
      song.currentTime = time;
      return;
    }
    songTo(0, 0.06);
    clearTimeout(songTimer);
    songTimer = setTimeout(() => {
      song.currentTime = time;
      songTo(options.musicVolume, 0.25, 0.05);
    }, 80);
  };

  const mute = (value) => {
    muted = value;
    if (master) glide(master.gain, muted ? 0 : MASTER, 0.02);
    if (!songLevel) song.muted = muted;
  };


  /* ------------------------------------------------------------------- bass */

  const wave = new Float32Array(512);
  let ceiling = 0.06;
  let pulse = 0;

  // 0..1, quick to rise and slow to fall. Loud and quiet passages breathe alike, because
  // the level is read against the loudest bass of the last half a minute.
  const bass = (dt, time) => {
    let level = 0;
    if (!song.paused) {
      if (analyser && ctx.state === "running") {
        analyser.getFloatTimeDomainData(wave);
        let sum = 0;
        for (const v of wave) sum += v * v;
        const loudness = Math.sqrt(sum / wave.length);
        ceiling = Math.max(loudness, ceiling * Math.exp(-dt / 30), 0.06);
        level = clamp((loudness / ceiling - 0.2) / 0.75);
      } else {
        level = 0.25 + 0.15 * Math.sin(time * 1.3); // cannot listen: just breathe
      }
    }
    pulse += (level - pulse) * ease(dt, level > pulse ? 0.035 : 0.42);
    return pulse;
  };


  /* ------------------------------------------------- hidden tab and restart */

  // The tab is gone: fade in 60 ms, then stop the clock, so nothing goes off on return.
  let hushTimer = 0;
  const hush = () => {
    if (!ctx) return;
    glide(master.gain, 0, 0.02);
    clearTimeout(hushTimer);
    hushTimer = setTimeout(() => ctx.suspend(), 80);
  };
  const wake = () => {
    if (!ctx) return;
    clearTimeout(hushTimer);
    resume();
    glide(master.gain, muted ? 0 : MASTER, 0.25);
  };

  // Everything off and rewound. The context stays: it is already unlocked.
  const reset = (fadeSeconds) => {
    closeNight(0.3);
    cancelDrop();
    pauseSong(fadeSeconds);
    clearTimeout(songTimer);
    songTimer = setTimeout(() => {
      song.pause();
      song.currentTime = 0;
    }, fadeSeconds * 1000 + 20);
  };

  return {
    unlock, resume, openStreet, breeze, charge, discharge, silenceThenDrop, cancelDrop,
    playSong, pauseSong, seekSong, mute, bass, hush, wake, reset,
    get muted() { return muted; },
  };
}
