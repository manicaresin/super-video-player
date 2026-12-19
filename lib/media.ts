// A demo followed by library selections is already a real queue.
export function replaceDemo(length: number, hasFile: boolean) {
	return length === 1 && !hasFile;
}

export function time(n: number) {
	const seconds = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
	const pad = (x: number) => String(x).padStart(2, '0');
	const hours = Math.floor(seconds / 3600);
	return (hours ? hours + ':' : '') + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
}
export function asVtt(raw: string) {
	let data = raw
		.replace(/^\uFEFF/, '')
		.replace(/\r\n?/g, '\n')
		.trim();
	data = data.replace(
		/^(\d\d+:\d\d:\d\d),(\d{3})\s+-->\s+(\d\d+:\d\d:\d\d),(\d{3})/gm,
		'$1.$2 --> $3.$4'
	);
	if (!/^(?:\d+:)?\d{2}:\d{2}\.\d{3}\s+-->\s+(?:\d+:)?\d{2}:\d{2}\.\d{3}/m.test(data)) {
		throw new Error('No subtitle timing found');
	}
	return /^WEBVTT\b/.test(data) ? data : 'WEBVTT\n\n' + data + '\n';
}
export const isCaption = (name: string) => /\.(srt|vtt)$/i.test(name);
export const clamp = (n: number, max = 1) => Math.max(0, Math.min(n, max));
export const sampleCues =
	'WEBVTT\n\n00:00:00.000 --> 00:00:10.000\n[Soft music plays]\n\n00:00:10.000 --> 00:00:22.000\n[Birds glide across the valley]\n\n00:00:22.000 --> 00:00:30.000\n[Music fades into the evening]';
export const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
export const shortcuts = [
	['Play or pause', 'Space'],
	['Seek 10 seconds', '←  →'],
	['Volume', '↑  ↓'],
	['Mute', 'M'],
	['Fullscreen', 'F'],
	['Captions', 'C'],
	['Open files', 'O'],
	['Queue', 'Q'],
	['Media details', 'I'],
	['Speed', '[  ]'],
	['Shortcuts', '?']
];

// Canvas playback has no native text-track rendering. Display plain text only.
export function plainCues(vtt: string) {
	const seconds = (text: string) => text.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
	return vtt
		.split(/\n\s*\n/)
		.flatMap((block) => {
			const match = block.match(/^(\d[\d:.]*)\s+-->\s+(\d[\d:.]*)[^\n]*\n([\s\S]*)/m);
			if (!match) return [];
			return [
				{
					start: seconds(match[1]),
					end: seconds(match[2]),
					text: match[3].replace(/<[^<>]*>/g, '').replaceAll('&amp;', '&')
				}
			];
		})
		.sort((a, b) => a.start - b.start);
}
export function activeCue(cues: ReturnType<typeof plainCues>, at: number) {
	let lo = 0,
		hi = cues.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (cues[mid].start <= at) lo = mid + 1;
		else hi = mid;
	}
	const cue = cues[lo - 1];
	return cue && cue.end > at ? cue.text : '';
}
