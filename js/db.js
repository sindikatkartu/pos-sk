/**
 * POS SINDIKAT KARTU — db.js
 * Lapisan IndexedDB. Seluruh data yang dibutuhkan kasir ada di sini,
 * sehingga aplikasi tetap berjalan penuh tanpa internet.
 *
 * Store:
 *   kv            — pasangan kunci/nilai (sesi, versi master, setting, nomor urut nota)
 *   produk        — master produk (index: barcode, nama)
 *   pelanggan     — master pelanggan
 *   petugas       — frontliner/pramuniaga yang boleh mengklaim penjualan
 *   stok          — stok terakhir yang diketahui (perkiraan saat offline)
 *   stok_cabang   — stok SELURUH cabang, untuk mengalihkan pelanggan ke cabang yang punya
 *   outbox        — dokumen menunggu kirim  (inti ketahanan offline)
 *   penjualan     — arsip nota lokal untuk cetak ulang & laporan shift
 */
const DB = (() => {
  let _db = null;

  const STORES = {
    kv:        { keyPath: 'k' },
    produk:    { keyPath: 'sku', index: [['barcode', 'barcode'], ['nama', 'nama']] },
    pelanggan: { keyPath: 'kode' },
    // Daftar frontliner/pramuniaga. Disimpan lokal supaya kasir tetap bisa memilih
    // siapa yang melayani walau internet mati — kalau tidak, fitur klaim mati
    // justru pada hari yang paling ramai.
    petugas:   { keyPath: 'kode' },
    stok:        { keyPath: 'key' },
    stok_cabang: { keyPath: 'key', index: [['sku', 'sku']] },
    outbox:    { keyPath: 'uuid', index: [['status', 'status'], ['dibuat', 'dibuat']] },
    penjualan: { keyPath: 'uuid', index: [['tanggal', 'tanggal'], ['no_nota', 'no_nota']] }
  };

  function buka() {
    if (_db) return Promise.resolve(_db);
    return new Promise((res, rej) => {
      const req = indexedDB.open(CONFIG.DB_NAMA, CONFIG.DB_VERSI);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        Object.entries(STORES).forEach(([nama, def]) => {
          if (db.objectStoreNames.contains(nama)) return;
          const st = db.createObjectStore(nama, { keyPath: def.keyPath });
          (def.index || []).forEach(([n, k]) => st.createIndex(n, k, { unique: false }));
        });
      };
      req.onsuccess = () => {
        const db = req.result;
        /* PAKET 462.4: peramban bisa menutup koneksinya sendiri (memori menipis, penyimpanan dibersihkan).
           Koneksi yang sudah tertutup dibuang, supaya pemakaian berikutnya membuka yang baru. */
        db.onclose = () => { if (_db === db) _db = null; };
        _db = db; res(db);
      };
      req.onerror = () => rej(req.error);
    });
  }

  /* PAKET 462.4 — SATU pintu membuka transaksi. Bila koneksinya ternyata sudah tertutup ("The database connection
     is closing", InvalidStateError), koneksi dibuka ulang SEKALI lalu transaksinya dibuka lagi. Yang diulang hanya
     PEMBUKAAN transaksi: belum ada satu tulisan pun yang berjalan, jadi nota dan nomor tidak bisa ganda. `pakai`
     dipanggil saat itu juga, tanpa jeda, karena IndexedDB menutup transaksi yang menganggur. */
  async function transaksi(store, mode, pakai) {
    let db = await buka(), t;
    try { t = db.transaction(store, mode); }
    catch (e) {
      if (!e || e.name !== 'InvalidStateError') throw e;
      if (_db === db) _db = null;
      db = await buka();
      t = db.transaction(store, mode);
    }
    return pakai(t);
  }

  function tx(store, mode) {
    return transaksi(store, mode, (t) => t.objectStore(store));
  }

  const bungkus = (req) => new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });

  /* ==================== CACHE BACA ====================
   *
   * KENAPA ADA. `gambarProduk()` di app.js memanggil `all('produk')` DAN
   * `all('stok')` pada SETIAP ketikan di kotak cari — dijeda 120 ms, jadi
   * mengetik "tempered" menembak tujuh kali. Sesudah impor 1.162 produk
   * (5 Sep 2026) satu siklusnya diukur 22 ms di mesin cepat, dan 95%-nya habis
   * di PEMBACAAN, bukan penyaringan; penyaringannya sendiri 0,4 ms. Di tablet
   * kasir yang 4–6× lebih lambat itu ±90–130 ms per ketikan — persis yang
   * terasa sebagai "kasirnya jadi berat sejak impor".
   *
   * KENAPA DI SINI, BUKAN DI app.js. Cache di app.js akan basi diam-diam pada
   * penulis berikutnya yang ditambahkan orang lain — dan penulisnya tersebar di
   * sync.js maupun app.js. Di sini baca dan tulis lewat pintu yang sama, jadi
   * tidak ada yang bisa lupa membuangnya.
   *
   * KENAPA HANYA STORE INI. Yang boleh di-cache hanya store yang DIGANTI UTUH
   * oleh tarik master dan tidak pernah disunting di tempat. `outbox` dan
   * `penjualan` justru sebaliknya — sync.js mengubah objeknya (`nota.status_sync
   * = 'SYNCED'`) lalu menulisnya kembali; berbagi objek dengan cache di sana
   * akan membocorkan identitas dan menuliskan keadaan lama. `kv` juga tidak,
   * karena `naikkan()` menulis lewat transaksinya sendiri.
   *
   * YANG DIKEMBALIKAN adalah larik BARU berisi objek yang sama. Menyalin
   * lariknya murah (ribuan penunjuk, hitungan mikrodetik) dan menutup cacat yang
   * paling mudah terjadi: satu pemanggil yang `sort()` di tempat akan mengubah
   * urutan bagi seluruh layar lain, dan bug itu muncul jauh dari penyebabnya.
   */
  const CACHEABLE = { produk: 1, pelanggan: 1, petugas: 1, stok: 1, stok_cabang: 1 };
  const _cache = {};

  /* Aplikasi ini memang dipakai di lebih dari satu tab — lihat catatan
     `naikkan()` di bawah, yang lahir dari dua nota bernomor sama. Sebelum ada
     cache, tab kedua selalu membaca IndexedDB yang sudah diperbarui tab
     pertama. Tanpa siaran ini, cache akan menghilangkan sifat itu diam-diam:
     tab kedua memegang katalog basi tanpa satu pun tanda. */
  let _siaran = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      _siaran = new BroadcastChannel('possk-db');
      _siaran.onmessage = (e) => { if (e.data && e.data.store) _lupakan(e.data.store); };
    }
  } catch (e) { _siaran = null; }        // peramban lama / konteks tanpa izin

  /* NOMOR CACHE per store (PAKET 452.5): naik setiap cache DIBUANG — oleh penulis di tab ini maupun siaran tab
     lain. Pembacaan dan gantiSemua yang dimulai sebelum pembuangan itu memegang nomor lama, jadi hasilnya yang
     lebih tua tidak bisa mengisi cache sesudahnya. */
  const _nomor = {}, _menulis = {};
  const _lupakan = (store) => { delete _cache[store]; _nomor[store] = (_nomor[store] || 0) + 1; };
  function _siarkan(store) {
    try { if (_siaran) _siaran.postMessage({ store: store }); } catch (e) { /* tab tutup */ }
  }
  function _buangCache(store) {
    _lupakan(store);
    _siarkan(store);
  }
  /* Isi yang akan ditulis SAMA PERSIS dengan cache? Urutannya boleh beda (cache berurut kunci). */
  function _samaIsi(lama, baru) {
    if (lama.length !== baru.length) return false;
    const hitung = new Map();
    for (const o of lama) { const k = JSON.stringify(o); hitung.set(k, (hitung.get(k) || 0) + 1); }
    for (const o of baru) { const k = JSON.stringify(o), n = hitung.get(k); if (!n) return false; hitung.set(k, n - 1); }
    return true;
  }
  /* Sesudah gantiSemua selesai: cache lama diganti isi baru yang DIBACA dari store (urutan kunci, seperti
     pembacaan biasa). Selama pembacaan ini berjalan pembaca masih mendapat cache lama. Bila ada yang membuang
     cache sejak penulisan dimulai (put sesudah penjualan), cache tidak diisi: pembaca berikutnya membaca sendiri. */
  function _sesudahGanti(store, nomor) {
    _menulis[store]--;
    _siarkan(store);
    if (!CACHEABLE[store] || !_cache[store] || _nomor[store] !== nomor) { if (_nomor[store] !== nomor) delete _cache[store]; return Promise.resolve(); }
    return tx(store, 'readonly').then((st) => bungkus(st.getAll())).then((isi) => {
      if (_nomor[store] === nomor) _cache[store] = isi;
    }, () => { _lupakan(store); });
  }

  return {
    buka,

    async get(store, key)  { return bungkus((await tx(store, 'readonly')).get(key)); },
    async all(store) {
      if (!CACHEABLE[store]) return bungkus((await tx(store, 'readonly')).getAll());
      if (_cache[store]) return _cache[store].slice();
      /* Tulisan yang datang SELAGI pembacaan ini berjalan membuang cache; hasil pembacaan yang lebih tua itu
         tidak boleh mengisinya kembali (PAKET 452.5). */
      const nomor = _nomor[store];
      const isi = await bungkus((await tx(store, 'readonly')).getAll());
      if (_nomor[store] === nomor && !_cache[store]) _cache[store] = isi;
      return isi.slice();
    },
    async put(store, obj)  { _buangCache(store); return bungkus((await tx(store, 'readwrite')).put(obj)); },
    async del(store, key)  { _buangCache(store); return bungkus((await tx(store, 'readwrite')).delete(key)); },
    async kosongkan(store) { _buangCache(store); return bungkus((await tx(store, 'readwrite')).clear()); },
    async jumlah(store)    { return bungkus((await tx(store, 'readonly')).count()); },


    /**
     * GANTI seluruh isi store dalam SATU transaksi: kosongkan lalu isi.
     *
     * Ada karena pola lama `kosongkan()` lalu `putBanyak()` adalah DUA transaksi
     * dengan await di tengahnya, dan di antara keduanya store-nya benar-benar
     * kosong. Diukur 14 Sep 2026 di PC pemilik saat tarik master:
     * `DB.jumlah('produk')` 3831 -> 0 -> 3831, nol selama 607 milidetik.
     *
     * Enam ratus milidetik itu cukup untuk merusak layar: pemilik membuka Stok
     * "Semua cabang" di dalam jendela itu dan mendapat "Belum ada satu pun
     * produk di katalog" — yang lalu BERTAHAN di layar sampai digambar ulang,
     * karena layar itu membaca katalog dari perangkat, bukan dari server.
     * Lubang yang sama menganga di pencarian produk layar Kasir.
     *
     * Satu transaksi menutupnya: IndexedDB mengantrekan pembaca di belakang
     * transaksi tulis pada store yang sama, jadi yang dilihat pembaca selalu
     * isi LAMA atau isi BARU — tidak pernah kosong. Bonusnya, transaksi yang
     * gagal di tengah dibatalkan seluruhnya dan isi lama tetap utuh; pola lama
     * meninggalkan store kosong kalau putBanyak gagal sesudah kosongkan.
     *
     * PAKET 452.5 (ADR-0734) — PEMBACA TIDAK MENUNGGU PENULISAN. Dulu cache dibuang di awal, jadi ketikan di
     * Kasir selagi stok_cabang (12.000 baris) atau produk ditulis ulang mengantre di belakang transaksi ini:
     * 3,6–9,2 detik per huruf. Kini cache LAMA tetap dipakai pembaca sampai penulisan selesai, lalu diganti isi
     * baru (_sesudahGanti). Isi yang sama persis dengan cache tidak ditulis sama sekali. Gagal: cache dibuang,
     * pembaca berikutnya membaca ulang (isi lama utuh, transaksinya batal). Tab lain diberi tahu saat SELESAI.
     */
    async gantiSemua(store, objs) {
      if (CACHEABLE[store] && _cache[store] && !_menulis[store] && _samaIsi(_cache[store], objs)) return objs.length;
      const nomor = _nomor[store];
      _menulis[store] = (_menulis[store] || 0) + 1;
      /* Membuka transaksi bisa GAGAL (koneksi tertutup dan pembukaan ulangnya juga gagal): penghitung penulis wajib
         turun lagi, kalau tidak jalan pintas "isi sama persis" mati untuk store ini sampai halaman dimuat ulang
         (peninjau-rilis). `terbuka` membedakannya dari kegagalan transaksi, yang sudah menurunkan sendiri. */
      let terbuka = false;
      return transaksi(store, 'readwrite', (t) => new Promise((res, rej) => {
        terbuka = true;
        const st = t.objectStore(store);
        let sebab = null, sudah = false;
        const gagal = () => { if (sudah) return; sudah = true; _menulis[store]--; _lupakan(store); rej(sebab || t.error); };
        t.oncomplete = () => { _sesudahGanti(store, nomor).then(() => res(objs.length)); };
        t.onerror = gagal;
        t.onabort = gagal;
        /* Baris tanpa kunci membuat put() MELEMPAR, bukan menggagalkan transaksinya: tanpa abort() di sini
           clear() di atasnya tetap tersimpan dan store-nya kosong. */
        try {
          st.clear();
          objs.forEach(o => st.put(o));
        } catch (e) { sebab = e; try { t.abort(); } catch (_) { gagal(); } }
      })).catch((e) => { if (!terbuka) { _menulis[store]--; _lupakan(store); } throw e; });
    },

    /** Tulis banyak sekaligus dalam satu transaksi — jauh lebih cepat saat tarik master. */
    async putBanyak(store, objs) {
      _buangCache(store);
      return transaksi(store, 'readwrite', (t) => new Promise((res, rej) => {
        const st = t.objectStore(store);
        objs.forEach(o => st.put(o));
        t.oncomplete = () => res(objs.length);
        t.onerror = () => rej(t.error);
      }));
    },

    /* --- kv helper --- */
    async kvGet(k, bawaan) {
      const r = await this.get('kv', k);
      return r === undefined ? bawaan : r.v;
    },
    async kvSet(k, v) { return this.put('kv', { k, v }); },

    /**
     * Naikkan satu pencacah DI DALAM SATU TRANSAKSI, lalu kembalikan nilai barunya.
     *
     * Dibuat karena pola `kvGet` lalu `kvSet` punya jeda `await` di tengahnya:
     * dua tab PWA yang sama berbagi IndexedDB yang sama, keduanya membaca 41,
     * keduanya menulis 42 — dan dua nota berbeda tercetak dengan nomor yang sama.
     * IndexedDB menjamin satu transaksi readwrite berjalan sendirian, jadi
     * membaca dan menulis di dalamnya menutup celah itu.
     *
     * `lantai` = batas bawah: nilai baru tidak pernah <= lantai, walau yang
     * tersimpan di sini lebih kecil atau hilang (bagian 564 — cadangan di
     * localStorage yang selamat saat IndexedDB dibuang peramban).
     */
    async naikkan(k, lantai = 0) {
      return transaksi('kv', 'readwrite', (t) => new Promise((res, rej) => {
        const st = t.objectStore('kv');
        const g = st.get(k);
        let nilai;
        g.onsuccess = () => {
          const ada = g.result === undefined ? 0 : Number(g.result.v) || 0;
          nilai = Math.max(ada, Number(lantai) || 0) + 1;
          st.put({ k, v: nilai });
        };
        t.oncomplete = () => res(nilai);
        t.onerror = () => rej(t.error);
      }));
    },

    /* --- outbox --- */
    async outboxAntri(status = 'PENDING') {
      const semua = await this.all('outbox');
      return semua.filter(o => o.status === status)
                  .sort((a, b) => (a.dibuat < b.dibuat ? -1 : 1));
    },
    async outboxJumlah() { return (await this.outboxAntri()).length; },

    /**
     * Berapa dokumen yang DITOLAK server dan berhenti dicoba.
     *
     * Dulu tidak ada yang menghitung ini. Nota yang ditolak tiga kali keluar dari
     * hitungan PENDING, lencana kembali hijau "Tersinkron", dan uangnya hilang
     * dari server tanpa satu pun tanda di layar. Diam adalah kegagalan terburuk
     * di sistem kasir: yang salah masih bisa diperbaiki, yang tak terlihat tidak.
     */
    /* Hanya NOTA (PAKET 465.2f): catatan cetak ulang yang berhenti dicoba tidak memuat uang, dan dulu tampil di
       lencana sebagai "1 nota ditolak". */
    async outboxDitolak() { return (await this.outboxAntri('DITOLAK')).filter(o => (o.jenis || 'penjualan') === 'penjualan'); },

    /** Bersihkan dokumen yang sudah tersinkron lebih dari N hari. */
    async outboxBersihkan(hari = 7) {
      const batas = new Date(Date.now() - hari * 86400000).toISOString();
      const semua = await this.all('outbox');
      const buang = semua.filter(o => o.status === 'SYNCED' && o.dibuat < batas);
      for (const o of buang) await this.del('outbox', o.uuid);
      return buang.length;
    }
  };
})();
