// Limit inputs to a single Blob. In particular, do not resolve playlists or network URLs.
import {
	Input,
	BlobSource,
	MP4,
	QTFF,
	WEBM,
	MATROSKA,
	OGG,
	WAVE,
	FLAC,
	MPEG_TS,
	ADTS,
	MP3,
	AudioBufferSink,
	CanvasSink,
	type InputVideoTrack,
	type InputAudioTrack,
	type WrappedCanvas,
	type WrappedAudioBuffer
} from 'mediabunny';
import { registerAc3Decoder } from '@mediabunny/ac3';
import { registerDtsDecoder } from '@mediabunny/dts';
import { registerTrueHdDecoder } from '@mediabunny/truehd';
import { registerHevcDecoder } from '@hevcjs/mediabunny-plugin';

let hevcInit: Promise<void> | undefined;
let registered = false;
function initHevc() {
	if (!hevcInit) {
		// Static assets from the locked package versions. No file data is executed as code.
		const asset = (path: string) => {
			const template = document.getElementById(path.slice(2)) as HTMLTemplateElement | null;
			if (!template) return new URL(path, location.href).href;
			const bytes = Uint8Array.from(atob(template.content.textContent!.trim()), (ch) =>
				ch.charCodeAt(0)
			);
			return URL.createObjectURL(
				new Blob([bytes], { type: path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' })
			);
		};
		hevcInit = registerHevcDecoder({
			workerUrl: asset('./decode-worker.js'),
			wasmUrl: asset('./hevc-decode.js'),
			wasmBinaryUrl: asset('./hevc-decode.wasm')
		});
	}
	return hevcInit;
}
export const codecName = (codec: string | null) => {
	const names: Record<string, string> = {
		avc: 'H.264',
		hevc: 'HEVC / H.265',
		ac3: 'Dolby Digital',
		eac3: 'Dolby Digital Plus',
		truehd: 'Dolby TrueHD',
		opus: 'Opus',
		vorbis: 'Vorbis',
		av1: 'AV1'
	};
	return codec ? names[codec] || codec.toUpperCase() : 'Unknown';
};
export type AudioInfo = {
	name: string;
	codec: string;
	channels: number;
	rate: number;
	supported: boolean;
};
export type FileInfo = {
	format: string;
	video: string;
	width: number;
	height: number;
	audio: AudioInfo[];
	preferLocal: boolean;
	canUseLocal: boolean;
	primary: number;
};
const language = (code: string) => {
	if (!code || code === 'und') return '';
	try {
		return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code;
	} catch {
		return code;
	}
};
export class MediaFile {
	input: Input;
	video: InputVideoTrack | null = null;
	audio: InputAudioTrack[] = [];
	constructor(file: File) {
		this.input = new Input({
			source: new BlobSource(file, { maxCacheSize: 16 * 1024 * 1024 }),
			formats: [MP4, QTFF, WEBM, MATROSKA, OGG, WAVE, FLAC, MPEG_TS, ADTS, MP3]
		});
	}
	async inspect(): Promise<FileInfo> {
		if (!registered) {
			registerAc3Decoder();
			registerDtsDecoder();
			registerTrueHdDecoder();
			registered = true;
		}
		const format = await this.input.getFormat();
		this.video = await this.input.getPrimaryVideoTrack();
		this.audio = await this.input.getAudioTracks();
		const primaryAudio = await this.input.getPrimaryAudioTrack();
		const primary = Math.max(
			0,
			this.audio.findIndex((a) => a.id === primaryAudio?.id)
		);
		const codec = (await this.video?.getCodec()) ?? null;
		if (codec === 'hevc') await initHevc();
		const audio = await Promise.all(
			this.audio.map(async (track, index) => {
				const lang = language(await track.getLanguageCode());
				const name = await track.getName();
				return {
					name:
						[lang, name !== lang ? name : null].filter(Boolean).join(' · ') ||
						'Track ' + (index + 1),
					codec: (await track.getCodec()) || '',
					channels: await track.getNumberOfChannels(),
					rate: await track.getSampleRate(),
					supported: await track.canDecode().catch(() => false)
				};
			})
		);
		const width = (await this.video?.getDisplayWidth()) ?? 0;
		const height = (await this.video?.getDisplayHeight()) ?? 0;
		const videoOK =
			!this.video ||
			!!(
				width &&
				height &&
				width * height <= 35_000_000 &&
				(await this.video.canDecode().catch(() => false))
			);
		const canUseLocal =
			videoOK &&
			(!!this.video || audio.length > 0) &&
			(!audio.length || audio.some((a) => a.supported));
		const nativeHevc =
			codec === 'hevc' &&
			document.createElement('video').canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"');
		const preferLocal =
			canUseLocal &&
			(format === MPEG_TS ||
				format === MATROSKA ||
				(codec === 'hevc' && !nativeHevc) ||
				['ac3', 'eac3', 'truehd', 'dts'].includes(audio[primary]?.codec));
		return {
			format: format.name,
			video: this.video ? codecName(codec) : '',
			width,
			height,
			audio,
			preferLocal,
			canUseLocal,
			primary
		};
	}
	close() {
		this.input.dispose();
	}
}

type Hooks = {
	tick: (position: number) => void;
	finish: () => void;
	fail: (error: unknown) => void;
	ready: () => void;
};
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// AudioContext time is the master clock. A generation number cancels every outstanding
// read on seek, track changes and shutdown. Never allocate a full-file output buffer.
export class LocalPlayer {
	private context = new AudioContext();
	private gain = this.context.createGain();
	private nodes = new Set<AudioBufferSourceNode>();
	private generation = 0;
	private timer = 0;
	private start = 0;
	private offset = 0;
	private epoch = 0;
	private running = false;
	private video: CanvasSink | null = null;
	private sound: AudioBufferSink | null = null;
	private nextFrames: WrappedCanvas[] = [];
	private releaseReaders = () => {};
	private rate = 1;
	private surface: CanvasRenderingContext2D;
	private closed = false;
	duration = 0;
	constructor(
		private file: MediaFile,
		canvas: HTMLCanvasElement,
		private hooks: Hooks
	) {
		this.surface = canvas.getContext('2d', { alpha: false })!;
		this.gain.connect(this.context.destination);
	}
	async setup(info: FileInfo, track: number) {
		const list = [this.file.video, this.file.audio[track]].filter((t) => t != null);
		const input = this.file.input;
		this.start = await input.getFirstTimestamp(list);
		const end = (await input.getDurationFromMetadata(list)) ?? (await input.computeDuration(list));
		this.duration = end - this.start;
		if (!Number.isFinite(this.duration) || this.duration <= 0) throw Error('Unknown duration');
		if (this.file.video) {
			const scale = Math.min(1, 1920 / Math.max(info.width, info.height));
			const width = Math.max(1, Math.round(info.width * scale)),
				height = Math.max(1, Math.round(info.height * scale));
			this.surface.canvas.width = width;
			this.surface.canvas.height = height;
			this.video = new CanvasSink(this.file.video, { width, height, fit: 'contain', poolSize: 6 });
		}
		if (this.file.audio[track]) this.sound = new AudioBufferSink(this.file.audio[track]);
	}
	volume(value: number) {
		this.gain.gain.value = value;
	}
	private now() {
		return (
			this.offset +
			(this.running ? Math.max(0, this.context.currentTime - this.epoch) * this.rate : 0)
		);
	}
	pause() {
		this.offset = this.now();
		this.running = false;
		this.generation++;
		clearInterval(this.timer);
		this.releaseReaders();
		for (const node of this.nodes) {
			node.onended = null;
			node.stop();
			node.disconnect();
		}
		this.nodes.clear();
		this.nextFrames = [];
	}
	private paint(frame: WrappedCanvas) {
		this.surface.drawImage(frame.canvas, 0, 0);
	}
	private schedule(clip: WrappedAudioBuffer) {
		const t = this.epoch + (clip.timestamp - this.start - this.offset) / this.rate;
		const skip = Math.max(0, (this.context.currentTime - t) * this.rate);
		if (skip >= clip.buffer.duration) return;
		const node = this.context.createBufferSource();
		node.buffer = clip.buffer;
		node.playbackRate.value = this.rate;
		node.connect(this.gain);
		this.nodes.add(node);
		node.onended = () => {
			node.disconnect();
			this.nodes.delete(node);
		};
		node.start(Math.max(t, this.context.currentTime), skip);
	}
	play(position: number, rate: number, play = true) {
		if (this.closed) return;
		this.pause();
		const gen = this.generation;
		this.offset = position;
		this.rate = rate;
		const current = () => gen === this.generation;
		const fail = (e: unknown) => {
			if (current()) {
				this.pause();
				this.hooks.fail(e);
			}
		};
		const prepare = async () => {
			if (play && this.context.state === 'suspended') {
				void this.context.resume().catch(fail);
			}
			const t = this.start + position;
			const frames = this.video?.canvases(t);
			const sounds = play ? this.sound?.buffers(t) : undefined;
			this.releaseReaders = () => {
				void frames?.return().catch(() => {});
				void sounds?.return().catch(() => {});
			};
			const [first, audio] = await Promise.all([frames?.next(), sounds?.next()]);
			if (!current()) return;
			if (first?.value) this.paint(first.value);
			if (frames && !first?.value && position < this.duration - 0.35)
				throw Error('No video frames');
			if (sounds && !audio?.value && position < 0.1) throw Error('No audio frames');
			this.hooks.ready();
			if (!play) {
				this.releaseReaders();
				return;
			}
			if (this.context.state !== 'running') {
				await Promise.race([this.context.resume(), wait(1200)]);
				if (!current()) return;
				if (String(this.context.state) !== 'running') throw Error('Audio permission required');
			}
			this.epoch = this.context.currentTime + 0.08;
			this.running = true;
			if (audio?.value) this.schedule(audio.value);
			const readVideo = async () => {
				if (!frames) return;
				for await (const frame of frames) {
					while (current() && this.nextFrames.length >= 3) await wait(10);
					if (!current()) return;
					this.nextFrames.push(frame);
				}
			};
			const readAudio = async () => {
				if (!sounds) return;
				for await (const clip of sounds) {
					while (current() && clip.timestamp - this.start > this.now() + 0.55 * this.rate)
						await wait(35);
					if (!current()) return;
					this.schedule(clip);
				}
			};
			void readVideo().catch(fail);
			void readAudio().catch(fail);
			let last = -1;
			this.timer = window.setInterval(() => {
				if (!current()) return;
				const at = this.now();
				let frame;
				while (this.nextFrames.length && this.nextFrames[0].timestamp <= this.start + at + 0.007)
					frame = this.nextFrames.shift();
				if (frame) this.paint(frame);
				if (at - last >= 0.065) {
					this.hooks.tick(Math.min(at, this.duration));
					last = at;
				}
				if (at >= this.duration) {
					this.pause();
					this.hooks.finish();
				}
			}, 12);
		};
		void prepare().catch(fail);
	}
	close() {
		this.closed = true;
		this.pause();
		this.gain.disconnect();
		void this.context.close();
	}
}
