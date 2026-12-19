// Two file reads for one video. Either can finish first. A new choice
// leaves existing captions visible until a valid replacement arrives.
let latest = 0;
let first = false;
let second = false;
let visible = 0;
let secondWon = false;
let staleChange = false;

export function choose() {
	if (latest >= 2) return;
	latest++;
	if (latest === 1) first = true;
	else second = true;
}

export function finish(id: 1 | 2, valid: boolean) {
	if (id === 1 ? !first : !second) return;
	if (id === 1) first = false;
	else second = false;
	if (!valid) return;
	const previous = visible;
	if (id === latest) visible = id;
	if (id === 2) secondWon = true;
	if (id === 1 && latest === 2 && previous !== visible) staleChange = true;
}

export const staleReadCannotReplaceCaptions = () => !staleChange && (!secondWon || visible === 2);
