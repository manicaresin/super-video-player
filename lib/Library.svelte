<script lang="ts">
	import { Folder, Clock, HardDrive } from '@lucide/svelte';
	import {
		ArrowLeft,
		ArrowRight,
		ChevronRight,
		House,
		FilePlay,
		FileMusic,
		FolderPlus,
		ListMusic,
		History,
		Plus,
		Search,
		ArrowDownUp,
		LayoutGrid,
		List,
		Ellipsis,
		Check,
		Play,
		Music2,
		Film,
		Trash2,
		X,
		Files,
		Eye,
		EyeOff,
		SquarePlay,
		FolderOpen,
		ListPlus
	} from '@lucide/svelte';
	import { type Shelf, type Card, samples } from './shelf.svelte';
	import type { Preferences } from './prefs.svelte';
	import { time } from './media';
	import './library.css';
	let {
		shelf,
		prefs,
		active,
		choose,
		enqueue,
		visible,
		backToPlayer
	}: {
		shelf: Shelf;
		prefs: Preferences;
		active: string;
		choose: (cards: Card[], index: number) => void;
		enqueue: (card: Card) => void;
		visible: boolean;
		backToPlayer: () => void;
	} = $props();
	const nav = [
		{ name: 'Home', icon: House },
		{ name: 'Videos', icon: FilePlay },
		{ name: 'Music', icon: FileMusic },
		{ name: 'Folders', icon: Folder },
		{ name: 'Playlists', icon: ListMusic },
		{ name: 'Recent', icon: History }
	];
	let files = $state<HTMLInputElement>()!,
		folder = $state<HTMLInputElement>()!;
	let history = $state(['Home']),
		cursor = $state(0),
		q = $state(''),
		sort = $state('Added'),
		popup = $state(''),
		name = $state('');
	let target = $state<Card>(),
		message = $state('');
	let timer: ReturnType<typeof setTimeout>;
	let path = $derived(history[cursor]);
	let section = $derived(path.split('/')[0]);
	let playlist = $derived(
		section === 'Playlists' ? shelf.playlists.find((p) => p.id === path.slice(10)) : undefined
	);
	let currentFolder = $derived(section === 'Folders' ? path.slice(8) : '');
	let all = $derived([...shelf.files, ...(prefs.samples ? samples : [])]);
	let term = $derived(q.trim().toLocaleLowerCase());
	let folders = $derived(
		[...new Set(shelf.files.map((f) => f.folder).filter(Boolean))].sort((a, b) =>
			a.localeCompare(b)
		)
	);
	let current = $derived.by(() => {
		let data = all.filter((c) => c.name.toLocaleLowerCase().includes(term));
		if (section === 'Videos') data = data.filter((c) => !c.audio);
		if (section === 'Music') data = data.filter((c) => c.audio);
		if (section === 'Listen Again') data = data.filter((c) => c.audio && shelf.progress[c.id]);
		if (section === 'Recent') data = data.filter((c) => shelf.progress[c.id]);
		if (section === 'Continue Watching')
			data = data.filter((c) => !c.audio && shelf.progress[c.id]?.at > 0);
		if (currentFolder)
			data = data.filter(
				(c) => c.folder === currentFolder || c.folder.startsWith(currentFolder + '/')
			);
		if (playlist)
			data = playlist.ids.map((id) => data.find((c) => c.id === id)).filter((c): c is Card => !!c);
		if (sort === 'Name')
			return data.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
		if (sort === 'Duration') return data.sort((a, b) => b.duration - a.duration);
		if (
			sort === 'Recently played' ||
			section === 'Listen Again' ||
			section === 'Recent' ||
			section === 'Continue Watching'
		)
			return data.sort(
				(a, b) => (shelf.progress[b.id]?.date ?? 0) - (shelf.progress[a.id]?.date ?? 0)
			);
		return playlist ? data : data.sort((a, b) => b.added - a.added);
	});
	let watching = $derived(
		current
			.filter((c) => !c.audio && shelf.progress[c.id]?.at > 0)
			.sort((a, b) => shelf.progress[b.id].date - shelf.progress[a.id].date)
	);
	let music = $derived(current.filter((c) => c.audio));
	let listened = $derived(
		music
			.filter((c) => shelf.progress[c.id])
			.sort((a, b) => shelf.progress[b.id].date - shelf.progress[a.id].date)
	);
	let videos = $derived(current.filter((c) => !c.audio));
	let home = $derived(section === 'Home' && !term);
	let isFolders = $derived(section === 'Folders' && !currentFolder);
	let isLists = $derived(section === 'Playlists' && !playlist);
	function recentFolders(a: string, b: string) {
		const last = (path: string) =>
			series(path).reduce((date, c) => Math.max(date, shelf.progress[c.id]?.date ?? 0), 0);
		return last(b) - last(a);
	}
	let visibleFolders = $derived(
		folders
			.filter((f) => f.toLowerCase().includes(term))
			.sort(sort === 'Recently played' ? recentFolders : (a, b) => a.localeCompare(b))
	);
	let visibleLists = $derived(
		shelf.playlists
			.filter((p) => p.name.toLowerCase().includes(term))
			.sort((a, b) => (sort === 'Name' ? a.name.localeCompare(b.name) : b.id.localeCompare(a.id)))
	);
	let count = $derived(
		isFolders ? visibleFolders.length : isLists ? visibleLists.length : current.length
	);
	let addable = $derived(all.filter((c) => !playlist?.ids.includes(c.id)));
	let grid = $state<HTMLElement>();
	function reset() {
		q = '';
		popup = '';
		target = undefined;
		sort = 'Added';
		grid?.scrollTo(0, 0);
	}
	function go(next: string) {
		if (next !== path) {
			history = history.slice(0, cursor + 1);
			history.push(next);
			cursor++;
		}
		reset();
	}
	function move(n: number) {
		cursor += n;
		reset();
	}
	function reveal(what: string, card?: Card) {
		target = card;
		popup = what;
		name = '';
	}
	export function dismiss() {
		if (popup) {
			popup = '';
			return true;
		}
		if (q) {
			q = '';
			return true;
		}
		return false;
	}
	function toast(text: string) {
		message = text;
		clearTimeout(timer);
		timer = setTimeout(() => (message = ''), 2600);
	}
	function openList() {
		if (!name.trim()) return;
		const id = Date.now().toString(36);
		shelf.playlists.push({ id, name: name.trim(), ids: target ? [target.id] : [] });
		shelf.persistLists();
		go('Playlists/' + id);
	}
	function append(id: string, c: Card) {
		const p = shelf.playlists.find((a) => a.id === id);
		if (!p) return;
		if (!p.ids.includes(c.id)) {
			p.ids.push(c.id);
			shelf.persistLists();
			toast('Added to ' + p.name);
		}
	}
	async function importItems(el: HTMLInputElement) {
		const selection = Array.from(el.files ?? []);
		el.value = '';
		if (!selection.length) return;
		popup = '';
		await shelf.importFiles(selection);
		if (!shelf.warning) {
			toast('Library updated');
			go(el === folder ? 'Folders' : 'Home');
		}
	}
	function hideSamples() {
		prefs.samples = !prefs.samples;
		prefs.persist();
		popup = '';
	}
	function series(folder: string) {
		return all.filter((c) => c.folder === folder || c.folder.startsWith(folder + '/'));
	}
	function pct(c: Card) {
		const p = shelf.progress[c.id];
		return p?.length ? Math.min(100, (p.at / p.length) * 100) : 0;
	}
</script>

{#if visible}
	<div class="library">
		<nav aria-label="Media library">
			{#each nav as n (n.name)}
				<button
					aria-label={n.name}
					title={n.name}
					class:chosen={section === n.name}
					onclick={() => go(n.name)}
				>
					<n.icon /><span>{n.name}</span>
				</button>
			{/each}
			<button
				class="library-add"
				aria-label="Add item"
				title="Add item"
				onclick={() => reveal('Add item')}
			>
				<Plus /><span>Add item</span>
			</button>
			<div class="fill"></div>
			<button aria-label="Back to player" title="Back to player" onclick={backToPlayer}>
				<SquarePlay /><span>Back to player</span>
			</button>
		</nav>
		<div class="library-content">
			<div class="tools">
				<button title="Back" aria-label="Back" disabled={!cursor} onclick={() => move(-1)}>
					<ArrowLeft />
				</button>
				<button
					title="Forward"
					aria-label="Forward"
					disabled={cursor === history.length - 1}
					onclick={() => move(1)}
				>
					<ArrowRight />
				</button>
				<div class="crumbs">
					<button onclick={() => go(section)}>{section}</button>
					{#if currentFolder}
						{#each currentFolder.split('/') as part, i (i)}
							<ChevronRight /><button
								onclick={() =>
									go(
										'Folders/' +
											currentFolder
												.split('/')
												.slice(0, i + 1)
												.join('/')
									)}
							>
								{part}
							</button>
						{/each}
					{:else if playlist}<ChevronRight /><span>{playlist.name}</span>{/if}
				</div>
				<div class="fill"></div>
				<small>{count} {count === 1 ? 'item' : 'items'}</small>
				{#if !isFolders && !isLists}
					<button aria-label="Sort" title="Sort" onclick={() => reveal('Sort by')}>
						<ArrowDownUp />
					</button>
					<button
						aria-label={prefs.list ? 'Grid view' : 'List view'}
						title={prefs.list ? 'Grid view' : 'List view'}
						onclick={() => {
							prefs.list = !prefs.list;
							prefs.persist();
						}}
					>
						{#if prefs.list}<List />{:else}<LayoutGrid />{/if}
					</button>
				{/if}
				<label class="find">
					<Search /><input
						type="search"
						aria-label="Search library"
						placeholder="Search"
						bind:value={q}
					/>
				</label>
				<button
					class="tooladd"
					title={playlist ? 'Add to playlist' : isLists ? 'New playlist' : 'Add files or folder'}
					aria-label={playlist
						? 'Add to playlist'
						: isLists
							? 'New playlist'
							: 'Add files or folder'}
					onclick={() => reveal(playlist ? 'Choose media' : isLists ? 'New playlist' : 'Add item')}
				>
					<Plus />
				</button>
				<button
					title="Library options"
					aria-label="Library options"
					onclick={() => reveal('Library options')}
				>
					<Ellipsis />
				</button>
			</div>
			<div class="shelves" bind:this={grid}>
				{#if shelf.warning}<div class="library-warning">
						{shelf.warning}<button aria-label="Dismiss" onclick={() => (shelf.warning = '')}>
							<X />
						</button>
					</div>{/if}
				{#if home}
					{#if watching.length}{@render group(
							'Continue Watching',
							watching,
							'Continue Watching'
						)}{/if}
					{#if !watching.length && !listened.length && videos.length}{@render group(
							'Videos',
							videos,
							'Videos'
						)}{/if}
					{#if listened.length}{@render group('Listen Again', listened, 'Listen Again')}
					{:else if music.length}{@render group('Music', music, 'Music')}{/if}
					{#if folders.length}
						<button class="shelf-title" onclick={() => go('Folders')}>
							Frequently Visited Folders <ChevronRight />
						</button>
						{@render folderGrid([...folders].sort(recentFolders).slice(0, 5))}
					{/if}
					{#if (watching.length || listened.length) && videos.length}{@render group(
							'Videos',
							videos,
							'Videos'
						)}{/if}
					{#if listened.length && music.length > listened.length}{@render group(
							'Music',
							music,
							'Music'
						)}{/if}
					{#if shelf.playlists.length}
						<button class="shelf-title" onclick={() => go('Playlists')}>
							Playlists <ChevronRight />
						</button>
						{@render playlistGrid()}
					{/if}
				{:else if isFolders}{@render folderGrid(visibleFolders)}
				{:else if isLists}{@render playlistGrid()}
				{:else}
					{#if playlist}
						<div class="list-actions">
							<button class="open" disabled={!current.length} onclick={() => choose(current, 0)}>
								<Play />Play all
							</button><button onclick={() => reveal('Choose media')}>
								<ListPlus />Add media
							</button><button
								title="Delete playlist"
								aria-label="Delete playlist"
								onclick={() => reveal('Delete playlist')}
							>
								<Trash2 />
							</button>
						</div>
					{/if}
					{@render tiles(current, section === 'Music' || section === 'Listen Again')}
				{/if}
				{#if !count}
					<div class="empty-library">
						{#if term}<Search />
							<h2>No matches</h2>
							<button class="open" onclick={() => (q = '')}>Clear search</button>
						{:else if isLists}<ListMusic />
							<h2>Create your first playlist</h2>
							<button class="open" onclick={() => reveal('New playlist')}>
								<Plus />New playlist
							</button>
						{:else if isFolders}<FolderPlus />
							<h2>Bring a folder into Super Video Player</h2>
							<button class="open" onclick={() => reveal('Add item')}>Add folder</button>
						{:else if playlist}<ListPlus />
							<h2>Choose media for this playlist</h2>
							<button class="open" onclick={() => reveal('Choose media')}>Choose media</button>
						{:else if section === 'Recent' || section === 'Listen Again' || section === 'Continue Watching'}<History
							/>
							<h2>No recent plays</h2>
							<button class="open" onclick={() => go('Home')}>Browse library</button>
						{:else}<FolderOpen />
							<h2>
								Add {section === 'Music' ? 'music' : section === 'Videos' ? 'videos' : 'media'} to your
								library
							</h2>
							<button class="open" onclick={() => reveal('Add item')}><Plus />Add item</button>{/if}
					</div>
				{/if}
			</div>
		</div>
		<input
			type="file"
			aria-label="Import files"
			multiple
			hidden
			accept="audio/*,video/*,.mkv,.mov,.ts,.flac,.opus,.m4a"
			bind:this={files}
			onchange={() => importItems(files)}
		/>
		<input
			type="file"
			aria-label="Import folder"
			multiple
			webkitdirectory
			hidden
			bind:this={folder}
			onchange={() => importItems(folder)}
		/>
		{#if shelf.importing || message}<div role="status" class="library-toast">
				{shelf.importing ? 'Saving to this browser…' : message}
			</div>{/if}
	</div>
	{#if popup}
		<button
			aria-label="Dismiss library menu"
			class="scrim library-shade"
			onclick={() => (popup = '')}
		></button>
		<div class="library-popup" role="dialog" aria-label={popup}>
			<div class="heading">
				<h2>{popup === 'Item options' ? target?.name : popup}</h2>
				<div class="fill"></div>
				<button aria-label="Close menu" onclick={() => (popup = '')}><X /></button>
			</div>
			{#if popup === 'Add item'}
				<p>
					Super Video Player saves a copy in this browser for offline use. Your original files stay
					on your device. Use Open files in the player for a single session.
				</p>
				<button class="row" onclick={() => files.click()} disabled={shelf.importing}>
					<Files />Add files
				</button>
				<button class="row" onclick={() => folder.click()} disabled={shelf.importing}>
					<FolderPlus />Add folder
				</button>
				<button class="row" onclick={() => reveal('New playlist')}><ListPlus />New playlist</button>
			{:else if popup === 'Library options'}
				<button class="row" onclick={hideSamples}>
					{#if prefs.samples}<EyeOff />Hide samples{:else}<Eye />Show samples{/if}
				</button>
				<button class="row" onclick={() => reveal('Clear history')}>
					<Clock />Clear viewing history
				</button>
				<p>
					{shelf.files.filter((f) => f.saved).length} saved on this device · {shelf.files.filter(
						(f) => !f.saved
					).length} session only
				</p>
			{:else if popup === 'Clear history'}
				<p>Clear recent plays and saved positions? Your media and playlists will stay.</p>
				<button
					class="row danger"
					onclick={() => {
						shelf.progress = {};
						shelf.flush();
						popup = '';
					}}
				>
					<Trash2 />Clear history
				</button>
			{:else if popup === 'Sort by'}
				{#each isLists ? ['Added', 'Name'] : isFolders ? ['Name', 'Recently played'] : ['Added', 'Name', 'Duration', 'Recently played'] as option (option)}
					<button
						class="row"
						onclick={() => {
							sort = option;
							popup = '';
						}}
					>
						{option}<span class="fill"></span>{#if sort === option}<Check />{/if}
					</button>
				{/each}
			{:else if popup === 'New playlist'}
				<form
					onsubmit={(e) => {
						e.preventDefault();
						openList();
					}}
				>
					<input
						aria-label="Playlist name"
						placeholder="Playlist name"
						maxlength="80"
						bind:value={name}
					/><button class="open" type="submit" disabled={!name.trim()}>Create playlist</button>
				</form>
			{:else if popup === 'Delete playlist' && playlist}
				<p>Delete “{playlist.name}”? The media files will stay in your library.</p>
				<button
					class="row danger"
					onclick={() => {
						shelf.playlists = shelf.playlists.filter((p) => p.id !== playlist?.id);
						shelf.persistLists();
						go('Playlists');
					}}
				>
					<Trash2 />Delete playlist
				</button>
			{:else if popup === 'Choose media' && playlist}
				{#if addable.some((c) => !c.saved && !c.example)}<p>
						Items marked “This tab” will need to be reopened next session. Save a copy from Item
						options to keep them available.
					</p>{/if}
				{#each addable as c (c.id)}<button class="row" onclick={() => append(playlist!.id, c)}>
						<Plus /><span class="title">{c.name}</span>{#if !c.saved && !c.example}<small>
								This tab
							</small>{/if}
					</button>{:else}<p>All available media is already in this playlist.</p>{/each}
				<button class="row add" onclick={() => (popup = '')}><Check />Done</button>
			{:else if popup === 'Add to playlist' && target}
				{#each shelf.playlists as p (p.id)}<button
						class="row"
						disabled={p.ids.includes(target.id)}
						onclick={() => {
							append(p.id, target!);
							popup = '';
						}}
					>
						<ListMusic />{p.name}
					</button>{/each}
				<button class="row add" onclick={() => reveal('New playlist', target)}>
					<Plus />New playlist
				</button>
			{:else if popup === 'Item options' && target}
				<button
					class="row"
					onclick={() => {
						enqueue(target!);
						toast('Added to queue');
						popup = '';
					}}
				>
					<ListPlus />Add to queue
				</button>
				<button class="row" onclick={() => reveal('Add to playlist', target)}>
					<ListMusic />Add to playlist
				</button>
				{#if playlist}<button
						class="row"
						onclick={() => {
							playlist!.ids = playlist!.ids.filter((id) => id !== target!.id);
							shelf.persistLists();
							popup = '';
						}}
					>
						<X />Remove from playlist
					</button>{/if}
				{#if target.file && !target.saved}
					<button
						class="row"
						onclick={() => {
							void shelf.importFiles([target!.file!]);
							popup = '';
						}}
					>
						<HardDrive />Save a copy in this browser
					</button>
					<p>This item is only available in this tab until you save a copy.</p>
				{/if}
				{#if !target.example}<button
						class="row danger"
						onclick={() => reveal('Remove from library', target)}
					>
						<Trash2 />Remove from library
					</button>{/if}
			{:else if popup === 'Remove from library' && target}
				<p>
					Remove “{target.name}” from the library and playlists? This leaves the original file
					untouched.
				</p>
				<button
					class="row danger"
					disabled={shelf.importing || shelf.removing.has(target.id)}
					onclick={async () => {
						const card = target!;
						await shelf.forget(card);
						if (popup === 'Remove from library' && target === card) popup = '';
					}}
				>
					<Trash2 />Remove
				</button>
			{/if}
		</div>
	{/if}
{/if}
{#snippet group(label: string, cards: Card[], where: string)}
	<div class="shelf-group">
		<button class="shelf-title" onclick={() => go(where)}>{label}<ChevronRight /></button>
		{@render tiles(cards, label === 'Music' || label === 'Listen Again', true)}
	</div>
{/snippet}
{#snippet tiles(cards: Card[], audio: boolean, limited = false)}
	<div class="tiles" class:audio-cards={audio} class:compact={prefs.list} class:limited>
		{#each cards.slice(0, limited ? 10 : cards.length) as c, i (c.id)}
			<div class="tile" class:active-tile={c.id === active}>
				<button
					class="media-card"
					aria-label={'Play ' + c.name}
					title={c.name}
					onclick={() => choose(cards, i)}
				>
					<span class="art" class:is-music={c.audio} data-cover={c.id}>
						{#if c.poster}<img src={c.poster} alt="" />{:else if c.audio}<Music2 />{:else}<Film
							/>{/if}
						<span class="shade"><Play fill="currentColor" /></span>
						{#if c.duration && !c.audio}<span class="runtime">{time(c.duration)}</span>{/if}
						{#if pct(c) > 0}<span class="watch-line" style:width={pct(c) + '%'}></span>{/if}
					</span>
					<span class="desc">
						<span>{c.name}</span>{#if c.audio}<small>
								{c.example ? 'Super Video Player Sessions' : 'Music'}
							</small>{/if}
					</span>
				</button>
				<button
					class="tile-options"
					title="Item options"
					aria-label={'Options for ' + c.name}
					onclick={() => reveal('Item options', c)}
				>
					<Ellipsis />
				</button>
			</div>
		{/each}
	</div>
{/snippet}
{#snippet folderGrid(paths: string[])}
	<div class="tiles audio-cards" class:compact={prefs.list}>
		{#each paths as f (f)}<button class="media-card" onclick={() => go('Folders/' + f)}>
				<span class="art"><Folder /></span><span class="desc">
					<span title={f}>{f.split('/').at(-1)}</span><small>
						{series(f).length}
						{series(f).length === 1 ? 'item' : 'items'}
					</small>
				</span>
			</button>{/each}
	</div>
{/snippet}
{#snippet playlistGrid()}
	<div class="tiles audio-cards" class:compact={prefs.list}>
		{#each visibleLists as p (p.id)}{@const n = p.ids.filter((id) =>
				all.some((c) => c.id === id)
			).length}<button class="media-card" onclick={() => go('Playlists/' + p.id)}>
				<span class="art"><ListMusic /></span><span class="desc">
					<span>{p.name}</span><small>{n} {n === 1 ? 'item' : 'items'}</small>
				</span>
			</button>{/each}
	</div>
{/snippet}
