// Service Worker：让"断网也能打开"成立。
//
// 缓存策略按资源性质分开：
// - 页面导航（index.html）：网络优先，失败才用缓存。保证发版后能拿到新页面。
// - 带 hash 的静态资源（/assets/*）：缓存优先。文件名带 hash，内容不会变，缓存永不失效。
// - 区界数据 / manifest / 图标：先给缓存，同时后台更新（stale-while-revalidate）。
// - 跨域请求（地图瓦片在别人家）：一律不缓存。瓦片量大、条款也不允许离线保存。
//
// 版本号写死在这里：每次发版改了缓存名单就换一个，旧缓存在 activate 时清掉。

const CACHE_NAME = 'map-shell-v1'
const CORE_ASSETS = ['./', './index.html', './manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  )
})

function isHashedAsset(url) {
  return /\/assets\/[^/]+-[A-Za-z0-9_-]+\.(?:js|css)$/.test(url.pathname)
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  // 跨域（地图瓦片等）不接管，直接走网络
  if (url.origin !== self.location.origin) return

  // 页面导航：网络优先，断网时回退到缓存里的外壳
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {})
          return response
        })
        .catch(() => caches.match('./index.html').then((hit) => hit ?? Response.error()))
    )
    return
  }

  // 版本文件必须走网络，否则"有新版本"永远提示不出来
  if (url.pathname.endsWith('/version.json')) return

  // 带 hash 的资源：缓存优先
  if (isHashedAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then((response) => {
            const copy = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {})
            return response
          })
      )
    )
    return
  }

  // 其余同源 GET：先给缓存，同时后台更新
  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {})
          return response
        })
        .catch(() => hit ?? Response.error())
      return hit ?? network
    })
  )
})
