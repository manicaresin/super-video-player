// The player is a separate static document with no site scripts or remote services.
// This file also builds from the standalone source distribution.
import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import {
	readFileSync as read,
	writeFileSync as write,
	mkdirSync,
	readdirSync,
	copyFileSync,
	existsSync
} from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
const root = dirname(fileURLToPath(import.meta.url));
const standalone = existsSync(resolve(root, 'package.json'));
const out = resolve(root, standalone ? 'dist' : '../../static/player');
const modules = resolve(root, standalone ? 'node_modules' : '../../node_modules');
const watch = resolve(out, 'watch');
const downloads = resolve(out, 'download');
mkdirSync(watch, { recursive: true });
mkdirSync(downloads, { recursive: true });
const load = (path) => read(resolve(root, path));
const dep = (path) => read(resolve(modules, path));
const files = ['./'];
const version = createHash('sha256');
function output(name, data) {
	version.update(data);
	write(resolve(watch, name), data);
	files.push(name);
}
const clips = {};
for (const name of readdirSync(resolve(root, 'samples'))) {
	if (/^(?:demo|a?\d)\.(?:jpg|mp4|m4a)$/.test(name))
		clips[name] = load('samples/' + name).toString('base64');
}
write(
	resolve(root, 'lib/collection-assets.js'),
	'export const clips = ' + JSON.stringify(clips) + ';'
);
const [bundle] = await build({
	root,
	configFile: false,
	publicDir: false,
	plugins: [svelte()],
	build: {
		write: false,
		lib: { entry: resolve(root, 'main.ts'), formats: ['iife'], name: 'SuperPlayer' },
		cssCodeSplit: false
	}
});
output('player.js', bundle.output.find((x) => x.type === 'chunk').code);
output(
	'player.css',
	bundle.output.find((x) => x.type === 'asset' && x.fileName.endsWith('.css')).source
);
for (const file of ['manifest.webmanifest', 'cove-180.png', 'cove-192.png', 'cove-512.png'])
	output(file, load('public/' + file));
output('decode-worker.js', dep('@hevcjs/mediabunny-plugin/dist/decode-worker.js'));
for (const file of ['hevc-decode.js', 'hevc-decode.wasm'])
	output(file, dep('@hevcjs/core/dist/wasm/' + file));
// Keep the short sample in the shell. Range requests cannot race with worker activation.
const html = load('index.html')
	.toString()
	.replace('./valley.mp4', 'data:video/mp4;base64,' + load('public/valley.mp4').toString('base64'));
version.update(html);
write(resolve(watch, 'index.html'), html);
write(
	resolve(watch, 'sw.js'),
	load('sw.js')
		.toString()
		.replace('__VERSION__', version.digest('hex').slice(0, 20))
		.replace('__FILES__', JSON.stringify(files))
);

// Only ship the player's own named files, never site configuration or environment data.
const source = {};
for (const path of [
	'LICENSE',
	'README.md',
	'main.ts',
	'build.mjs',
	'tsconfig.json',
	'index.html',
	'sw.js',
	'vendor-sources/README.md'
]) {
	source[path] = load(path);
}
for (const dir of ['public', 'samples', 'ui', 'lib']) {
	for (const file of readdirSync(resolve(root, dir))) {
		if (/^[\w.-]+\.(?:css|svelte|ts|jpg|png|mp4|m4a|webmanifest)$/.test(file))
			source[dir + '/' + file] = load(dir + '/' + file);
	}
}
const packages = [
	'svelte',
	'@lucide/svelte',
	'@hevcjs/core',
	'@hevcjs/mediabunny-plugin',
	'mediabunny',
	'@mediabunny/ac3',
	'@mediabunny/dts',
	'@mediabunny/truehd',
	'fflate',
	'vite',
	'@sveltejs/vite-plugin-svelte',
	'typescript'
];
const dependencies = Object.fromEntries(
	packages.map((name) => [name, JSON.parse(dep(name + '/package.json')).version])
);
source['package.json'] = Buffer.from(
	JSON.stringify(
		{
			name: 'super-video-player',
			private: true,
			type: 'module',
			license: 'MIT',
			scripts: { build: 'node build.mjs' },
			dependencies
		},
		null,
		2
	)
);
const notices = [
	load('LICENSE'),
	dep('@mediabunny/ac3/licenses/ffmpeg/COPYING.LGPLv2.1'),
	dep('@mediabunny/ac3/licenses/ffmpeg/LICENSE.md')
];
for (const pkg of packages.concat(['esm-env', 'clsx'])) {
	const license = ['LICENSE', 'LICENSE.md', 'license', 'LICENSE.txt', 'license.md'].find((f) =>
		existsSync(resolve(modules, pkg, f))
	);
	if (license) notices.push(pkg, dep(pkg + '/' + license));
}
source['NOTICES.txt'] = Buffer.from(notices.join('\n\n'));
write(resolve(watch, 'notices.txt'), source['NOTICES.txt']);
write(resolve(downloads, 'super-video-player.zip'), zipSync(source, { level: 1 }));
for (const file of ['FFmpeg-60a2818f.tar.gz', 'mediabunny-source.tar.gz']) {
	const path = resolve(root, 'vendor-sources', file);
	if (existsSync(path)) copyFileSync(path, resolve(downloads, file));
}

// Offline edition. Authorize only this exact script and stylesheet. No network origins.
const hash = (data) => "'sha256-" + createHash('sha256').update(data).digest('base64') + "'";
const script = read(resolve(watch, 'player.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
const css = read(resolve(watch, 'player.css'), 'utf8');
const policy =
	"default-src 'none'; base-uri 'none'; form-action 'none'; script-src " +
	hash(script) +
	" 'wasm-unsafe-eval'; style-src " +
	hash(css) +
	"; style-src-attr 'unsafe-inline'; worker-src blob:; img-src data: blob:; media-src data: blob:; connect-src blob:";
const binary = read(resolve(watch, 'hevc-decode.wasm'));
const glue = read(resolve(watch, 'hevc-decode.js'), 'utf8');
const worker = read(resolve(watch, 'decode-worker.js'), 'utf8');
// Include the trusted decoder glue in this worker to avoid enabling script-src blob:.
const inlineWorker = glue + '\n' + worker.replace('importScripts(message.wasmUrl);', 'void 0;');
if (inlineWorker.includes('importScripts(message.wasmUrl)'))
	throw Error('Review HEVC worker import');
const offline = [
	'<!doctype html><html lang="en"><head><meta charset="utf-8">',
	'<meta http-equiv="Content-Security-Policy" content="' + policy + '">',
	'<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">',
	'<title>Super Video Player</title><style>',
	css,
	'</style></head><body>',
	'<template id="demo-source">data:video/mp4;base64,',
	load('public/valley.mp4').toString('base64'),
	'</template>',
	'<template id="decode-worker.js">',
	Buffer.from(inlineWorker).toString('base64'),
	'</template>',
	'<template id="hevc-decode.js"></template>',
	'<template id="hevc-decode.wasm">',
	binary.toString('base64'),
	'</template>',
	'<template id="licenses">',
	source['NOTICES.txt'].toString().replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
	'</template>',
	'<div id="player"></div><script>',
	script,
	'</script></body></html>'
].join('');
write(resolve(downloads, 'Super-Video-Player.html'), offline);
