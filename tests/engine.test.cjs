const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');

test('phase order and countdown at exact boundaries', () => {
  for (let i = 0; i < 4; i++) {
    assert.equal(E.phaseAt(i * 4, 300).index, i);
    assert.equal(E.phaseAt(i * 4, 300).count, 4);
    assert.equal(E.phaseAt(i * 4 + 3.99, 300).count, 1);
  }
  assert.equal(E.phaseAt(16,300).key,'inhale');
  assert.equal(E.phaseAt(300,300).done,true);
});
test('orb motion grows, holds, shrinks and rests', () => {
  assert.ok(E.phaseAt(3,60).scale > E.phaseAt(0,60).scale);
  assert.equal(E.phaseAt(5,60).scale,1);
  assert.ok(E.phaseAt(11,60).scale < E.phaseAt(8,60).scale);
  assert.equal(E.phaseAt(14,60).scale,.7);
});
test('one cue per second with boundary bells, followed by finish cue', () => {
  const s = E.cueSchedule(300);
  assert.equal(s.length,301);
  assert.equal(s.filter(x=>x.type==='bell').length,75);
  assert.equal(s.filter(x=>x.type==='tick').length,225);
  assert.deepEqual(s.at(-1),{at:300,type:'finish'});
  assert.deepEqual(s.slice(0,5).map(x=>x.type),['bell','tick','tick','tick','bell']);
});
test('WAV contains valid PCM header and correct sample count for supported durations', () => {
  for (const m of E.VALID_MINUTES) {
    const wav = Buffer.from(E.renderWav(m*60));
    assert.equal(wav.toString('ascii',0,4),'RIFF');
    assert.equal(wav.toString('ascii',8,12),'WAVE');
    assert.equal(wav.readUInt16LE(20),1);
    assert.equal(wav.readUInt16LE(22),1);
    assert.equal(wav.readUInt32LE(24),E.SAMPLE_RATE);
    assert.equal(wav.readUInt16LE(34),16);
    assert.equal(wav.readUInt32LE(40),wav.length-44);
    assert.equal((wav.length-44)/2,Math.ceil((m*60+E.TAIL_SECONDS)*E.SAMPLE_RATE));
    assert.notEqual(wav.readInt16LE(44+2*100),0);
  }
});
test('formatted remaining time and invalid durations', () => {
  assert.equal(E.formatTime(299.1),'5:00');
  assert.equal(E.formatTime(0),'0:00');
  assert.throws(()=>E.cueSchedule(-1));
});
