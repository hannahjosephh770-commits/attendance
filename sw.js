/* Hospital Attendance - offline service worker.
   Keeps the app page and its libraries on the phone so the link still opens
   with no internet. API calls to Google Apps Script are never cached. */
const VERSION = 'ha-v19';
const CACHE = 'ha-shell-' + VERSION;
const SCOPE = self.registration.scope;

const SHELL = ['./', './index.html', './manifest.json'];
const LIBS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'
];
const LIB_HOSTS = ['unpkg.com', 'cdnjs.cloudflare.com'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      /* the page itself must be cached; a missing library must not block install */
      return cache.addAll(SHELL).then(function () {
        return Promise.all(LIBS.map(function (u) {
          return fetch(u, { mode: 'no-cors' })
            .then(function (r) { return cache.put(u, r); })
            .catch(function () {});
        }));
      });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf('ha-shell-') === 0 && k !== CACHE;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function networkFirst(request, fallbackUrl) {
  return new Promise(function (resolve) {
    var done = false;
    function useCache() {
      caches.match(request, { ignoreSearch: true }).then(function (hit) {
        return hit || caches.match(fallbackUrl);
      }).then(function (hit) {
        if (!done) { done = true; resolve(hit || Response.error()); }
      });
    }
    var timer = setTimeout(useCache, 4000); /* very slow network: show the saved copy */
    fetch(request).then(function (res) {
      clearTimeout(timer);
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(request, copy); });
      }
      if (!done) { done = true; resolve(res); }
    }).catch(function () { clearTimeout(timer); useCache(); });
  });
}

function cacheFirst(request) {
  return caches.match(request).then(function (hit) {
    if (hit) {
      /* refresh in the background */
      fetch(request).then(function (res) {
        return caches.open(CACHE).then(function (c) { return c.put(request, res); });
      }).catch(function () {});
      return hit;
    }
    return fetch(request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(request, copy); });
      return res;
    });
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;               /* API POSTs go straight to the network */

  var url = new URL(req.url);

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, new URL('index.html', SCOPE).href));
    return;
  }
  /* always ask for the newest manifest, so a new festival icon is seen */
  if (url.origin === self.location.origin && /manifest\.json$/.test(url.pathname)) {
    event.respondWith(networkFirst(req, new URL('manifest.json', SCOPE).href));
    return;
  }
  if (url.origin === self.location.origin || LIB_HOSTS.indexOf(url.hostname) >= 0) {
    event.respondWith(cacheFirst(req));
  }
  /* everything else (Google, map tiles, IP lookup) is left alone */
});
