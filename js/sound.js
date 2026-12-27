/* Everything you hear: the street, the universe going out, the vacuum, the tear, the song.

     street, drone ── hall ── vacuum filter ─┐
     breath, strain ── hall ─────────────────┴─ gate ─┐
     tear ── echoes, hall ────────────────────────────┤
     sub (mono) ──────────────────────────────────────┼─ bus ── limiter ── master ── ceiling ── speakers
     song ────────────────────────────────────────────┘

   The gate belongs to one run of chapter 0 and stands after both halls. Closing it cuts the
   reverb too: that is what makes the vacuum absolute. */
"use strict";

function createSound(song, options) {
  // From file:// the browser hands Web Audio a silent song, so there it plays directly.
  const canRoute = location.protocol !== "file:";
  const STREET_FILE = "./assets/audio/street.mp3";
  const MASTER = 0.88; // the limiter adds a little make-up gain of its own
  const STREET = 0.45; // so that ambientVolume 0.5 is a quiet night, well under the song
  const DECLICK = 0.006;
  const OPEN = 20000;  // a low-pass that takes nothing away

  let ctx = null;
  let bus = null;
  let master = null;
  let hall = null;      // the impulse of the dark hall
  let night = null;     // the street and the dying universe of the current run
  let drop = null;
  let songTone = null;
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

  // Air breathed in, not out: every gust swells out of nothing and breaks off, as if the
  // tape ran backwards. Enough of them overlap for the whole breath to be even. Looped.
  const inhaleLoop = () => {
    const rate = 22050, length = rate * 5; // nothing in it reaches above 6 kHz
    const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: rate });
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let power = 0;
      for (let n = 0; n < 110; n++) {
        const size = Math.floor(between(0.25, 0.8) * rate);
        const from = Math.floor(Math.random() * length);
        const swell = size * between(0.18, 0.3);
        const centre = 260 * 2 ** between(0, 3.3);
        const r = Math.exp((-Math.PI * centre * 0.5) / rate);
        const a = 2 * r * Math.cos((2 * Math.PI * centre) / rate), b = r * r;
        const even = Math.sqrt((3 * (1 - b) * ((1 + b) ** 2 - a * a)) / (1 + b)); // same loudness at any pitch
        let y1 = 0, y2 = 0, level = between(0.5, 1) * Math.exp(-size / swell);
        const grow = Math.exp(1 / swell);
        for (let i = 0; i < size; i++) {
          const y = (Math.random() * 2 - 1) * even + a * y1 - b * y2;
          y2 = y1;
          y1 = y;
          level *= grow;
          data[(from + i) % length] += y * level * Math.min(1, (size - i) / 300);
        }
      }
      for (const v of data) power += v * v;
      const even = 0.2 / Math.sqrt(power / length);
      for (let i = 0; i < length; i++) data[i] *= even;
    }
    return buffer;
  };

  // A hull giving way. It sticks and slips: forty times a second at first, then slower and
  // slower, like something heavy that has almost stopped moving. `grit` is that friction by
  // itself, `plate` is the sheet of metal ringing under it at its own wrong intervals.
  const PLATE = [143, 229, 311, 447, 613, 811, 1039, 1373, 1747, 2213, 2791, 3389];
  const tornMetal = () => {
    const rate = 22050, length = Math.floor(rate * 2.7);
    const slips = new Float32Array(length);
    for (let i = 0, level = 0, fall = 0, next = 0; i < length; i++) {
      const t = i / length;
      if (i >= next) {
        level = mix(0.35, 1, Math.random() ** 1.5) * (1 - t) ** 0.8;
        fall = Math.exp(-1 / (rate * between(0.003, 0.008) * mix(1, 2.2, t)));
        next = i + rate * between(0.6, 1.4) * mix(0.024, 0.1, t ** 1.1);
      }
      level *= fall;
      slips[i] = level * Math.min(1, (length - i) / 4000);
    }
    const blank = () => new AudioBuffer({ numberOfChannels: 2, length, sampleRate: rate });
    const grit = blank(), plate = blank();
    for (let c = 0; c < 2; c++) {
      const rub = grit.getChannelData(c), ring = plate.getChannelData(c);
      for (let i = 0; i < length; i++) rub[i] = (Math.random() * 2 - 1) * slips[i];
      for (const hz of PLATE) {
        const r = Math.exp(-6.91 / (rate * 0.8 * (200 / hz) ** 0.6)), b = r * r;
        const weight = Math.sqrt(1 - b) * (520 / (hz + 380)) * between(0.7, 1.2);
        const own = hz * between(0.98, 1.02);
        let y1 = 0, y2 = 0, a = 0;
        for (let i = 0; i < length; i++) {
          if (i % 32 === 0) a = 2 * r * Math.cos((2 * Math.PI * own * mix(1.05, 0.8, (i / length) ** 0.7)) / rate);
          const y = rub[i] * weight + a * y1 - b * y2;
          y2 = y1;
          y1 = y;
          ring[i] += y;
        }
      }
      let peak = 0;
      for (const v of ring) peak = Math.max(peak, Math.abs(v));
      for (let i = 0; i < length; i++) ring[i] *= 0.9 / peak;
    }
    return { grit, plate };
  };

  // Made up front, while the screen is still black, so nothing has to be computed on the way.
  const noises = { white: noiseLoop(2, "white"), pink: noiseLoop(7, "pink"), brown: noiseLoop(9, "brown") };
  const inhale = inhaleLoop();
  const metal = tornMetal();

  // A dark hall, a little over four seconds long. Pure noise, so nothing in it can ring like
  // tin, and the lows outlive the highs.
  const hallImpulse = () => {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * 4.3);
    const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: rate });
    const pole = (hz) => 1 - Math.exp((-2 * Math.PI * hz) / rate);
    const fade = (seconds) => Math.exp(-6.91 / (seconds * rate)); // to -60 dB
    const kRoof = pole(5200), kMid = pole(1900), kLow = pole(240), kFloor = pole(60);
    const dLow = fade(4.6), dMid = fade(3.9), dHigh = fade(1.4);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let roof = 0, mid = 0, low = 0, floor = 0, eLow = 2.6, eMid = 1, eHigh = 0.45;
      const first = Math.floor(rate * (0.018 + c * 0.005));
      for (let i = first; i < length; i++) {
        roof += (Math.random() * 2 - 1 - roof) * kRoof;
        mid += (roof - mid) * kMid;
        low += (mid - low) * kLow;
        floor += (low - floor) * kFloor;
        const t = (i - first) / rate;
        const wash = (1 - Math.exp(-t / 0.04)) * Math.min(1, (length - i) / (rate * 0.4));
        data[i] = wash * ((low - floor) * eLow + (mid - low) * eMid + (roof - mid) * eHigh);
        eLow *= dLow;
        eMid *= dMid;
        eHigh *= dHigh;
      }
    }
    return buffer;
  };

  // Soft saturation. On the sub it makes the harmonics that small speakers can play,
  // on the metal it glues the layers into one thing that breaks.
  const drive = (amount) =>
    Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * amount) / Math.tanh(amount));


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
    // The last safeguard: nothing in here touches a normal signal, but whatever the volumes
    // in CONFIG are turned to, the output cannot clip.
    const ceiling = Float32Array.from({ length: 4097 }, (_, i) => {
      const v = (i - 2048) / 1024, over = Math.abs(v) - 0.8;
      return over <= 0 ? v : Math.sign(v) * (0.8 + 0.12 * Math.tanh(over / 0.12));
    });
    const top = new WaveShaperNode(ctx, { curve: ceiling });
    top.connect(ctx.destination);
    master = gain(MASTER, gain(0.5, top)); // the curve above covers twice the full scale
    const limiter = new DynamicsCompressorNode(ctx, {
      threshold: options.masterLimiterThreshold, knee: 6, ratio: 12, attack: 0.003, release: 0.15,
    });
    limiter.connect(master);
    bus = gain(1, limiter);

    hall = hallImpulse();

    if (canRoute) {
      const source = new MediaElementAudioSourceNode(ctx, { mediaElement: song });
      songLevel = gain(0, bus);
      // The filter exists only if the kiss is allowed to touch the song.
      songTone = options.kissScene.audioPulse ? filter("lowpass", OPEN, 0.5, songLevel) : null;
      source.connect(songTone || songLevel);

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

    // The cosmos: everything far away, its hall included, is heard through one filter
    // that stays open all night and shuts as the light goes.
    run.fade = gain(1, run.gate);
    run.vacuum = [filter("lowpass", OPEN, 0.6, run.fade)];
    run.vacuum.push(filter("lowpass", OPEN, 0.6, run.vacuum[0]));
    run.hall = new ConvolverNode(ctx, { buffer: hall });
    run.hall.connect(gain(options.reverbMix * 1.5, run.vacuum[1]));
    // A second hall for the breath: it is drawn in while the first one goes silent.
    run.throat = new ConvolverNode(ctx, { buffer: hall });
    run.throat.connect(gain(options.reverbMix * 1.5, run.gate));

    run.level = gain(0);
    run.level.gain.setValueAtTime(0, ctx.currentTime);
    run.level.gain.linearRampToValueAtTime(options.ambientVolume * STREET, ctx.currentTime + fadeSeconds);
    run.level.connect(run.vacuum[1]);
    run.far = gain(0.2, run.hall);
    run.level.connect(run.far);
    run.breeze = gain(1, run.level);
    run.tone = filter("lowpass", 9000, 0.4, run.breeze);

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
      const level = gain(0, stereo(side, run.hall));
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


  /* ------------------------------------------------ the universe going out */

  // Open fifths over the hum of the city. The chord starts on G# and sinks by a tone while
  // the light goes: it ends on F#, where the song begins.
  const CHORD = [[51.91, 0.34], [77.78, 0.26], [116.54, 0.18], [207.65, 0.09], [311.13, 0.04]];
  // Strings pulled tight, heard only in the last instant.
  const CLUSTER = [[233.08, -0.8], [246.94, 0.7], [349.23, -0.5], [369.99, 0.4], [523.25, -0.2], [554.37, 0.2]];

  const openFall = (run) => {
    const fall = cast(() => {
      fall.far.disconnect();
      fall.near.disconnect();
    });

    // The drone: wide, out of tune with itself, somewhere behind the sky.
    fall.far = gain(1);
    fall.far.connect(gain(1 - options.reverbMix * 0.5, run.vacuum[1]));
    fall.far.connect(run.hall);
    fall.sink = fall.play(new ConstantSourceNode(ctx, { offset: 0 })); // cents, for the whole chord
    fall.lid = filter("lowpass", 160, 0.5, fall.far);
    fall.hum = gain(0, fall.lid);
    CHORD.forEach(([frequency, amount], i) => {
      const note = gain(amount, fall.hum);
      fall.play(new OscillatorNode(ctx, { frequency: 0.07 + i * 0.023 })).connect(gain(amount * 0.3)).connect(note.gain);
      for (const [type, side, detune, share] of [["sawtooth", -0.9, -8 - i, 0.5], ["sawtooth", 0.9, 7 + i, 0.5], ["sine", 0, 0, 0.7]]) {
        const tone = fall.play(new OscillatorNode(ctx, { type, frequency, detune }));
        fall.sink.connect(tone.detune);
        tone.connect(gain(share, side ? stereo(side, note) : note));
      }
    });

    // The breath: starts all around, ends in one point.
    fall.near = gain(1);
    fall.near.connect(gain(1 - options.reverbMix * 0.5, run.gate));
    fall.near.connect(run.throat);
    fall.breath = gain(0, fall.near);
    fall.air = filter("lowpass", 380, 0.7, fall.breath);
    const ears = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    fall.ears = [-1, 1].map((side, i) => {
      const ear = stereo(side, fall.air);
      ears.connect(ear, i);
      return ear;
    });
    fall.play(new AudioBufferSourceNode(ctx, { buffer: inhale, loop: true }), 0, Math.random() * 4).connect(ears);

    // The last light.
    fall.strain = gain(0, fall.near);
    fall.edge = filter("lowpass", 1300, 0.8, fall.strain);
    fall.pull = fall.play(new ConstantSourceNode(ctx, { offset: 0 }));
    const tremble = gain(0.7, fall.edge);
    fall.play(new OscillatorNode(ctx, { type: "triangle", frequency: 13 })).connect(gain(0.3)).connect(tremble.gain);
    for (const [frequency, side] of CLUSTER) {
      const string = fall.play(new OscillatorNode(ctx, { type: "sawtooth", frequency, detune: between(-6, 6) }));
      fall.pull.connect(string.detune);
      string.connect(gain(0.13, stereo(side, tremble)));
    }
    return fall;
  };

  // p follows the hand: 0 is the open street, 1 is the line. Everything here is a function
  // of p, so letting go plays it all back the other way.
  const charge = (position) => {
    if (!night) return;
    const p = clamp(position);
    if (!night.fall) {
      if (p < 0.001) return;
      night.fall = openFall(night);
    }
    const { fall } = night;
    const loud = options.droneVolume;

    // The sky swells once, as if it had noticed you.
    const swell = smooth(0, 0.3, p);
    glide(fall.hum.gain, loud * 0.42 * swell, 0.05);
    glide(fall.lid.frequency, 160 * (1000 / 160) ** swell, 0.05);
    glide(fall.sink.offset, -200 * p ** 2.2, 0.05);

    // Then the air is let out of it: street, sky and their echo sink into the dark together.
    const out = smooth(0.12, 0.96, p);
    const shut = OPEN * (options.vacuumFilterCutoff / OPEN) ** (out ** 0.62);
    for (const wall of night.vacuum) glide(wall.frequency, shut, 0.03);
    glide(night.fade.gain, mix(1, 0.07, out ** 1.3), 0.04);

    // And everything is breathed in.
    glide(fall.breath.gain, loud * 1.3 * Math.exp(3.5 * (p - 1)) * smooth(0, 0.15, p), 0.02);
    glide(fall.air.frequency, 380 * (5200 / 380) ** (p ** 1.4));
    fall.ears.forEach((ear, i) => glide(ear.pan, (i ? 1 : -1) * (1 - p * p)));

    const last = clamp((p - 0.85) / 0.15);
    glide(fall.strain.gain, loud * 0.75 * last ** 1.5, 0.01);
    glide(fall.edge.frequency, mix(1300, 4200, last), 0.02);
    glide(fall.pull.offset, 170 * last, 0.02);
  };

  // The hand let go and everything has come back.
  const discharge = () => {
    if (!night?.fall) return;
    charge(0);
    night.fall.stop(ctx.currentTime + 0.4);
    night.fall = null;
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
    run.fall?.stop(at + cut + 0.05);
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
    // Everything that breaks here breaks together: one soft saturation packs the boom and the
    // metal into a single blow, so the limiter has nothing left to pump on.
    const glue = new WaveShaperNode(ctx, { curve: drive(2.6) });
    glue.connect(gain(0.8, bus));
    hit.out = gain(0.5, glue);
    // A hall of its own: no tail of an earlier night can leak into the vacuum.
    const room = new ConvolverNode(ctx, { buffer: hall });
    room.connect(gain(options.reverbMix * 1.9, hit.out));
    hit.play(new ConstantSourceNode(ctx, { offset: 0 }), at).stop(at + 8); // keeps the hall open until it is empty

    const tone = (type, from, to, seconds, points, target) => {
      const osc = new OscillatorNode(ctx, { type, frequency: from });
      osc.frequency.setValueAtTime(from, at);
      osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
      const level = gain(0, target);
      shape(level.gain, at, points);
      hit.play(osc, at).connect(level);
      osc.stop(at + points[points.length - 1][0] + 0.05);
      return osc;
    };
    const air = (buffer, to, points, target, from = Math.random() * 2) => {
      const level = gain(0, target);
      shape(level.gain, at, points);
      const node = hit.play(new AudioBufferSourceNode(ctx, { buffer, loop: true }), at, from);
      node.connect(to).connect(level);
      node.stop(at + points[points.length - 1][0] + 0.05);
      return node;
    };
    const slide = (param, points) => {
      param.setValueAtTime(points[0][1], at);
      for (const [t, v] of points.slice(1)) param.exponentialRampToValueAtTime(v, at + t);
    };

    /* The ground. Mono, dead centre. Its second harmonic lies 10 dB under it and the
       saturation adds more, so a laptop without any bass still gets hit. */
    const ground = gain(options.impactVolume * 0.85, hit.out);
    const warm = new WaveShaperNode(ctx, { curve: drive(2.6), oversample: "2x" });
    warm.connect(filter("lowpass", 1100, 0.5, ground));
    tone("sine", 130, 24, 2.2, [[0, 0], [0.004, 0.9], [0.55, 0.62], [1.2, 0.36], [2.2, 0.12], [3.4, 0]], warm);
    tone("triangle", 260, 48, 2.2, [[0, 0], [0.005, 0.3], [0.6, 0.24], [1.4, 0.12], [2.7, 0]], warm);
    tone("sine", 210, 47, 0.12, [[0, 0], [0.002, 1], [0.07, 0.6], [0.24, 0]], warm);

    // The blow itself: a dull crack, gone in seventy milliseconds.
    const crack = filter("lowpass", 3200, 0.6);
    slide(crack.frequency, [[0, 3200], [0.07, 200]]);
    const blow = gain(1, ground);
    blow.connect(gain(0.5, room));
    air(noises.white, crack, [[0, 0], [0.0012, 1.9], [0.075, 0]], blow);

    // And the ground goes on shaking.
    const quake = filter("lowpass", 130, 0.7);
    slide(quake.frequency, [[0, 130], [3.2, 45]]);
    const shiver = gain(0.75, ground);
    hit.play(new OscillatorNode(ctx, { frequency: 6.7 }), at).connect(gain(0.25)).connect(shiver.gain);
    air(noises.brown, quake, [[0, 0], [0.06, 0.8], [1.2, 0.34], [3.2, 0]], shiver);

    /* The tear. Three layers of one breaking hull under one dark roof: nothing above 6 kHz. */
    const split = gain(options.scrapeVolume * 1.3);
    split.connect(gain(1 - options.reverbMix * 0.35, hit.out));
    split.connect(gain(0.9, room));
    const roof = filter("lowpass", 5200, 0.5, filter("lowpass", 6400, 0.6, split));
    const crush = new WaveShaperNode(ctx, { curve: drive(2), oversample: "2x" });
    crush.connect(filter("highpass", 120, 0.6, gain(0.62, roof)));

    // The sheet, sagging as it goes.
    const sheet = air(metal.plate, gain(1), [[0, 0], [0.003, 0.6], [0.2, 0.85], [0.6, 0.42], [2.4, 0]], crush, 0);
    slide(sheet.playbackRate, [[0, 1.08], [2.4, 0.78]]);

    // The screech: two narrow resonances over the bare friction, shaken too fast to follow
    // and falling. Kept out of the saturation, which would iron the slips flat.
    const bare = new WaveShaperNode(ctx, { curve: drive(1.6), oversample: "2x" });
    const thin = filter("lowpass", 5600, 0.5, gain(options.scrapeVolume * 0.8, hit.out));
    bare.connect(thin);
    thin.connect(gain(options.scrapeVolume * 0.2, room)); // mostly dry: a hall would fill the gaps
    for (const [path, shake, depth, amount, q] of [
      [[[0, 2500], [0.12, 1900], [0.4, 2300], [1.7, 760]], 47, 420, 5.2, 4],
      [[[0, 1250], [0.2, 1500], [1.9, 380]], 31, 230, 5.4, 3.4],
    ]) {
      const edge = filter("bandpass", path[0][1], q);
      slide(edge.frequency, path);
      hit.play(new OscillatorNode(ctx, { type: "triangle", frequency: shake }), at).connect(gain(depth)).connect(edge.frequency);
      const rasp = air(metal.grit, edge, [[0, 0], [0.004, amount * 0.6], [0.18, amount], [0.5, amount * 0.7], [2.2, 0]], bare, 0);
      slide(rasp.playbackRate, [[0, 1.1], [2.2, 0.85]]);
    }

    // Its body: five beams of steel, each bent by a partner it is not in tune with.
    for (const [frequency, ratio, bite, side, amount] of [
      [87, 1.414, 7, 0, 0.3], [131, 2.236, 6, -0.55, 0.24], [197, 1.732, 5.5, 0.6, 0.2],
      [293, 2.76, 4, -0.9, 0.13], [431, 3.3, 3, 0.9, 0.085],
    ]) {
      const bend = 2 ** (between(-14, 14) / 1200);
      const beam = tone("sine", frequency * bend * 1.1, frequency * bend * 0.74, 2.3,
        [[0, 0], [0.003, amount], [0.3, amount * 0.6], [2.5, 0]], stereo(side, crush));
      const partner = hit.play(new OscillatorNode(ctx, { frequency: frequency * ratio }), at);
      slide(partner.frequency, [[0, frequency * ratio * 1.1], [2.3, frequency * ratio * 0.7]]);
      const teeth = gain(0, beam.frequency);
      slide(teeth.gain, [[0, frequency * ratio * bite], [0.5, frequency * ratio * bite * 0.4], [2.3, frequency * 0.2]]);
      partner.connect(teeth);
    }
    for (const node of hit.live) if (node instanceof OscillatorNode) node.stop(at + 3.7); // the shakers too

    // The crack runs away in both directions.
    for (const [delay, side, tint, amount] of [[0.31, -0.85, 1900, 0.46], [0.53, 0.85, 1300, 0.32], [0.88, -0.6, 850, 0.22]]) {
      const back = new DelayNode(ctx, { delayTime: delay, maxDelayTime: 1 });
      const heard = gain(amount, stereo(side, hit.out));
      heard.connect(gain(0.8, room));
      split.connect(back).connect(filter("lowpass", tint, 0.5, heard));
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

  // The kiss: the world goes dull for a moment and comes back. The song itself never stops.
  const pulse = () => {
    if (!songTone || !wanted) return;
    const now = ctx.currentTime;
    songTone.frequency.cancelScheduledValues(now);
    songTone.frequency.setValueAtTime(OPEN, now);
    songTone.frequency.exponentialRampToValueAtTime(460, now + 0.2);
    songTone.frequency.setValueAtTime(460, now + 0.45);
    songTone.frequency.exponentialRampToValueAtTime(OPEN, now + 0.85);
  };

  const mute = (value) => {
    muted = value;
    if (master) glide(master.gain, muted ? 0 : MASTER, 0.02);
    if (!songLevel) song.muted = muted;
  };


  /* ------------------------------------------------------------------- bass */

  const wave = new Float32Array(512);
  let ceiling = 0.06;
  let beat = 0;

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
    beat += (level - beat) * ease(dt, level > beat ? 0.035 : 0.42);
    return beat;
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
    playSong, pauseSong, pulse, mute, bass, hush, wake, reset,
    get muted() { return muted; },
  };
}
