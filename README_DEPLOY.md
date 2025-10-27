Loopify v3.2 — Final Netlify-ready package
========================================

What's inside
- index.html
- style.css
- app.js
- netlify.toml (this file)
- other assets (none)

How to deploy to Netlify (no build required)
1. Download and extract this ZIP, OR simply drag the ZIP into Netlify Drop.
   - Recommended: extract the ZIP, then upload the extracted folder to https://app.netlify.com/drop
2. Netlify will host the static files directly. No `npm install` or build step required.
3. Open the deployed site URL and test:
   - Choose a video from your phone gallery
   - Tap "Mulai Pratinjau" to start preview (gesture required by mobile browsers)
   - Choose output format and tap "Render Loop" to export. MP4/MP3 conversion uses ffmpeg.wasm from CDN (may be heavy).

Notes & Known limitations
- MP4/MP3 conversion uses ffmpeg.wasm loaded at runtime from a CDN. This can be slow and memory-heavy on low-end phones.
- Some mobile browsers may not support canvas.captureStream or MediaRecorder — in that case the app falls back to audio-only export and shows a clear message.
- If preview doesn't start, try tapping "Mulai Pratinjau" again or use Chrome on Android for best compatibility.

Support
If you see any errors, please send:
- Browser name & version (e.g., Chrome 120 on Android)
- Device model
- A short description of what failed and any visible messages
We'll iterate and fix quickly.
