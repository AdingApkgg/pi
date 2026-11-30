/* pi-web service worker: app-shell cache, network-first navigations, web push. */
const VERSION = "pi-web-v1";
const APP_SHELL = [
  "/",
  "/login",
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];
const CACHE_FIRST = [/^\/assets\//, /^\/icons\//, /^\/favicon\.svg$/];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) =>
        Promise.allSettled(
          APP_SHELL.map((url) => cache.add(new Request(url, { cache: "reload" }))),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(VERSION);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (fallbackUrl) {
      const shell = await cache.match(fallbackUrl);
      if (shell) return shell;
    }
    return Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // API requests (including SSE) always go to the network; never cache them.
  if (url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, "/"));
    return;
  }
  if (CACHE_FIRST.some((pattern) => pattern.test(url.pathname))) {
    event.respondWith(cacheFirst(request));
  }
});

self.addEventListener("push", (event) => {
  let payload = null;
  try {
    payload = event.data ? event.data.json() : null;
  } catch {
    payload = { title: "pi-web", body: event.data ? event.data.text() : "" };
  }
  const data = payload && typeof payload === "object" ? payload : {};
  const title = typeof data.title === "string" && data.title ? data.title : "pi-web";
  const body = typeof data.body === "string" ? data.body : "";
  const target =
    typeof data.url === "string"
      ? data.url
      : data.sessionId
        ? `/sessions/${encodeURIComponent(data.sessionId)}`
        : "/";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: typeof data.tag === "string" ? data.tag : `pi-web:${data.kind ?? "notice"}`,
      icon: "/icons/icon-192.png",
      badge: "/favicon.svg",
      data: { url: target },
    }),
  );
});

async function focusOrOpen(url) {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    const clientUrl = new URL(client.url);
    if (clientUrl.origin !== self.location.origin) continue;
    try {
      await client.focus();
      if (clientUrl.pathname !== new URL(url).pathname && "navigate" in client)
        await client.navigate(url);
      return;
    } catch {
      // fall through to opening a new window
    }
  }
  return self.clients.openWindow(url);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(focusOrOpen(url));
});
