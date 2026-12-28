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

test('legacy saved sound settings keep their existing cue choices and invalid choices fall back',()=>{
  const legacy=E.normalizeSound({tick:false,bellVolume:40,start:false});
  assert.deepEqual([legacy.transitionBellSound,legacy.startBellSound,legacy.completionBellSound],['deep','bright','deep']);
  assert.equal(legacy.tick,false);assert.equal(legacy.start,false);assert.equal(legacy.bellVolume,40);
  const stored=E.normalizeSound({transitionBellSound:'bright-lower',startBellSound:'deep-higher',completionBellSound:'deep-lower'});
  assert.deepEqual(E.normalizeSound(JSON.parse(JSON.stringify(stored))),stored);
  const invalid=E.normalizeSound({transitionBellSound:'x',startBellSound:null,completionBellSound:'__proto__'});
  assert.deepEqual([invalid.transitionBellSound,invalid.startBellSound,invalid.completionBellSound],['deep','bright','deep']);
  assert.deepEqual(E.normalizeSound(null),E.DEFAULT_SOUND);
});

test('the five existing timbres are independently selectable and change only their own previews',()=>{
  const keys={bell:'transitionBellSound',start:'startBellSound',finish:'completionBellSound'};
  assert.deepEqual(E.BELL_CHOICES.map(c=>c.id),['deep','bright','bright-lower','deep-higher','deep-lower']);
  const baseline=Object.fromEntries(['bell','start','finish','tick','tones'].map(k=>[k,Buffer.from(E.renderPreview(k,E.DEFAULT_SOUND))]));
  const hash=require('node:crypto').createHash;
  for(const [kind,field] of Object.entries(keys)){
    const variants=new Set();
    for(const {id} of E.BELL_CHOICES){
      const sound=E.normalizeSound({...E.DEFAULT_SOUND,[field]:id});
      variants.add(hash('sha256').update(Buffer.from(E.renderPreview(kind,sound))).digest('hex'));
      for(const other of Object.keys(baseline).filter(k=>k!==kind)){
        assert.deepEqual(Buffer.from(E.renderPreview(other,sound)),baseline[other]);
      }
    }
    assert.equal(variants.size,5);
  }
});

test('all selectable bell previews have prompt strikes, headroom and a quiet tail',()=>{
  for(const {id} of E.BELL_CHOICES)for(const [kind,field] of Object.entries({bell:'transitionBellSound',start:'startBellSound',finish:'completionBellSound'})){
    const sound={...E.DEFAULT_SOUND,[field]:id,bellVolume:100};
    const bu=Buffer.from(E.renderPreview(kind,sound));
    const pcm=Array.from({length:(bu.length-44)/2},(_,i)=>bu.readInt16LE(44+i*2));
    const peak=xs=>xs.reduce((m,x)=>Math.max(m,Math.abs(x)),0);
    assert.ok(peak(pcm.slice(0,320))>200,kind+' '+id);
    assert.ok(peak(pcm)>2000&&peak(pcm)<32767,kind+' '+id);
    assert.ok(peak(pcm.slice(-800))<50,kind+' '+id);
    assert.equal(pcm.at(-1),0);
    assert.ok(Buffer.from(E.renderPreview(kind,{...sound,bellVolume:0})).subarray(44).every(x=>x===0));
  }
});

test('custom cue selections appear in actual session PCM without changing the cue schedule',()=>{
  const sound={tick:false,transitionBellSound:'bright-lower',startBellSound:'deep-higher',completionBellSound:'bright'};
  const plan=box({countdown:true,sound});
  const defaultPlan=box({countdown:true,sound:{tick:false}});
  assert.deepEqual(E.cueSchedule(plan),E.cueSchedule(defaultPlan));
  assert.equal(plan.breathSeconds,defaultPlan.breathSeconds);
  assert.equal(plan.tailSeconds,2.5);
  const wav=Buffer.from(E.renderWav(plan));
  const at=(t,bytes)=>wav.subarray(44+Math.round(t*E.SAMPLE_RATE)*2,44+Math.round(t*E.SAMPLE_RATE)*2+bytes);
  for(const [kind,t] of [['start',3],['bell',6],['bell',10]]){
    const preview=Buffer.from(E.renderPreview(kind,plan.sound)).subarray(44);
    assert.deepEqual(at(t,preview.length),preview,kind);
  }
  // With no overlapping transition bell, the completion preview and session samples are identical.
  const finishOnly=box({countdown:true,sound:{...sound,bell:false,start:false}});
  const end=finishOnly.prepSeconds+finishOnly.breathSeconds;
  const endPCM=Buffer.from(E.renderWav(finishOnly)).subarray(44+Math.round(end*E.SAMPLE_RATE)*2);
  assert.deepEqual(endPCM,Buffer.from(E.renderPreview('finish',finishOnly.sound)).subarray(44));
  // Distinct tones keep their original precedence.
  const tones=box({sound:{...sound,phaseTones:true}});
  assert.deepEqual(E.cueSchedule(tones).filter(x=>x.type.startsWith('tone-')).map(x=>x.type),['tone-hold','tone-exhale','tone-rest']);
});

test('the v0.5 default audio is byte-for-byte unchanged',()=>{
  const hash=bytes=>require('node:crypto').createHash('sha256').update(Buffer.from(bytes)).digest('hex');
  const previewHashes={
    tick:'1f6586d0c8c41b7caddde79363bf4d79c6607441b7a4444714f14c4cbe77e0f0',
    bell:'c5243e9b43579d14992a7148bb2a8bc3b55a009f86c0e0aa0037073ed19d9fb3',
    tones:'b20f892a75e90dd8cc986d1a3209e44868059e8254efc8a3d379da0873c9fb91',
    start:'731ec26d2947d0854c9714ea01bd9dc57ec99c6dc18fab65ecbdeab609e4f2cc',
    finish:'b94f4e3edb72a337b5be8bf49fd9adbe609f4c69d26111b7b28195a3eb2fb041'
  };
  for(const [kind,expected] of Object.entries(previewHashes)) assert.equal(hash(E.renderPreview(kind,E.DEFAULT_SOUND)),expected);
  assert.equal(hash(E.renderWav(box({countdown:true}))),'6796f93574a6595dba8289dc4f11e86a52a49a55570eed591de33414d52025ee');
});
