<script lang="ts">
	import { onMount } from 'svelte';
	import {
		Play,
		Pause,
		SkipForward,
		SkipBack,
		Volume2,
		Volume1,
		VolumeX,
		Captions,
		Maximize,
		Minimize,
		PictureInPicture2,
		Settings2,
		FolderOpen,
		ListVideo,
		X,
		Plus,
		Film,
		Check,
		Keyboard,
		Repeat1,
		Trash2,
		ChevronRight,
		Upload,
		CircleAlert,
		RotateCcw,
		RotateCw,
		ArrowLeft,
		Subtitles,
		RefreshCw,
		MonitorPlay,
		Info,
		Ellipsis,
		AudioLines,
		FileVideo2,
		Music2,
		Cpu,
		ExternalLink,
		LoaderCircle,
		LibraryBig,
		ArrowUpRight,
		Palette,
		Minus,
		Download,
		Pencil,
		Undo2,
		History
	} from '@lucide/svelte';
	import { time, asVtt, clamp, sampleCues, speeds, isCaption } from '../lib/media';
	import { MediaFile, LocalPlayer, codecName, type FileInfo } from '../lib/decoder';
	import { plainCues, activeCue, replaceDemo } from '../lib/media';
	import Library from '../lib/Library.svelte';
	import { Shelf, fileId, asFile, type Card } from '../lib/shelf.svelte';
	import { Preferences, actions, keyName, palette } from '../lib/prefs.svelte';
	import './player.css';
	import './personal.css';

	type Entry = {
		name: string;
		id?: string;
		delay?: number;
		file?: File;
		captions?: string;
		label?: string;
		position?: number;
		audio?: number;
		decoder?: 'local' | 'native';
	};
	type Panel =
		| 'queue'
		| 'settings'
		| 'speed'
		| 'captions'
		| 'keys'
		| 'about'
		| 'more'
		| 'media'
		| 'looks'
		| 'install'
		| '';
	const demo = (): Entry => ({ name: 'Sunset Valley', captions: sampleCues, label: 'English' });
	let queue = $state<Entry[]>([demo()]);
	let active = $state(0);
	let item = $derived(queue[active]);
	const shelf = new Shelf();
	const prefs = new Preferences();
	let browsing = $state(false),
		library: Library;
	let currentId = $derived(item.id ?? (item.file ? fileId(item.file) : 'demo'));
	let recording = $state(''),
		keyMessage = $state(''),
		keySearch = $state('');
	let installOffer = $state.raw<Event & { prompt: () => Promise<void> }>(),
		cached = $state(false),
		installed = $state(false);
	let played = false;
	let delay = $derived(item.delay ?? 0);
	const defaults = new WeakMap<TextTrackCue, [number, number]>();
	function syncNative() {
		if (!tracks?.track.cues) return;
		for (const cue of Array.from(tracks.track.cues)) {
			if (!defaults.has(cue)) defaults.set(cue, [cue.startTime, cue.endTime]);
			const [start, end] = defaults.get(cue)!;
			cue.startTime = start + delay;
			cue.endTime = end + delay;
		}
	}
	function timing(delta: number) {
		if (!item.captions) {
			notify('Add subtitles first');
			return;
		}
		item.delay =
			delta === 0 ? 0 : Math.max(-60, Math.min(60, Math.round((delay + delta) * 10) / 10));
		syncNative();
		if (!panel) notify('Subtitle timing ' + (delay > 0 ? '+' : '') + delay.toFixed(1) + ' s');
	}
	function makeEntry(card: Card): Entry {
		if (card.id === 'demo') return demo();
		return { name: card.name, id: card.id, file: asFile(card) };
	}
	function choose(cards: Card[], index: number) {
		if (!cards.length) return;
		queue = cards.map(makeEntry);
		browsing = false;
		open(index);
	}
	function toggleLibrary() {
		if (browsing) library.dismiss();
		panel = '';
		recording = '';
		browsing = !browsing;
		wake();
	}
	function remember(at: number) {
		if (prefs.resume && played && duration && !busy && !ended) shelf.mark(currentId, at, duration);
	}
	function resumeMode() {
		prefs.resume = !prefs.resume;
		prefs.persist();
	}
	function openPrefs(which: Panel) {
		recording = '';
		keySearch = '';
		keyMessage = '';
		panel = which;
	}
	function install() {
		if (installOffer) {
			void installOffer.prompt();
			installOffer = undefined;
		}
	}
	function setupPwa() {
		if (!document.querySelector('link[rel=manifest]')) return () => {};
		const offer = (e: Event) => {
			e.preventDefault();
			installOffer = e as Event & { prompt: () => Promise<void> };
		};
		const didInstall = () => {
			installed = true;
			installOffer = undefined;
		};
		window.addEventListener('beforeinstallprompt', offer);
		window.addEventListener('appinstalled', didInstall);
		installed = matchMedia('(display-mode: standalone)').matches;
		if (
			'serviceWorker' in navigator &&
			location.protocol.startsWith('http') &&
			import.meta.env.PROD
		) {
			navigator.serviceWorker
				.register('./sw.js')
				.then(() => navigator.serviceWorker.ready)
				.then(() => (cached = true))
				.catch(() => (cached = false));
		}
		return () => {
			window.removeEventListener('beforeinstallprompt', offer);
			window.removeEventListener('appinstalled', didInstall);
		};
	}
	let player: HTMLVideoElement;
	let container: HTMLElement;
	let canvas: HTMLCanvasElement;
	let media: MediaFile | undefined;
	let local = $state.raw<LocalPlayer>();
	let details = $state.raw<FileInfo>();
	let busy = $state(false),
		selected = $state(0),
		audioOnly = $state(false);
	let loading = 0,
		nativeTried = false,
		localTried = false;
	let cues = $derived(plainCues(item.captions || ''));

	function stopLocal() {
		local?.close();
		local = undefined;
	}
	function complete() {
		playing = false;
		ended = true;
		position = duration;
		item.position = 0;
		if (prefs.resume && played) shelf.mark(currentId, 0, duration);
		played = false;
		if (loop && local) {
			position = 0;
			playback();
		} else if (autoplay && queue[active + 1]) open(active + 1);
	}
	function decodingError(err: unknown) {
		if (!local) return;
		busy = playing = false;
		if (err instanceof Error && err.message === 'Audio permission required') {
			notify('Press play to enable audio');
			return;
		}
		if (!nativeTried && item.decoder !== 'local') {
			stopLocal();
			startNative(true);
			return;
		}
		failure =
			'The selected tracks could not be decoded here. Try another audio track or switch playback mode in Media details.';
	}
	async function startLocal(play: boolean) {
		if (!media || !details || !details.canUseLocal) return;
		releasePreview();
		stopLocal();
		localTried = true;
		busy = true;
		failure = '';
		playing = false;
		const target = media;
		try {
			const engine = (local = new LocalPlayer(media, canvas, {
				tick: (n) => {
					if (!scrubbing) {
						position = n;
						item.position = n;
						remember(n);
					}
				},
				finish: complete,
				fail: decodingError,
				ready: () => {
					busy = false;
				}
			}));
			player.pause();
			player.removeAttribute('src');
			player.load();
			engine.volume(currentVolume);
			await engine.setup(details, selected);
			if (media !== target || local !== engine) return;
			duration = engine.duration;
			position = pendingPosition < duration - 0.15 ? pendingPosition : 0;
			pendingPosition = 0;
			audioOnly = !details.video;
			playing = play;
			if (play) played = true;
			engine.play(position, speed, play);
			wake();
		} catch (e) {
			if (media !== target) return;
			if (!local) {
				busy = false;
				startNative(play);
			} else decodingError(e);
		}
	}
	function startNative(play: boolean) {
		nativeTried = true;
		busy = false;
		player.src = sourceUrl || sample;
		player.volume = volume;
		player.muted = muted;
		player.defaultPlaybackRate = speed;
		player.load();
		if (play) playback();
	}
	function nativeError() {
		if (local || busy || !player.error || !nativeTried) return;
		if (!localTried && details?.canUseLocal && item.decoder !== 'native') {
			pendingPosition = position;
			void startLocal(true);
			return;
		}
		failure = 'The format or codec may be unsupported, or the file may be damaged.';
		playing = false;
	}
	function changePlayback(mode: 'native' | 'local', track = selected) {
		const resume = playing || !!failure;
		const restore = showSubs;
		item.position = position;
		item.decoder = mode;
		item.audio = track;
		open(active, resume, restore);
	}
	async function inspect(file: File, play: boolean, restore: boolean) {
		const token = ++loading;
		const candidate = (media = new MediaFile(file));
		try {
			const info = await candidate.inspect();
			if (token !== loading) return;
			details = info;
			const defaultAudio = info.audio[info.primary]?.supported
				? info.primary
				: Math.max(
						0,
						info.audio.findIndex((t) => t.supported)
					);
			selected = item.audio ?? defaultAudio;
			if (info.canUseLocal && (item.decoder === 'local' || (!item.decoder && info.preferLocal))) {
				await startLocal(play);
			} else startNative(play);
		} catch {
			if (token !== loading) return;
			startNative(play);
		}
		if (token === loading && (restore || showSubs) && item.captions) displayTrack(true);
	}

	let picker: HTMLInputElement;
	let subs: HTMLInputElement;
	let panel = $state<Panel>('');
	let playing = $state(false),
		ended = $state(false),
		full = $state(false),
		hasPip = $state(false);
	let loop = $state(false),
		autoplay = $state(true),
		muted = $state(false),
		showSubs = $state(false);
	let volume = $state(0.75),
		position = $state(0),
		duration = $state(0),
		speed = $state(1);
	let caption = $derived(local && showSubs ? activeCue(cues, position - delay) : '');
	let currentVolume = $derived(muted ? 0 : volume);
	let progress = $derived(duration ? (100 * position) / duration : 0);
	let previewCanvas: HTMLCanvasElement;
	let previewVideo: HTMLVideoElement | undefined;
	let previewTimer: ReturnType<typeof setTimeout>;
	let previewReady = $state(false);
	function releasePreview() {
		clearTimeout(previewTimer);
		if (previewVideo) {
			previewVideo.onseeked = null;
			previewVideo.removeAttribute('src');
			previewVideo.load();
		}
		previewVideo = undefined;
		previewReady = false;
		hover = null;
	}
	function preview(at: number) {
		clearTimeout(previewTimer);
		if (local || audioOnly || !duration || window.innerWidth < 540 || busy || failure) return;
		previewTimer = setTimeout(() => {
			if (hover === null) return;
			if (!previewVideo) {
				const video = (previewVideo = document.createElement('video'));
				video.muted = true;
				video.preload = 'metadata';
				video.playsInline = true;
				video.onseeked = () => {
					if (video !== previewVideo || hover === null || !video.videoWidth) return;
					const ctx = previewCanvas.getContext('2d');
					if (!ctx) return;
					const scale = Math.min(320 / video.videoWidth, 180 / video.videoHeight);
					const w = video.videoWidth * scale,
						h = video.videoHeight * scale;
					ctx.fillStyle = 'black';
					ctx.fillRect(0, 0, 320, 180);
					ctx.drawImage(video, (320 - w) / 2, (180 - h) / 2, w, h);
					previewReady = true;
				};
				video.src = player.src;
			}
			previewVideo.currentTime = Math.max(0.01, Math.min(duration - 0.04, at));
		}, 85);
	}
	let hover = $state<number | null>(null);
	let failure = $state(''),
		message = $state('');
	let idle = $state(false),
		dragging = $state(false);
	let hide = $derived(idle && playing && !panel && !dragging && !failure);
	let noticeTimeout: ReturnType<typeof setTimeout>, idleTimeout: ReturnType<typeof setTimeout>;
	let sourceUrl = '',
		captionUrl = '',
		sample = '';
	let tracks: HTMLTrackElement | undefined;
	let subtitleRead = 0;
	let pendingPosition = 0;
	let clickTimer: ReturnType<typeof setTimeout>;
	let playingBeforeScrub = false,
		scrubbing = $state(false);
	let dragLevel = 0;
	function notify(text: string) {
		message = text;
		clearTimeout(noticeTimeout);
		noticeTimeout = setTimeout(() => (message = ''), 2300);
	}
	function wake() {
		idle = false;
		clearTimeout(idleTimeout);
		idleTimeout = setTimeout(() => {
			if (!scrubbing) idle = true;
		}, 2900);
	}
	function menu(name: Panel) {
		recording = '';
		keySearch = '';
		keyMessage = '';
		panel = panel === name ? '' : name;
		wake();
	}
	function releaseTrack() {
		if (tracks) {
			tracks.onload = tracks.onerror = null;
			tracks.remove();
		}
		tracks = undefined;
		if (captionUrl) URL.revokeObjectURL(captionUrl);
		captionUrl = '';
		showSubs = false;
	}
	function displayTrack(enable: boolean) {
		if (!item.captions) {
			subs.click();
			return;
		}
		if (local) {
			showSubs = enable;
			panel = '';
			return;
		}
		if (!tracks) {
			tracks = document.createElement('track');
			tracks.kind = 'subtitles';
			tracks.label = item.label || 'Subtitles';
			captionUrl = URL.createObjectURL(new Blob([item.captions], { type: 'text/vtt' }));
			tracks.src = captionUrl;
			tracks.onload = syncNative;
			tracks.onerror = () => {
				releaseTrack();
				notify('Unable to read subtitles');
			};
			// eslint-disable-next-line svelte/no-dom-manipulating -- attach only the selected local TextTrack to the video element
			player.append(tracks);
		}
		tracks.track.mode = enable ? 'showing' : 'disabled';
		if (enable) syncNative();
		showSubs = enable;
		panel = '';
	}
	async function loadSub(file: File) {
		// Invalidate older reads even when both files target the same video.
		const read = ++subtitleRead;
		try {
			if (file.size > 8 * 1024 * 1024) throw Error();
			const text = await file.text();
			if (read !== subtitleRead) return;
			const cues = asVtt(text);
			releaseTrack();
			item.captions = cues;
			item.label = file.name;
			item.delay = 0;
			displayTrack(true);
			notify('Subtitles added');
		} catch {
			if (read === subtitleRead) notify('Choose a valid SRT or VTT file under 8 MB');
		}
	}
	function playback() {
		if (failure || busy) return;
		played = true;
		if (local) {
			if (ended || position >= duration - 0.01) position = 0;
			ended = false;
			playing = true;
			local.play(position, speed);
			wake();
			return;
		}
		const token = loading;
		player.play().catch((e: DOMException) => {
			if (token !== loading || local) return;
			if (e.name === 'NotAllowedError') notify('Press play to start');
			else if (e.name !== 'AbortError') nativeError();
		});
		wake();
	}
	function open(index: number, play = true, restore = false) {
		const next = queue[index];
		if (!next) return;
		releasePreview();
		loading++;
		subtitleRead++;
		stopLocal();
		media?.close();
		media = undefined;
		details = undefined;
		audioOnly = false;
		nativeTried = localTried = false;
		busy = !!next.file;
		selected = 0;
		player.pause();
		player.removeAttribute('src');
		player.load();
		releaseTrack();
		active = index;
		failure = '';
		ended = false;
		playing = false;
		position = duration = 0;
		message = '';
		played = false;
		const saved = prefs.resume ? shelf.progress[currentId] : undefined;
		pendingPosition = next.position ?? saved?.at ?? (next.file ? 0 : 6);
		if (saved && !next.position && saved.at > 1 && next.file)
			notify('Resumed at ' + time(saved.at));
		panel = '';
		wake();
		if (sourceUrl) URL.revokeObjectURL(sourceUrl);
		sourceUrl = next.file ? URL.createObjectURL(next.file) : '';
		if (next.file) void inspect(next.file, play, restore);
		else startNative(play);
	}
	function metadata() {
		if (local || busy) return;
		audioOnly = !player.videoWidth;
		if (audioOnly && details?.video) {
			if (!localTried && details.canUseLocal && item.decoder !== 'native') {
				void startLocal(true);
				return;
			}
			player.pause();
			failure =
				'This browser opened the audio but could not decode the ' +
				details.video +
				' picture. Try a current browser with WebCodecs support.';
			return;
		}
		duration = Number.isFinite(player.duration) ? player.duration : 0;
		if (duration && pendingPosition > 0 && pendingPosition < duration - 0.2)
			player.currentTime = pendingPosition;
		pendingPosition = 0;
		player.playbackRate = speed;
	}
	function updateTime() {
		if (scrubbing || local || busy || !player.currentSrc) return;
		position = player.currentTime || 0;
		if (item) item.position = position;
		remember(position);
	}
	function add(files: File[]) {
		const caption = files.find((f) => isCaption(f.name));
		const media = files.filter((f) => !isCaption(f.name));
		if (media.length) {
			shelf.session(media);
			browsing = false;
			const replace = replaceDemo(queue.length, !!item.file);
			const append = panel === 'queue' && !replace;
			const entries = media.map((file) => ({ file, name: file.name }));
			if (replace) queue = [];
			const first = queue.length;
			queue.push(...entries);
			if (!append || caption) open(first);
			else notify('Added to queue');
		}
		if (caption) void loadSub(caption);
	}
	function pick(input: HTMLInputElement) {
		add(Array.from(input.files ?? []));
		input.value = '';
	}
	function remove(index: number) {
		if (queue.length === 1) {
			queue = [demo()];
			open(0, false);
			return;
		}
		queue.splice(index, 1);
		if (index === active) open(Math.min(index, queue.length - 1), playing);
		else if (index < active) active--;
	}
	function toggle() {
		if (panel) {
			panel = '';
			return;
		}
		if (failure) {
			picker.click();
			return;
		}
		if (busy) return;
		if (local && playing) {
			local.pause();
			playing = false;
			return;
		}
		if (player.paused) playback();
		else player.pause();
	}
	function seek(n: number) {
		if (!duration) return;
		position = clamp(n, duration);
		if (local) {
			item.position = position;
			if (!scrubbing) local.play(position, speed, playing);
		} else player.currentTime = position;
		ended = false;
		played = true;
		remember(position);
		wake();
	}
	function scrubStart() {
		playingBeforeScrub = playing;
		scrubbing = true;
		if (local) {
			local.pause();
			playing = false;
			return;
		}
		player.pause();
	}
	function scrubEnd() {
		if (!scrubbing) return;
		scrubbing = false;
		if (playingBeforeScrub) playback();
		else local?.play(position, speed, false);
		wake();
	}
	function loudness(n: number) {
		volume = clamp(n);
		muted = volume === 0;
		player.volume = volume;
		player.muted = muted;
		local?.volume(currentVolume);
	}
	function mute() {
		if (!volume) {
			loudness(0.75);
			return;
		}
		muted = !muted;
		player.muted = muted;
		local?.volume(currentVolume);
	}
	function rate(n: number) {
		player.playbackRate = speed = n;
		if (playing) local?.play(position, speed);
		panel = '';
		notify(n + '× speed');
	}
	async function fullscreen() {
		try {
			if (document.fullscreenElement) await document.exitFullscreen();
			else if (container.requestFullscreen) await container.requestFullscreen();
			else
				(
					player as HTMLVideoElement & { webkitEnterFullscreen: () => void }
				).webkitEnterFullscreen();
		} catch {
			notify('Fullscreen unavailable here');
		}
	}
	async function pip() {
		try {
			if (document.pictureInPictureElement) await document.exitPictureInPicture();
			else await player.requestPictureInPicture();
		} catch {
			notify('Picture-in-picture unavailable for this video');
		}
	}
	function onKey(e: KeyboardEvent) {
		if (e.isComposing) return;
		const pressed = e.key.toLowerCase();
		if (panel === 'keys' && recording) {
			if (e.key === 'Tab' || e.repeat) return;
			e.preventDefault();
			if (pressed === 'escape') {
				recording = '';
				keyMessage = '';
				return;
			}
			if (
				e.altKey ||
				e.ctrlKey ||
				e.metaKey ||
				!(pressed.length === 1 || pressed.startsWith('arrow'))
			) {
				keyMessage = 'Use a letter, number, symbol, space or arrow.';
				return;
			}
			keyMessage = prefs.rebind(recording, pressed);
			if (!keyMessage) recording = '';
			return;
		}
		if (e.altKey || e.ctrlKey || e.metaKey) return;
		if (pressed === 'escape') {
			if (panel) panel = '';
			else if (browsing && !library.dismiss()) toggleLibrary();
			return;
		}
		if (
			e.target instanceof HTMLInputElement &&
			(e.target.type !== 'range' || pressed.startsWith('arrow'))
		)
			return;
		if (
			e.target instanceof HTMLButtonElement &&
			['Enter', ' '].includes(e.key) &&
			e.target.matches(':focus-visible')
		)
			return;
		wake();
		switch (prefs.action(pressed)) {
			case 'b':
				toggleLibrary();
				break;
			case 'g':
				timing(-0.1);
				break;
			case 'h':
				timing(0.1);
				break;
			case ' ':
				toggle();
				break;
			case 'arrowleft':
				seek(position - 10);
				break;
			case 'arrowright':
				seek(position + 10);
				break;
			case 'arrowup':
				loudness(currentVolume + 0.05);
				break;
			case 'arrowdown':
				loudness(currentVolume - 0.05);
				break;
			case 'm':
				mute();
				break;
			case 'f':
				browsing = false;
				void fullscreen();
				break;
			case 'o':
				picker.click();
				break;
			case 'i':
				menu('media');
				break;
			case 'q':
				menu('queue');
				break;
			case '?':
				menu('keys');
				break;
			case 'c':
				displayTrack(!showSubs);
				break;
			case '[':
				rate(speeds[Math.max(0, speeds.indexOf(speed) - 1)]);
				break;
			case ']':
				rate(speeds[Math.min(speeds.length - 1, speeds.indexOf(speed) + 1)]);
				break;
			default:
				return;
		}
		e.preventDefault();
	}
	function drop(e: DragEvent) {
		e.preventDefault();
		dragLevel = 0;
		dragging = false;
		if (e.dataTransfer?.files.length) add(Array.from(e.dataTransfer.files));
	}
	function surfaceClick(e: MouseEvent) {
		if (panel) {
			panel = '';
			return;
		}
		if (e.detail === 0) {
			toggle();
			return;
		}
		clearTimeout(clickTimer);
		if (e.detail === 2) {
			void fullscreen();
			return;
		}
		clickTimer = setTimeout(toggle, 225);
	}
	onMount(() => {
		sample = (
			document.querySelector('#demo-source') as HTMLTemplateElement
		).content.textContent!.trim();
		const cleanupPrefs = prefs.init(),
			cleanupPwa = setupPwa();
		shelf.init();
		browsing = new URLSearchParams(location.search).has('library');
		const flush = () => {
			if (prefs.resume) shelf.flush();
		};
		const background = () => {
			if (document.hidden) flush();
		};
		document.addEventListener('visibilitychange', background);
		window.addEventListener('pagehide', flush);
		hasPip = !!document.pictureInPictureEnabled;
		open(0, false);
		const change = () => {
			full = !!document.fullscreenElement;
			wake();
		};
		document.addEventListener('fullscreenchange', change);
		return () => {
			flush();
			document.removeEventListener('visibilitychange', background);
			window.removeEventListener('pagehide', flush);
			cleanupPrefs();
			cleanupPwa();
			document.removeEventListener('fullscreenchange', change);
			clearTimeout(noticeTimeout);
			clearTimeout(idleTimeout);
			clearTimeout(clickTimer);
			releasePreview();
			loading++;
			subtitleRead++;
			stopLocal();
			media?.close();
			player.pause();
			releaseTrack();
			if (sourceUrl) URL.revokeObjectURL(sourceUrl);
		};
	});
</script>

<svelte:head>
	<title>Super Video Player</title><meta
		name="description"
		content="A simple, open-source local video player. Open a file, add subtitles and watch in your browser."
	/>
</svelte:head>
<svelte:window
	onkeydown={onKey}
	onpointermove={wake}
	onpointerdown={wake}
	onpointerup={scrubEnd}
	onpointercancel={scrubEnd}
	ondragover={(e) => e.preventDefault()}
	ondrop={drop}
	ondragenter={(e) => {
		if (e.dataTransfer?.types.includes('Files')) {
			dragLevel++;
			dragging = true;
		}
	}}
	ondragleave={() => {
		dragLevel = Math.max(0, dragLevel - 1);
		if (!dragLevel) dragging = false;
	}}
/>

<main
	bind:this={container}
	class:in-library={browsing}
	class:light={prefs.light}
	style:--accent={prefs.accent}
	class:hide={hide && !browsing}
	class:full
>
	<input
		hidden
		type="file"
		multiple
		accept="video/*,audio/*,.mkv,.mov,.m4v,.webm,.ogg,.avi,.mp4,.ts,.m2ts,.mka,.flac,.opus,.aac,.wav,.m4a"
		bind:this={picker}
		onchange={() => pick(picker)}
	/>
	<input hidden type="file" accept=".srt,.vtt" bind:this={subs} onchange={() => pick(subs)} />
	<header>
		<a
			class="brand"
			href={document.querySelector('link[rel=manifest]')
				? '/player'
				: 'https://superwebkit.com/player'}
			aria-label="Super Video Player home"
		>
			<svg width="35" height="35" viewBox="0 0 38 38" aria-hidden="true">
				<path
					d="M7 8Q7 3 12 5.6L32 17Q35.5 19 32 21L12 32.4Q7 35 7 30Z"
					stroke="currentColor"
					stroke-width="4.7"
					stroke-linejoin="round"
					fill="none"
				/>
				<path
					d="M14 14.9Q14 13.3 15.6 14.2L22.5 18.2Q24 19 22.5 19.8L15.6 23.8Q14 24.7 14 23.1Z"
					fill="currentColor"
				/>
			</svg><span>Super Video Player</span>
		</a>
		<span class="rule"></span>
		<div class="title" title={item.name}>{item.name}</div>
		{#if !item.file}<span class="demo">Demo</span>{/if}
		<div class="fill"></div>
		<button
			class="open"
			class:hide-open={browsing}
			aria-label="Open files"
			title="Open files ({keyName(prefs.key('o'))}) or drop them anywhere"
			onclick={() => {
				panel = '';
				picker.click();
			}}
		>
			<FolderOpen /><span>Open files</span>
		</button>
		<button
			class="library-toggle"
			class:selected={browsing}
			aria-label={browsing ? 'Player' : 'Library'}
			title={browsing ? 'Player' : 'Library'}
			onclick={toggleLibrary}
		>
			{#if browsing}<MonitorPlay /><span>Player</span>{:else}<LibraryBig /><span>Library</span>{/if}
		</button>
		<span class="rule right"></span>
		<button
			aria-label="Queue"
			class:selected={panel === 'queue'}
			title="Queue ({keyName(prefs.key('q'))})"
			onclick={() => menu('queue')}
		>
			<ListVideo /><span class="queue-label">Queue</span>
		</button>
		<button
			aria-label="Settings"
			class:selected={panel === 'settings'}
			title="Settings"
			onclick={() => menu('settings')}
		>
			<Settings2 />
		</button>
	</header>
	<Library
		bind:this={library}
		{shelf}
		{prefs}
		active={currentId}
		{choose}
		enqueue={(card) => queue.push(makeEntry(card))}
		visible={browsing}
		backToPlayer={toggleLibrary}
	/>
	{#if browsing}
		<div class="mini-dock">
			<div class="mini-track"><div style:width={progress + '%'}></div></div>
			<div class="mini-info">
				<button
					title={playing ? 'Pause' : 'Play'}
					aria-label={playing ? 'Pause' : 'Play'}
					onclick={toggle}
				>
					{#if playing}<Pause />{:else}<Play />{/if}
				</button>
				<button class="title" title={item.name} onclick={toggleLibrary}>{item.name}</button>
				<button aria-label="Show queue" onclick={() => menu('queue')}><ListVideo /></button>
			</div>
		</div>
	{/if}
	<section class="screen" aria-label="Video">
		{#if browsing}<button
				class="mini-expand"
				aria-label="Expand player"
				title="Expand player"
				onclick={toggleLibrary}
			>
				<ArrowUpRight />
			</button>{/if}

		<video
			bind:this={player}
			playsinline
			preload="auto"
			{loop}
			class:demo-video={!item.file}
			class:concealed={!!local || busy}
			onloadedmetadata={metadata}
			ontimeupdate={updateTime}
			onplay={() => {
				if (local || busy) return;
				playing = true;
				played = true;
				ended = false;
				wake();
			}}
			onpause={() => {
				if (!local && !busy) playing = false;
			}}
			onended={() => {
				if (!local && !busy) complete();
			}}
			onerror={nativeError}
		></video>
		<canvas class="decoded" bind:this={canvas} class:concealed={!local || audioOnly}></canvas>
		{#if audioOnly && !failure && !busy}
			<div class="music">
				<div class="album"><Music2 /></div>
				<h2>{item.name}</h2>
				{#if details?.audio[selected]}<p>
						{codecName(details.audio[selected].codec)} · {details.audio[selected].rate / 1000} kHz
					</p>{/if}
			</div>
		{/if}
		{#if caption}<div class="caption"><span>{caption}</span></div>{/if}
		{#if busy}
			<div class="preparing"><LoaderCircle />Opening media…</div>
		{:else if failure}
			<div class="failed">
				<CircleAlert size={32} />
				<h2>Couldn’t play this video</h2>
				<p>{failure}</p>
				{#if details}<button onclick={() => menu('media')}><FileVideo2 />Media details</button>{/if}
				<button class="open" onclick={() => picker.click()}><FolderOpen />Choose a file</button>
			</div>
		{:else}
			<button
				class="surface"
				tabindex="-1"
				aria-label={playing ? 'Pause video' : 'Play video'}
				onclick={surfaceClick}
			>
				{#if !playing && !panel && !scrubbing}
					<span class="bigplay">
						{#if ended}<RefreshCw />{:else}<Play fill="currentColor" />{/if}
					</span>
				{/if}
			</button>
		{/if}
		{#if message}<div role="status" class="notice">{message}</div>{/if}
	</section>
	<footer>
		<div class="timeline" style:--level={progress + '%'}>
			<output
				class:thumb={previewReady}
				hidden={hover === null || !duration}
				style:left={'clamp(86px, ' + (hover ?? 0) * 100 + '%, 100% - 86px)'}
			>
				<canvas bind:this={previewCanvas} hidden={!previewReady} width="320" height="180"></canvas>
				{time((hover ?? 0) * duration)}
			</output>
			<input
				type="range"
				aria-label="Seek"
				min="0"
				max={duration || 1}
				step="0.01"
				value={position}
				aria-valuetext={time(position)}
				disabled={!duration}
				onpointerdown={scrubStart}
				onpointermove={(e) => {
					const r = e.currentTarget.getBoundingClientRect();
					hover = clamp((e.clientX - r.left) / r.width);
					preview(duration * hover);
				}}
				onpointerleave={releasePreview}
				oninput={(e) => seek(+e.currentTarget.value)}
			/>
		</div>
		<div class="transport">
			{#if queue.length > 1}<button
					class="skip"
					disabled={!active}
					aria-label="Previous video"
					title="Previous video"
					onclick={() => open(active - 1)}
				>
					<SkipBack fill="currentColor" />
				</button>{/if}
			<button
				class="primary"
				aria-label={playing ? 'Pause' : 'Play'}
				title="Play / Pause ({keyName(prefs.key(' '))})"
				onclick={toggle}
			>
				{#if playing}<Pause fill="currentColor" />{:else if ended}<RefreshCw />{:else}<Play
						fill="currentColor"
					/>{/if}
			</button>
			<button
				class="jump"
				aria-label="Back 10 seconds"
				title="Back 10 seconds ({keyName(prefs.key('arrowleft'))})"
				onclick={() => seek(position - 10)}
			>
				<RotateCcw /><span>10</span>
			</button>
			<button
				class="jump"
				aria-label="Forward 10 seconds"
				title="Forward 10 seconds ({keyName(prefs.key('arrowright'))})"
				onclick={() => seek(position + 10)}
			>
				<RotateCw /><span>10</span>
			</button>
			{#if queue.length > 1}<button
					class="skip"
					disabled={active === queue.length - 1}
					aria-label="Next video"
					title="Next video"
					onclick={() => open(active + 1)}
				>
					<SkipForward fill="currentColor" />
				</button>{/if}
			<span class="rule audio"></span>
			<button
				class="sound"
				title="Mute ({keyName(prefs.key('m'))})"
				aria-label={currentVolume ? 'Mute' : 'Unmute'}
				onclick={mute}
			>
				{#if !currentVolume}<VolumeX />{:else if volume < 0.5}<Volume1 />{:else}<Volume2 />{/if}
			</button>
			<div class="volume" style:--level={currentVolume * 100 + '%'}>
				<input
					type="range"
					aria-label="Volume"
					min="0"
					max="1"
					step=".01"
					value={currentVolume}
					oninput={(e) => loudness(+e.currentTarget.value)}
				/>
			</div>
			<div class="clock">{time(position)} <i>/</i> <span>{time(duration)}</span></div>
			<div class="fill"></div>
			{#if item.file}<button
					class="extra media-button"
					class:selected={panel === 'media'}
					title="Media details and audio tracks ({keyName(prefs.key('i'))})"
					aria-label="Media details"
					onclick={() => menu('media')}
				>
					<AudioLines />
				</button>{/if}
			<button
				class="speed extra"
				aria-label="Playback speed"
				class:selected={panel === 'speed'}
				title="Playback speed"
				onclick={() => menu('speed')}
			>
				{speed}×
			</button>
			<button
				class="extra"
				class:selected={showSubs || panel === 'captions'}
				aria-label="Subtitles"
				title="Subtitles ({keyName(prefs.key('c'))})"
				onclick={() => menu('captions')}
			>
				<Captions />
			</button>
			{#if hasPip && !local && !audioOnly}<button
					class="extra"
					title="Picture-in-picture"
					aria-label="Picture-in-picture"
					onclick={pip}
				>
					<PictureInPicture2 />
				</button>{/if}
			<button class="mobile" aria-label="More controls" onclick={() => menu('more')}>
				<Ellipsis />
			</button>
			<button
				aria-label={full ? 'Exit fullscreen' : 'Fullscreen'}
				title="Fullscreen ({keyName(prefs.key('f'))})"
				onclick={fullscreen}
			>
				{#if full}<Minimize />{:else}<Maximize />{/if}
			</button>
		</div>
	</footer>
	{#if panel}
		<button aria-label="Close panel" class="scrim" tabindex="-1" onclick={() => (panel = '')}
		></button>
		<aside
			class:bottom={['captions', 'more', 'speed'].includes(panel)}
			class:queue={panel === 'queue'}
			class:wide-keys={panel === 'keys'}
			class:looks={panel === 'looks'}
		>
			<div class="heading">
				{#if ['keys', 'about', 'install', 'looks'].includes(panel)}<button
						aria-label="Back"
						onclick={() => menu('settings')}
					>
						<ArrowLeft />
					</button>{/if}
				<h2>
					{{
						queue: 'Queue',
						settings: 'Settings',
						speed: 'Playback speed',
						captions: 'Subtitles',
						keys: 'Keyboard shortcuts',
						more: 'Controls',
						media: 'Media details',
						about: 'About Super Video Player',
						looks: 'Appearance',
						install: 'Install Super Video Player'
					}[panel]}
				</h2>
				{#if panel === 'queue'}<small>{queue.length}</small>{/if}
				<div class="fill"></div>
				<button aria-label="Close" onclick={() => (panel = '')}><X /></button>
			</div>
			{#if panel === 'queue'}
				<div class="items">
					{#each queue as entry, i (entry)}
						<div class="entry" class:current={i === active}>
							<button
								onclick={() => {
									if (active === i) {
										panel = '';
										toggle();
									} else open(i);
								}}
							>
								{#if i === active}<MonitorPlay />{:else}<Film />{/if}
								<span title={entry.name}>{entry.name}</span>
							</button>
							{#if entry.file}<button aria-label={'Remove ' + entry.name} onclick={() => remove(i)}>
									<Trash2 />
								</button>{/if}
						</div>
					{/each}
				</div>
				<button class="row add" onclick={() => picker.click()}><Plus />Add files</button>
				{#if item.file}<button
						class="row"
						onclick={() => {
							queue = [demo()];
							open(0, false);
						}}
					>
						<RefreshCw />Return to demo
					</button>{/if}
			{:else if panel === 'media'}
				<section class="media-info">
					<div class="media-title"><FileVideo2 /><strong>{item.name}</strong></div>
					<dl>
						{#if item.file}<dt>Size</dt>
							<dd>
								{(item.file.size / 1048576).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB
							</dd>{/if}
						<dt>Duration</dt>
						<dd>{time(duration)}</dd>
						{#if details}
							<dt>Format</dt>
							<dd>{details.format}</dd>
							{#if details.video}<dt>Video</dt>
								<dd>{details.video}</dd>
								<dt>Resolution</dt>
								<dd>{details.width} × {details.height}</dd>{/if}
						{:else if !item.file}
							<dt>Video</dt>
							<dd>MP4 · H.264</dd>
							<dt>Resolution</dt>
							<dd>1920 × 1080</dd>
							<dt>Audio</dt>
							<dd>AAC</dd>
						{/if}
						<dt>Playback</dt>
						<dd>{local ? 'Built-in decoder' : 'Browser'}</dd>
					</dl>
					{#if details?.audio?.length}
						<h3>Audio tracks</h3>
						{#each details.audio as audio, i (i)}
							{@const current = i === (local ? selected : details.primary)}
							<button
								class="row track"
								class:selected={current}
								disabled={!current && (!audio.supported || !details.canUseLocal)}
								onclick={() => {
									if (current) panel = '';
									else changePlayback('local', i);
								}}
							>
								<AudioLines /><span>
									{audio.name}<small>
										{codecName(audio.codec)} · {audio.channels} ch · {audio.rate / 1000} kHz
									</small>
								</span>
								{#if current}<Check />{/if}
							</button>
						{/each}
					{/if}
					{#if details?.canUseLocal}
						<h3>Compatibility</h3>
						<button
							class="row"
							onclick={() =>
								changePlayback(local ? 'native' : 'local', local ? details?.primary : selected)}
						>
							<Cpu />Use {local ? 'browser playback' : 'Built-in decoder'}
						</button>
						<p>Try switching if picture or sound is missing. Both modes run on this device.</p>
					{/if}
				</section>
			{:else if panel === 'settings'}
				<button class="row" onclick={() => openPrefs('looks')}>
					<Palette />Appearance<span class="fill"></span><ChevronRight />
				</button>
				<button class="row" role="switch" aria-checked={prefs.resume} onclick={resumeMode}>
					<History />Remember position<span class="fill"></span><span
						class="switch"
						class:on={prefs.resume}
					></span>
				</button>
				<button class="row" onclick={() => menu('media')}>
					<FileVideo2 />Media details<span class="fill"></span><ChevronRight />
				</button>
				<button
					class="row"
					role="switch"
					aria-checked={autoplay}
					onclick={() => (autoplay = !autoplay)}
				>
					<SkipForward />Play next automatically<span class="fill"></span><span
						class="switch"
						class:on={autoplay}
					></span>
				</button>
				<button class="row" role="switch" aria-checked={loop} onclick={() => (loop = !loop)}>
					<Repeat1 />Loop current video<span class="fill"></span><span
						class="switch"
						class:on={loop}
					></span>
				</button>
				<button class="row" onclick={() => menu('keys')}>
					<Keyboard />Keyboard shortcuts<span class="fill"></span><ChevronRight />
				</button>
				<button class="row" onclick={() => openPrefs('install')}>
					<Download />Install Super Video Player<span class="fill"></span><ChevronRight />
				</button>
				<button class="row" onclick={() => menu('about')}>
					<Info />About Super Video Player<span class="fill"></span><ChevronRight />
				</button>
			{:else if panel === 'looks'}
				<div class="appearance">
					<h3>Theme</h3>
					<div class="themes">
						{#each ['Light', 'Dark', 'System'] as mode (mode)}
							<button
								class:chosen={prefs.theme === mode}
								aria-pressed={prefs.theme === mode}
								onclick={() => {
									prefs.theme = mode;
									prefs.persist();
								}}
							>
								<span class={'swatch ' + mode}></span>{mode}
							</button>
						{/each}
					</div>
					<h3>Accent color</h3>
					<div class="colors">
						{#each palette as choice, i (choice[0])}
							<button
								aria-pressed={prefs.color === i}
								aria-label={choice[0]}
								title={choice[0]}
								style:--swatch={choice[prefs.light ? 2 : 1]}
								onclick={() => {
									prefs.color = i;
									prefs.persist();
								}}
							>
								<span></span>
							</button>
						{/each}
					</div>
				</div>
			{:else if panel === 'install'}
				<div class="about">
					<p>
						<strong>
							{installed
								? 'Installed'
								: cached
									? 'Ready for offline playback'
									: 'Super Video Player for your desktop or phone'}
						</strong>
					</p>
					{#if !installed}
						{#if installOffer}<button class="row add" onclick={install}>
								<Download />Install app
							</button>
						{:else}<p>
								Open the hosted player in its own tab over HTTPS. In Chrome or Edge, choose Install
								Super Video Player from the address bar or browser menu. On iPhone or iPad, use
								Safari’s Share menu and Add to Home Screen.
							</p>{/if}
					{/if}
					<p>
						Browser support varies. Files you add to the library are stored on this device. Clearing
						site data also removes these copies.
					</p>
				</div>
			{:else if panel === 'keys'}
				<div class="key-panel">
					<input
						class="keysearch"
						type="search"
						aria-label="Search shortcuts"
						placeholder="Search keyboard shortcuts"
						bind:value={keySearch}
					/>
					{#each actions.filter(([label]) => label
							.toLowerCase()
							.includes(keySearch.toLowerCase())) as [label, id] (id)}
						<button
							class="row"
							aria-label={'Change ' + label}
							class:selected={recording === id}
							onclick={() => {
								recording = recording === id ? '' : id;
								keyMessage = '';
							}}
						>
							{label}<span class="fill"></span><kbd>
								{recording === id ? 'Press a key' : keyName(prefs.key(id))}
							</kbd><Pencil />
						</button>
					{/each}
					<div class="key-bottom">
						{#if recording}<p role="status">
								{keyMessage || 'Press a new key or Escape to cancel.'}
							</p>{/if}
						<button
							class="row"
							onclick={() => {
								prefs.keys = {};
								prefs.persist();
								recording = '';
								keyMessage = '';
							}}
						>
							<Undo2 />Restore defaults
						</button>
					</div>
				</div>
			{:else if panel === 'about'}
				<div class="about">
					<p><strong>Super Video Player 0.3</strong> · Open-source video player</p>
					<p>
						Drop files here or use Open files. Media stays on this device. The queue clears when you
						close the page. Library copies and preferences stay in this browser.
					</p>
					<p>
						<a
							href="https://github.com/manicaresin/super-video-player"
							target="_blank"
							rel="noreferrer">Source code <ExternalLink /></a
						>
						<a class="credit" href="https://www.juxtopposed.com/" target="_blank" rel="noreferrer">
							Design inspiration by Juxtopposed <ExternalLink />
						</a>
						<a href="https://youtu.be/ERFeOgqk324" target="_blank" rel="noreferrer">
							VLC redesign video
						</a>
						and
						<a
							href="https://www.figma.com/design/MnuguG82I1iuQcFBdPbmIK/VLC-Redesign--Community-?node-id=8002-14783"
							target="_blank"
							rel="noreferrer"
						>
							community concept
						</a>. Original demo and logo. Icons by Lucide.
					</p>
					<p>
						Playback powered by your browser, Mediabunny, FFmpeg and hevc.js. <a
							href="https://github.com/Vanilagy/mediabunny"
							target="_blank"
							rel="noreferrer"
						>
							Decoder source
						</a>.
					</p>
				</div>
			{:else if panel === 'more'}
				<button class="row" onclick={() => menu('media')}><FileVideo2 />Media details</button>
				<button class="row" onclick={() => menu('speed')}>
					Speed<span class="fill"></span>{speed}×<ChevronRight />
				</button>
				<button class="row" onclick={() => menu('captions')}><Captions />Subtitles</button>
				{#if hasPip && !local && !audioOnly}<button
						class="row"
						onclick={() => {
							panel = '';
							void pip();
						}}
					>
						<PictureInPicture2 />Picture-in-picture
					</button>{/if}
				<button class="row" onclick={mute}>{currentVolume ? 'Mute' : 'Unmute'}</button>
			{:else if panel === 'speed'}
				{#each speeds as n (n)}<button
						class="row"
						class:selected={n === speed}
						onclick={() => rate(n)}
					>
						{n === 1 ? 'Normal' : n + '×'}<span class="fill"></span>{#if n === speed}<Check />{/if}
					</button>{/each}
			{:else if panel === 'captions'}
				{#if item.captions}
					<button class="row" onclick={() => displayTrack(false)}>
						Off<span class="fill"></span>{#if !showSubs}<Check />{/if}
					</button>
					<button class="row" onclick={() => displayTrack(true)}>
						<Subtitles /><span class="title">{item.label}</span><span class="fill"
						></span>{#if showSubs}<Check />{/if}
					</button>
				{/if}
				{#if item.captions}
					<div class="timing">
						<div>
							<span>Subtitle timing</span><button
								aria-label="Reset timing"
								title="Reset timing"
								onclick={() => timing(0)}
							>
								<RotateCcw />
							</button>
						</div>
						<div>
							<button aria-label="Earlier" title="Earlier" onclick={() => timing(-0.1)}>
								<Minus />
							</button><strong>{delay > 0 ? '+' : ''}{delay.toFixed(1)} s</strong><button
								aria-label="Later"
								title="Later"
								onclick={() => timing(0.1)}
							>
								<Plus />
							</button>
						</div>
						<div><small>Earlier</small><small>Later</small></div>
					</div>
				{/if}
				<button class="row add" onclick={() => subs.click()}>
					<Plus />Add subtitles (.srt, .vtt)
				</button>
			{/if}
		</aside>
	{/if}
	{#if dragging}<div class="drop"><Upload size={36} />Drop videos or subtitles here</div>{/if}
</main>
