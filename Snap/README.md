# SNAP (Smart Navigation and Accessibility Platform)

Production-ready Chrome Extension (Manifest V3) providing AI-powered web accessibility via popup UI and an on-page floating overlay.

## Features
- Popup UI and Shadow DOM floating overlay toolbar (draggable)
- Simplify, Explain, Expand, Translate (Hindi/Kannada) via Mock/Gemini backends
- Read Aloud (Web Speech API) with Rate/Pitch
- Accessibility toggles: Easy Read, Dyslexia font, High Contrast, Focus Mode, Reading Ruler
- Size control scales text only via CSS variable (no layout/image/icon changes)
- Drawing & Annotation tool in Shadow DOM; per-URL persistence; export JSON
- chrome.storage.sync for settings; message passing across components

## Install
1. Open Chrome → More Tools → Extensions.
2. Enable Developer mode.
3. Click "Load unpacked" and select this folder.

## Usage
- Click the SNAP icon to open the popup.
- Switch UI mode to Overlay or click "Open Overlay".
- Select text and use AI actions.
- Open Options to configure AI provider (Mock/Gemini) and privacy.

## Architecture
- manifest.json
- background/service-worker.js (ES module): routes AI, storage, messaging
- content/content-script.js: injects overlay, handles selection, TTS, drawing
- ui/popup.html|css|js: popup UI and controls
- ui/options.html|js: provider settings; privacy
- ui/i18n/*.json: UI strings for en/hi/kn

## Privacy
- API key is only stored/read in background service worker.
- If privacy mode is enabled, only selected text is sent to AI.

## Notes
- Mock backend returns deterministic outputs.
- Gemini integration uses Generative Language API; ensure the model name and max tokens are set in Options.
