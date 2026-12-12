// Every sound on the planet is synthesised with Web Audio: no files to load, nothing to license.
// The context can only start after a user gesture, so `start()` is called from the landing button.

const MUTE_KEY = "lifeDesignPlanetMuted";
// A major-pentatonic set around C: any two notes sound fine together.
const PENTA = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch (error) {
    return false;
  }
}

export function createSound() {
  let ctx = null;
  let master = null;
  let ambientFilter = null;
  let noiseBuffer = null;
  let muted = readMuted();
  let nextPluck = 0;
  let brightness = 0.5;

  function now() {
    return ctx.currentTime;
  }

  function envGain(start, peak, attack, decay) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
    return g;
  }

  // A soft bell: a sine fundamental plus a quieter octave and twelfth, each decaying on its own.
  function bell(freq, { when = 0, gain = 0.12, decay = 1.6 } = {}) {
    if (!ctx) return;
    const t = now() + when;
    [[1, 1], [2, 0.35], [3, 0.12]].forEach(([mult, level]) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq * mult;
      const g = envGain(t, gain * level, 0.008, decay / mult);
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + decay + 0.1);
    });
  }

  function noise({ when = 0, gain = 0.08, duration = 0.12, freq = 900, q = 0.8, sweepTo = null } = {}) {
    if (!ctx) return;
    const t = now() + when;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(freq, t);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, t + duration);
    filter.Q.value = q;
    const g = envGain(t, gain, Math.min(0.02, duration * 0.3), duration);
    src.connect(filter).connect(g).connect(master);
    src.start(t);
    src.stop(t + duration + 0.05);
  }

  // Two short, slightly inharmonic resonances give the wood a dry tap.
  function wood(when, freq, gain) {
    const t = now() + when;
    for (const [ratio, level, decay] of [[1, 1, .14], [2.72, .38, .065]]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = freq * ratio;
      osc.connect(envGain(t, gain * level, .003, decay)).connect(master);
      osc.start(t);
      osc.stop(t + decay + .01);
    }
  }

  // Ambient bed: a slow, detuned major-ninth pad behind a lowpass that opens with the play score.
  function startAmbient() {
    ambientFilter = ctx.createBiquadFilter();
    ambientFilter.type = "lowpass";
    ambientFilter.frequency.value = 900;
    ambientFilter.Q.value = 0.4;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.045;
    ambientFilter.connect(padGain).connect(master);
    [130.81, 196.0, 329.63, 587.33].forEach((freq, i) => {
      [-4, 4].forEach(cents => {
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? "sine" : "triangle";
        osc.frequency.value = freq;
        osc.detune.value = cents;
        const voice = ctx.createGain();
        voice.gain.value = i === 0 ? 0.9 : 0.35;
        // Each voice swells on its own slow cycle so the pad breathes.
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.05 + i * 0.023;
        const depth = ctx.createGain();
        depth.gain.value = voice.gain.value * 0.45;
        lfo.connect(depth).connect(voice.gain);
        osc.connect(voice).connect(ambientFilter);
        osc.start();
        lfo.start();
      });
    });
  }

  function applyMute() {
    if (!master) return;
    const quiet = muted || document.hidden;
    master.gain.setTargetAtTime(quiet ? 0 : 0.8, now(), quiet ? .015 : .2);
  }

  return {
    get muted() {
      return muted;
    },
    start() {
      if (ctx) {
        ctx.resume();
        return;
      }
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      ctx = new Ctx();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 3;
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(comp).connect(ctx.destination);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      startAmbient();
      document.addEventListener("visibilitychange", applyMute);
      applyMute();
      nextPluck = now() + 3;
    },
    toggleMute() {
      muted = !muted;
      try {
        localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
      } catch (error) {
        // Preference just won't persist.
      }
      applyMute();
      return muted;
    },
    // Called every frame: occasional high plucks over the pad, and the pad brightens with play.
    tick(play) {
      if (!ctx || muted || document.hidden) return;
      brightness += (play - brightness) * 0.02;
      ambientFilter.frequency.setTargetAtTime(380 + brightness * 1500, now(), 0.5);
      if (now() > nextPluck) {
        const note = PENTA[4 + Math.floor(Math.random() * 6)];
        bell(note, { gain: 0.035 + brightness * 0.03, decay: 2.6 });
        nextPluck = now() + 2.5 + Math.random() * 4;
      }
    },
    step() {
      noise({ gain: 0.035, duration: 0.07, freq: 500 + Math.random() * 200, q: 1.2 });
    },
    open() {
      bell(PENTA[5], { gain: 0.05, decay: 0.6 });
    },
    whoosh() {
      noise({ gain: 0.09, duration: 0.9, freq: 300, q: 0.6, sweepTo: 2400 });
    },
    land() {
      noise({ gain: 0.06, duration: 0.18, freq: 260, q: 0.9 });
      bell(PENTA[2], { when: 0.05, gain: 0.05, decay: 0.8 });
    },
    sit() {
      if (!ctx || muted || document.hidden) return;
      noise({ gain: .026, duration: .32, freq: 1450, sweepTo: 520 });
      wood(.09, 185, .014);
      noise({ when: .14, gain: .016, duration: .22, freq: 780, sweepTo: 1150 });
    },
    post() {
      if (!ctx || muted || document.hidden) return;
      nextPluck = Math.max(nextPluck, now() + 3.5);
      // The card leaves the hand, brushes the slot, then lands inside.
      noise({ gain: .032, duration: .42, freq: 2400, sweepTo: 900 });
      noise({ when: .61, gain: .027, duration: .2, freq: 1600, sweepTo: 3200 });
      wood(.75, 285, .021);
      // Answer the high notes of the sign phrase as the camera pulls back.
      bell(PENTA[3], { when: 1.04, gain: .029, decay: 1.35 });
      bell(PENTA[0], { when: 1.36, gain: .035, decay: 2.15 });
    },
    // Each stop resolves the same five-note scale in its own rhythm.
    reply(id, score = 5) {
      if (!ctx || muted || document.hidden) return;
      nextPluck = now() + 3.5;
      const phrase = (notes, interval, decay) => notes.forEach((n, i) => {
        bell(PENTA[n], { when: i * interval, gain: .078 / (1 + i * .22), decay });
      });
      switch (id) {
        case "spring":
          phrase([7, 5, 8], .14, 1.1);
          noise({ gain: .036, duration: .42, freq: 1900, sweepTo: 650 });
          break;
        case "workshop":
          noise({ gain: .07, duration: .5, freq: 700, q: .5, sweepTo: 250 });
          phrase([0, 3, 5], .14, 1.45);
          break;
        case "bench":
          phrase([2, 4, 3], .29, 2.45);
          break;
        case "lanterns":
          bell(PENTA[0], { gain: .065 });
          for (let i = 0; i < score; i++) bell(PENTA[3 + (i % 7)], { when: .1 + i * .095, gain: .045, decay: .9 });
          break;
        case "vine":
          phrase([4, 3, 2, 5], .16, 1.65);
          break;
        case "sign":
          phrase([0, 3, 7, 5], .24, 2.65);
          break;
      }
    }
  };
}
