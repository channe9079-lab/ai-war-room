/* AI 팀 단톡방 v7.4.0 서비스 워커 — 같은 출처의 정적 파일만 캐시합니다. 외부 API(Google Gemini 등)는 캐시하지 않습니다. */
var CACHE_NAME = 'ai-team-talk-shell-v26';
var SHELL = ['./', './index.html', './style.css?v=7.4.0', './app.js?v=7.4.1', './manifest.json', './favicon.svg?v=7.4.0', './icon-32.png?v=7.4.0', './icon-180.png?v=7.4.0', './icon-192.png?v=7.4.0', './icon-512.png?v=7.4.0'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(SHELL); })
      .catch(function () {})
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  // 같은 출처(앱 자체)만 다룬다. Gemini API 등 외부 요청은 그대로 네트워크로 보낸다.
  if (url.origin !== self.location.origin) return;

  // 네트워크 우선(최신 버전 유지) → 실패/오프라인일 때 캐시 폴백
  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
