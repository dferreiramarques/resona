/*
 * schillinger.js — a small engine for Joseph Schillinger's composition procedures.
 *
 * Everything is a list of whole numbers: durations (in grid units), scale steps
 * (0 = tonic, 7 = tonic an octave up in a 7-note scale) and chord roots.
 * Notes only appear at the end, through toMidi().
 *
 * Works as a plain <script> (window.Schillinger), inside a Web Worker
 * (self.Schillinger) and in Node (require). No dependencies. MIT.
 */
(function factory(root) {
  'use strict';

  // ── numbers ───────────────────────────────────────────────────────────
  const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
  const lcm = (...xs) => xs.reduce((a, b) => a / gcd(a, b) * b, 1);
  const sum = a => a.reduce((s, x) => s + x, 0);
  const mod = (n, m) => ((n % m) + m) % m;

  // Small seeded random generator, so a response can be repeated exactly.
  function rng(seed) {
    let s = (Math.imul((seed >>> 0) || 1, 2654435761) >>> 0) || 1;   // spread nearby seeds apart
    const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    for (let i = 0; i < 4; i++) next();
    next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
    next.pick = a => a[Math.floor(next() * a.length)];
    return next;
  }

  // ── RHYTHM ────────────────────────────────────────────────────────────
  // Attack points of several generators over their common period.
  function attacks(...gens) {
    gens = gens.filter(g => g > 0).map(Math.round);
    if (!gens.length) return { period: 0, points: [] };
    const period = lcm(...gens), set = new Set();
    for (const g of gens) for (let t = 0; t < period; t += g) set.add(t);
    return { period, points: [...set].sort((a, b) => a - b) };
  }
  // Interference resultant r(a÷b÷…): the gaps between merged attack points.
  // resultant(3,2) -> [2,1,1,2]
  function resultant(...gens) {
    const { period, points } = attacks(...gens);
    return points.map((p, i) => (i + 1 < points.length ? points[i + 1] : period) - p);
  }
  // One generator as its own durations over the period (a drum layer).
  function layer(g, period) { return Array(Math.max(1, Math.round(period / g))).fill(g); }
  // Durations -> on/off steps, e.g. [2,1,1,2] -> [1,0,1,1,1,0]
  function toSteps(durs) { const out = []; for (const d of durs) { out.push(1); for (let i = 1; i < d; i++) out.push(0); } return out; }
  function fromSteps(steps) {
    const out = []; let cur = 0, started = false;
    for (const s of steps) { if (s) { if (started) out.push(cur); cur = 1; started = true; } else if (started) cur++; }
    if (started) out.push(cur);
    return out;
  }

  // Transforms on any integer list
  const rotate = (list, n = 1) => { const k = mod(n, list.length || 1); return list.slice(k).concat(list.slice(0, k)); };
  const rotations = list => list.map((_, i) => rotate(list, i));
  const permute = (list, order) => order.map(i => list[mod(i, list.length)]);
  const retro = list => list.slice().reverse();
  const expand = (list, k) => list.map(x => x * k);
  function split(list, i, parts) {
    const d = list[i]; if (!d || parts < 2 || d % parts) return list.slice();
    return list.slice(0, i).concat(Array(parts).fill(d / parts), list.slice(i + 1));
  }
  // Distributive power: each value times the whole group. [2,1] -> [4,2,2,1]
  function power(list, n = 2) {
    let out = list.slice();
    for (let k = 1; k < n; k++) { const next = []; for (const a of out) for (const b of list) next.push(a * b); out = next; }
    return out;
  }
  // Stretch or shrink durations so they add up to a target (keeps proportions, whole units).
  function fitTo(durs, total) {
    const s = sum(durs); if (!s || s === total) return durs.slice();
    const out = durs.map(d => Math.max(1, Math.round(d * total / s)));
    let diff = total - sum(out), i = out.length - 1;
    while (diff !== 0 && out.length) { const j = mod(i, out.length); if (diff > 0) { out[j]++; diff--; } else if (out[j] > 1) { out[j]--; diff++; } i--; if (i < -out.length * 4) break; }
    return out;
  }

  // ── PITCH (scale-step space) ──────────────────────────────────────────
  const SCALES = {
    major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10],
    harmonicMinor: [0, 2, 3, 5, 7, 8, 11], pentatonic: [0, 2, 4, 7, 9], minorPentatonic: [0, 3, 5, 7, 10],
    wholeTone: [0, 2, 4, 6, 8, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  };
  const scaleOf = s => Array.isArray(s) ? s : (SCALES[s] || SCALES.major);

  const intervals = steps => steps.slice(1).map((s, i) => s - steps[i]);
  const fromIntervals = (start, ints) => { const out = [start]; for (const d of ints) out.push(out[out.length - 1] + d); return out; };
  const invert = (steps, axis = steps[0] || 0) => steps.map(s => 2 * axis - s);
  const transpose = (steps, k) => steps.map(s => s + k);
  // Multiply the gaps between notes by k (k=2 doubles every leap).
  const scaleIntervals = (steps, k) => fromIntervals(steps[0], intervals(steps).map(d => Math.round(d * k)));
  // The four geometric forms of a motif (mirrors of its graph).
  function forms(steps) {
    const axis = steps[0] || 0;
    return { original: steps.slice(), retrograde: retro(steps), inversion: invert(steps, axis), retroInversion: retro(invert(steps, axis)) };
  }
  const FORM_NAMES = ['original', 'retrograde', 'inversion', 'retroInversion'];

  // Scale step -> MIDI note. Steps past the scale size roll into the next octave.
  function toMidi(step, scale = 'major', rootNote = 60) {
    const s = scaleOf(scale), n = s.length, oct = Math.floor(step / n);
    return rootNote + oct * 12 + s[mod(step, n)];
  }
  // MIDI note -> nearest scale step relative to rootNote.
  function fromMidi(note, scale = 'major', rootNote = 60) {
    const s = scaleOf(scale), n = s.length;
    const rel = note - rootNote, oct = Math.floor(rel / 12), pc = mod(rel, 12);
    let best = 0, bd = 99;
    for (let i = 0; i <= n; i++) { const v = i < n ? s[i] : 12; const d = Math.abs(v - pc); if (d < bd) { bd = d; best = i; } }
    return oct * n + best;
  }
  // Guess the key of a set of MIDI notes (Krumhansl-style profile match on major/minor).
  const PROFILE = { major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] };
  function guessKey(notes, weights) {
    const hist = Array(12).fill(0);
    notes.forEach((n, i) => { hist[mod(n, 12)] += weights ? weights[i] : 1; });
    let best = { root: 0, scale: 'major', score: -Infinity };
    for (const scale of ['major', 'minor']) for (let r = 0; r < 12; r++) {
      let sc = 0; for (let i = 0; i < 12; i++) sc += hist[mod(i + r, 12)] * PROFILE[scale][i];
      if (sc > best.score) best = { root: r, scale, score: sc };
    }
    return best;
  }

  // ── HARMONY ───────────────────────────────────────────────────────────
  // Diatonic cycles: C3 step 2, C5 step 4, C7 step 6 (negative = counter-clockwise).
  const CYCLES = { C3: 2, C5: 4, C7: 6, '-C3': -2, '-C5': -4, '-C7': -6 };
  function cycle(start = 0, step = 4, len = 7, size = 7) {
    if (typeof step === 'string') step = CYCLES[step];
    return Array.from({ length: len }, (_, i) => mod(start + i * step, size));
  }
  // Chord on a scale degree as scale steps: stacked thirds.
  const chord = (rootStep, size = 3) => Array.from({ length: size }, (_, i) => rootStep + 2 * i);
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  function chordName(rootStep, scale = 'major') {
    const s = scaleOf(scale); if (s.length !== 7) return String(rootStep + 1);
    const d = mod(rootStep, 7), third = mod(s[mod(d + 2, 7)] - s[d], 12), fifth = mod(s[mod(d + 4, 7)] - s[d], 12);
    const r = ROMAN[d];
    if (third === 4) return fifth === 8 ? r + '+' : r;
    return r.toLowerCase() + (fifth === 6 ? '°' : '');
  }

  // ── COORDINATION ──────────────────────────────────────────────────────
  // Independent loops cycle together; the pattern repeats after LCM(lengths).
  // loops: { dur: [...], step: [...], vel: [...], ... } -> events [{dur, step, vel, t}]
  function zip(loops, count) {
    const keys = Object.keys(loops).filter(k => loops[k] && loops[k].length);
    const n = count != null ? count : lcm(...keys.map(k => loops[k].length));
    const out = []; let t = 0;
    for (let i = 0; i < n; i++) {
      const ev = { i, t };
      for (const k of keys) ev[k] = loops[k][i % loops[k].length];
      out.push(ev); t += ev.dur || 0;
    }
    return out;
  }
  // Zip until the durations fill a total length (last note trimmed).
  function zipFill(loops, total) {
    const out = []; let t = 0, i = 0;
    const keys = Object.keys(loops).filter(k => loops[k] && loops[k].length);
    while (t < total && i < 100000) {
      const ev = { i, t };
      for (const k of keys) ev[k] = loops[k][i % loops[k].length];
      ev.dur = Math.min(ev.dur || 1, total - t);
      out.push(ev); t += ev.dur; i++;
    }
    return out;
  }
  const cycleLength = (...lengths) => lcm(...lengths);

  // ── FORM ──────────────────────────────────────────────────────────────
  // A resultant read as sections: each distinct value gets a letter, value*unit is its length.
  function formMap(durs, unit = 4) {
    const letters = new Map();
    return durs.map(d => {
      if (!letters.has(d)) letters.set(d, String.fromCharCode(65 + letters.size));
      return { section: letters.get(d), length: d * unit };
    });
  }

  // ── PHRASE ANALYSIS AND RESPONSE ──────────────────────────────────────
  // notes: [{ note, start, dur }] in beats (or seconds with opts.beat).
  // Returns the phrase as numbers: steps, durations in grid units, key.
  function analyze(notes, opts = {}) {
    const grid = opts.grid || 0.25;               // grid unit in beats (0.25 = 16th)
    const ns = notes.slice().sort((a, b) => a.start - b.start);
    if (!ns.length) return null;
    const key = opts.root != null ? { root: mod(opts.root, 12), scale: opts.scale || 'major' } : guessKey(ns.map(n => n.note), ns.map(n => n.dur || 1));
    const scale = opts.scale || key.scale;
    // root note in the phrase's register
    const lowest = Math.min(...ns.map(n => n.note));
    let rootNote = 12 * Math.floor(lowest / 12) + key.root; if (rootNote > lowest) rootNote -= 12;
    const steps = ns.map(n => fromMidi(n.note, scale, rootNote));
    // inter-onset durations, last one = its own length
    const q = x => Math.max(1, Math.round(x / grid));
    const startQ = ns.map(n => Math.round((n.start - ns[0].start) / grid));
    const durs = startQ.map((s, i) => i + 1 < startQ.length ? Math.max(1, startQ[i + 1] - s) : q(ns[i].dur));
    const vel = ns.map(n => n.vel || 100);
    return { steps, durs, vel, scale, root: key.root, rootNote, grid, total: sum(durs) };
  }

  
  const RESPONSES = ['mirror', 'retro', 'retroMirror', 'expand', 'interfere', 'rotate'];

  // Build a procedural answer to a phrase. Every choice is a Schillinger operation.
  // opts: { mode: 'auto'|one of RESPONSES, seed, length: 1|2 (× call), close: true }
  function respond(phrase, opts = {}) {
    if (!phrase || !phrase.steps.length) return null;
    const r = rng(opts.seed != null ? opts.seed : Date.now());
    const mode = opts.mode && opts.mode !== 'auto' ? opts.mode : r.pick(RESPONSES);
    const total = Math.max(1, Math.round(phrase.total * (opts.length || 1)));
    let steps = phrase.steps.slice(), durs = phrase.durs.slice();
    const log = [];
    const f = forms(steps);
    switch (mode) {
      case 'mirror': steps = f.inversion; durs = rotate(durs, 1); log.push('inversion', 'rhythm rotated 1'); break;
      case 'retro': steps = f.retrograde; durs = retro(durs); log.push('retrograde in pitch and time'); break;
      case 'retroMirror': steps = f.retroInversion; log.push('retrograde inversion'); break;
      case 'expand': {
        const k = r.pick([2, 0.5, 1.5]);
        steps = scaleIntervals(steps, k); durs = rotate(durs, r.int(1, Math.max(1, durs.length - 1)));
        log.push('intervals × ' + k, 'rhythm rotated'); break;
      }
      case 'rotate': {
        const k = r.int(1, Math.max(1, steps.length - 1));
        steps = rotate(steps, k); durs = rotate(durs, -k); log.push('pitch rotated ' + k + ', rhythm rotated ' + (-k)); break;
      }
      case 'interfere': default: {
        // generators taken from the phrase itself: number of notes against number of distinct pitches
        let a = steps.length, b = new Set(steps).size;
        if (b >= a) b = a - 1; if (b < 2) b = 2; if (a < 3) a = 3; while (gcd(a, b) !== 1 && b > 2) b--;
        if (gcd(a, b) !== 1) a++;
        durs = resultant(a, b); steps = r() < 0.5 ? f.inversion : f.original;
        log.push('rhythm r(' + a + '÷' + b + ')', steps === f.inversion ? 'inversion' : 'original pitches'); break;
      }
    }
    // keep the answer near the call's register
    const n = scaleOf(phrase.scale).length;
    const mean = a => sum(a) / a.length;
    const shift = (Math.round((mean(phrase.steps) - mean(steps)) / n) * n) || 0; steps = transpose(steps, shift);
    // coordinate: pitch loop against rhythm loop until the answer fills the call's length
    const ev = zipFill({ dur: durs, step: steps, vel: phrase.vel }, total);
    if (opts.close !== false && ev.length) {
      const last = ev[ev.length - 1], prev = ev.length > 1 ? ev[ev.length - 2].step : last.step;
      const ax = (Math.round(prev / n) * n) || 0;
      last.step = ax; log.push('ends on the tonic');
    }
    return {
      mode, log,
      events: ev.map(e => ({ step: e.step, start: e.t, dur: e.dur, vel: e.vel, note: toMidi(e.step, phrase.scale, phrase.rootNote) })),
      grid: phrase.grid, scale: phrase.scale, rootNote: phrase.rootNote
    };
  }

  // Variations of a theme for composing: the motif in all forms, coordinated with a rhythm.
  // theme: { steps, durs }. opts: { forms: [...names], rhythm: 'theme'|[a,b], harmony: 'C5'|'-C5'|..., chordEvery }
  function develop(theme, opts = {}) {
    const f = forms(theme.steps);
    const names = opts.forms || FORM_NAMES;
    let durs = theme.durs;
    if (Array.isArray(opts.rhythm)) durs = resultant(...opts.rhythm);
    const sections = names.map((name, i) => {
      let st = f[name] || f.original;
      if (opts.expand && opts.expand !== 1) st = scaleIntervals(st, opts.expand);
      const d = opts.rotateRhythm ? rotate(durs, i) : durs;
      const len = lcm(st.length, d.length);
      const ev = zip({ dur: d, step: st }, len);
      return { name, events: ev.map(e => ({ step: e.step, start: e.t, dur: e.dur })), length: sum(ev.map(e => e.dur)) };
    });
    let t = 0; const events = [];
    for (const s of sections) { for (const e of s.events) events.push({ ...e, start: e.start + t, form: s.name }); s.at = t; t += s.length; }
    let chords = [];
    if (opts.harmony) {
      const roots = cycle(opts.harmonyStart || 0, opts.harmony, sections.length);
      chords = sections.map((s, i) => ({ root: roots[i], steps: chord(roots[i], opts.chordSize || 3), start: s.at, dur: s.length }));
    }
    return { sections, events, chords, length: t };
  }

  const api = {
    gcd, lcm, sum, mod, rng,
    attacks, resultant, layer, toSteps, fromSteps, rotate, rotations, permute, retro, expand, split, power, fitTo,
    SCALES, scaleOf, intervals, fromIntervals, invert, transpose, scaleIntervals, forms, FORM_NAMES, toMidi, fromMidi, guessKey,
    CYCLES, cycle, chord, chordName,
    zip, zipFill, cycleLength, formMap,
    analyze, respond, develop, RESPONSES
  };
  // Its own source, so a Web Worker can rebuild the engine: (api.factory)(self)
  api.factory = factory;
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.Schillinger = api;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
