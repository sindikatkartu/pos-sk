/**
 * POS SINDIKAT KARTU — sw.js (Service Worker)
 * Membuat aplikasi tetap terbuka dan berfungsi penuh saat internet mati.
 *
 * Strategi:
 *   - Berkas aplikasi (HTML/CSS/JS) : cache-first  -> aplikasi selalu membuka instan
 *   - Panggilan API                 : network-only -> tidak pernah di-cache, agar data tak basi
 */
const CACHE = 'possk-v1.445.0';
const BERKAS = [
  './', './index.html',
  './css/app.min.css',
  /* Yang di-cache BUNDEL yang diunduh peramban, bukan sumbernya. Kalau daftar
     ini menyebut sumbernya, perangkat offline akan mengambil berkas yang tidak
     pernah dimuat halaman ini — dua salinan aplikasi di satu cache, dan yang
     dipakai bukan yang diuji. */
  './js/tema.min.js', './js/config.min.js', './js/db.min.js', './js/api.min.js', './js/bt.min.js', './js/pos.min.js',
  './js/sync.min.js', './js/print.min.js', './js/label.min.js', './js/grafik.min.js', './js/toko.min.js',
  './js/admin.min.js', './js/app.min.js',
  './manifest.webmanifest',
  /* Catatan rilis Akun › Tentang (PAKET 429.2) — dibaca saat layar dibuka, juga tanpa internet. */
  './catatan-rilis.json',
  /* Huruf aplikasi (bagian 528): tanpa ini perangkat offline jatuh ke huruf
     bawaan dan semua lebar bergeser dari yang diuji. */
  './huruf/plus-jakarta-sans.woff2'
];

/**
 * Saat memasang, berkas diambil dengan `cache: 'reload'` — MELEWATI cache HTTP
 * browser dan selalu menembak jaringan.
 *
 * Ini bukan kehati-hatian berlebih; tanpa itu penerbitan bisa gagal separuh dan
 * sulit dilacak. `addAll()` biasa memakai cache HTTP, sedangkan GitHub Pages
 * menyajikan berkas dengan masa simpan beberapa menit. Akibatnya nama cache
 * sudah naik ke versi baru, tapi ISINYA masih berkas versi lama — aplikasi
 * tampak sudah diperbarui padahal belum, dan tidak ada satu pun pesan galat.
 * Persis itu yang terjadi saat menerbitkan v1.9.0.
 */
/**
 * SEMUA BERKAS ATAU TIDAK SAMA SEKALI.
 *
 * Sampai v1.59 barisnya berbunyi:
 *
 *     .then(r => { if (r && r.ok) return c.put(u, r); })
 *
 * Respons non-200 menghasilkan `undefined`, `Promise.all` TETAP resolve,
 * `skipWaiting()` jalan, dan penangan `activate` di bawah lalu menghapus SELURUH
 * cache lama. Hasilnya: cache baru tanpa `app.js`, cache lama sudah tiada. Saat
 * internet mati aplikasinya mati total — pada mesin yang seluruh janjinya adalah
 * "tetap jalan saat internet mati". GitHub Pages yang sedang menyebarkan berkas,
 * atau satu permintaan yang kena 429, sudah cukup memicunya.
 *
 * Sekarang satu berkas gagal berarti seluruh pemasangan gagal: Service Worker
 * baru tidak pernah aktif, `activate` tidak pernah jalan, dan kasir tetap
 * bekerja di versi kemarin sampai pemuatan berikutnya berhasil. Penerbitan yang
 * gagal harus berarti "belum berubah", bukan "rusak".
 *
 * Cachenya ikut dibuang saat gagal. Cache separuh jadi DENGAN NAMA YANG BENAR
 * lebih berbahaya daripada tidak ada cache sama sekali — percobaan berikutnya
 * membukanya kembali dan mengira isinya sudah lengkap.
 */
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(BERKAS.map(u =>
        fetch(new Request(u, { cache: 'reload' })).then(r => {
          if (!r || !r.ok) {
            throw new Error('Gagal mengambil ' + u + ' (HTTP ' + (r ? r.status : '?') + ')');
          }
          return c.put(u, r);
        })
      )))
      .then(() => self.skipWaiting())
      .catch(err => caches.delete(CACHE).then(() => { throw err; }))
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // Jangan pernah meng-cache panggilan API — kasir harus selalu bicara ke server sungguhan.
  /* api.met.no (cuaca gambar toko, PAKET 456): jawaban lintas asal tidak pernah disimpan di sini — klien
     menyimpan ringkasannya sendiri dan menghormati Expires. */
  if (url.hostname.includes('script.google.com') ||
      url.hostname.includes('googleusercontent.com') || url.hostname === 'api.met.no') {
    return;   // biarkan browser menanganinya; kegagalan ditangani lapisan API
  }

  if (e.request.method !== 'GET') return;

  e.respondWith(
    caches.match(e.request).then(hit => {
      if (hit) {
        // Perbarui diam-diam di latar belakang agar versi berikutnya sudah segar
        fetch(e.request).then(r => {
          if (r && r.status === 200) caches.open(CACHE).then(c => c.put(e.request, r.clone()));
        }).catch(() => {});
        return hit;
      }
      return fetch(e.request).then(r => {
        if (r && r.status === 200 && url.origin === location.origin) {
          const salinan = r.clone();
          caches.open(CACHE).then(c => c.put(e.request, salinan));
        }
        return r;
      }).catch(() => {
        /* Cadangan index.html HANYA untuk permintaan MEMBUKA HALAMAN.
           Sampai v1.59 setiap kegagalan dijawab index.html — termasuk permintaan
           `.js` dan `.css`. Peramban lalu menerima "<!doctype html>" sebagai
           JavaScript: SyntaxError di konsol, dan dari lantai toko aplikasinya
           sekadar "tidak jalan", tanpa petunjuk apa pun tentang sebabnya.
           Kegagalan yang menyamar sebagai keberhasilan — pola yang sama dengan
           C8 dan B1–B3.

           Untuk yang bukan navigasi, galat jaringan yang jujur jauh lebih
           berguna: ia muncul apa adanya di tab Network dan bisa ditunjuk. */
        if (e.request.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
