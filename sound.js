// Doug's surf soundscape. Everything is synthesized locally, after the first unmute.
(() => {
  'use strict';
  let ctx, master, sea, noise, swell, wash, spray;
  let enabled = false, suspendTimer, lastUpdate = -1;
  let nextBubble = 0, nextImpact = 0;
  const unit = n => Math.min(1, Math.max(0, n || 0));
  const smooth = (param, value, seconds = .08) =>
    param.setTargetAtTime(value, ctx.currentTime, seconds);

  function noiseSource() {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    return source;
  }

  // Separate sections of stereo noise cover the low roar, whitewater and rail hiss.
  function layer(low, high, offset) {
    const source = noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = low;
    hp.Q.value = -3;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = high;
    lp.Q.value = -3;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(hp).connect(lp).connect(gain).connect(sea);
    source.start(0, offset);
    return { level: gain.gain, cutoff: lp.frequency };
  }

  function setup() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    sea = ctx.createGain();
    sea.connect(master);
    noise = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 6.43), ctx.sampleRate);
    const left = noise.getChannelData(0);
    const right = noise.getChannelData(1);
    for (let i = 0; i < left.length; ++i) {
      const center = Math.random() - .5;
      left[i] = center + Math.random() - .5;
      right[i] = center + Math.random() - .5;
    }
    swell = layer(42, 270, 0);
    wash = layer(220, 1700, 2.12);
    spray = layer(1300, 6500, 4.38);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pointerdown', resume, { passive: true });
    window.addEventListener('keydown', resume);
  }

  function resume() {
    if (enabled && !document.hidden && ctx.state !== 'running') {
      // Mobile browsers may require another gesture after an interruption.
      ctx.resume().catch(() => {});
    }
  }

  function sync() {
    clearTimeout(suspendTimer);
    if (enabled && !document.hidden) {
      resume();
      lastUpdate = -1;
      smooth(master.gain, .72, .055);
    } else {
      smooth(master.gain, 0, .018);
      suspendTimer = setTimeout(() => {
        if (!enabled || document.hidden) ctx.suspend().catch(() => {});
      }, 150);
    }
  }

  function enable(on) {
    if (on && !ctx) {
      try { setup(); }
      catch { return false; }
    }
    enabled = Boolean(on);
    if (ctx) sync();
    return enabled;
  }

  function update({ speed, danger, barrel, carve, paused, t, underwater = false }) {
    if (!enabled || document.hidden || ctx.currentTime - lastUpdate < .03) return;
    lastUpdate = ctx.currentTime;
    const v = unit(speed), d = unit(danger), b = unit(barrel), c = unit(carve);
    const time = Number.isFinite(t) ? t : lastUpdate;
    // Swells rise slowly. The shorter, sharper rush of foam follows the crest.
    const tide = .5 + .32 * Math.sin(.83 * time) + .18 * Math.sin(1.39 * time);
    const foam = (.5 + .5 * Math.sin(.83 * time - 1.25)) ** 3;
    const flicker = .91 + .09 * Math.sin(8.3 * time) * Math.sin(12.5 * time);
    smooth(sea.gain, paused ? .12 : 1);
    if (underwater) {
      smooth(swell.level, 1.12 + .35 * tide + .12 * d);
      smooth(swell.cutoff, 128 + 51 * tide);
      smooth(wash.level, .22 + .13 * foam);
      smooth(wash.cutoff, 370 + 94 * flicker, .05);
      smooth(spray.level, 0, .025);
      if (!paused && lastUpdate >= nextBubble) {
        bubble(lastUpdate);
        nextBubble = lastUpdate + .09 + Math.random() * .24;
      }
      return;
    }
    smooth(swell.level, .60 + .34 * tide + .30 * d + .60 * b + .12 * v);
    smooth(swell.cutoff, 235 + 80 * tide + 80 * d - 95 * b);
    smooth(wash.level, (.15 + .13 * foam + .12 * d + .09 * v) * (1 - .42 * b));
    smooth(wash.cutoff, (1180 + 740 * foam + 630 * d) * (1 - .66 * b));
    smooth(spray.level, (.013 + .02 * foam + .063 * v * v + .13 * c) *
      (1 - .72 * b) * flicker, .034);
    smooth(spray.cutoff, 5000 + 1950 * v - 3200 * b);
  }

  function splash(diving = false) {
    const now = ctx.currentTime;
    const source = noiseSource();
    const filter = ctx.createBiquadFilter();
    filter.frequency.setValueAtTime(diving ? 4800 : 3700, now);
    filter.frequency.exponentialRampToValueAtTime(diving ? 123 : 165, now + (diving ? .21 : .45));
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, now);
    amp.gain.linearRampToValueAtTime(.52, now + .034);
    amp.gain.linearRampToValueAtTime(.83, now + .43);
    amp.gain.exponentialRampToValueAtTime(.0001, now + 1.88);
    source.connect(filter).connect(amp).connect(master);
    source.start(now, diving ? 3.2 : 1);
    source.stop(now + 1.9);
    if (diving) {
      for (let i = 0; i < 8; ++i) bubble(now + .07 + i * .042 + Math.random() * .029);
      nextBubble = now + .48;
    }
  }

  function tone(start, hz, endHz, level, duration, attack, bus = master) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.frequency.setValueAtTime(hz, start);
    osc.frequency.exponentialRampToValueAtTime(endHz, start + duration * .52);
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(level, start + attack);
    amp.gain.exponentialRampToValueAtTime(.0001, start + duration);
    osc.connect(amp).connect(bus);
    osc.start(start);
    osc.stop(start + duration);
  }

  function bubble(start) {
    const f = 236 + Math.random() * 442;
    tone(start, f, f * 1.58, .016 + Math.random() * .022, .095 + Math.random() * .086, .004, sea);
  }

  function impact(now) {
    if (now < nextImpact) return;
    nextImpact = now + .28;
    // A quick contact sound plus a low resonant tail and a quieter rebound.
    tone(now, 190, 87, .084, .129, .003);
    tone(now, 105, 51, .153, .48, .008);
    tone(now + .071, 83, 52, .059, .29, .007);
  }

  function strum(now) {
    // A muted pickup followed by a bright open G-C-E-A ukulele downstroke.
    // The high fourth string and shorter upper partials give the chord its snap.
    const string = (start, hz, duration, level) => {
      const mix = [1, .44, .25, .087, .11, .068];
      for (let i = 0; i < mix.length; ++i) {
        const partial = hz * (i + 1) * (1 + .00011 * i * i);
        tone(start, partial * 1.004, partial, level * mix[i],
          duration / (1 + .32 * i), .003);
      }
    };
    string(now, 440, .12, .042);
    string(now + .015, 329.63, .11, .04);
    [392.3, 261.52, 329.71, 440.2].forEach((hz, i) =>
      string(now + .168 + .022 * i, hz, 1.09 - .018 * i, .059));
  }

  function pluck(hz, start) {
    tone(start, hz, hz, .108, .86, .007);
    tone(start, hz * 2.008, hz * 2.008, .033, .43, .007);
  }

  const notes = {
    start: [293.66, 440],
    finish: [293.66, 369.99, 440, 587.33],
    best: [587.33, 739.99, 880]
  };

  function cue(name) {
    if (!enabled || document.hidden) return;
    resume();
    const now = ctx.currentTime;
    if (name === 'wipeout') return splash();
    if (name === 'splash') return splash(true);
    if (name === 'impact') return impact(now);
    if (name === 'doug') return strum(now);
    notes[name]?.forEach((hz, i) => pluck(hz, now + i * .105));
  }

  window.surfAudio = { enable, update, cue };
})();
