/**
 * POS SINDIKAT KARTU — sync.js
 * Mesin sinkronisasi latar belakang.
 *
 * Aturan yang tidak boleh dilanggar:
 *   - Kasir TIDAK PERNAH menunggu sinkronisasi. Nota disimpan lokal lalu dicetak, titik.
 *   - Dokumen hanya dihapus dari outbox setelah server mengonfirmasi UUID-nya.
 *   - Kiriman ganda aman: server menolak UUID yang sudah ada (idempotent).
 */
const Sync = (() => {
  let jalan = false;
  let timerOutbox = null, timerMaster = null;

  /* `umur_jam` — umur data master dalam jam, disiarkan bersama status.
     Lencana digambar oleh penangan yang SINKRON sedangkan umurnya dibaca dari
     IndexedDB; menyelipkan pembacaan async di dalam penggambar berarti lencana
     yang berkedip. Diangkut di sini, penggambarnya tetap sederhana. */
  const status = { mengirim: false, tertahan: 0, ditolak: 0, terakhir: null,
                   galat: null, umur_jam: 0, tertahan_cabang: {} };

  /* Cabang milik SATU baris outbox.
     Baris lama (dibuat sebelum v1.114.0) tidak punya kolomnya; ia jatuh ke
     cabang sekarang — persis perilaku lama. Disengaja: memutakhirkan aplikasi
     tidak boleh mengubah nasib antrean yang sedang berisi di perangkat kasir. */
  const cabangBaris = (o) => o.cabang || APP_STATE.cabang;

  /* Boleh dikirim kalau cabangnya cabang sekarang, atau akunnya memang berhak
     lintas cabang — aturan yang SAMA dengan wajibCabang() di server.

     Menebak "boleh" lalu ditolak IZIN bukan sekadar gagal: penanganan galat di
     bawah MEMBAKAR jatah percobaan untuk kode IZIN, dan tiga kali cukup untuk
     menandai notanya DITOLAK selamanya. Nota yang sehat, cuma sedang menunggu
     orang yang tepat login, tidak boleh mati karena itu. */
  const bolehKirimCabang = (kode) => bolehMenjual() &&
    (kode === APP_STATE.cabang || !!(APP_STATE.flag || {}).akses_lintas_cabang);
  /* PAKET 465.1g: akun mode lihat (Owner) atau tanpa izin penjualan · buat selalu ditolak IZIN oleh server, dan tiga
     penolakan membuat nota sehat milik kasir jadi DITOLAK. Notanya menunggu akun yang boleh berjualan. */
  const bolehMenjual = () => !((APP_STATE.flag || {}).mode_lihat) &&
    (typeof bolehIzin !== 'function' || bolehIzin('penjualan', 'buat'));

  function kabarkan() { document.dispatchEvent(new CustomEvent('sync:status', { detail: { ...status } })); }

  /** Masukkan dokumen penjualan ke antrian kirim. */
  async function antrikanPenjualan(dok) {
    await DB.put('outbox', {
      uuid: dok.uuid, jenis: 'penjualan', status: 'PENDING',
      /* Cabang DICAP DI SINI, saat notanya dibuat — bukan dibaca saat mengirim.
         Sampai v1.113.0 seluruh antrean dikirim dengan `APP_STATE.cabang` pada
         saat KIRIM, jadi nota yang dibuat di SK01 lalu terkirim sesudah orangnya
         login ke SK02 mendarat di SK02, tanpa satu galat pun. Yang salah bukan
         izinnya, melainkan pertanyaannya: cabang sebuah nota adalah fakta saat
         ia dibuat, bukan keadaan layar saat ia kebetulan terkirim. */
      cabang: APP_STATE.cabang,
      dibuat: new Date().toISOString(), percobaan: 0, dokumen: dok
    });
    status.tertahan = await DB.outboxJumlah();
    status.ditolak = (await DB.outboxDitolak()).length;
    kabarkan();
    kirim();   // coba langsung; kalau offline akan gagal diam-diam dan dicoba lagi nanti
  }

  /**
   * Antrikan JEJAK cetak ulang struk di luar shift berjalan.
   *
   * Lewat outbox, bukan dipanggil langsung ke server, karena jejak yang menguap
   * saat internet mati bukan jejak — dan cetak ulang justru paling mungkin
   * terjadi saat kasir sedang sibuk melayani orang di depan meja, bukan saat
   * jaringan sedang bagus.
   */
  async function antrikanCetakUlang(jejak) {
    await DB.put('outbox', {
      uuid: 'CU-' + (jejak.uuid || '') + '-' + Date.now(),
      jenis: 'cetak_ulang', status: 'PENDING',
      dibuat: new Date().toISOString(), percobaan: 0, dokumen: jejak
    });
    kirim();
  }

  /** Kiriman yang sedang berjalan ditunggu, lalu antrean yang tersisa dikirim (PAKET 465.1c: sebelum tutup shift). */
  let _jalanKirim = null;
  async function kirimTuntas() {
    if (_jalanKirim) await _jalanKirim;
    return kirim();
  }

  /** Kirim isi outbox secara berkelompok. */
  function kirim() {
    if (_jalanKirim) return Promise.resolve();
    _jalanKirim = kirimAntrean().finally(() => { _jalanKirim = null; });
    return _jalanKirim;
  }
  async function kirimAntrean() {
    if (status.mengirim || !API.online || !API.getToken()) return;
    const antri = await DB.outboxAntri('PENDING');
    status.tertahan = antri.length;
    status.tertahan_cabang = {};

    /* Umur data DIHITUNG SEBELUM jalan keluar di bawah. Saat online outbox
       hampir selalu kosong, jadi menghitungnya sesudah baris itu berarti
       peringatan data basi tidak akan pernah muncul justru pada perangkat yang
       paling membutuhkannya — jebakan yang sama persis dengan B1. */
    status.umur_jam = await umurDataJam();

    if (!antri.length) { kabarkan(); return; }

    status.mengirim = true; status.galat = null; kabarkan();

    /* Paket penjualan yang sedang dipertaruhkan saat ini. Catch di bawah berada
       DI LUAR perulangan, jadi tanpa penanda ini ia tidak punya cara menyentuh
       dokumen yang barusan ditolak — dan itulah sebabnya penghitung percobaannya
       diam di nol selama ini. */
    let sedangDikirim = [];
    try {
      /* Jejak cetak ulang dikirim satu per satu dan TIDAK menghalangi apa pun:
         kegagalannya hanya membuatnya dicoba lagi nanti. Dikerjakan lebih dulu
         supaya jalan pintas mana pun di bawah tidak ikut melompatinya.
         Tidak dikelompokkan per cabang: `catatCetakUlang` tidak menerima cabang
         sama sekali, servernya memakai cabang sesi. */
      for (const o of antri.filter(o => o.jenis === 'cetak_ulang')) {
        try {
          await API.catatCetakUlang(o.dokumen, { latar: true });   // antrean, bukan klik (bagian 277)
          o.status = 'SYNCED'; o.waktu_sinkron = new Date().toISOString();
        } catch (e) {
          /* DIBATASI (bagian 381) bukan kegagalan catatannya: server sedang
             membatasi frekuensi, jadi tidak dihitung — tanpa ini lima putaran
             sinkron dalam jendela 10 menit membuang catatan yang sah. */
          /* Gangguan jaringan juga bukan (PAKET 465.2f): lima putaran tanpa internet membuang catatan yang sah. */
          if (!['DIBATASI', 'JARINGAN', 'OFFLINE', 'TIMEOUT'].includes(e.kode)) o.percobaan = (o.percobaan || 0) + 1;
          if (o.percobaan >= 5) o.status = 'DITOLAK';
        }
        await DB.put('outbox', o);
      }

      /* Penjualan DIKELOMPOKKAN MENURUT CABANGNYA SENDIRI, lalu tiap kelompok
         dikirim dengan cabangnya masing-masing. Pemaketan BATCH_SIZE terjadi di
         dalam kelompok, bukan di atasnya — satu paket berisi dua cabang harus
         dikirim dengan satu nilai `cabang`, dan nilai apa pun yang dipilih akan
         salah untuk separuh isinya. */
      const perCabang = {};
      antri.filter(o => o.jenis === 'penjualan').forEach(o => {
        const k = cabangBaris(o);
        (perCabang[k] = perCabang[k] || []).push(o);
      });

      /* Kelompok yang tidak berhak dikirim akun ini DITAHAN — tidak dicoba,
         tidak membakar jatah percobaan, dan TIDAK didiamkan: jumlahnya
         disiarkan supaya lencananya bisa menyebut cabang mana yang menunggu.
         Nota yang tertahan tanpa ada yang tahu adalah persis jenis kegagalan
         yang sedang diperbaiki di sini. */
      Object.keys(perCabang).forEach(k => {
        if (!bolehKirimCabang(k)) status.tertahan_cabang[k] = perCabang[k].length;
      });

      for (const kode of Object.keys(perCabang)) {
        if (status.tertahan_cabang[kode]) continue;
        const antriCabang = perCabang[kode];

        for (let i = 0; i < antriCabang.length; i += CONFIG.BATCH_SIZE) {
          const penjualan = antriCabang.slice(i, i + CONFIG.BATCH_SIZE);

          sedangDikirim = penjualan;
          const hasil = await API.kirimPenjualan({
            cabang: kode,
            dokumen: penjualan.map(o => o.dokumen)
          }, { latar: true });
          sedangDikirim = [];   // paketnya selamat; yang gagal sesudah ini bukan salahnya
          /* Cap waktu SERVER kiriman terakhir: ringkasan stok yang lebih tua belum memuat nota ini (465.2g). */
          if (hasil.waktu) await DB.kvSet('nota_terkirim_waktu', hasil.waktu);
          if ((hasil.shift_tutup || []).map(String).includes(String(APP_STATE.idShift || '')))
            document.dispatchEvent(new Event('shift:sudah-tutup'));

          // Diterima maupun duplikat sama-sama berarti "sudah aman di server"
          const beres = new Set([...(hasil.diterima || []), ...(hasil.duplikat || [])]);
          for (const o of penjualan) {
            if (beres.has(o.uuid)) {
              o.status = 'SYNCED'; o.waktu_sinkron = hasil.waktu;
              await DB.put('outbox', o);
              const nota = await DB.get('penjualan', o.uuid);
              if (nota) { nota.status_sync = 'SYNCED'; await DB.put('penjualan', nota); }
            }
          }

          // Dokumen yang ditolak server ditandai agar tidak diulang terus-menerus
          for (const g of (hasil.gagal || [])) {
            const o = penjualan.find(x => x.uuid === g.uuid);
            if (!o) continue;
            o.percobaan = (o.percobaan || 0) + 1;
            o.pesan_galat = g.pesan;
            if (o.percobaan >= 3) o.status = 'DITOLAK';
            await DB.put('outbox', o);
            console.warn('Dokumen ditolak server:', g.uuid, g.pesan);
          }
        }
      }
      status.terakhir = new Date().toISOString();
      await DB.kvSet('sync_terakhir', status.terakhir);
      await DB.outboxBersihkan(7);
    } catch (e) {
      /* Kegagalan tingkat PAKET — `API.kirimPenjualan()` sendiri yang melempar,
         bukan server yang menolak dokumen satu per satu. Dua pertanyaan yang
         BERBEDA harus dijawab di sini, dan menyamakannya adalah asal masalahnya.

         (1) Apakah ini membakar jatah percobaan dokumennya?
             HANYA untuk penolakan yang akan berulang persis sama sampai ada
             manusia yang mengubah sesuatu: IZIN dan VALIDASI. Owner memindahkan
             kasir ke peran yang lupa dicentang `penjualan · buat` sementara 8
             nota tertahan — sejak itu tiap 30 detik ditolak IZIN, dan sampai
             v1.56 penghitungnya tidak pernah naik. Statusnya tetap PENDING
             selamanya: lencana KUNING "8 menunggu", rupanya sama persis dengan
             antrean sehat yang sedang menunggu jaringan.

             Yang lain TIDAK boleh membakarnya. Aplikasi ini offline-first;
             kalau kehabisan sinyal ikut dihitung, tiga kali offline sudah cukup
             membuat nota yang sehat ditandai DITOLAK — jauh lebih mahal daripada
             masalah yang diobati. SESI juga tidak: login ulang menyembuhkannya.
             HTTP 500 juga tidak: server yang tumbang sembuh sendiri.

         (2) Apakah ini pantas terlihat merah di lencana?
             Semua yang bukan gangguan jaringan biasa. Untuk jaringan, keadaannya
             sudah punya lencananya sendiri ("Offline" / "N menunggu"), dan
             lencana yang merah tiap kali sinyal berkedip adalah lencana yang
             berhenti dibaca. */
      var jaringan = ['JARINGAN', 'OFFLINE', 'TIMEOUT'].includes(e.kode);
      status.galat = jaringan ? null : e.message;

      if (['IZIN', 'VALIDASI'].includes(e.kode)) {
        for (const o of sedangDikirim) {
          o.percobaan = (o.percobaan || 0) + 1;
          o.pesan_galat = e.message;
          if (o.percobaan >= 3) o.status = 'DITOLAK';
          await DB.put('outbox', o);
        }
        console.warn('Paket ditolak server:', e.kode, e.message,
                     '(' + sedangDikirim.length + ' dokumen)');
      } else if (!jaringan) {
        console.warn('Sinkronisasi gagal:', e.kode || '-', e.message);
      }
    } finally {
      status.mengirim = false;
      status.tertahan = await DB.outboxJumlah();
      status.ditolak = (await DB.outboxDitolak()).length;
      kabarkan();
    }
  }

  /** Tarik master data bila versinya berubah di server. */
  async function tarikMaster(paksa = false, latar = false) {
    if (!API.online) return { perubahan: false, offline: true };

    /* Dibungkus API.tugas, bukan dibiarkan pada penghitung `panggil()` saja.
       Permintaannya sendiri cepat; yang lama adalah kosongkan() + putBanyak()
       seluruh katalog sesudahnya. Tanpa pembungkus ini penandanya padam persis
       saat pekerjaan terberatnya baru mulai — itulah "loading berhenti, lalu
       beberapa detik kemudian baru muncul notifikasi". */
    return API.tugas(async () => {
      const versi = await DB.kvGet('versi_master', '0');
      /* Galat senyap MENUMPANG denyut ini (bagian 219) — bukan panggilan
         sendiri. Denyutnya sudah jalan tiap 5 menit per perangkat, jadi
         ongkos servernya nol panggilan tambahan.

         Dikosongkan HANYA kalau permintaannya berhasil. Kalau gagal,
         antreannya tetap utuh dan ikut denyut berikutnya — galat yang
         hilang karena jaringan sedang putus adalah galat yang tidak
         pernah dilaporkan sama sekali, dan justru saat jaringan bermasalah
         itulah yang paling banyak pecah. */
      const galat = (typeof antreanGalat === 'function') ? antreanGalat() : [];
      /* Status penyimpanan awet ikut denyut (bagian 278) — layar Perangkat
         menandai tablet yang datanya boleh dibuang peramban. null = tidak
         diketahui (peramban tanpa API ini); server mengabaikannya. */
      let awet = null;
      try { if (navigator.storage && navigator.storage.persisted) awet = await navigator.storage.persisted(); } catch (e) { awet = null; }
      const d = await API.tarikMaster(
        galat.length ? { versi, paksa, galat, awet } : { versi, paksa, awet }, { latar });
      if (galat.length && typeof kosongkanAntreanGalat === 'function') kosongkanAntreanGalat();
      /* Hak akses sesi ikut denyut ini (bagian 292) — di KEDUA jawaban, juga
         saat master tidak berubah: mengubah peran tidak menaikkan versi master. */
      if (d && d.hak && typeof terapkanHakSesi === 'function') await terapkanHakSesi(d.hak);
      if (!d.perubahan) {
        await DB.kvSet('master_diperbarui', new Date().toISOString());
        return d;
      }

      await DB.gantiSemua('produk', d.produk.map(p => ({
        ...p,
        satuan_lain: d.satuan[p.sku] || [],
        tier: d.tier[p.sku] || [],
        varian: d.varian[p.sku] || [],
        /**
         * Indeks pencarian kasir. Sengaja menggabungkan SEMUA yang mungkin diketik orang:
         * nama, SKU, merek, kategori, kolom tipe HP, deskripsi bebas, kata kunci alias,
         * dan daftar kompatibilitas terstruktur.
         *
         * Inilah yang menyelesaikan kasus tempered glass: satu SKU yang cocok untuk puluhan
         * tipe HP tetap ketemu apa pun tipe yang disebut pelanggan.
         */
        _cari: [
          p.nama, p.sku, p.merek, p.tipe_hp, p.kategori, p.deskripsi, p.kata_kunci,
          (p.kompatibel || []).map(k => k.merek + ' ' + k.tipe).join(' ')
        ].filter(Boolean).join(' ').toLowerCase()
      })));

      await DB.gantiSemua('pelanggan', d.pelanggan);

      // Server lama (belum dimigrasi) tidak mengirim `petugas` sama sekali. Menimpa
      // daftar lokal dengan array kosong dalam keadaan itu akan menghapus pilihan
      // petugas dari layar kasir tanpa sebab, jadi yang tidak dikirim dibiarkan.
      if (Array.isArray(d.petugas)) {
        await DB.gantiSemua('petugas', d.petugas);
      }

      /* Catatan uji kecocokan (PAKET 464). Tidak dikirim = gagal dibaca atau server lama: salinan lama dipertahankan,
         karena daftar kosong membuat yang sudah dinyatakan tidak cocok diusulkan lagi. */
      if (Array.isArray(d.uji_kecocokan)) await DB.kvSet('uji_kecocokan', d.uji_kecocokan);

      await DB.kvSet('versi_master', d.versi);
      await DB.kvSet('setting', d.setting);
      await DB.kvSet('cabang_list', d.cabang);
      /* Server lama belum mengirim `lini`. Menimpa dengan array kosong akan
         mengosongkan dropdown meja tanpa sebab — yang tidak dikirim dibiarkan,
         pola yang sama dengan `petugas` di atas. */
      if (Array.isArray(d.lini)) await DB.kvSet('lini_list', d.lini);
      await DB.kvSet('coa', d.coa);
      await DB.kvSet('master_diperbarui', new Date().toISOString());

      document.dispatchEvent(new Event('master:diperbarui'));
      return d;
    /* `{ latar }` WAJIB ikut ke pembungkusnya (bagian 277), bukan hanya ke
       permintaannya: tanpa itu pewaktu 5 menit mengunci SEMUA tombol selama
       tarikan + penyimpanan ulang katalog — "tombol tiba-tiba membeku saat
       standby" (pemilik, 28 Sep 2026). Yang dipicu orang tetap mengunci. */
    }, { latar });
  }

  /** Tarik stok terkini (perkiraan yang dipakai saat offline). */
  async function tarikStok(latar = false) {
    if (!API.online) return;
    try {
      const d = await API.stokTerkini({ cabang: APP_STATE.cabang }, { latar });
      await DB.gantiSemua('stok', d.stok.map(s => ({
        key: s.sku + '|' + (s.kode_varian || ''), sku: s.sku, qty: s.qty
      })));
      await DB.kvSet('stok_diperbarui', new Date().toISOString());
      await DB.kvSet('stok_waktu_server', d.waktu || '');
      document.dispatchEvent(new Event('stok:diperbarui'));
    } catch (e) {
      console.warn('Gagal menarik stok:', e.message);
    }
  }

  /**
   * Tarik stok SELURUH cabang dan simpan di perangkat.
   * Ini bagian "cepat" dari pendekatan hybrid: kasir melihat stok cabang lain seketika,
   * bahkan saat offline. Angkanya bisa tertinggal beberapa menit — untuk memastikan,
   * kasir menekan "cek terkini" yang memanggil API.cekStokTerkini().
   */
  async function tarikStokSemuaCabang(latar = false) {
    if (!API.online) return;
    try {
      const cabang = APP_STATE.cabang, antreKosong = !(await DB.outboxJumlah());
      const d = await API.stokSemuaCabang({}, { latar });
      await DB.gantiSemua('stok_cabang', d.stok.map(s => ({
        key: s.cabang + '|' + s.sku + '|' + (s.kode_varian || ''),
        cabang: s.cabang, sku: s.sku, kode_varian: s.kode_varian || '', qty: s.qty
      })));
      await DB.kvSet('stok_cabang_diperbarui', d.diperbarui || new Date().toISOString());
      if (antreKosong && cabang === APP_STATE.cabang) await segarkanStokSendiri(d, cabang);
      document.dispatchEvent(new Event('stok_cabang:diperbarui'));
    } catch (e) {
      console.warn('Gagal menarik stok antar cabang:', e.message);
    }
  }

  /**
   * PAKET 465.2g: stok cabang SENDIRI ikut segar dari ringkasan yang baru ditarik — tanpa panggilan tambahan. Dulu
   * penjualan atau barang masuk dari perangkat lain baru terlihat sesudah masuk ulang.
   *
   * Ringkasan itu dihitung server tiap 30 MENIT, jadi ia bisa lebih tua daripada yang sudah dipegang perangkat ini:
   * memakainya begitu saja menghidupkan lagi stok barang yang baru terjual. Dipakai HANYA bila capnya (jam server, sama
   * dengan pembandingnya) lebih baru daripada nota terakhir yang terkirim DAN daripada tarikan stok terakhir, antrean
   * kosong sebelum dan sesudahnya, dan barisnya ada — daftar kosong berarti ringkasannya sedang ditulis ulang atau
   * gagal dihitung, bukan stok nol semua.
   */
  async function segarkanStokSendiri(d, cabang) {
    const cap = String((d.diperbarui_cabang || {})[cabang] || '');
    const rows = d.stok.filter(s => s.cabang === cabang);
    if (!cap || !rows.length) return;
    const lama = [await DB.kvGet('nota_terkirim_waktu', ''), await DB.kvGet('stok_waktu_server', '')].map(x => String(x || ''));
    if (lama.some(x => x >= cap)) return;
    /* Tarikan stok lama (sebelum v1.450) tidak bercap server: umurnya tidak diketahui, jadi tidak dibandingkan. */
    if (!lama[1]) return;
    if (await DB.outboxJumlah()) return;
    await DB.gantiSemua('stok', rows.map(s => ({ key: s.sku + '|' + (s.kode_varian || ''), sku: s.sku, qty: s.qty })));
    await DB.kvSet('stok_waktu_server', cap);
    await DB.kvSet('stok_diperbarui', new Date().toISOString());
  }

  /** Stok satu SKU di seluruh cabang, dibaca dari cache lokal (instan). */
  async function stokCabangLain(sku) {
    const semua = await DB.all('stok_cabang');
    return semua.filter(s => s.sku === sku);
  }

  let timerStokCabang = null;

  function mulai() {
    if (jalan) return;
    jalan = true;
    /* Ketiganya LATAR — lihat _sibukOrang di api.js. Tanpa penanda itu layar
       mengunci dirinya sendiri tiap 5 dan 10 menit, tanpa ada yang menekan
       apa pun. */
    timerOutbox = setInterval(kirim, CONFIG.SYNC_INTERVAL_MS);
    timerMaster = setInterval(() => tarikMaster(false, true).catch(() => {}), CONFIG.MASTER_POLL_MS);
    timerStokCabang = setInterval(() => tarikStokSemuaCabang(true), CONFIG.STOK_CABANG_POLL_MS);
    document.addEventListener('koneksi:berubah', () => { if (API.online) kirim(); });
    kirim();
  }

  function berhenti() {
    jalan = false;
    clearInterval(timerOutbox); clearInterval(timerMaster); clearInterval(timerStokCabang);
  }

  /** Umur data master dalam jam — dipakai untuk memperingatkan kasir yang lama offline. */
  async function umurDataJam() {
    const t = await DB.kvGet('master_diperbarui', null);
    if (!t) return Infinity;
    return (Date.now() - new Date(t).getTime()) / 3600000;
  }

  return { mulai, berhenti, kirim, kirimTuntas, antrikanPenjualan, antrikanCetakUlang, tarikMaster, tarikStok,
           tarikStokSemuaCabang, stokCabangLain, umurDataJam,
           get status() { return { ...status }; } };
})();
