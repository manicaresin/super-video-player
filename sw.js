// Only cache the player and packaged examples. Never cache local files, downloads or other sites.
const CACHE = 'super-player-__VERSION__';
const root = new URL('./', self.location.href);
const resources = JSON.parse('__FILES__').map((file) => new URL(file, root).href);
self.addEventListener('install', (event) =>
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE);
			await cache.addAll(
				resources.map((url) => new Request(url, { cache: 'reload', redirect: 'error' }))
			);
			await self.skipWaiting();
		})()
	)
);
self.addEventListener('activate', (event) =>
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys())
				if (name.startsWith('super-player-') && name !== CACHE) await caches.delete(name);
			await self.clients.claim();
		})()
	)
);
self.addEventListener('fetch', (event) => {
	const req = event.request,
		url = new URL(req.url);
	if (req.method !== 'GET' || url.origin !== root.origin) return;
	if (url.pathname === root.pathname && req.mode === 'navigate') url.search = '';
	if (!resources.includes(url.href)) return;
	event.respondWith(
		(async () => {
			const cache = await caches.open(CACHE);
			if (url.href === root.href) {
				try {
					// eslint-disable-next-line no-restricted-globals -- only the fixed player shell, without location parameters
					const res = await fetch(root.href);
					if (
						res.status === 200 &&
						!res.redirected &&
						res.headers.get('Content-Type')?.includes('text/html')
					)
						await cache.put(root.href, res.clone());
					if (res.status < 500) return res;
				} catch {
					/* offline, fall back to the cached shell */
				}
			}
			const response = await cache.match(url.href);
			// eslint-disable-next-line no-restricted-globals -- only allowlisted same-origin player assets
			if (!response) return fetch(req);
			return response;
		})()
	);
});
