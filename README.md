# Super Video Player

Play videos or music on your own device, in a browser. Open a file, drop several into a queue, add subtitles or save a playlist. No account, media uploads, ads or analytics.

![Super Video Player with the Sunset Valley demo](screenshots/player.webp)

## Watching a video

- Open **Super-Video-Player.html** from the downloads folder in a current desktop browser, or use the hosted player. The download contains everything needed for playback. No installer is required.
- Choose **Open files** or drop a file on the player. Press Space to pause, use the arrow keys to skip or change the volume, and press F for fullscreen.
- To add text, open **Subtitles** and choose an SRT or WebVTT file in UTF-8 up to 8 MiB. Press G or H to adjust timing in 0.1-second steps.
- Press B to browse the library without interrupting playback. Use **Settings → Appearance** to change colors and **Keyboard shortcuts** to reassign keys.
- **Media details** shows sound tracks and available playback modes. MP4, WebM, MOV, MKV and other files may work depending on their audio and video formats. Performance varies with the file and device. DRM-protected content is unsupported.

![Media library with mini-player](screenshots/library.webp)

## Privacy

**Open files** reads a file for this session. **Library → Add item** saves local copies in IndexedDB, including thumbnails, names and relative folders. Folder imports take a snapshot. Original files are unaffected. Preferences and playlist names are stored in this browser. History is off until you turn on **Remember position**, which stores up to 500 playback positions and file identifiers derived from name, modification time and size.

On shared devices, other users of the same browser profile can see saved content. Remove library items individually and use **Library options → Clear viewing history** to clear progress. Browser storage can be cleared or run out of space. Keep the originals. A downloaded page can have different storage and codec support from a hosted one. Managed computers may block opening local HTML.

## Build from source

Use Node 22.17 or newer. In a checkout, run the following commands. For the source ZIP, use npm install in place of npm ci.

```sh
npm ci
npm run build
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist/watch
```

Visit http://127.0.0.1:4173/ for the browser player. Find the standalone file in **dist/download**. Serve **dist/watch/** on HTTPS with a trailing slash, correct JavaScript and WebAssembly MIME types and a frame-ancestors 'none' policy. The player uses a scoped service worker, local decoders and a restrictive content security policy. Avoid third-party scripts on the player origin. The logo links to the Superwebkit landing page.

In the Superwebkit checkout, run npm run player:build from the site root. The output goes to static/player instead of dist.

## Credits and reuse

Based on Cove 0.3. Design inspired by [Juxtopposed](https://www.juxtopposed.com/), her [VLC redesign video](https://youtu.be/ERFeOgqk324) and [Figma design](https://www.figma.com/design/MnuguG82I1iuQcFBdPbmIK/VLC-Redesign--Community-?node-id=8002-14783). All sample media and illustrations are original. This project is independent of VideoLAN.

The original player is MIT licensed. Third-party components have separate licenses. See LICENSE, the generated notices.txt and [decoder source notes](vendor-sources/README.md). Keep the accompanying FFmpeg and Mediabunny archives available with distributions. When building from the source ZIP, place both in vendor-sources to include them in the downloads.

## Tests

Run npm run check and npm test after building. In the repository checkout, `npm test` includes [TLA-ts](https://github.com/aidenybai/tla-ts) checks for queue and subtitle selection. Run `npm run test:models` separately to explore one library addition followed by a file selection and two subtitle reads finishing in either order. The models check safety and allow terminal states. The Playwright tests reproduce both sequences in the built player.

The browser tests require Python 3 and a Chromium build with MP4 support. To include the optional codec cases, install FFmpeg with H.264, HEVC, VP9, Opus, AC-3, E-AC-3, DTS and TrueHD encoders.

```sh
npm run samples
PLAYER_CHROMIUM=/usr/bin/chromium npm run test:browser
```
