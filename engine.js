/* Stillpoint: deterministic, non-musical timing cues rendered as one PCM WAV.
   A standard audio element is the session clock, including when the screen locks. */
(function (root) {
  'use strict';
  const PHASES = Object.freeze([
    { key: 'inhale', title: 'Inhale', hint: 'Breathe in' },
    { key: 'hold', title: 'Hold', hint: 'Stay relaxed' },
    { key: 'exhale', title: 'Exhale', hint: 'Breathe out' },
    { key: 'rest', title: 'Rest', hint: 'Pause gently' }
  ]);
  const PRESETS = Object.freeze([
    { id:'box', name:'Box breathing', description:'Four equal phases', times:[4,4,4,4] },
    { id:'478', name:'4-7-8 breathing', description:'A longer hold and exhale', times:[4,7,8,0] },
    { id:'balance', name:'Balanced breathing', description:'Equal inhale and exhale', times:[5,0,5,0] },
    { id:'gentle', name:'Gentle breathing', description:'A slightly longer exhale', times:[4,0,6,0] }
  ]);
  const BELL_SAMPLE = typeof module==='object'&&module.exports ? require('./bell-sample.js') : root.StillpointBellSample;
  const SAMPLE_RATE = 16000, TAIL_SECONDS = 3.6, MAX_SECONDS = 1800, MAX_CYCLES = 50;
  // Reuse exactly the timbres already heard in v0.5 (two recordings, existing phase pitches).
  const BELL_CHOICES = Object.freeze([
    {id:'deep',title:'Deep bowl',sample:'deep',pitch:1},
    {id:'bright',title:'Bright bowl',sample:'bright',pitch:1},
    {id:'bright-lower',title:'Bright bowl (lower)',sample:'bright',pitch:.85},
    {id:'deep-higher',title:'Deep bowl (higher)',sample:'deep',pitch:1.09},
    {id:'deep-lower',title:'Deep bowl (lower)',sample:'deep',pitch:.87}
  ].map(Object.freeze));
  const DEFAULT_SOUND = Object.freeze({ tick:true, bell:true, phaseTones:false, start:true, completion:true, tickVolume:60, bellVolume:65,
    transitionBellSound:'deep', startBellSound:'bright', completionBellSound:'deep' });
  const BELL_FIELDS = ['transitionBellSound','startBellSound','completionBellSound'];
  const bellChoice = id => BELL_CHOICES.find(choice=>choice.id===id) || BELL_CHOICES[0];
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  function normalizeTimes(value) {
    if (!Array.isArray(value) || value.length !== 4) throw new TypeError('Four phase durations are required.');
    return value.map((v,i) => {
      const n = Number(v);
      if (!Number.isInteger(n) || n < (i===0||i===2?1:0) || n > 30) throw new RangeError('Use whole seconds, 1–30 for inhale/exhale and 0–30 for holds.');
      return n;
    });
  }
  function normalizeSound(s = {}) {
    if(!s||typeof s!=='object')s={};
    const result = {...DEFAULT_SOUND};
    for (const k of ['tick','bell','phaseTones','start','completion']) if (typeof s[k]==='boolean') result[k]=s[k];
    // A previously fully muted v0.2 configuration stays silent after upgrading.
    if(typeof s.start!=='boolean'&&s.tick===false&&s.bell===false&&s.phaseTones!==true&&s.completion===false)result.start=false;
    for (const k of ['tickVolume','bellVolume']) if (Number.isFinite(Number(s[k])) && s[k]!=null) result[k]=clamp(Number(s[k]),0,100);
    for(const k of BELL_FIELDS) if(BELL_CHOICES.some(choice=>choice.id===s[k]))result[k]=s[k];
    return result;
  }
  function planSession({times,unit='minutes',minutes=5,cycles=10,countdown=true,sound={}}) {
    const t = normalizeTimes(times);
    let start = 0;
    const phases = [];
    for (let i=0;i<t.length;i++) {
      if (t[i]) { phases.push({...PHASES[i],index:i,start,duration:t[i],end:start+t[i]}); start += t[i]; }
    }
    const cycleSeconds = start, maxCycles = Math.max(1,Math.min(MAX_CYCLES,Math.floor(MAX_SECONDS/cycleSeconds)));
    // Minutes are a target; select the closest whole cycle. The displayed plan is exact.
    // The 50-cycle limit only applies to explicitly selected cycle count, not minutes.
    const maxMinuteCycles = Math.max(1,Math.floor(MAX_SECONDS/cycleSeconds));
    const count = unit==='cycles'
      ? clamp(Math.round(Number(cycles)||1),1,maxCycles)
      : clamp(Math.round(clamp(Number(minutes)||1,1,30)*60/cycleSeconds),1,maxMinuteCycles);
    const breathSeconds = count*cycleSeconds, prepSeconds = countdown?3:0, snd=normalizeSound(sound);
    const tailSeconds = snd.completion && snd.bellVolume>0 ? completionTail(snd.completionBellSound) : snd.bellVolume>0 && (snd.bell||snd.phaseTones) ? .6 : .1;
    return {times:t,phases,cycleSeconds,cycles:count,maxCycles,breathSeconds,prepSeconds,tailSeconds,totalSeconds:prepSeconds+breathSeconds+tailSeconds,sound:snd,unit};
  }
  function phaseAt(elapsed, plan) {
    const t = Math.max(0, Number(elapsed) || 0);
    if (t < plan.prepSeconds) return {preparing:true,elapsed:0,count:Math.ceil(plan.prepSeconds-t),scale:.76,lightLevel:.20,index:-1,cycle:1,phaseOrdinal:-1};
    const active = clamp(t-plan.prepSeconds,0,plan.breathSeconds);
    if (active >= plan.breathSeconds) return {done:true,elapsed:plan.breathSeconds,count:0,scale:.77,lightLevel:.20,index:-1,cycle:plan.cycles,phaseOrdinal:-1};
    const cycle = Math.floor(active/plan.cycleSeconds), within = active-cycle*plan.cycleSeconds;
    const p = plan.phases.find(x=>within<x.end) || plan.phases.at(-1);
    const position = within-p.start, fraction=position/p.duration, eased=fraction*fraction*(3-2*fraction);
    const scale=[.70+.30*eased,1,1-.30*eased,.70][p.index];
    // Linear brightness follows the audio clock: low → full, full hold, full → low, low rest.
    const lightLevel=[.20+.80*fraction,1,1-.80*fraction,.20][p.index];
    const phaseOrdinal=cycle*plan.phases.length+plan.phases.indexOf(p);
    return {...p,cycle:cycle+1,count:Math.max(1,p.duration-Math.floor(position)),scale,lightLevel,elapsed:active,fraction,phaseOrdinal,done:false};
  }
  function formatTime(seconds) {
    const s=Math.max(0,Math.ceil(Number(seconds)||0));
    return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
  }
  function cueSchedule(plan) {
    const cues=[], s=plan.sound;
    if (s.tick && s.tickVolume>0) for(let i=0;i<plan.prepSeconds;i++) cues.push({at:i,type:'tick'});
    for(let cycle=0;cycle<plan.cycles;cycle++) {
      for(let p=0;p<plan.phases.length;p++) {
        const phase=plan.phases[p], next=plan.phases[(p+1)%plan.phases.length];
        for(let second=0;second<phase.duration;second++) {
          const at=plan.prepSeconds+cycle*plan.cycleSeconds+phase.start+second;
          const lastCount=second===phase.duration-1;
          const firstCount=cycle===0&&p===0&&second===0;
          const finalPhase=cycle===plan.cycles-1 && p===plan.phases.length-1;
          // Ring exactly when the countdown shows 1, not at the next phase's first count.
          // A different pitch can identify the NEXT phase. No overlapping double cue.
          if(firstCount&&s.start&&s.bellVolume>0) {
            // One dedicated chime marks the first inhale, after optional preparation.
            cues.push({at,type:'start'});
          } else if(lastCount && s.bellVolume>0 && (s.bell||s.phaseTones)) {
            cues.push({at,type:s.phaseTones&&!finalPhase?'tone-'+next.key:'bell',phase:phase.key,next:finalPhase?null:next.key});
          } else if(s.tick&&s.tickVolume>0) cues.push({at,type:'tick'});
        }
      }
    }
    if(s.completion&&s.bellVolume>0) cues.push({at:plan.prepSeconds+plan.breathSeconds,type:'finish'});
    return cues;
  }
  // All cue sounds use actual, public-domain-dedicated instrument recordings.
  // Resample locally into the same continuous mono PCM session.
  function decodeSample(base64) {
    const bytes=atob(base64), view=new DataView(new ArrayBuffer(bytes.length));
    for(let i=0;i<bytes.length;i++)view.setUint8(i,bytes.charCodeAt(i));
    const samples=new Float32Array(bytes.length/2);
    for(let i=0;i<samples.length;i++)samples[i]=view.getInt16(i*2,true)/32768;
    return samples;
  }
  const recordings=Object.fromEntries(['tick','deep','bright'].map(name=>[name,decodeSample(BELL_SAMPLE[name])]));
  const availableSeconds = (name,pitch) => (recordings[name].length-1)/(BELL_SAMPLE.sampleRate*pitch);
  // The brighter recorded bowl is shorter than the deep bowl. Finish its natural tail
  // without padding the session with silence or stretching/repeating any source.
  function completionTail(id) {
    const {sample,pitch}=bellChoice(id);
    return Math.min(TAIL_SECONDS,Math.ceil((Math.min(3.5,availableSeconds(sample,pitch))+.1)*10)/10);
  }
  function sampledCue(name,seconds,pitch,gain,rate,release) {
    const source=recordings[name],available=availableSeconds(name,pitch);
    // Adapt only when a chosen recording is shorter than the cue's normal envelope.
    if(available<seconds){release*=available/seconds;seconds=available;}
    const out=new Float32Array(Math.round(seconds*rate));
    for(let i=0;i<out.length;i++) {
      const t=i/rate, pos=t*BELL_SAMPLE.sampleRate*pitch;
      const j=Math.floor(pos), fraction=pos-j;
      if(j+1>=source.length)break;
      const value=source[j]*(1-fraction)+source[j+1]*fraction;
      // Preserve the strike and gently damp its ring. Short transition tails
      // are quiet by the next one-second count, while the final bell rings longer.
      const fade=clamp((seconds-t)/release,0,1);
      out[i]=value*gain*fade*fade;
    }
    return out;
  }
  function buildSounds(sound,rate) {
    const tg=.115*sound.tickVolume/60, bg=.22*sound.bellVolume/65;
    const bell=(name,pitch=1,gain=1)=>sampledCue(name,1.5,pitch,bg*gain,rate,1.24);
    const transition=bellChoice(sound.transitionBellSound),starter=bellChoice(sound.startBellSound),finisher=bellChoice(sound.completionBellSound);
    return {
      tick:sampledCue('tick',.26,1,tg,rate,.06),
      bell:bell(transition.sample,transition.pitch,transition.sample==='bright'?.83:1),
      start:sampledCue(starter.sample,1.85,starter.pitch,bg*(starter.sample==='bright'?.82:1),rate,1.52),
      'tone-inhale':bell('bright',1,.83),'tone-hold':bell('bright',.85,.83),
      'tone-exhale':bell('deep',1.09),'tone-rest':bell('deep',.87),
      finish:sampledCue(finisher.sample,3.5,finisher.pitch,bg*(finisher.sample==='bright'?.83:1),rate,2.9)
    };
  }
  function renderCues(cues,seconds,sound,rate=SAMPLE_RATE) {
    const totalSamples=Math.ceil(seconds*rate), bytes=new ArrayBuffer(44+2*totalSamples);
    const view=new DataView(bytes), samples=new Int16Array(bytes,44), sounds=buildSounds(sound,rate);
    for(const cue of cues) {
      const source=sounds[cue.type],offset=Math.round(cue.at*rate);
      if(!source)continue;
      for(let i=0;i<source.length&&offset+i<samples.length;i++) {
        samples[offset+i]=clamp(samples[offset+i]+Math.round(source[i]*32767),-32768,32767);
      }
    }
    const str=(off,s)=>{for(let i=0;i<s.length;i++)view.setUint8(off+i,s.charCodeAt(i))};
    str(0,'RIFF');view.setUint32(4,bytes.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');
    view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);
    view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
    str(36,'data');view.setUint32(40,totalSamples*2,true);return bytes;
  }
  function renderWav(plan,rate=SAMPLE_RATE) {return renderCues(cueSchedule(plan),plan.totalSeconds,plan.sound,rate);}
  function renderPreview(kind,sound) {
    const s=normalizeSound(sound);
    if(kind==='tones') return renderCues([{at:0,type:'tone-inhale'},{at:1.8,type:'tone-hold'},{at:3.6,type:'tone-exhale'},{at:5.4,type:'tone-rest'}],7,s);
    if(kind==='tick') return renderCues([{at:0,type:'tick'},{at:1,type:'tick'},{at:2,type:'tick'}],2.4,s);
    return renderCues([{at:0,type:kind==='start'?'start':kind==='finish'?'finish':'bell'}],kind==='finish'?completionTail(s.completionBellSound):kind==='start'?1.9:1.55,s);
  }
  const api={PHASES,PRESETS,SAMPLE_RATE,TAIL_SECONDS,MAX_SECONDS,MAX_CYCLES,BELL_CHOICES,DEFAULT_SOUND,normalizeTimes,normalizeSound,planSession,phaseAt,formatTime,cueSchedule,renderWav,renderPreview};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.StillpointEngine=api;
})(typeof window==='undefined'?this:window);
