const test=require('node:test');
const assert=require('node:assert/strict');
const E=require('../engine.js');
const box=(options={})=>E.planSession({times:[4,4,4,4],unit:'cycles',cycles:1,countdown:false,...options});
test('box phase order and countdown at exact boundaries',()=>{
 const plan=box();
 for(let i=0;i<4;i++){
  assert.equal(E.phaseAt(i*4,plan).index,i);
  assert.equal(E.phaseAt(i*4,plan).count,4);
  assert.equal(E.phaseAt(i*4+3,plan).count,1);
  assert.equal(E.phaseAt(i*4+3.999,plan).count,1);
 }
 assert.equal(E.phaseAt(16,plan).done,true);
});
test('orb grows, holds, contracts and rests',()=>{
 const plan=box();
 assert.ok(E.phaseAt(3,plan).scale>E.phaseAt(0,plan).scale);
 assert.equal(E.phaseAt(5,plan).scale,1);
 assert.ok(E.phaseAt(11,plan).scale<E.phaseAt(8,plan).scale);
 assert.equal(E.phaseAt(14,plan).scale,.7);
});
test('bells are at last count (3, 7, 11, 15), never first count of next phase',()=>{
 const plan=box(),s=E.cueSchedule(plan);
 assert.deepEqual(s.filter(x=>x.type==='bell').map(x=>x.at),[3,7,11,15]);
 assert.deepEqual(s.filter(x=>x.type==='tick').map(x=>x.at),[1,2,4,5,6,8,9,10,12,13,14]);
 assert.deepEqual(s[0],{at:0,type:'start'});
 assert.deepEqual(s.at(-1),{at:16,type:'finish'});
 for(const c of s.filter(x=>x.type==='bell'))assert.equal(E.phaseAt(c.at,plan).count,1);
});
test('preparation countdown is included in audio time, not breathing time',()=>{
 const plan=box({countdown:true});
 assert.equal(plan.breathSeconds,16);assert.equal(plan.prepSeconds,3);
 assert.equal(E.phaseAt(0,plan).count,3);assert.equal(E.phaseAt(2.5,plan).count,1);
 assert.equal(E.phaseAt(3,plan).key,'inhale');assert.equal(E.phaseAt(3,plan).count,4);
 assert.deepEqual(E.cueSchedule(plan).filter(x=>x.type==='bell').map(x=>x.at),[6,10,14,18]);
 assert.deepEqual(E.cueSchedule(plan).filter(x=>x.type==='start'),[{at:3,type:'start'}]);
 assert.equal(E.phaseAt(19,plan).done,true);
});
test('custom timing and skipped holds',()=>{
 const p=E.planSession({times:[3,0,7,0],unit:'cycles',cycles:2,countdown:false});
 assert.equal(p.cycleSeconds,10);assert.equal(p.breathSeconds,20);
 assert.deepEqual(p.phases.map(x=>x.key),['inhale','exhale']);
 assert.equal(E.phaseAt(3,p).key,'exhale');assert.equal(E.phaseAt(10,p).cycle,2);
 assert.deepEqual(E.cueSchedule(p).filter(x=>x.type==='bell').map(x=>x.at),[2,9,12,19]);
});
test('distinct tones identify the next phase at the last count, without duplicates',()=>{
 const p=box({sound:{phaseTones:true}});
 const c=E.cueSchedule(p).filter(x=>x.type.startsWith('tone-'));
 assert.deepEqual(c.map(x=>[x.at,x.type]),[[3,'tone-hold'],[7,'tone-exhale'],[11,'tone-rest']]);
 assert.ok(c.every(x=>E.phaseAt(x.at,p).count===1));
 assert.equal(new Set(E.cueSchedule(p).map(x=>x.at)).size,E.cueSchedule(p).length);
});
test('phase tones work even if generic bell is disabled',()=>{
 const p=box({sound:{phaseTones:true,bell:false,tick:false,start:false,completion:false}});
 assert.deepEqual(E.cueSchedule(p).map(x=>x.type),['tone-hold','tone-exhale','tone-rest','bell']);
});
test('tick-only, bell-only, silent and zero volume modes',()=>{
 assert.ok(E.cueSchedule(box({sound:{bell:false,phaseTones:false,start:false,completion:false}})).every(x=>x.type==='tick'));
 assert.deepEqual(E.cueSchedule(box({sound:{tick:false,start:false,completion:false}})).map(x=>x.at),[3,7,11,15]);
 assert.equal(E.cueSchedule(box({sound:{tick:false,bell:false,start:false,completion:false}})).length,0);
 assert.equal(E.cueSchedule(box({sound:{tickVolume:0,bellVolume:0}})).length,0);
});
test('minutes use closest whole cycle and obey max duration; explicit cycle limit',()=>{
 const p=E.planSession({times:[4,4,4,4],minutes:5,countdown:false});
 assert.equal(p.cycles,19);assert.equal(p.breathSeconds,304);
 assert.equal(E.planSession({times:[30,30,30,30],unit:'cycles',cycles:50}).cycles,15);
 assert.ok(E.planSession({times:[30,29,30,30],minutes:30}).breathSeconds<=1800);
});
test('one-second phase has its only count as the final count',()=>{
 const p=E.planSession({times:[1,0,1,0],unit:'cycles',cycles:1,countdown:false});
 assert.deepEqual(E.cueSchedule(p).map(x=>x.at),[0,1,2]);
 assert.equal(E.phaseAt(0,p).count,1);assert.equal(E.phaseAt(1,p).count,1);
});
test('WAV has correct PCM header and nonzero samples for session and previews',()=>{
 const p=box({countdown:true}),wav=Buffer.from(E.renderWav(p));
 assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.toString('ascii',8,12),'WAVE');
 assert.equal(wav.readUInt16LE(20),1);assert.equal(wav.readUInt16LE(22),1);
 assert.equal(wav.readUInt32LE(24),E.SAMPLE_RATE);assert.equal(wav.readUInt16LE(34),16);
 assert.equal(wav.readUInt32LE(40),wav.length-44);
 assert.equal((wav.length-44)/2,Math.ceil(p.totalSeconds*E.SAMPLE_RATE));
 assert.notEqual(wav.readInt16LE(44+2*100),0);
 for(const k of ['tick','bell','tones','start','finish'])assert.equal(Buffer.from(E.renderPreview(k,E.DEFAULT_SOUND)).toString('ascii',0,4),'RIFF');
});
test('all-silent audio contains only zero PCM samples',()=>{
 const p=box({sound:{tick:false,bell:false,phaseTones:false,completion:false}}),buf=Buffer.from(E.renderWav(p));
 assert.ok(buf.subarray(44).every(x=>x===0));
});
test('validation rejects negative, missing, fractional or excessively long phases',()=>{
 for(const t of [[0,0,4,0],[4,-1,4,0],[4,0,4.5,0],[4,0,4],[4,0,31,0]])assert.throws(()=>E.normalizeTimes(t));
 assert.equal(E.formatTime(299.1),'5:00');assert.equal(E.formatTime(0),'0:00');
});

test('start chime is optional, sounds once at the first inhale, and never repeats in later cycles',()=>{
 const plan=box({cycles:3,countdown:true});
 const cues=E.cueSchedule(plan);
 assert.deepEqual(cues.filter(x=>x.type==='start'),[{at:3,type:'start'}]);
 assert.deepEqual(cues.slice(0,4),[{at:0,type:'tick'},{at:1,type:'tick'},{at:2,type:'tick'},{at:3,type:'start'}]);
 assert.equal(E.cueSchedule(box({countdown:false,sound:{start:false}}))[0].type,'tick');
 assert.deepEqual(E.cueSchedule(box({sound:{tick:false,bell:false,phaseTones:false,start:true,completion:false}})),[{at:0,type:'start'}]);
 assert.ok(!E.normalizeSound({tick:false,bell:false,phaseTones:false,completion:false}).start,'previously silent settings remain silent');
});
test('brightness rises proportionally with inhale, holds steady, dims with exhale, rests low',()=>{
 const plan=box({countdown:true});
 const level=t=>E.phaseAt(t+3,plan).lightLevel;
 const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' vs '+b);
 [0,1,2,3].forEach((t,i)=>approx(level(t),.2+.2*i));
 [4,5,6,7,8].forEach(t=>approx(level(t),1));
 [8,9,10,11,12].forEach((t,i)=>approx(level(t),1-.2*i));
 [12,13,14,15,16].forEach(t=>approx(level(t),.2));
 approx(E.phaseAt(0,plan).lightLevel,.2);
});
test('light uses full custom phase duration and does not jump at omitted holds',()=>{
 const plan=E.planSession({times:[3,0,7,0],unit:'cycles',cycles:2,countdown:false});
 const b=t=>E.phaseAt(t,plan).lightLevel;
 assert.ok(Math.abs(b(1.5)-.6)<1e-8);
 assert.equal(b(3),1);
 assert.ok(Math.abs(b(6.5)-.6)<1e-8);
 assert.equal(b(10),.2);
 assert.equal(b(13),1);
});

test('sample-based bell previews start promptly, decay gently, and do not clip',()=>{
  const sample=require('../bell-sample.js');
  assert.equal(sample.sampleRate,12000);
  assert.equal(Buffer.from(sample.tick,'base64').length,7200);
  assert.equal(Buffer.from(sample.deep,'base64').length,98400);
  assert.equal(Buffer.from(sample.bright,'base64').length,57600);
  for(const kind of ['bell','start','finish']){
    const wav=Buffer.from(E.renderPreview(kind,{...E.DEFAULT_SOUND,bellVolume:100}));
    const pcm=Array.from({length:(wav.length-44)/2},(_,i)=>wav.readInt16LE(44+2*i));
    const peak=xs=>xs.reduce((m,x)=>Math.max(m,Math.abs(x)),0);
    assert.ok(peak(pcm.slice(0,320))>200,'strike starts on cue');
    assert.ok(peak(pcm)>2000&&peak(pcm)<32767,'audible with headroom');
    assert.ok(peak(pcm.slice(-800))<50,'quiet tail');
    assert.equal(pcm.at(-1),0);
  }
  const preview=kind=>Buffer.from(E.renderPreview(kind,E.DEFAULT_SOUND));
  assert.notDeepEqual(preview('start'),preview('bell'));
  assert.notDeepEqual(preview('finish').subarray(44,32044),preview('bell').subarray(44,32044));
  assert.ok(Buffer.from(E.renderPreview('bell',{bellVolume:0})).subarray(44).every(x=>x===0));
});

test('bell onset in session PCM follows the exact cue schedule',()=>{
  const plan=box({countdown:true,sound:{tick:false,start:true,bell:true,completion:true}});
  const pcm=Buffer.from(E.renderWav(plan));
  const window=(at,len)=>pcm.subarray(44+Math.round(at*E.SAMPLE_RATE)*2,44+Math.round((at+len)*E.SAMPLE_RATE)*2);
  for(const cue of E.cueSchedule(plan)){
    assert.ok(window(cue.at,.02).some(x=>x!==0));
    // A previous strike may ring quietly into the finish; all earlier isolated cues have silent lead-in.
    if(cue.type!=='finish')assert.ok(window(cue.at-.019,.018).every(x=>x===0),'silent immediately before each isolated cue');
  }
});

test('recorded wooden metronome is soft, nonzero and spaced a second apart',()=>{
  const wav=Buffer.from(E.renderPreview('tick',E.DEFAULT_SOUND));
  const get=(t,len)=>Array.from({length:Math.round(len*E.SAMPLE_RATE)},(_,i)=>wav.readInt16LE(44+2*(Math.round(t*E.SAMPLE_RATE)+i)));
  const peak=xs=>xs.reduce((m,x)=>Math.max(m,Math.abs(x)),0);
  for(let i=0;i<3;i++){
    const tick=get(i,.25);assert.ok(peak(tick)>400&&peak(tick)<5000);
    assert.ok(get(i+.27,i===2?.12:.7).every(x=>x===0));
    assert.ok(peak(get(i,.025))>200);
  }
});
test('completion bowl rings longer without changing breathing duration or cue timing',()=>{
  const plan=box({countdown:true});
  assert.equal(plan.breathSeconds,16);
  assert.equal(plan.tailSeconds,3.6);
  assert.equal(E.cueSchedule(plan).at(-1).at,19);
  assert.equal(E.phaseAt(19,plan).done,true);
  const noFinish=box({sound:{completion:false}});
  assert.equal(noFinish.tailSeconds,.6);
  assert.equal(E.cueSchedule(noFinish).at(-1).at,15);
  // A difficult every-second cue pattern at maximum volume remains unclipped.
  const quick=E.planSession({times:[1,1,1,1],unit:'cycles',cycles:8,countdown:true,
    sound:{tickVolume:100,bellVolume:100,phaseTones:true}});
  const bytes=Buffer.from(E.renderWav(quick));
  for(let i=44;i<bytes.length;i+=2)assert.ok(Math.abs(bytes.readInt16LE(i))<32767);
});
