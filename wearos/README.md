# RememberMe Wear OS Companion

This scaffold targets Samsung Galaxy Watch 4 and other Wear OS watches.

## What it does

- `I'm okay` check-in
- `Notify caregiver` alert
- `Can't speak` AAC communication cards — tap a card instead of speaking when words fail (I'm confused, I need help, Call my daughter, Where am I?, I'm scared, Show help card)
- GPS ping to RememberMe backend
- Watch vibration feedback
- Alert acknowledgement
- "Ask who this is" pulls the latest real Lumo cue from SmritiLens
- Native TextToSpeech reads the cue aloud (and AAC card replies)
- Foreground polling refreshes the cue every few seconds for the live camera-to-watch demo

## Setup

1. Open this `wearos` folder in Android Studio.
2. Copy `gradle.properties.example` to `gradle.properties`, or edit `local.properties`, and set:
   ```properties
   caregridApiBase=https://your-stable-caregrid-url.example.com
   ```
   The current local config points to the active Cloudflare quick tunnel, but a stable Vercel or named Cloudflare tunnel is better for judging.
3. On Galaxy Watch 4, enable Developer Options and Wireless debugging.
4. Pair with ADB from Android Studio or terminal:
   ```powershell
   C:\Users\Manjunath\AppData\Local\Android\Sdk\platform-tools\adb.exe pair WATCH_IP:PAIR_PORT
   C:\Users\Manjunath\AppData\Local\Android\Sdk\platform-tools\adb.exe connect WATCH_IP:DEBUG_PORT
   ```
5. Run the `app` configuration on the watch.

## Demo flow

1. Open the web app and make sure Firebase is live.
2. Enroll or use an enrolled trusted person.
3. Recognize that person in `/lens`.
4. SmritiLens writes the latest Lumo cue to Firestore and `/api/watch/cue`.
5. The Galaxy Watch app refreshes, vibrates on a new cue, and can speak the cue.
6. Tap `I'm okay`, `Notify caregiver`, `Send GPS`, or `Ack alert`; the web `/watch` page logs the event.

The web `/watch` route mirrors the same actions as a browser-based companion view if watch pairing gets stubborn.
