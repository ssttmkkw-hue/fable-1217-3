// The whole soundscape is synthesised live with WebAudio: a gentle generative score
// (string pad, harp, flute, horn, glass bells) that changes character per realm,
// layered ambience (wind, leaves, birdsong, water, cave air), surface-aware footsteps,
// magic and mechanism effects, and hall / cavern reverberation.
import { clamp, lerp, smooth } from '../core/util.js';

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const R = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];

const SCORE = {
  forest: {
    bpm: 69, beats: 6, pad: 0.5, bright: 1500,
    prog: [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 55, 59, 62, 67], [45, 52, 57, 61, 64], [50, 57, 62, 66, 69], [42, 54, 57, 61, 66], [43, 55, 59, 62, 67], [45, 52, 57, 62, 64]],
    scale: [62, 64, 66, 69, 71, 74, 76, 78, 81, 83], harp: [1, 0, 0.75, 0.5, 0.75, 0.35], lead: 'flute', leadGain: 0.5, harpGain: 0.5,
  },
  castle: {
    bpm: 58, beats: 8, pad: 0.55, bright: 1100,
    prog: [[38, 50, 57, 62, 65], [34, 46, 53, 58, 62], [41, 48, 53, 57, 60], [36, 48, 52, 55, 60], [38, 50, 57, 62, 65], [43, 50, 55, 58, 62], [34, 46, 53, 58, 62], [45, 52, 57, 61, 64]],
    scale: [57, 60, 62, 64, 65, 67, 69, 70, 72, 74], harp: [0.9, 0, 0.3, 0, 0.6, 0, 0.3, 0.2], lead: 'horn', leadGain: 0.42, harpGain: 0.36,
  },
  cave: {
    bpm: 50, beats: 8, pad: 0.6, bright: 800,
    prog: [[35, 47, 54, 59, 61, 66], [31, 43, 54, 59, 62, 66], [28, 40, 52, 55, 59, 66], [30, 42, 49, 54, 59, 61]],
    scale: [71, 73, 74, 78, 81, 83, 85, 86, 90], harp: [0.5, 0, 0.2, 0.3, 0, 0.35, 0.15, 0.2], lead: 'bell', leadGain: 0.3, harpGain: 0.3, harpBell: true,
  },
  heart: {
    bpm: 66, beats: 6, pad: 0.75, bright: 2000,
    prog: [[38, 50, 57, 62, 66, 69], [43, 50, 55, 59, 62, 67], [47, 54, 59, 62, 66], [45, 52, 57, 61, 64, 69]],
    scale: [66, 69, 71, 74, 76, 78, 81, 83, 86], harp: [1, 0.6, 0.8, 0.6, 0.8, 0.6], lead: 'flute', leadGain: 0.55, harpGain: 0.55, bells: true,
  },
};
const PENTA = [74, 76, 78, 81, 83, 86, 88, 90, 93];

export class AudioSys {
  constructor() {
    this.ctx = null; this.vol = { master: 0.8, music: 0.75, sfx: 0.9 };
    this.loops = {}; this.emit = new Map(); this.zone = 'forest'; this.want = 'forest';
    this.w = { out: 1, hall: 0, cave: 0 }; this.lp = { x: 0, y: 0, z: 0 };
    this.bar = 0; this.step = 0; this.nextT = 0; this.melIdx = 4; this.phrase = 0; this.birdT = 2; this.dripT = 1; this.musicOn = false;
  }
  get ready() { return !!this.ctx; }

  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    const g = (v, to) => { const n = c.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3; comp.connect(c.destination);
    this.master = g(this.vol.master, comp);
    this.bus = { music: g(this.vol.music * 0.9, this.master), amb: g(0.9, this.master), sfx: g(this.vol.sfx, this.master) };
    this.noise = { white: this._noiseBuf(2, 0), pink: this._noiseBuf(4, 1), brown: this._noiseBuf(4, 2) };
    // reverbs: an always-on concert bloom for the score, plus room sends for hall and cavern
    this.rev = {};
    for (const [k, len, dec, lp] of [['music', 3.4, 2.4, 5200], ['hall', 2.8, 2.6, 4200], ['cave', 5.5, 2.0, 3200]]) {
      const conv = c.createConvolver(); conv.buffer = this._impulse(len, dec, lp);
      const inp = g(k === 'music' ? 0.55 : 0, conv), out = g(k === 'music' ? 0.8 : 0.9, this.master); conv.connect(out);
      this.rev[k] = inp;
    }
    this.bus.music.connect(this.rev.music);
    for (const b of [this.bus.sfx, this.bus.amb, this.bus.music]) { b.connect(this.rev.hall); b.connect(this.rev.cave); }
    // ambience beds
    const bed = (buf, type, f, q, vol) => { const s = c.createBufferSource(); s.buffer = this.noise[buf]; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const gn = g(0, this.bus.amb); s.connect(fl); fl.connect(gn); s.start(0, Math.random() * 2); return { gain: gn, filter: fl, vol }; };
    this.beds = { wind: bed('pink', 'bandpass', 420, 0.5, 0.2), leaves: bed('white', 'highpass', 3800, 0.4, 0.028), air: bed('brown', 'lowpass', 160, 0.6, 0.5), room: bed('pink', 'lowpass', 300, 0.5, 0.07) };
    this.nextT = c.currentTime + 0.3;
  }
  setVolume(kind, v) { this.vol[kind] = v; if (!this.ctx) return; const t = this.ctx.currentTime; if (kind === 'master') this.master.gain.setTargetAtTime(v, t, 0.05); if (kind === 'music') this.bus.music.gain.setTargetAtTime(v * 0.9, t, 0.05); if (kind === 'sfx') { this.bus.sfx.gain.setTargetAtTime(v, t, 0.05); this.bus.amb.gain.setTargetAtTime(v, t, 0.05); } }
  setPaused(p) { if (this.ctx) this.master.gain.setTargetAtTime(p ? this.vol.master * 0.3 : this.vol.master, this.ctx.currentTime, 0.15); }
  playMusic(on = true) { this.musicOn = on; }

  _noiseBuf(sec, kind) {
    const c = this.ctx, n = (c.sampleRate * sec) | 0, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 0) d[i] = w;
      else if (kind === 1) { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22; }
      else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    }
    return b;
  }
  _impulse(sec, decay, lp) {
    const c = this.ctx, n = (c.sampleRate * sec) | 0, b = c.createBuffer(2, n, c.sampleRate), k = Math.exp(-2 * Math.PI * lp / c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let y = 0; for (let i = 0; i < n; i++) { const t = i / n, e = Math.pow(1 - t, decay) * (i < 400 ? i / 400 : 1); y = y * k + (Math.random() * 2 - 1) * (1 - k); d[i] = y * e * 3.2 * (1 + 0.6 * Math.sin(i * 0.0007 + ch)); } }
    return b;
  }

  // ------------------------------------------------------------ primitives
  _out(pan, dest) { const c = this.ctx; if (!pan || !c.createStereoPanner) return dest; const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(dest); return p; }
  /** Enveloped oscillator. o: { f, f2, type, dur, gain, attack, pan, dest, vib, curve } */
  _tone(t, o) {
    const c = this.ctx, osc = c.createOscillator(), g = c.createGain(), dur = o.dur ?? 0.3, a = o.attack ?? 0.004;
    osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide ?? dur));
    if (o.detune) osc.detune.value = o.detune;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(o.gain ?? 0.2, t + a);
    if (o.hold) { g.gain.setValueAtTime(o.gain ?? 0.2, t + a + o.hold); g.gain.exponentialRampToValueAtTime(0.0008, t + a + o.hold + dur); } else g.gain.exponentialRampToValueAtTime(0.0008, t + a + dur);
    osc.connect(g); g.connect(this._out(o.pan, o.dest || this.bus.sfx));
    osc.start(t); osc.stop(t + a + (o.hold || 0) + dur + 0.05);
    return osc;
  }
  /** Filtered noise burst. o: { buf, type, f, f2, q, dur, gain, attack, pan, dest } */
  _burst(t, o) {
    const c = this.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), dur = o.dur ?? 0.2, a = o.attack ?? 0.003;
    s.buffer = this.noise[o.buf || 'white']; s.loop = true; fl.type = o.type || 'bandpass'; fl.frequency.setValueAtTime(o.f || 1000, t); fl.Q.value = o.q ?? 0.8;
    if (o.f2) fl.frequency.exponentialRampToValueAtTime(o.f2, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(o.gain ?? 0.2, t + a); g.gain.exponentialRampToValueAtTime(0.0008, t + a + dur);
    s.connect(fl); fl.connect(g); g.connect(this._out(o.pan, o.dest || this.bus.sfx));
    s.start(t, Math.random() * 1.5); s.stop(t + a + dur + 0.05);
  }
  /** Glassy FM bell. */
  _bell(t, f, gain = 0.15, dur = 2.6, pan = 0, dest = null, ratio = 3.51) {
    const c = this.ctx, car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
    car.frequency.value = f; mod.frequency.value = f * ratio; mg.gain.setValueAtTime(f * 1.4, t); mg.gain.exponentialRampToValueAtTime(f * 0.02, t + dur * 0.5);
    mod.connect(mg); mg.connect(car.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0006, t + dur);
    car.connect(g); g.connect(this._out(pan, dest || this.bus.sfx));
    car.start(t); mod.start(t); car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
    this._tone(t, { f: f * 2.01, gain: gain * 0.25, dur: dur * 0.5, pan, dest: dest || this.bus.sfx });
  }
  _spatial(pos) {
    if (!pos) return { pan: 0, g: 1 };
    const dx = pos.x - this.lp.x, d = Math.hypot(dx, pos.y - this.lp.y, pos.z - this.lp.z);
    return { pan: clamp(dx / 14, -0.75, 0.75), g: 1 / (1 + (d / 13) * (d / 13)) };
  }

  // ------------------------------------------------------------ instruments
  _pad(t, notes, dur, Z) {
    const c = this.ctx, fl = c.createBiquadFilter(), g = c.createGain(), M = this.bus.music;
    fl.type = 'lowpass'; fl.Q.value = 0.4; fl.frequency.setValueAtTime(Z.bright * 0.55, t); fl.frequency.linearRampToValueAtTime(Z.bright, t + dur * 0.5); fl.frequency.linearRampToValueAtTime(Z.bright * 0.6, t + dur + 2);
    const peak = Z.pad * 0.05;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 1.5); g.gain.setValueAtTime(peak, t + dur - 0.3); g.gain.linearRampToValueAtTime(0, t + dur + 2.2);
    fl.connect(g); g.connect(M);
    notes.forEach((n, i) => {
      for (const det of [-7, 6]) {
        const o = c.createOscillator(); o.type = i === 0 ? 'triangle' : 'sawtooth'; o.frequency.value = mtof(n); o.detune.value = det + R(-3, 3);
        const og = c.createGain(); og.gain.value = i === 0 ? 1.5 : 0.62; o.connect(og); og.connect(fl); o.start(t); o.stop(t + dur + 2.4);
      }
    });
  }
  _harp(t, n, vel = 0.5) {
    const f = mtof(n), M = this.bus.music, pan = R(-0.5, 0.5);
    this._tone(t, { f, type: 'triangle', gain: 0.085 * vel, dur: 1.9, pan, dest: M });
    this._tone(t, { f: f * 2, gain: 0.03 * vel, dur: 0.9, pan, dest: M });
    this._tone(t, { f: f * 3.01, gain: 0.012 * vel, dur: 0.3, pan, dest: M });
  }
  _flute(t, n, dur, vel = 0.5) {
    const c = this.ctx, f = mtof(n), o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), g2 = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    o.frequency.value = f; o2.frequency.value = f * 2; o2.type = 'triangle'; g2.gain.value = 0.16;
    lfo.frequency.value = 4.8; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.5, dur * 0.6)); lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
    const peak = 0.075 * vel;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.09); g.gain.linearRampToValueAtTime(peak * 0.8, t + dur * 0.7); g.gain.linearRampToValueAtTime(0, t + dur + 0.25);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(this.bus.music);
    for (const x of [o, o2, lfo]) { x.start(t); x.stop(t + dur + 0.3); }
    this._burst(t, { buf: 'white', f: f * 2, q: 2, dur: Math.min(dur, 0.5), gain: 0.006 * vel, attack: 0.05, dest: this.bus.music });
  }
  _horn(t, n, dur, vel = 0.5) {
    const c = this.ctx, f = mtof(n - 12), fl = c.createBiquadFilter(), g = c.createGain();
    fl.type = 'lowpass'; fl.Q.value = 0.7; fl.frequency.setValueAtTime(300, t); fl.frequency.linearRampToValueAtTime(850, t + 0.25); fl.frequency.linearRampToValueAtTime(520, t + dur);
    const peak = 0.11 * vel; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.16); g.gain.linearRampToValueAtTime(peak * 0.75, t + dur * 0.8); g.gain.linearRampToValueAtTime(0, t + dur + 0.35);
    for (const det of [-4, 4]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det; o.connect(fl); o.start(t); o.stop(t + dur + 0.4); }
    fl.connect(g); g.connect(this.bus.music);
  }

  // ------------------------------------------------------------ the score
  _music() {
    const c = this.ctx;
    while (this.nextT < c.currentTime + 0.35) {
      if (this.step === 0 && this.want !== this.zone) { this.zone = this.want; this.bar = 0; this.phrase = 0; }
      const Z = SCORE[this.zone], spb = 60 / Z.bpm / 2, t = this.nextT, chord = Z.prog[this.bar % Z.prog.length];
      if (this.musicOn) {
        if (this.step === 0) {
          this._pad(t, chord, spb * Z.beats, Z);
          if (this.bar % 4 === 0) this.phrase = Math.random() < 0.8 ? (Z.lead === 'bell' ? 3 : 2 + ((Math.random() * 2) | 0)) : 0;
          else this.phrase = Math.max(0, this.phrase - 1);
          this.hold = 0;
          if (Z.bells && this.bar % 2 === 0) this._bell(t, mtof(chord[chord.length - 1] + 12), 0.05, 4, R(-0.4, 0.4), this.bus.music);
        }
        // harp arpeggio over the chord
        const hp = Z.harp[this.step % Z.harp.length];
        if (hp > 0 && Math.random() < hp + 0.1) {
          const up = [1, 2, 3, 4, 3, 2, 4, 3][(this.step + this.bar) % 8] % chord.length, n = chord[up] + 12 + (this.step % 4 === 3 ? 12 : 0);
          if (Z.harpBell) this._bell(t, mtof(n + 12), 0.035 * Z.harpGain * hp, 3.2, R(-0.6, 0.6), this.bus.music); else this._harp(t, n, Z.harpGain * (0.6 + hp * 0.5));
        }
        if (this.step === 0) this._harp(t, chord[0] + 12, Z.harpGain * 0.9);
        // lead melody: a wandering line that leans on chord tones
        if (this.phrase > 0 && this.hold <= 0 && this.step % 2 === 0) {
          const sc = Z.scale; let i = clamp(this.melIdx + pick([-2, -1, -1, 1, 1, 2, 0]), 0, sc.length - 1);
          const pcs = chord.map((n) => n % 12); if (!pcs.includes(sc[i] % 12) && Math.random() < 0.6) i = clamp(i + (Math.random() < 0.5 ? 1 : -1), 0, sc.length - 1);
          this.melIdx = i;
          const len = pick(Z.lead === 'bell' ? [2, 4, 4, 6] : [2, 2, 4, 4, 6]), dur = spb * len * 0.95;
          if (Math.random() < 0.86) { if (Z.lead === 'flute') this._flute(t, sc[i], dur, Z.leadGain); else if (Z.lead === 'horn') this._horn(t, sc[i], dur, Z.leadGain); else this._bell(t, mtof(sc[i]), 0.07 * Z.leadGain, 3.6, R(-0.5, 0.5), this.bus.music); }
          this.hold = len;
        }
        this.hold -= 1;
      }
      this.nextT += spb; this.step++;
      if (this.step >= Z.beats) { this.step = 0; this.bar++; }
    }
  }

  // ------------------------------------------------------------ ambience
  _emitter(e) {
    const c = this.ctx, g = c.createGain(); g.gain.value = 0;
    const pan = c.createStereoPanner ? c.createStereoPanner() : null;
    const mk = (buf, type, f, q, v) => { const s = c.createBufferSource(); s.buffer = this.noise[buf]; s.loop = true; s.playbackRate.value = R(0.9, 1.1); const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const gg = c.createGain(); gg.gain.value = v; s.connect(fl); fl.connect(gg); gg.connect(g); s.start(0, Math.random() * 2); };
    if (e.type === 'waterfall') { mk('white', 'lowpass', 2600, 0.3, 0.2); mk('brown', 'lowpass', 500, 0.4, 0.5); }
    else if (e.type === 'stream') { mk('pink', 'bandpass', 1700, 0.6, 0.5); mk('white', 'bandpass', 3400, 1.2, 0.05); }
    else if (e.type === 'fountain') { mk('white', 'bandpass', 2800, 0.7, 0.13); mk('pink', 'bandpass', 900, 0.6, 0.22); }
    else if (e.type === 'wind') { mk('pink', 'bandpass', 700, 1.4, 0.35); }
    if (pan) { g.connect(pan); pan.connect(this.bus.amb); } else g.connect(this.bus.amb);
    return { g, pan };
  }
  _bird(w) {
    const t = this.ctx.currentTime + 0.05, pan = R(-0.8, 0.8), v = R(0.012, 0.03) * w, A = this.bus.amb, kind = (Math.random() * 4) | 0, base = R(2300, 3900);
    if (kind === 0) { const n = 3 + ((Math.random() * 4) | 0); for (let i = 0; i < n; i++) this._tone(t + i * 0.11, { f: base, f2: base * 1.35, dur: 0.07, gain: v, pan, dest: A, attack: 0.01 }); }
    else if (kind === 1) { this._tone(t, { f: base * 0.8, f2: base, dur: 0.16, gain: v, pan, dest: A, attack: 0.02 }); this._tone(t + 0.24, { f: base * 1.05, f2: base * 0.84, dur: 0.22, gain: v, pan, dest: A, attack: 0.02 }); }
    else if (kind === 2) { for (let i = 0; i < 9; i++) this._tone(t + i * 0.05, { f: base * (1 + (i % 2) * 0.18), dur: 0.035, gain: v * 0.8, pan, dest: A, attack: 0.006 }); }
    else { this._tone(t, { f: base * 0.62, f2: base * 0.55, dur: 0.3, gain: v * 1.1, pan, dest: A, attack: 0.04 }); this._tone(t + 0.42, { f: base * 0.5, f2: base * 0.47, dur: 0.4, gain: v * 1.1, pan, dest: A, attack: 0.04 }); }
  }
  _drip(w) { const t = this.ctx.currentTime + 0.02, f = R(1500, 3400), pan = R(-0.8, 0.8); this._tone(t, { f, f2: f * 0.72, dur: 0.09, glide: 0.05, gain: R(0.02, 0.05) * w, pan, dest: this.bus.amb }); if (Math.random() < 0.4) this._tone(t + 0.07, { f: f * 1.5, f2: f * 1.1, dur: 0.07, gain: 0.02 * w, pan, dest: this.bus.amb }); }

  // ------------------------------------------------------------ effects
  _step(t, surf, vol, pan) {
    const p = R(0.88, 1.12);
    if (surf === 0) { this._burst(t, { buf: 'pink', f: 900 * p, q: 0.7, dur: 0.11, gain: 0.3 * vol, pan }); this._tone(t, { f: 110, f2: 70, dur: 0.06, gain: 0.1 * vol, pan }); this._burst(t + 0.01, { f: 5200, q: 0.8, dur: 0.05, gain: 0.03 * vol, pan }); }
    else if (surf === 1) { this._burst(t, { buf: 'brown', type: 'lowpass', f: 700 * p, dur: 0.09, gain: 0.5 * vol, pan }); this._burst(t, { f: 2400 * p, q: 1, dur: 0.04, gain: 0.05 * vol, pan }); }
    else if (surf === 3) { this._tone(t, { f: 230 * p, f2: 150 * p, dur: 0.1, gain: 0.2 * vol, pan, type: 'triangle' }); this._tone(t, { f: 520 * p, dur: 0.04, gain: 0.05 * vol, pan }); this._burst(t, { f: 1300, q: 1.2, dur: 0.035, gain: 0.1 * vol, pan }); }
    else if (surf === 4) { this._burst(t, { f: 1500 * p, f2: 600, q: 0.8, dur: 0.24, gain: 0.26 * vol, pan }); this._burst(t + 0.03, { type: 'highpass', f: 4000, dur: 0.15, gain: 0.04 * vol, pan }); }
    else { this._burst(t, { f: 2100 * p, q: 1.4, dur: 0.045, gain: 0.2 * vol, pan }); this._tone(t, { f: 170 * p, f2: 90, dur: 0.06, gain: 0.14 * vol, pan }); if (surf === 5) { this._tone(t, { f: 2600 * p, dur: 0.3, gain: 0.018 * vol, pan }); this._tone(t, { f: 3900 * p, dur: 0.2, gain: 0.01 * vol, pan }); } }
  }
  sfx(name, pos, o = {}) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const sp = this._spatial(pos), t = c.currentTime + 0.005, pan = sp.pan, G = sp.g;
    if (o.loop) { const L = this.loops[name] || (this.loops[name] = this._loop(name)); L.last = c.currentTime; L.vol = G; if (L.pan) L.pan.pan.setTargetAtTime(pan, t, 0.1); return; }
    switch (name) {
      case 'step': this._step(t, o.surf, 0.5 + 0.5 * clamp((o.sp || 4) / 5.7, 0.3, 1), R(-0.08, 0.08)); break;
      case 'jump': this._burst(t, { buf: 'pink', f: 500, f2: 1500, q: 0.9, dur: 0.16, gain: 0.14, attack: 0.03 }); this._step(t, o.surf, 0.5, 0); break;
      case 'land': { const v = clamp((o.v || 6) / 14, 0.3, 1); this._tone(t, { f: 120, f2: 52, dur: 0.15, gain: 0.3 * v }); this._step(t, o.surf, 0.7 + v * 0.5, 0); this._burst(t, { buf: 'pink', f: 700, q: 0.6, dur: 0.12, gain: 0.08 * v }); break; }
      case 'splash': this._burst(t, { f: 1100, f2: 320, q: 0.6, dur: 0.6, gain: 0.4 }); this._burst(t + 0.04, { type: 'highpass', f: 3800, dur: 0.35, gain: 0.08 }); this._tone(t, { f: 160, f2: 60, dur: 0.2, gain: 0.25 }); break;
      case 'cast': [0, 4, 7, 11, 14].forEach((s, i) => this._tone(t + i * 0.045, { f: mtof(74 + s), f2: mtof(74 + s + 12), glide: 0.55, dur: 0.75, gain: 0.045, attack: 0.03, pan: R(-0.3, 0.3) })); this._burst(t, { type: 'highpass', f: 2500, f2: 7000, dur: 0.5, gain: 0.05, attack: 0.1 }); this._bell(t + 0.3, mtof(93), 0.07, 1.6); break;
      case 'castFizz': this._tone(t + 0.35, { f: 880, f2: 420, dur: 0.35, gain: 0.03 }); break;
      case 'crystal': { const n = PENTA[(o.note || 0) % PENTA.length]; this._bell(t, mtof(n), 0.2 * G + 0.05, 4.2, pan); this._bell(t + 0.09, mtof(n + 7), 0.09, 3.6, -pan); this._bell(t + 0.2, mtof(n + 12), 0.07, 3.2, pan); this._tone(t, { f: mtof(n - 24), dur: 2.4, gain: 0.12, attack: 0.3 }); this._burst(t, { type: 'highpass', f: 5000, dur: 1.2, gain: 0.03, attack: 0.2 }); break; }
      case 'lantern': this._burst(t, { buf: 'brown', type: 'lowpass', f: 300, f2: 900, dur: 0.3, gain: 0.35 * G, attack: 0.08, pan }); this._bell(t + 0.05, mtof(PENTA[(o.n || 0) % PENTA.length] - 12), 0.09 * (0.4 + G), 2.2, pan); break;
      case 'lever': this._tone(t, { f: 150, f2: 70, dur: 0.13, gain: 0.4 }); this._burst(t, { f: 900, q: 1.5, dur: 0.06, gain: 0.3 }); for (let i = 0; i < 4; i++) this._burst(t + 0.1 + i * 0.055, { f: 2600, q: 5, dur: 0.025, gain: 0.14 }); this._tone(t + 0.34, { f: 95, f2: 60, dur: 0.2, gain: 0.3 }); break;
      case 'plateDown': this._tone(t, { f: 90, f2: 48, dur: 0.3, gain: 0.45 * G, pan }); this._burst(t, { buf: 'brown', type: 'lowpass', f: 420, dur: 0.35, gain: 0.5 * G, pan }); this._bell(t + 0.1, mtof(62), 0.05, 2, pan); break;
      case 'plateUp': this._tone(t, { f: 70, f2: 100, dur: 0.2, gain: 0.25 * G, pan }); this._burst(t, { buf: 'brown', type: 'lowpass', f: 380, dur: 0.2, gain: 0.3 * G, pan }); break;
      case 'thud': { const k = o.big ? 1.6 : 1; this._tone(t, { f: 78, f2: 34, dur: 0.5 * k, gain: 0.55 * (0.4 + G) }); this._burst(t, { buf: 'brown', type: 'lowpass', f: 380, f2: 120, dur: 0.6 * k, gain: 0.7 * (0.4 + G), pan }); if (o.big) { this._burst(t + 0.02, { f: 1600, q: 0.7, dur: 0.3, gain: 0.16 }); for (let i = 0; i < 5; i++) this._burst(t + 0.15 + i * 0.09, { f: 2800, q: 6, dur: 0.04, gain: 0.07 / (i + 1) }); } break; }
      case 'wisp': { const n = PENTA[(o.n || 0) % PENTA.length]; [0, 4, 7, 12].forEach((s, i) => this._bell(t + i * 0.07, mtof(n + s), 0.07, 1.6, R(-0.3, 0.3))); this._burst(t, { type: 'highpass', f: 4500, f2: 9000, dur: 0.4, gain: 0.03, attack: 0.05 }); break; }
      case 'chord': [50, 57, 62, 66, 69, 74, 76, 81, 86].forEach((n, i) => this._bell(t + i * 0.13, mtof(n), 0.1, 6, R(-0.7, 0.7))); this._tone(t, { f: mtof(38), dur: 5, gain: 0.2, attack: 1.2 }); break;
      case 'heart': this._tone(t, { f: mtof(38), dur: 7, gain: 0.3, attack: 1.5 }); this._tone(t, { f: mtof(50), dur: 7, gain: 0.16, attack: 2 }); this._burst(t, { type: 'highpass', f: 1800, f2: 9000, dur: 3.5, gain: 0.07, attack: 1.6 }); [62, 66, 69, 74, 78, 81, 86, 90].forEach((n, i) => this._bell(t + 0.5 + i * 0.22, mtof(n), 0.12, 6, R(-0.7, 0.7))); break;
      case 'respawn': this._tone(t, { f: 330, f2: 660, dur: 0.6, gain: 0.05, attack: 0.1 }); break;
      case 'ui': this._tone(t, { f: 1320, dur: 0.12, gain: 0.04 }); break;
    }
  }
  _loop(name) {
    const c = this.ctx, g = c.createGain(); g.gain.value = 0; const pan = c.createStereoPanner ? c.createStereoPanner() : null;
    const mk = (buf, type, f, q, v, rate = 1) => { const s = c.createBufferSource(); s.buffer = this.noise[buf]; s.loop = true; s.playbackRate.value = rate; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const gg = c.createGain(); gg.gain.value = v; s.connect(fl); fl.connect(gg); gg.connect(g); s.start(); return gg; };
    const trem = (target, hz, depth, type = 'sine') => { const l = c.createOscillator(); l.type = type; l.frequency.value = hz; const lg = c.createGain(); lg.gain.value = depth; l.connect(lg); lg.connect(target.gain); l.start(); };
    if (name === 'scrape') { const a = mk('brown', 'bandpass', 320, 0.9, 1.1); trem(a, 13, 0.5, 'sawtooth'); mk('pink', 'bandpass', 1400, 1.2, 0.12); }
    else if (name === 'stoneSlide') { const a = mk('brown', 'lowpass', 260, 0.7, 1.2); trem(a, 9, 0.45, 'sawtooth'); mk('pink', 'bandpass', 700, 1, 0.2); }
    else if (name === 'chain') { const a = mk('white', 'bandpass', 2700, 5, 0.3); trem(a, 12, 0.3, 'square'); const b = mk('brown', 'lowpass', 200, 0.7, 0.8); trem(b, 3, 0.4); mk('pink', 'bandpass', 500, 2, 0.3, 0.7); }
    else { const o1 = c.createOscillator(), o2 = c.createOscillator(), og = c.createGain(); o1.frequency.value = 110; o2.frequency.value = 165.4; og.gain.value = 0.1; o1.connect(og); o2.connect(og); og.connect(g); o1.start(); o2.start(); trem(og, 5, 0.04); mk('white', 'bandpass', 3200, 2, 0.02); }
    if (pan) { g.connect(pan); pan.connect(this.bus.sfx); } else g.connect(this.bus.sfx);
    return { g, pan, last: 0, vol: 1 };
  }

  // ------------------------------------------------------------ per frame
  update(dt, game) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const p = game.pc.pos, now = c.currentTime; this.lp.x = p.x; this.lp.y = p.y; this.lp.z = p.z;
    // realm weights from the world's mood blend
    const [a, b, t] = game.world.moodFn(p), w = { forest: 0, castle: 0, hall: 0, cave: 0 }; w[a] += 1 - t; w[b] += t;
    const out = w.forest + w.castle * 0.8 + w.hall * 0.06, W = this.w;
    W.out = lerp(W.out, out, Math.min(1, dt * 2)); W.hall = lerp(W.hall, w.hall, Math.min(1, dt * 2)); W.cave = lerp(W.cave, w.cave, Math.min(1, dt * 2));
    this.want = game.flags.ending ? 'heart' : w.cave > 0.5 ? 'cave' : (w.castle + w.hall > 0.5 ? 'castle' : 'forest');
    const gust = 0.75 + 0.25 * Math.sin(now * 0.23) + 0.2 * Math.sin(now * 0.61 + 1);
    const B = this.beds, set = (n, v) => n.gain.gain.setTargetAtTime(v, now, 0.4);
    set(B.wind, B.wind.vol * W.out * gust * (1 + clamp((p.y - 3) / 10, 0, 1.2))); B.wind.filter.frequency.setTargetAtTime(380 + 160 * gust, now, 0.5);
    set(B.leaves, B.leaves.vol * w.forest * gust); set(B.air, B.air.vol * W.cave + 0.1 * W.hall); set(B.room, B.room.vol * (W.hall + W.cave * 0.5));
    this.rev.hall.gain.setTargetAtTime(W.hall * 0.5, now, 0.3); this.rev.cave.gain.setTargetAtTime(W.cave * 0.6, now, 0.3);
    // positional emitters
    for (const s of game.stages) {
      for (const e of s.sounds) {
        if (e.type === 'drips') continue;
        const d = Math.hypot(e.pos.x - p.x, e.pos.y - p.y, e.pos.z - p.z);
        let n = this.emit.get(e);
        if (!n) { if (d > e.radius) continue; n = this._emitter(e); this.emit.set(e, n); }
        n.g.gain.setTargetAtTime(s.group.visible ? 0.55 * smooth(e.radius, e.radius * 0.12, d) : 0, now, 0.25);
        if (n.pan) n.pan.pan.setTargetAtTime(clamp((e.pos.x - p.x) / 16, -0.8, 0.8), now, 0.2);
      }
    }
    // birdsong and dripping
    this.birdT -= dt; if (this.birdT <= 0) { this.birdT = R(0.7, 3.6); if (W.out > 0.15) this._bird(W.out); }
    this.dripT -= dt; if (this.dripT <= 0) { this.dripT = R(0.3, 2.2); if (W.cave > 0.2) this._drip(W.cave); else if (W.hall > 0.6 && Math.random() < 0.15) this._drip(0.5); }
    // sustained loops fade when no longer refreshed
    for (const k in this.loops) { const L = this.loops[k]; L.g.gain.setTargetAtTime(now - L.last < 0.12 ? 0.5 * L.vol : 0, now, 0.07); }
    this._music();
  }
}
