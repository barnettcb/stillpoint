# Stillpoint 🌿

An iPhone-first, installable breathing companion, hosted at [Stillpoint](https://barnettcb.github.io/stillpoint/). No login, subscriptions, backend, or analytics required.

## Version 0.6 — independently selectable bell sounds

- **Exercises:** box, 4-7-8, balanced and gentle breathing; name, create, edit, duplicate, delete and favorite custom exercises. Inhale/exhale 1–30 seconds; holds/rest 0–30 seconds.
- **Sessions:** choose a target of 1–30 minutes or an exact number of cycles. Time-based sessions use the closest complete breathing cycle, so the actual scheduled duration is shown before starting. The session is limited to 30 minutes, excluding preparation and the end chime. A cycle-count session supports up to 50 cycles within that limit.
- **Visual guide:** expanding orb, full-screen ambient light, an original animated sloth companion, or audio-only mode. Light/deep-blue dark/system theme, focus view, configurable phase colors, brightness, and optional labels/countdown. Brightness follows audio time: smoothly brightens during inhale, stays bright during the hold, dims during exhale, and remains dim during rest.
- **Sound:** independent metronome, transition bell, distinct phase pitches, start chime and completion chime; separate tick and bell volumes and audio previews. Choose any existing bowl sound (including the existing phase pitches) independently for transition, start and completion cues, with a preview beside each menu. Defaults and all previously saved settings are preserved. All cues use actual CC0 recordings: a softly struck wooden click for counts, and two recorded singing bowls for transition, start, phase and completion chimes. The finish rings longer; the shorter bright bowl has its own gentle fade. Breathing counts and cue onset times are unchanged. See [audio credits](AUDIO-CREDITS.md). The transition bell plays **on the last count (1) of the current phase**, replacing the regular tick. Distinct tones indicate the phase that comes next. The start chime replaces the first regular tick immediately after optional preparation.
- **Playback:** start, pause, resume and stop; optional 3-second preparation; screen wake lock and vibration cues when supported.
- **History:** completed sessions and weekly/all-time summaries stored on-device, with a clear-history option. Preferences, favorites and custom exercises are also local.
- **PWA:** Home Screen icon, HTTPS and offline asset cache. No network required for audio generation.

## Audio and locked-screen behavior

Stillpoint generates a complete mono PCM WAV for each session locally, then plays it through a standard HTML audio element. The visual guide uses the element's actual playback position, not an independent countdown. The owner verified uninterrupted locked-screen playback on an iPhone with v0.1 through v0.5. Version 0.6 uses the same approach and should be tested again on the actual device, including custom timings and combinations of sounds.

Vibration is only offered if the browser exposes the Vibration API. Haptic cues are best-effort while visible; they are not promised under a screen lock. Screen wake lock is also browser-dependent.

## Install or update on iPhone

Open the published URL in Safari and use Share → Add to Home Screen (Open as Web App if offered). Existing installations should receive the update online. If the old screen remains, close the app and reopen while connected; then open/reload the URL in Safari. The v0.6 service worker includes the embedded acoustic samples and uses versioned assets to avoid stale JavaScript. Do not clear site data unless necessary: it can erase locally saved preferences, custom exercises and history.

## Running locally

Serve the directory with a static HTTP server. On Windows with Python:

```sh
python -m http.server 8000
```

Open http://localhost:8000. HTTPS or localhost is required for service workers and screen wake lock. No dependencies or build steps.

Run the automated timing and audio tests using Node.js:

```sh
node --test tests/engine.test.cjs
```

## Deploying

GitHub Pages serves the root of the main branch. Commit a new version of the assets (and update the service worker cache version plus resource query strings) to publish an update.

## Acceptance test

1. Open the app online, choose Box breathing and select 1 minute or 1 cycle. The bell should ring when the countdown reads **1**, not when the next phase begins. With preparation enabled, the start chime sounds when the first inhale begins. Verify light brightens and dims in time with each count and remains steady during holds.
2. Lock the iPhone and hear the ticks/bells continue; unlock and check the visual phase is synchronized. Repeat with the installed app and Bluetooth.
3. Try all three visual guides and the audio-only option, along with light and dark themes.
4. Create and save a custom exercise with a zero hold, favorite it, choose cycles, and complete a short session. Verify the history and preferences persist on reopening.
5. Choose different existing bowl sounds for transition, start and completion. Preview each, reload to verify the choices persist, and run a session to hear the selections. Enable phase tones to verify the original distinct tones override the generic transition cue except at the final count.
6. If a browser supports vibration or wake lock, test them while the screen is on. Check offline after loading online.
7. If audio pauses, note iOS version, Safari vs installed app, when it stopped, and whether it resumed.

Choose a comfortable pace. Pause or stop whenever needed.
