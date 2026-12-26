(function () {
  'use strict';
  const E = window.StillpointEngine;
  const byId = id => document.getElementById(id);
  const audio = byId('sessionAudio'), stage = byId('stage'), primary = byId('primaryButton'), stop = byId('stopButton');
  const tiles = [...document.querySelectorAll('.phase-tile')], durations = [...document.querySelectorAll('[data-minutes]')];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const themes = ['system', 'light', 'dark'];
  let state = 'ready', minutes = 5, duration = 300, trackUrl = null, frame = 0, wakeLock = null, operation = 0;
  let theme = read('stillpoint.theme', 'system');
  if (!themes.includes(theme)) theme = 'system';
  const selectedMinutes = Number(read('stillpoint.minutes','5'));
  if (E.VALID_MINUTES.includes(selectedMinutes)) minutes = selectedMinutes;
  byId('keepAwake').checked = read('stillpoint.keepAwake','false') === 'true';

  function read(key, fallback) {
    try { return localStorage.getItem(key) ?? fallback; } catch (_) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(key, String(value)); } catch (_) {} }
  function setTheme() {
    document.documentElement.dataset.theme = theme;
    const dark = theme === 'dark' || (theme === 'system' && systemDark.matches);
    byId('themeIcon').textContent = {system:'◐',light:'☀',dark:'☾'}[theme];
    byId('themeLabel').textContent = theme[0].toUpperCase() + theme.slice(1);
    byId('themeButton').setAttribute('aria-label', 'Theme: ' + theme + '. Tap to change.');
    document.querySelector('meta[name="theme-color"]').content = dark ? '#101d1a' : '#f4f5ef';
  }
  byId('themeButton').addEventListener('click', () => {
    theme = themes[(themes.indexOf(theme) + 1) % themes.length]; save('stillpoint.theme', theme); setTheme();
  });
  systemDark.addEventListener?.('change', setTheme);
  setTheme();

  function durationButtons() {
    durations.forEach(button => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.minutes) === minutes));
      button.disabled = state === 'playing' || state === 'paused' || state === 'starting';
    });
  }
  function prepareTrack() {
    if (trackUrl) URL.revokeObjectURL(trackUrl);
    duration = minutes * 60;
    const data = E.renderWav(duration);
    trackUrl = URL.createObjectURL(new Blob([data], {type:'audio/wav'}));
    audio.src = trackUrl;
    audio.load();
    durationButtons();
  }
  function setMediaSession() {
    if ('audioSession' in navigator) {
      try { navigator.audioSession.type = 'playback'; } catch (_) {}
    }
    if (!('mediaSession' in navigator)) return;
    try {
      if ('MediaMetadata' in window) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'Box breathing', artist: 'Stillpoint', album: minutes + '-minute breathing session',
          artwork: [{ src: new URL('./icons/icon-512.png',location.href).href, sizes:'512x512', type:'image/png' }]
        });
      }
      const actions = {
        play: () => requestPlay(),
        pause: () => pauseSession(),
        stop: () => resetSession(),
        seekbackward: null, seekforward: null, seekto: null, previoustrack: null, nexttrack: null
      };
      Object.entries(actions).forEach(([key, handler]) => {
        try { navigator.mediaSession.setActionHandler(key, handler); } catch (_) {}
      });
    } catch (_) {}
  }
  function playbackState() {
    if (!('mediaSession' in navigator)) return;
    try { navigator.mediaSession.playbackState = state === 'playing' ? 'playing' : state === 'paused' ? 'paused' : 'none'; } catch (_) {}
  }

  function updateButtons() {
    const [label, icon] = {
      ready:['Start session','▶'], starting:['Starting…','·'], playing:['Pause','Ⅱ'],
      paused:['Resume','▶'], complete:['Start again','▶']
    }[state];
    byId('primaryLabel').textContent = label; byId('primaryIcon').textContent = icon;
    primary.disabled = state === 'starting';
    stop.disabled = !['playing','paused','starting','complete'].includes(state);
    durationButtons();
    playbackState();
  }
  function notice(message) { byId('sessionNotice').textContent = message; }
  function textIfChanged(el, value) { if (el.textContent !== String(value)) el.textContent = value; }
  function updateDisplay() {
    const elapsed = state === 'ready' ? 0 : state === 'complete' ? duration : Math.min(duration, audio.currentTime || 0);
    const p = E.phaseAt(elapsed, duration);
    let phaseName = p.title, phaseCount = p.count, hint = p.hint, phase = p.key, scale = p.scale;
    let status = 'Cycle ' + (Math.floor(elapsed / E.CYCLE_SECONDS) + 1);
    if (state === 'ready' || state === 'starting') {
      phaseName = 'Ready'; phaseCount = '4'; hint = 'Breathe comfortably'; phase = 'ready'; scale = .76; status = state === 'starting' ? 'Starting audio' : 'Ready to begin';
    } else if (p.done || state === 'complete') {
      phaseName = 'Complete'; phaseCount = '✓'; hint = 'Take a moment'; phase = 'complete'; scale = .81; status = 'Session complete';
    } else if (state === 'paused') {
      status = 'Paused · ' + p.title;
    }
    stage.dataset.phase = phase;
    stage.style.setProperty('--orb-scale', reduceMotion.matches ? '.86' : String(scale));
    textIfChanged(byId('phaseName'), phaseName);
    textIfChanged(byId('phaseCount'), phaseCount);
    textIfChanged(byId('phaseHint'), hint);
    textIfChanged(byId('sessionStatus'), status);
    textIfChanged(byId('timeRemaining'), E.formatTime(duration - elapsed));
    const pct = Math.min(100, 100 * elapsed / duration);
    byId('progressFill').style.width = pct + '%';
    byId('progressBar').setAttribute('aria-valuenow', String(Math.round(pct)));
    tiles.forEach((tile, index) => {
      const active = ['playing','paused'].includes(state) && !p.done && p.index === index;
      tile.classList.toggle('is-active', active);
      if (active) tile.setAttribute('aria-current','step'); else tile.removeAttribute('aria-current');
    });
  }
  function cancelVisualLoop() { if (frame) cancelAnimationFrame(frame); frame = 0; }
  function visualLoop() { frame = 0; updateDisplay(); if (state === 'playing') frame = requestAnimationFrame(visualLoop); }
  function startVisualLoop() { cancelVisualLoop(); visualLoop(); }

  async function maintainWakeLock() {
    if (!byId('keepAwake').checked || state !== 'playing' || document.visibilityState !== 'visible') {
      if (wakeLock) { const old = wakeLock; wakeLock = null; try { await old.release(); } catch (_) {} }
      return;
    }
    if (!('wakeLock' in navigator)) return;
    if (wakeLock && !wakeLock.released) return;
    try {
      const acquired = await navigator.wakeLock.request('screen');
      if (!byId('keepAwake').checked || state !== 'playing' || document.visibilityState !== 'visible') {
        await acquired.release();
      } else {
        wakeLock = acquired;
        acquired.addEventListener('release', () => { if (wakeLock === acquired) wakeLock = null; });
      }
    } catch (_) { /* Screen lock availability depends on platform and battery settings. */ }
  }
  if (!('wakeLock' in navigator)) {
    byId('keepAwake').checked = false;
    byId('keepAwake').disabled = true;
    document.querySelector('.toggle-row small').textContent = 'Not supported by this browser.';
  }
  byId('keepAwake').addEventListener('change', () => {
    save('stillpoint.keepAwake', byId('keepAwake').checked); maintainWakeLock();
  });

  async function requestPlay() {
    if (state === 'playing' || state === 'starting') return;
    if (state === 'complete' || state === 'ready') {
      try { audio.currentTime = 0; } catch (_) {}
    }
    const token = ++operation;
    state = 'starting'; updateButtons(); updateDisplay(); notice('Starting audio…');
    setMediaSession();
    try {
      await audio.play();
      if (token !== operation) return;
      state = 'playing';
      updateButtons(); startVisualLoop(); maintainWakeLock();
      notice('Follow the orb or close your eyes and listen.');
    } catch (error) {
      if (token !== operation) return;
      state = audio.currentTime > 0 ? 'paused' : 'ready';
      updateButtons(); updateDisplay();
      notice('Audio could not start. Check your sound settings and tap Start or Resume again.');
    }
  }
  function pauseSession() {
    if (!['playing','starting'].includes(state)) return;
    operation++;
    state = 'paused'; audio.pause(); cancelVisualLoop(); updateButtons(); updateDisplay(); maintainWakeLock();
    notice('Paused. Resume whenever you are ready.');
  }
  function resetSession() {
    operation++;
    state = 'ready'; audio.pause(); try { audio.currentTime = 0; } catch (_) {}
    cancelVisualLoop(); updateButtons(); updateDisplay(); maintainWakeLock();
    notice('When you are ready, start and follow the light or sound.');
  }
  primary.addEventListener('click', () => state === 'playing' ? pauseSession() : requestPlay());
  stop.addEventListener('click', resetSession);
  durations.forEach(button => button.addEventListener('click', () => {
    if (!['ready','complete'].includes(state)) return;
    const next = Number(button.dataset.minutes);
    if (next === minutes) return;
    minutes = next; save('stillpoint.minutes', minutes);
    resetSession(); prepareTrack(); updateDisplay();
  }));
  // Handle interruptions from system media controls or other apps.
  audio.addEventListener('pause', () => {
    if (audio.ended || !audio.paused || state !== 'playing') return;
    state = 'paused'; operation++; cancelVisualLoop(); updateButtons(); updateDisplay(); maintainWakeLock();
    notice('Playback paused or was interrupted. Tap Resume when ready.');
  });
  audio.addEventListener('playing', () => {
    // Lock-screen play can be delivered directly to the media element.
    if (audio.paused || state === 'starting' || state === 'ready' || state === 'complete') return;
    if (state === 'paused') { state = 'playing'; updateButtons(); startVisualLoop(); maintainWakeLock(); notice('Follow the orb or close your eyes and listen.'); }
  });
  audio.addEventListener('ended', () => {
    state = 'complete'; cancelVisualLoop(); updateButtons(); updateDisplay(); maintainWakeLock();
    notice('Session complete. Return to your natural breathing.');
  });
  audio.addEventListener('error', () => {
    if (!['playing','starting','paused'].includes(state)) return;
    resetSession(); notice('The session audio could not be played. Reload Stillpoint and try again.');
  });
  audio.addEventListener('timeupdate', updateDisplay);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (audio.ended && state !== 'ready') state = 'complete';
      else if (state === 'playing' && audio.paused) state = 'paused';
      updateButtons(); updateDisplay(); if (state === 'playing') startVisualLoop();
    }
    maintainWakeLock();
  });
  window.addEventListener('pagehide', () => { cancelVisualLoop(); });
  prepareTrack(); updateButtons(); updateDisplay();
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* The app still works online. */ });
  }
})();
