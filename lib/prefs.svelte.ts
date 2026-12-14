export function read<T>(key: string, fallback: T): T {
	try {
		// eslint-disable-next-line no-restricted-globals -- only player preferences, playlist IDs and optional history
		return JSON.parse(localStorage.getItem('super-player.' + key) ?? 'null') ?? fallback;
	} catch {
		return fallback;
	}
}
export function save(key: string, value: unknown) {
	try {
		// eslint-disable-next-line no-restricted-globals -- only player preferences, playlist IDs and optional history
		localStorage.setItem('super-player.' + key, JSON.stringify(value));
		return true;
	} catch {
		return false;
	}
}
export const palette = [
	['Orange', '#ff902f', '#ad4c00'],
	['Coral', '#ff705c', '#bc3221'],
	['Gold', '#f7c443', '#896000'],
	['Green', '#53d17e', '#127433'],
	['Cyan', '#4accdc', '#007381'],
	['Blue', '#639eff', '#1855ba'],
	['Purple', '#ad88ff', '#663ac5'],
	['Pink', '#f687c8', '#ab2369'],
	['Gray', '#c4c6d1', '#505567']
];
export const actions = [
	['Play or pause', ' ', 'k'],
	['Back 10 seconds', 'arrowleft', 'j'],
	['Forward 10 seconds', 'arrowright', 'l'],
	['Volume up', 'arrowup'],
	['Volume down', 'arrowdown'],
	['Mute', 'm'],
	['Fullscreen', 'f'],
	['Subtitles', 'c'],
	['Subtitles earlier', 'g'],
	['Subtitles later', 'h'],
	['Open files', 'o'],
	['Media library', 'b'],
	['Queue', 'q'],
	['Media details', 'i'],
	['Slower', '['],
	['Faster', ']'],
	['Keyboard shortcuts', '?']
];
export function keyName(key: string) {
	return (
		(
			{ ' ': 'Space', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓' } as Record<
				string,
				string
			>
		)[key] ?? key.toUpperCase()
	);
}
export class Preferences {
	theme = $state('Dark');
	color = $state(0);
	keys = $state<Record<string, string>>({});
	resume = $state(false);
	samples = $state(true);
	list = $state(false);
	systemLight = $state(false);
	light = $derived(this.theme === 'Light' || (this.theme === 'System' && this.systemLight));
	accent = $derived(palette[this.color][this.light ? 2 : 1]);
	init() {
		const p = read<Record<string, unknown>>('settings', {});
		if (typeof p.theme === 'string' && ['Dark', 'Light', 'System'].includes(p.theme))
			this.theme = p.theme;
		if (typeof p.color === 'number' && palette[p.color]) this.color = p.color;
		this.resume = p.resume === true;
		this.samples = p.samples !== false;
		this.list = p.list === true;
		if (p.keys && typeof p.keys === 'object') this.keys = p.keys as Record<string, string>;
		const query = matchMedia('(prefers-color-scheme: light)');
		const apply = () => {
			this.systemLight = query.matches;
		};
		apply();
		query.addEventListener('change', apply);
		return () => query.removeEventListener('change', apply);
	}
	persist() {
		return save('settings', {
			theme: this.theme,
			color: this.color,
			keys: this.keys,
			resume: this.resume,
			samples: this.samples,
			list: this.list
		});
	}
	key(id: string) {
		return this.keys[id] || id;
	}
	action(pressed: string) {
		const exact = actions.find(([, id]) => this.key(id) === pressed);
		return exact?.[1] ?? actions.find(([, id, alias]) => !this.keys[id] && alias === pressed)?.[1];
	}
	rebind(id: string, key: string) {
		const conflict = actions.find(
			([, other, alias]) =>
				other !== id && (this.key(other) === key || (!this.keys[other] && alias === key))
		);
		if (conflict) return 'Already used for “' + conflict[0] + '”. Choose another key.';
		this.keys[id] = key;
		this.persist();
		return '';
	}
}
