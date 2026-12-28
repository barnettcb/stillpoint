(function () {
  'use strict';
  const E=window.StillpointEngine, $=id=>document.getElementById(id), qa=(s,root=document)=>[...root.querySelectorAll(s)];
  const audio=$('sessionAudio'), previewAudio=$('previewAudio'), guide=$('guideCard'), primary=$('primaryButton'), stop=$('stopButton');
  const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)'), systemDark=window.matchMedia('(prefers-color-scheme: dark)');
  const themes=['system','light','dark'], visualNames={orb:'Breathing orb',ambient:'Ambient light',sloth:'Sloth companion',audio:'Audio only'};
  const COLORS={inhale:'#6ed39f',hold:'#b69ee0',exhale:'#77b3e4'}, KEY='stillpoint.v2';
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n)), validColor=v=>typeof v==='string'&&/^#[0-9a-fA-F]{6}$/.test(v);
  const el=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!=null)n.textContent=value;return n};
  function read(key,fallback){try{return localStorage.getItem(key)??fallback}catch(_){return fallback}}
  function parse(key,fallback){try{return JSON.parse(read(key,JSON.stringify(fallback)))}catch(_){return fallback}}
  function int(v,min,max,fallback){const n=Number(v);return Number.isFinite(n)?clamp(Math.round(n),min,max):fallback}
  function uid(){return window.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10)}
  function load(){
    const raw=parse(KEY,{}), r=raw&&typeof raw==='object'?raw:{}, prefs=r.prefs&&typeof r.prefs==='object'?r.prefs:{};
    const oldTheme=read('stillpoint.theme','system'), theme=themes.includes(prefs.theme)?prefs.theme:themes.includes(oldTheme)?oldTheme:'system';
    const custom=(Array.isArray(r.custom)?r.custom:[]).flatMap(x=>{
      try{if(typeof x.name!=='string'||!x.name.trim()||typeof x.id!=='string'||!x.id.startsWith('custom-'))return[];
      return[{id:x.id,name:x.name.trim().slice(0,50),description:'Custom exercise',times:E.normalizeTimes(x.times),custom:true}]}catch(_){return[]}
    });
    const favorites=Array.isArray(r.favorites)?r.favorites.filter(x=>typeof x==='string'):[];
    const history=(Array.isArray(r.history)?r.history:[]).filter(x=>x&&typeof x.name==='string'&&Number.isFinite(x.seconds)&&x.seconds>0&&Number.isFinite(Date.parse(x.date))).slice(0,1000);
    const colors={...COLORS};
    for(const k in colors)if(validColor(prefs.colors?.[k]))colors[k]=prefs.colors[k];
    return {custom,favorites,history,prefs:{
      theme,visual:Object.prototype.hasOwnProperty.call(visualNames,prefs.visual)?prefs.visual:'orb',brightness:int(prefs.brightness,20,100,75),colors,
      showCountdown:prefs.showCountdown!==false,showLabels:prefs.showLabels!==false,
      sound:E.normalizeSound(prefs.sound||{}),prep:prefs.prep!==false,haptics:prefs.haptics===true,
      keepAwake:typeof prefs.keepAwake==='boolean'?prefs.keepAwake:read('stillpoint.keepAwake','false')==='true',
      exerciseId:typeof prefs.exerciseId==='string'?prefs.exerciseId:'box',unit:prefs.unit==='cycles'?'cycles':'minutes',
      minutes:int(prefs.minutes??read('stillpoint.minutes','5'),1,30,5),cycles:int(prefs.cycles,1,50,10)
    }};
  }
  const data=load(), prefs=data.prefs;
  let state='ready', tab='breathe', filter='all', setupPlan, currentPlan=null, currentExercise=null, trackUrl=null, previewUrl=null;
  let sessionId=null, recorded=false, operation=0, frame=0, wakeLock=null, lastHaptic=-1, focus=false, customEditing=null;
  let storageAvailable=true;
  const isActive=()=>['starting','playing','paused'].includes(state);
  const getExercises=()=>[...E.PRESETS,...data.custom];
  const getExercise=()=>getExercises().find(x=>x.id===prefs.exerciseId)||E.PRESETS[0];
  function save(){try{localStorage.setItem(KEY,JSON.stringify(data));storageAvailable=true}catch(_){storageAvailable=false;}}
  function text(elm,value){if(elm.textContent!==String(value))elm.textContent=String(value)}
  function setTheme(){
    document.documentElement.dataset.theme=prefs.theme;
    const dark=prefs.theme==='dark'||(prefs.theme==='system'&&systemDark.matches);
    $('themeIcon').textContent={system:'◐',dark:'☾',light:'☀'}[prefs.theme];
    $('themeLabel').textContent=prefs.theme[0].toUpperCase()+prefs.theme.slice(1);
    $('themeButton').setAttribute('aria-label','Theme: '+prefs.theme+'. Tap to change.');
    $('themeSelect').value=prefs.theme;
    document.querySelector('meta[name="theme-color"]').content=dark?'#101a2d':'#f4f5ef';
  }
  $('themeButton').addEventListener('click',()=>{prefs.theme=themes[(themes.indexOf(prefs.theme)+1)%themes.length];setTheme();save()});
  $('themeSelect').addEventListener('change',()=>{prefs.theme=$('themeSelect').value;setTheme();save()});
  systemDark.addEventListener?.('change',setTheme);
  setTheme();

  function makePlan(){return E.planSession({times:getExercise().times,unit:prefs.unit,minutes:prefs.minutes,cycles:prefs.cycles,countdown:prefs.prep,sound:prefs.sound})}
  function resetReadyDisplay(){if(state==='complete'){state='ready';currentPlan=null;currentExercise=null;} }
  function renderSetup(){
    setupPlan=makePlan();
    if(prefs.unit==='cycles'&&prefs.cycles>setupPlan.maxCycles){prefs.cycles=setupPlan.maxCycles;setupPlan=makePlan();save();}
    const ex=getExercise(), plan=isActive()&&currentPlan?currentPlan:setupPlan;
    const title=isActive()&&currentExercise?currentExercise:ex;
    text($('exerciseTitle'),title.name);text($('focusExercise'),title.name);text($('exerciseDescription'),title.description||'Your custom rhythm.');
    qa('[data-unit]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.unit===prefs.unit));b.disabled=isActive()});
    const max=prefs.unit==='cycles'?setupPlan.maxCycles:30, value=prefs.unit==='cycles'?prefs.cycles:prefs.minutes;
    $('lengthInput').value=value;$('lengthInput').max=max;$('lengthInput').disabled=isActive();
    $('lengthMinus').disabled=isActive()||value<=1;$('lengthPlus').disabled=isActive()||value>=max;
    text($('unitLabel'),prefs.unit==='cycles'?'cycles':'minutes');
    const quick=prefs.unit==='cycles'?[4,8,12,20]:[1,3,5,10];
    $('quickDurations').replaceChildren(...quick.filter(n=>n<=max).map(n=>{
      const b=el('button','',n+(prefs.unit==='cycles'?'':'m'));b.type='button';
      b.setAttribute('aria-pressed',String(n===value));b.setAttribute('aria-label',n+' '+(n===1?(prefs.unit==='minutes'?'minute':'cycle'):prefs.unit));b.disabled=isActive();
      b.addEventListener('click',()=>setLength(n));return b;
    }));
    $('chooseExercise').disabled=isActive();
    text($('plannedLength'),E.formatTime(plan.breathSeconds));
    text($('planDetails'),plan.cycles+' '+(plan.cycles===1?'cycle':'cycles')+' · '+plan.cycleSeconds+'s each'+(prefs.unit==='minutes'?' · whole cycles':'')+(plan.prepSeconds?' · +3s prep':''));
    text($('visualSummary'),visualNames[prefs.visual]);
    const s=prefs.sound,names=[];
    if(s.tick&&s.tickVolume>0)names.push('Tick');
    if(s.bellVolume>0){if(s.phaseTones)names.push('Tones');else if(s.bell)names.push('Bell');if(!names.length&&(s.start||s.completion))names.push('Session chimes')}
    text($('soundSummary'),names.join(' + ')||'Silent');
    renderPhaseStrip(plan);
    updateDisplay();
  }
  function setLength(n){
    if(isActive())return;resetReadyDisplay();
    if(prefs.unit==='cycles')prefs.cycles=int(n,1,setupPlan.maxCycles,prefs.cycles);
    else prefs.minutes=int(n,1,30,prefs.minutes);
    save();renderSetup();updateButtons();
  }
  qa('[data-unit]').forEach(b=>b.addEventListener('click',()=>{if(isActive())return;resetReadyDisplay();prefs.unit=b.dataset.unit;save();renderSetup();updateButtons()}));
  $('lengthMinus').addEventListener('click',()=>setLength(Number($('lengthInput').value)-1));
  $('lengthPlus').addEventListener('click',()=>setLength(Number($('lengthInput').value)+1));
  $('lengthInput').addEventListener('change',()=>setLength($('lengthInput').value));
  function renderPhaseStrip(plan){
    const strip=$('phaseStrip');strip.style.setProperty('--phase-count',plan.phases.length);
    strip.replaceChildren(...plan.phases.map(p=>{
      const node=el('div','phase-tile');node.dataset.index=p.index;
      node.append(el('span','phase-line'),el('span','',p.title),el('small','',p.duration+'s'));return node;
    }));
  }
  function showTab(next,target){
    if(focus)setFocus(false);
    tab=next;
    qa('[data-page]').forEach(p=>p.hidden=p.dataset.page!==next);
    qa('[data-tab]').forEach(b=>{if(b.dataset.tab===next)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
    if(next==='exercises')renderExercises();
    if(next==='history')renderHistory();
    if(next==='settings')renderSettings();
    if(next==='breathe'){renderSetup();updateButtons();updateDisplay()}
    window.scrollTo(0,0);
    if(target)requestAnimationFrame(()=>$(target).scrollIntoView({block:'start',behavior:'smooth'}));
  }
  qa('[data-tab]').forEach(b=>b.addEventListener('click',()=>showTab(b.dataset.tab)));
  $('chooseExercise').addEventListener('click',()=>showTab('exercises'));
  $('openVisualSettings').addEventListener('click',()=>showTab('settings','appearanceSettings'));
  $('openSoundSettings').addEventListener('click',()=>showTab('settings','soundSettings'));
  function setFocus(on){
    focus=on;guide.classList.toggle('focus-view',on);document.body.classList.toggle('has-focus',on);
    $('focusButton').textContent=on?'×':'⛶';$('focusButton').setAttribute('aria-label',on?'Exit focus view':'Focus view');
  }
  $('focusButton').addEventListener('click',()=>setFocus(!focus));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&focus)setFocus(false)});
  function updateVisual(p){
    const phase=p.key==='rest'?'hold':p.key, color=p.preparing||p.done||!phase?prefs.colors.inhale:prefs.colors[phase]||prefs.colors.inhale;
    const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)).join(',');
    guide.dataset.visual=prefs.visual;guide.style.setProperty('--phase-color',color);guide.style.setProperty('--phase-rgb',rgb);
    guide.style.setProperty('--orb-scale',reduceMotion.matches?'.86':String(p.scale??.76));
    const glow=prefs.brightness/100*(p.lightLevel??.20);
    guide.style.setProperty('--glow',String(glow));
    guide.style.setProperty('--intensity',String(glow));
  }
  function updateDisplay(){
    const plan=(isActive()||state==='complete')&&currentPlan?currentPlan:setupPlan;
    if(!plan)return;
    let elapsed=state==='ready'?0:state==='complete'?plan.totalSeconds:Math.min(plan.totalSeconds,audio.currentTime||0);
    let p=E.phaseAt(elapsed,plan), name=p.title,count=p.count,hint=p.hint,status='Cycle '+p.cycle+' of '+plan.cycles;
    if(state==='ready'||state==='starting'){p={scale:.76,lightLevel:.20,elapsed:0,index:-1};name='Ready';count=plan.phases[0].duration;hint='Breathe comfortably';status=state==='starting'?'Preparing audio':'Ready to begin';}
    else if(p.preparing){name='Get ready';hint='Settle in';status='Preparation';}
    else if(p.done||state==='complete'){name='Complete';count='✓';hint='Take a moment';status=state==='complete'?'Session complete':'Finishing';}
    else if(state==='paused')status='Paused · '+p.title;
    guide.dataset.phase=p.key||(p.done?'complete':p.preparing?'prep':'ready');
    updateVisual(p);
    text($('phaseName'),name);text($('phaseCount'),count);text($('phaseHint'),hint);
    const activePhase=isActive()&&!p.preparing&&!p.done&&p.index>=0;
    $('phaseName').hidden=activePhase&&!prefs.showLabels;$('phaseHint').hidden=activePhase&&!prefs.showLabels;
    $('phaseCount').hidden=activePhase&&!prefs.showCountdown;
    $('phaseStrip').hidden=!prefs.showLabels;
    text($('sessionStatus'),status);text($('timeRemaining'),E.formatTime(plan.breathSeconds-(p.elapsed||0)));
    const pct=clamp(100*(p.elapsed||0)/plan.breathSeconds,0,100);
    $('progressFill').style.width=pct+'%';$('progressBar').setAttribute('aria-valuenow',String(Math.round(pct)));
    qa('.phase-tile').forEach(tile=>{
      const active=activePhase&&Number(tile.dataset.index)===p.index;tile.classList.toggle('is-active',active);
      if(active)tile.setAttribute('aria-current','step');else tile.removeAttribute('aria-current');
    });
    if(state==='playing'&&activePhase&&p.count===1&&p.phaseOrdinal!==lastHaptic&&prefs.haptics&&typeof navigator.vibrate==='function'&&document.visibilityState==='visible'){
      lastHaptic=p.phaseOrdinal;try{navigator.vibrate(45)}catch(_){}
    }
  }
  function updateButtons(){
    const [label,icon]={ready:['Start session','▶'],starting:['Starting…','·'],playing:['Pause','Ⅱ'],paused:['Resume','▶'],complete:['Start again','▶']}[state];
    text($('primaryLabel'),label);text($('primaryIcon'),icon);primary.disabled=state==='starting';stop.disabled=state==='ready';
    $('settingsActiveNote').hidden=!isActive();
    if('mediaSession'in navigator)try{navigator.mediaSession.playbackState=state==='playing'?'playing':state==='paused'?'paused':'none'}catch(_){}
    renderSetup();
    if(tab==='exercises')renderExercises();if(tab==='settings')renderSettings();
  }
  function notice(v){text($('sessionNotice'),v)}
  function cancelLoop(){if(frame)cancelAnimationFrame(frame);frame=0}
  function loop(){frame=0;updateDisplay();if(state==='playing')frame=requestAnimationFrame(loop)}
  function startLoop(){cancelLoop();loop()}
  async function maintainWakeLock(){
    if(!prefs.keepAwake||state!=='playing'||document.visibilityState!=='visible'){
      if(wakeLock){const old=wakeLock;wakeLock=null;try{await old.release()}catch(_){}}return
    }
    if(!('wakeLock'in navigator)||wakeLock&&!wakeLock.released)return;
    try{
      const acquired=await navigator.wakeLock.request('screen');
      if(!prefs.keepAwake||state!=='playing'||document.visibilityState!=='visible')await acquired.release();
      else{wakeLock=acquired;acquired.addEventListener('release',()=>{if(wakeLock===acquired)wakeLock=null})}
    }catch(_){}
  }
  function stopPreview(){previewAudio.pause();if(previewUrl){previewAudio.removeAttribute('src');previewAudio.load();URL.revokeObjectURL(previewUrl);previewUrl=null}qa('[data-preview]').forEach(b=>text(b,'▶ Preview'))}
  function configureMedia(){
    if('audioSession'in navigator)try{navigator.audioSession.type='playback'}catch(_){}
    if(!('mediaSession'in navigator))return;
    try{
      if('MediaMetadata'in window)navigator.mediaSession.metadata=new MediaMetadata({title:currentExercise.name,artist:'Stillpoint',album:E.formatTime(currentPlan.breathSeconds)+' breathing session',artwork:[{src:new URL('./icons/icon-512.png',location.href).href,sizes:'512x512',type:'image/png'}]});
      const handlers={play:()=>requestPlay(),pause:()=>pauseSession(),stop:()=>resetSession(),seekbackward:null,seekforward:null,seekto:null,previoustrack:null,nexttrack:null};
      Object.entries(handlers).forEach(([k,v])=>{try{navigator.mediaSession.setActionHandler(k,v)}catch(_){}});
    }catch(_){}
  }
  function prepareTrack(){
    stopPreview();audio.pause();
    if(trackUrl){audio.removeAttribute('src');audio.load();URL.revokeObjectURL(trackUrl)}
    currentPlan=makePlan();currentExercise={...getExercise(),times:[...getExercise().times]};sessionId=uid();recorded=false;lastHaptic=-1;
    const wav=E.renderWav(currentPlan);
    trackUrl=URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));audio.src=trackUrl;audio.load();
    renderPhaseStrip(currentPlan);
  }
  async function requestPlay(){
    if(state==='playing'||state==='starting')return;
    const fresh=state==='ready'||state==='complete', token=++operation;
    state='starting';notice('Preparing your audio…');updateButtons();
    try{
      if(fresh)prepareTrack();else stopPreview();
      configureMedia();await audio.play();
      if(token!==operation)return;
      state='playing';if(prefs.visual==='ambient'&&fresh&&tab==='breathe')setFocus(true);
      updateButtons();startLoop();maintainWakeLock();notice('Follow the light or close your eyes and listen.');
    }catch(_){
      if(token!==operation)return;state=audio.currentTime>0?'paused':'ready';updateButtons();updateDisplay();
      notice('Audio could not start. Check your sound settings and tap Start or Resume.');
    }
  }
  function pauseSession(){
    if(!['playing','starting'].includes(state))return;
    operation++;state='paused';audio.pause();cancelLoop();updateButtons();maintainWakeLock();notice('Paused. Resume whenever you are ready.');
  }
  function recordCompletion(){
    if(recorded||!currentPlan||!currentExercise)return;
    recorded=true;
    data.history.unshift({id:sessionId,date:new Date().toISOString(),name:currentExercise.name,seconds:currentPlan.breathSeconds,cycles:currentPlan.cycles});
    data.history=data.history.slice(0,1000);save();if(tab==='history')renderHistory();
  }
  function completeSession(){
    if(state==='ready'||!currentPlan)return;
    recordCompletion();state='complete';cancelLoop();updateButtons();maintainWakeLock();
    notice(storageAvailable?'Session complete. Return to your natural breathing.':'Session complete. Local history could not be saved.');
  }
  function resetSession(){
    if(isActive()&&currentPlan&&audio.currentTime>=currentPlan.prepSeconds+currentPlan.breathSeconds)recordCompletion();
    operation++;state='ready';audio.pause();try{audio.currentTime=0}catch(_){}
    currentPlan=null;currentExercise=null;cancelLoop();setFocus(false);updateButtons();maintainWakeLock();notice('When you are ready, start and follow the light or sound.');
  }
  primary.addEventListener('click',()=>state==='playing'?pauseSession():requestPlay());
  stop.addEventListener('click',resetSession);
  audio.addEventListener('pause',()=>{
    if(audio.ended||!audio.paused||state!=='playing')return;
    state='paused';operation++;cancelLoop();updateButtons();maintainWakeLock();notice('Playback interrupted. Tap Resume when ready.');
  });
  audio.addEventListener('playing',()=>{
    if(audio.paused||state!=='paused')return;state='playing';updateButtons();startLoop();maintainWakeLock();
  });
  audio.addEventListener('ended',completeSession);
  audio.addEventListener('error',()=>{if(!isActive())return;resetSession();notice('The session audio could not be played. Reload Stillpoint and try again.')});
  audio.addEventListener('timeupdate',updateDisplay);
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'){
      if(audio.ended&&isActive())completeSession();
      else if(state==='playing'&&audio.paused){state='paused';updateButtons();notice('Playback interrupted. Tap Resume when ready.')}
      updateDisplay();if(state==='playing')startLoop();
    }maintainWakeLock();
  });
  window.addEventListener('pagehide',cancelLoop);
  window.addEventListener('pageshow',()=>{if(state==='playing')startLoop()});

  // Exercise library and custom editor.
  function favorite(id){if(data.favorites.includes(id))data.favorites=data.favorites.filter(x=>x!==id);else data.favorites.push(id);save();renderExercises()}
  function exerciseCard(ex){
    const card=el('article','panel exercise-card'+(ex.id===prefs.exerciseId?' selected':''));
    const header=el('header'), left=el('div');left.append(el('h2','',ex.name),el('p','description',ex.description));header.append(left);
    const f=el('button','favorite-button',data.favorites.includes(ex.id)?'★':'☆');f.type='button';f.setAttribute('aria-label',(data.favorites.includes(ex.id)?'Remove favorite ':'Favorite ')+ex.name);f.setAttribute('aria-pressed',String(data.favorites.includes(ex.id)));f.onclick=()=>favorite(ex.id);header.append(f);card.append(header);
    const bar=el('div','pattern-row'),legend=el('div','pattern-legend'),total=ex.times.reduce((a,b)=>a+b,0);
    ex.times.forEach((sec,i)=>{if(!sec)return;const p=E.PHASES[i],part=el('div','pattern-part',sec+'s');part.dataset.phase=p.key;part.style.flex=String(sec);part.style.background=['#91d4af','#c7b1ef','#99c5ec','#c7b1ef'][i];bar.append(part);legend.append(el('span','',p.title+' '+sec+'s'))});
    card.append(bar,legend);
    const actions=el('div','exercise-actions'),use=el('button','use-button',ex.id===prefs.exerciseId?'Selected · Breathe':'Use exercise');use.type='button';use.disabled=isActive();
    use.onclick=()=>{if(isActive())return;resetReadyDisplay();prefs.exerciseId=ex.id;save();renderSetup();showTab('breathe');notice('When you are ready, start your session.')};actions.append(use);
    const duplicate=el('button','mini-button','Copy');duplicate.type='button';duplicate.onclick=()=>openEditor(ex,true);actions.append(duplicate);
    if(ex.custom){
      const edit=el('button','mini-button','Edit');edit.type='button';edit.onclick=()=>openEditor(ex,false);actions.append(edit);
      const del=el('button','mini-button delete','Delete');del.type='button';del.disabled=isActive();del.onclick=()=>{
        if(isActive()||!window.confirm('Delete "'+ex.name+'"?'))return;
        data.custom=data.custom.filter(x=>x.id!==ex.id);data.favorites=data.favorites.filter(x=>x!==ex.id);
        if(prefs.exerciseId===ex.id)prefs.exerciseId='box';resetReadyDisplay();save();renderExercises();renderSetup();};
      actions.append(del)
    }
    card.append(actions);return card;
  }
  function renderExercises(){
    qa('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
    const exercises=getExercises().filter(ex=>filter==='all'||filter==='favorites'&&data.favorites.includes(ex.id)||filter==='custom'&&ex.custom);
    $('exerciseList').replaceChildren(...(exercises.length?exercises.map(exerciseCard):[el('div','panel empty-state',filter==='favorites'?'Tap the star on an exercise to keep it here.':'Create a custom rhythm to make it your own.')]));
  }
  qa('[data-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;renderExercises()}));
  const customInputs=['customInhale','customHold','customExhale','customRest'].map($),dialog=$('exerciseDialog');
  function openEditor(ex,copy=false){
    customEditing=ex?.custom&&!copy?ex.id:null;
    text($('dialogTitle'),customEditing?'Edit exercise':copy?'Copy exercise':'Create exercise');
    $('customName').value=copy?(ex.name+' copy').slice(0,50):ex?ex.name:'';
    (ex?.times||[4,0,6,0]).forEach((v,i)=>customInputs[i].value=v);
    $('formError').hidden=true;updateCustomCycle();dialog.showModal();
  }
  function updateCustomCycle(){
    try{const times=E.normalizeTimes(customInputs.map(x=>x.value));const sum=times.reduce((a,b)=>a+b,0);text($('customCycle'),'One cycle · '+sum+' seconds');}
    catch(_){text($('customCycle'),'Enter valid phase timings.')}
  }
  $('newExercise').addEventListener('click',()=>openEditor());customInputs.forEach(i=>i.addEventListener('input',updateCustomCycle));
  $('closeDialog').onclick=$('cancelExercise').onclick=()=>dialog.close();
  $('exerciseForm').addEventListener('submit',event=>{
    event.preventDefault();
    try{
      const name=$('customName').value.trim();if(!name)throw new Error('Enter an exercise name.');
      if(customInputs.some(x=>x.value===''))throw new Error('Enter all four phase timings.');
      const times=E.normalizeTimes(customInputs.map(x=>x.value)),id=customEditing||'custom-'+uid(),ex={id,name,description:'Custom exercise',times,custom:true};
      const old=data.custom.findIndex(x=>x.id===id);if(old>=0)data.custom[old]=ex;else data.custom.push(ex);
      if(!isActive()){resetReadyDisplay();prefs.exerciseId=id;renderSetup()}
      save();dialog.close();filter='custom';renderExercises();
    }catch(error){text($('formError'),error.message);$('formError').hidden=false;}
  });

  // Local history, no account or analytics.
  function renderHistory(){
    const start=new Date();start.setHours(0,0,0,0);start.setDate(start.getDate()-(start.getDay()+6)%7);
    const week=data.history.filter(x=>new Date(x.date)>=start), seconds=week.reduce((sum,x)=>sum+x.seconds,0);
    const mins=s=>String(Math.round(s/6)/10),total=data.history.reduce((sum,x)=>sum+x.seconds,0);
    text($('statSessions'),week.length);text($('statMinutes'),mins(seconds));text($('statDays'),new Set(week.map(x=>new Date(x.date).toLocaleDateString())).size);
    text($('allTime'),data.history.length?'All time · '+data.history.length+' '+(data.history.length===1?'session':'sessions')+' · '+mins(total)+' min':'Complete your first session to begin.');
    $('clearHistory').disabled=data.history.length===0;
    const dateFormat=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    $('historyList').replaceChildren(...(data.history.length?data.history.map(h=>{
      const row=el('article','history-item'),body=el('div','history-desc');
      body.append(el('strong','',h.name),el('small','',dateFormat.format(new Date(h.date))+(Number.isFinite(h.cycles)?' · '+h.cycles+' '+(h.cycles===1?'cycle':'cycles'):'')));
      row.append(el('div','history-symbol','◉'),body,el('div','history-duration',E.formatTime(h.seconds)));return row
    }):[el('div','panel empty-state','Your completed sessions will appear here.')]));
  }
  $('clearHistory').onclick=()=>{if(data.history.length&&window.confirm('Clear all completed session history on this device?')){data.history=[];save();renderHistory()}};

  // Appearance and audio settings. During a session the active audio plan is immutable.
  const settingsBindings={showCountdown:'showCountdown',showLabels:'showLabels',prepCountdown:'prep',keepAwake:'keepAwake',haptics:'haptics'};
  const soundBindings={soundTick:'tick',soundBell:'bell',soundTones:'phaseTones',soundStart:'start',soundCompletion:'completion'};
  const bellChoiceBindings={transitionBellChoice:'transitionBellSound',startBellChoice:'startBellSound',completionBellChoice:'completionBellSound'};
  // Build all three lists from the engine's shared catalog to keep choices identical.
  Object.keys(bellChoiceBindings).forEach(id=>{
    $(id).replaceChildren(...E.BELL_CHOICES.map(choice=>{
      const option=el('option','',choice.title);option.value=choice.id;return option;
    }));
  });
  function renderSettings(){
    setTheme();qa('[data-visual]', $('visualOptions')).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.visual===prefs.visual)));
    $('brightness').value=prefs.brightness;text($('brightnessValue'),prefs.brightness+'%');
    $('colorInhale').value=prefs.colors.inhale;$('colorHold').value=prefs.colors.hold;$('colorExhale').value=prefs.colors.exhale;
    Object.entries(settingsBindings).forEach(([id,key])=>$(id).checked=!!prefs[key]);
    Object.entries(soundBindings).forEach(([id,key])=>$(id).checked=!!prefs.sound[key]);
    Object.entries(bellChoiceBindings).forEach(([id,key])=>$(id).value=prefs.sound[key]);
    for(const key of ['tickVolume','bellVolume']){$(key).value=prefs.sound[key];text($(key+'Value'),prefs.sound[key]+'%')}
    const supportsVibration=typeof navigator.vibrate==='function',supportsWake='wakeLock'in navigator;
    $('haptics').disabled=!supportsVibration;$('keepAwake').disabled=!supportsWake;
    text($('hapticNote'),supportsVibration?'A gentle pulse on the final count while visible.':'Not supported by this browser or device.');
    text($('wakeNote'),supportsWake?'For use with the visual guide.':'Screen wake lock is not supported here.');
    qa('[data-preview]').forEach(b=>b.disabled=isActive());
    $('settingsActiveNote').hidden=!isActive();updateDisplay();
  }
  qa('[data-visual]',$('visualOptions')).forEach(b=>b.addEventListener('click',()=>{prefs.visual=b.dataset.visual;save();renderSettings();renderSetup()}));
  $('brightness').addEventListener('input',()=>{prefs.brightness=Number($('brightness').value);text($('brightnessValue'),prefs.brightness+'%');save();updateDisplay()});
  for(const [id,key] of [['colorInhale','inhale'],['colorHold','hold'],['colorExhale','exhale']])$(id).addEventListener('input',()=>{if(validColor($(id).value)){prefs.colors[key]=$(id).value;save();updateDisplay()}});
  $('resetColors').onclick=()=>{prefs.colors={...COLORS};save();renderSettings();updateDisplay()};
  Object.entries(settingsBindings).forEach(([id,key])=>$(id).addEventListener('change',()=>{prefs[key]=$(id).checked;save();if(key==='keepAwake')maintainWakeLock();renderSetup();updateDisplay()}));
  Object.entries(soundBindings).forEach(([id,key])=>$(id).addEventListener('change',()=>{prefs.sound[key]=$(id).checked;save();renderSetup()}));
  Object.entries(bellChoiceBindings).forEach(([id,key])=>$(id).addEventListener('change',()=>{
    stopPreview();prefs.sound=E.normalizeSound({...prefs.sound,[key]:$(id).value});$(id).value=prefs.sound[key];save();renderSetup();
  }));
  for(const key of ['tickVolume','bellVolume'])$(key).addEventListener('input',()=>{prefs.sound[key]=Number($(key).value);text($(key+'Value'),prefs.sound[key]+'%');save();renderSetup()});
  qa('[data-preview]').forEach(b=>b.addEventListener('click',async()=>{
    if(isActive())return;
    stopPreview();text($('soundPreviewStatus'),'');const kind=b.dataset.preview;
    try{
      const bytes=E.renderPreview(kind,prefs.sound);previewUrl=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));previewAudio.src=previewUrl;text(b,'Playing…');await previewAudio.play();
    }catch(_){stopPreview();text($('soundPreviewStatus'),'Could not preview audio. Check your sound settings.')}
  }));
  previewAudio.addEventListener('ended',stopPreview);
  renderSetup();renderSettings();renderExercises();renderHistory();updateButtons();
  if('serviceWorker'in navigator&&window.isSecureContext)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
})();
