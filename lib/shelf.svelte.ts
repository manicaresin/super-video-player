import { SvelteSet } from 'svelte/reactivity';
import { clips } from './collection-assets.js';
import { read, save } from './prefs.svelte';
import { MediaFile } from './decoder';
import { CanvasSink } from 'mediabunny';
export type Card = {
	id: string;
	name: string;
	audio: boolean;
	duration: number;
	poster?: string;
	folder: string;
	added: number;
	saved?: boolean;
	example?: boolean;
	file?: File;
};
export type Playlist = { id: string; name: string; ids: string[] };
export type Progress = { at: number; length: number; date: number };
const labels = [
	'Sunset Valley',
	'Aurora Ridge',
	'Drifting Sands',
	'Cape Meridian',
	'After Hours',
	'Daybreak',
	'Still Water',
	'Soft Focus'
];
const sampleData: Record<string, string> = clips;
export const samples: Card[] = labels.map((name, i) => ({
	id: i ? 'clip' + i : 'demo',
	name,
	audio: i > 4,
	duration: [30, 12, 10, 14, 9, 22, 26, 30][i],
	folder: '',
	added: -i,
	example: true,
	poster: i <= 4 ? 'data:image/jpeg;base64,' + sampleData[(i ? i - 1 : 'demo') + '.jpg'] : undefined
}));
export function asFile(card: Card) {
	if (!card.example || card.id === 'demo') return card.file;
	const i = Number(card.id.slice(4));
	const path = card.audio ? 'a' + (i - 5) + '.m4a' : i - 1 + '.mp4';
	const data = Uint8Array.from(atob(sampleData[path]), (c) => c.charCodeAt(0));
	return new File([data], card.name + (card.audio ? '.m4a' : '.mp4'), {
		type: card.audio ? 'audio/mp4' : 'video/mp4',
		lastModified: 1
	});
}
export function fileId(file: File) {
	let a = 5381,
		b = 17;
	for (const c of file.name + '|' + file.size + '|' + file.lastModified) {
		a = Math.imul(a, 33) ^ c.charCodeAt(0);
		b = (Math.imul(b, 37) + c.charCodeAt(0)) | 0;
	}
	return 'f' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}
let database: Promise<IDBDatabase> | undefined;
function db() {
	return (database ??= new Promise((resolve, reject) => {
		// eslint-disable-next-line no-restricted-globals -- offline library copies explicitly added by the viewer
		const request = indexedDB.open('super-player.media', 1);
		request.onupgradeneeded = () => request.result.createObjectStore('media', { keyPath: 'id' });
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	}));
}
async function transaction<T>(
	mode: IDBTransactionMode,
	fn: (store: IDBObjectStore) => IDBRequest<T>
) {
	const connection = await db();
	return new Promise<T>((resolve, reject) => {
		const tx = connection.transaction('media', mode);
		const result = fn(tx.objectStore('media'));
		tx.oncomplete = () => resolve(result.result);
		tx.onabort = tx.onerror = () => reject(tx.error);
	});
}
async function describe(card: Card) {
	if (!card.file) return {};
	const probe = new MediaFile(card.file);
	try {
		const info = await probe.inspect();
		const duration = (await probe.input.getDurationFromMetadata()) ?? 0;
		const result: Partial<Card> = { audio: !info.video, duration };
		if (
			probe.video &&
			info.width > 0 &&
			info.height > 0 &&
			info.width * info.height <= 35_000_000
		) {
			const sink = new CanvasSink(probe.video, {
				width: 448,
				height: 252,
				fit: 'cover',
				poolSize: 1
			});
			const start = await probe.video.getFirstTimestamp();
			const frame = await sink.getCanvas(
				start + Math.min(6, Math.max(0.1, (duration - start) * 0.22))
			);
			if (frame) {
				const shot = document.createElement('canvas');
				shot.width = 448;
				shot.height = 252;
				shot.getContext('2d')?.drawImage(frame.canvas, 0, 0);
				result.poster = shot.toDataURL('image/jpeg', 0.78);
			}
		}
		return result;
	} catch {
		return {};
	} finally {
		probe.close();
	}
}
export const playable = (f: File) =>
	/^(audio|video)\//.test(f.type) ||
	/\.(mp4|mkv|m4a|mp3|webm|m4v|aac|flac|mpeg|mpg|mka|ts|m2ts|ogg|wav|opus|mov|ogv|avi)$/i.test(
		f.name
	);
export class Shelf {
	files = $state.raw<Card[]>([]);
	progress = $state<Record<string, Progress>>({});
	playlists = $state<Playlist[]>([]);
	warning = $state('');
	importing = $state(false);
	removing = new SvelteSet<string>();
	private thumbnails = Promise.resolve();
	private ready: Promise<void> = Promise.resolve();
	private timer: ReturnType<typeof setTimeout> | undefined;
	init() {
		this.progress = read('history', {});
		this.playlists = read('playlists', []);
		this.ready = transaction<Card[]>('readonly', (s) => s.getAll())
			.then((rows) => {
				const ids = new SvelteSet(rows.map((r) => r.id));
				this.files = [...rows, ...this.files.filter((r) => !ids.has(r.id))];
				for (const card of rows) if (!card.poster && !card.audio) this.preview(card);
			})
			.catch(() => {
				this.warning = 'Browser storage unavailable. Files will stay in this tab only.';
			});
	}
	private preview(card: Card) {
		this.thumbnails = this.thumbnails
			.then(async () => {
				if (!this.files.some((r) => r.id === card.id)) return;
				const data = await describe(card);
				const current = this.files.find((r) => r.id === card.id);
				// A preview finishing during a delete must not write the file back.
				if (!current || this.removing.has(card.id)) return;
				const next = { ...current, ...data };
				this.files = this.files.map((r) => (r.id === card.id ? next : r));
				if (current.saved) await transaction('readwrite', (s) => s.put(next));
			})
			.catch(() => {});
	}
	session(files: File[]) {
		const known = new SvelteSet(this.files.map((f) => f.id));
		const additions: Card[] = [];
		for (const file of files) {
			const id = fileId(file);
			if (known.has(id)) continue;
			known.add(id);
			const card = {
				id,
				file,
				name: file.name,
				folder: file.webkitRelativePath?.split('/').slice(0, -1).join('/') || '',
				added: Date.now() - additions.length,
				duration: 0,
				audio: file.type.startsWith('audio/')
			};
			additions.push(card);
			this.preview(card);
		}
		this.files = [...additions, ...this.files];
	}
	async importFiles(files: File[]) {
		if (this.importing) return;
		this.importing = true;
		await this.ready;
		const valid = files.filter(playable);
		this.session(valid);
		this.warning = valid.length ? '' : 'No supported media files found.';
		const ids = new SvelteSet(valid.map(fileId));
		try {
			for (const id of ids) {
				const target = this.files.find((r) => r.id === id);
				if (!target || target.saved) continue;
				await transaction('readwrite', (s) => s.put({ ...target, saved: true }));
				this.files = this.files.map((r) => (r.id === id ? { ...r, saved: true } : r));
			}
		} catch {
			this.warning =
				'Could not save every file. Check browser storage. Unsaved items stay in this tab.';
		} finally {
			this.importing = false;
		}
	}
	async forget(card: Card) {
		if (this.removing.has(card.id)) return;
		this.removing.add(card.id);
		try {
			const current = this.files.find((r) => r.id === card.id);
			if (current?.saved) await transaction('readwrite', (s) => s.delete(card.id));
			this.files = this.files.filter((r) => r.id !== card.id);
			for (const p of this.playlists) p.ids = p.ids.filter((id) => id !== card.id);
			this.persistLists();
			delete this.progress[card.id];
			this.flush();
		} catch {
			this.warning = 'Unable to remove this copy from browser storage.';
		} finally {
			this.removing.delete(card.id);
		}
	}
	mark(id: string, at: number, length: number) {
		if (!length || !Number.isFinite(at)) return;
		this.progress[id] = { at, length, date: Date.now() };
		if (!this.timer) this.timer = setTimeout(() => this.flush(), 1200);
	}
	flush() {
		clearTimeout(this.timer);
		this.timer = undefined;
		const history = Object.entries(this.progress)
			.sort((a, b) => b[1].date - a[1].date)
			.slice(0, 500);
		save('history', Object.fromEntries(history));
	}
	persistLists() {
		if (!save('playlists', this.playlists))
			this.warning = 'Playlist changes are only available in this tab.';
	}
}
