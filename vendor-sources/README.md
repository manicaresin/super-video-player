# Decoder sources

This package includes the sources for the LGPL and MPL components used by Super Video Player. Keep them available with distributed binaries. The license for Cove's own code is MIT. Third-party licenses are in notices.txt and the archives here.

- FFmpeg-60a2818f.tar.gz is the upstream [FFmpeg snapshot](https://github.com/FFmpeg/FFmpeg/tree/60a2818f76dcd1fee3155b1791304af104a0fc1b) used by the AC-3, DTS and TrueHD WebAssembly builds in Mediabunny 1.66.7, licensed under LGPL 2.1 or later.
- mediabunny-source.tar.gz contains the published TypeScript and C sources, the AC-3 patch, instructions, and notices for Mediabunny and the three audio packages at 1.66.7. They are released under MPL 2.0. The exact published packages, including prebuilt WebAssembly, are restored by npm ci.
- hevc.js is MIT licensed. The project uses @hevcjs/core 1.9.3 and @hevcjs/mediabunny-plugin 0.1.6. See [hevc.js sources](https://github.com/lid-labs/hevc.js). The offline and hosted builds include the decoder assets from these npm packages.

## Rebuilding with a modified FFmpeg

Use the build instructions in each archived extension README, its src/bridge.c and Emscripten 4.0.21. Use separate FFmpeg source trees and apply the included patch only for AC-3. Build the extension bundles in the [Mediabunny repository](https://github.com/Vanilagy/mediabunny) at the matching release. After npm ci, replace the corresponding installed extension package under node_modules/@mediabunny with your rebuilt package. Run npm run build again to relink the web and offline editions. No signing key, remote playback service or account is required.
