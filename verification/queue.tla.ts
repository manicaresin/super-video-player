import { replaceDemo } from '../lib/media.ts';

// A demo may be the only placeholder or part of a real playlist.
let queued = false;
let added = false;
let hasLibraryItem = false;
let hasDemo = true;

export function enqueue() {
	if (added) return;
	queued = true;
	hasLibraryItem = true;
}

export function addFiles() {
	if (added) return;
	added = true;
	// The demo has no File, even when library items follow it.
	if (replaceDemo(queued ? 2 : 1, false)) {
		hasLibraryItem = false;
		hasDemo = false;
	}
}

export const appendKeepsLibraryItem = () => !queued || hasLibraryItem;
export const openingFirstFileReplacesPlaceholder = () => !added || queued || !hasDemo;
