# Stillpoint 🌿

An iPhone-first, installable breathing companion. This initial prototype validates the most important requirement: uninterrupted, precisely timed audio with the screen locked.

## Prototype 01

- Box breathing: inhale 4s, hold 4s, exhale 4s, rest 4s
- 1-, 3-, or 5-minute sessions, with a 1.6-second completion bell tail
- A color-changing, expanding breathing orb; phase countdown and session progress
- A soft tick each second, a gentle bell replacing the tick at each phase boundary, and a completion cue
- Start, pause, resume, and stop
- Light, dark, and system themes; saved duration and theme
- Home-screen installation and offline asset cache
- Optional screen wake lock where supported

No login, backend, analytics, or personal information is needed by the app. Preferences are stored on-device.

## Why a continuous track?

The browser generates a PCM WAV for the complete session before playback, then uses an ordinary HTML audio element rather than depending on timers to produce individual sounds in the background. The orb follows the audio's actual currentTime. Media Session and Audio Session support are used when available. This is intentionally a proof of concept: **locked-screen playback on an actual iPhone is not yet verified**.

## Running locally

Serve the directory with any static HTTP server. For instance, on Windows with Python installed:

```sh
python -m http.server 8000
```

Open http://localhost:8000. (A secure origin or localhost is needed for service workers and screen wake lock.) There are no dependencies or build steps.

Run the timing and audio tests with Node:

```sh
node --test tests/engine.test.cjs
```

## Deploying to GitHub Pages

In the repository settings, select Pages, Deploy from a branch, the default branch, and / (root). Wait for the deployment to finish. Open the published URL in Safari on the iPhone and choose Share → Add to Home Screen; select Open as Web App if offered.

## iPhone acceptance test

1. Open Stillpoint in Safari. Pick 1 minute and tap Start session.
2. Confirm that the cue, light, and countdown change together.
3. Lock the phone after the first phase transition. Wait for several complete breathing phases. Listen for uninterrupted ticks and bells.
4. Unlock the phone. Confirm the visual countdown is in sync with the audio.
5. Try pause, resume, stop, and completion; check lock-screen media controls if present.
6. Install from Safari to the Home Screen, then repeat steps 1–5 in the installed app.
7. Repeat with Bluetooth headphones and with the 5-minute duration.
8. If audio pauses, describe the iOS version, Safari vs installed app, when it stopped, and whether it resumed.

No forced breathing is required. Choose a comfortable pace, pause, or stop whenever needed.

## Planned later

Preset library; custom timing and saved exercises; selectable orb, ambient light, and original sloth companion; independent sounds, phase tones and previews; optional supported haptics; session history and favorites. Not included in this initial proof of concept.
