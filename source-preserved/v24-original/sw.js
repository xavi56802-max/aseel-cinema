const CACHE_NAME = "greedycat-pwa-v24-final-fixes-20260701";

const FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./coupon-shared.js",
  "./manifest.webmanifest",
  "./assets/coin.svg",
  "./assets/hub-art.png",
  "./assets/game-background.jpg",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/symbol-chick.png",
  "./assets/symbol-tomato.png",
  "./assets/symbol-cow.png",
  "./assets/symbol-pepper.png",
  "./assets/symbol-fish.png",
  "./assets/symbol-carrot.png",
  "./assets/symbol-shrimp.png",
  "./assets/symbol-corn.png",
  "./assets/result-chick.png",
  "./assets/result-tomato.png",
  "./assets/result-cow.png",
  "./assets/result-pepper.png",
  "./assets/result-fish.png",
  "./assets/result-carrot.png",
  "./assets/result-shrimp.png",
  "./assets/result-corn.png",
  "./assets/special-pizza.png",
  "./assets/special-salad.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          return response;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
      }
      return response;
    }))
  );
});
