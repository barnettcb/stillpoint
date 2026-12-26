/* Stillpoint: deterministic non-musical timing cues, rendered to one PCM WAV.
   No network or external audio services required. */
(function (root) {
  'use strict';
  const PHASES = Object.freeze([
    { key: 'inhale', title: 'Inhale', hint: 'Breathe in' },
    { key: 'hold', title: 'Hold', hint: 'Stay relaxed' },
    { key: 'exhale', title: 'Exhale', hint: 'Breathe out' },
    { key: 'rest', title: 'Rest', hint: 'Pause gently' }
  ]);
  const PHASE_SECONDS = 4;
  const CYCLE_SECONDS = 16;
  const SAMPLE_RATE = 22050;
  const TAIL_SECONDS = 1.6;
  const VALID_MINUTES = [1, 3, 5];

  function phaseAt(elapsed, duration) {
    const t = Math.max(0, Math.min(Number(elapsed) || 0, duration));
    if (t >= duration) return { done: true, index: -1, count: 0, scale: .77, elapsed: duration };
    const index = Math.floor(t / PHASE_SECONDS) % PHASES.length;
    const within = t % PHASE_SECONDS;
    const fraction = within / PHASE_SECONDS;
    const eased = fraction * fraction * (3 - 2 * fraction);
    const scale = [.70 + .30 * eased, 1, 1 - .30 * eased, .70][index];
    return { ...PHASES[index], index, count: PHASE_SECONDS - Math.floor(within), scale, elapsed: t, done: false };
  }
  function formatTime(seconds) {
    const s = Math.max(0, Math.ceil(seconds));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function cueSamples(seconds, frequencies, gain, decay, rate) {
    const samples = new Float32Array(Math.round(seconds * rate));
    const attack = .006;
    for (let i = 0; i < samples.length; i++) {
      const t = i / rate;
      const env = Math.min(1, t / attack) * Math.exp(-t / decay) * Math.min(1, (seconds - t) / .035);
      let tone = 0;
      for (const [f, weight] of frequencies) tone += weight * Math.sin(2 * Math.PI * f * t);
      samples[i] = gain * env * tone;
    }
    return samples;
  }
  function cueSchedule(duration) {
    if (!Number.isInteger(duration) || duration < 4 || duration > 30 * 60) throw new RangeError('Session duration is out of range.');
    const cues = [];
    for (let sec = 0; sec < duration; sec++) {
      if (sec % PHASE_SECONDS === 0) cues.push({ at: sec, type: 'bell' });
      else cues.push({ at: sec, type: 'tick' });
    }
    cues.push({ at: duration, type: 'finish' });
    return cues;
  }
  function renderWav(duration, rate = SAMPLE_RATE) {
    const cues = cueSchedule(duration);
    const totalSamples = Math.ceil((duration + TAIL_SECONDS) * rate);
    const bytes = new ArrayBuffer(44 + 2 * totalSamples);
    const view = new DataView(bytes);
    const samples = new Int16Array(bytes, 44);
    const tick = cueSamples(.10, [[680,.65],[1040,.25],[1550,.10]], .19, .021, rate);
    const bell = cueSamples(.85, [[440,.74],[880,.16],[1318,.10]], .28, .20, rate);
    const finish = cueSamples(1.55, [[392,.68],[784,.20],[1174,.12]], .30, .42, rate);
    const sounds = { tick, bell, finish };
    for (const cue of cues) {
      const source = sounds[cue.type];
      const offset = Math.round(cue.at * rate);
      for (let i = 0; i < source.length && offset + i < samples.length; i++) {
        const mixed = samples[offset + i] + Math.round(source[i] * 32767);
        samples[offset + i] = Math.max(-32768, Math.min(32767, mixed));
      }
    }
    function writeString(offset, string) {
      for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
    }
    writeString(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); writeString(8, 'WAVE');
    writeString(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    writeString(36, 'data'); view.setUint32(40, totalSamples * 2, true);
    return bytes;
  }
  const api = { PHASES, PHASE_SECONDS, CYCLE_SECONDS, SAMPLE_RATE, TAIL_SECONDS, VALID_MINUTES, phaseAt, formatTime, cueSchedule, renderWav };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StillpointEngine = api;
})(typeof window === 'undefined' ? this : window);
