# Creators + by Like Polling (browser extension)

Manifest V3 extension that shows stats for the YouTube channel you're viewing, either directly or through one of its videos. It reads stats from `/api/v1/channel` in `api/v1.js` and never calls the YouTube API itself.

- `content.js`: Finds the channel locally on YouTube. The draggable red dot opens the panel and reappears where you click to minimize it.
- `popup.html`: Shows the current channel or prompts you to open one. Stats load only when a panel or popup opens.
- `welcome.html`: First-run guide.
- `background.js`: API requests with a short cache in `chrome.storage.session`.
- `lib/core.js`: languages (9), formatting, page detection. `lib/dashboard.js` + `.css`: the panel.

Try it: Chrome → `chrome://extensions` → Developer mode → Load unpacked → pick this folder.
Store package: zip the contents of this folder (manifest.json at the zip root).
