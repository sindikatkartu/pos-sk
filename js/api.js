/**
 * POS SINDIKAT KARTU — api.js
 * LAPISAN ABSTRAKSI API (Prinsip P4 pada blueprint).
 *
 * Seluruh aplikasi HANYA berbicara ke objek API di file ini. Tidak ada satu pun
 * modul lain yang tahu bahwa backend-nya Google Apps Script. Kalau suatu hari
 * pindah ke Supabase/Postgres, cukup ganti isi fungsi `panggil()` di bawah —
 * sisa aplikasi tidak perlu disentuh sama sekali.
 */
const API = (() => {
  let _token = null;
  let _online = navigator.onLine;

  window.addEventListener('online',  () => { _online = true;  document.dispatchEvent(new Event('koneksi:berubah')); });
  window.addEventListener('offline', () => { _online = false; document.dispatchEvent(new Event('koneksi:berubah')); });

  /**
   * Pemanggilan mentah ke backend.
   * Content-Type sengaja text/plain agar browser TIDAK melakukan preflight OPTIONS
   * (Apps Script tidak menjawab OPTIONS, jadi preflight akan selalu gagal).
   */
  /**
   * Berapa permintaan yang sedang berjalan. Dihitung DI SINI, bukan di tiap
   * pemanggil, karena ini satu-satunya pintu keluar aplikasi — dengan begitu
   * setiap permintaan otomatis ikut terhitung, termasuk yang ditulis nanti.
   */
  let _sibuk = 0;
  /**
   * Berapa permintaan yang lahir dari TINDAKAN ORANG — bukan dari timer.
   *
   * Dihitung terpisah karena keduanya menuntut perlakuan yang berlawanan.
   * `_sibuk` menyalakan garis muat di puncak layar, dan garis itu memang harus
   * ikut menyala untuk sinkronisasi latar: pemakainya berhak tahu ada yang
   * sedang berjalan. Tapi KUNCI layar tidak boleh mengikutinya —
   * `tarikMaster` jalan tiap 5 menit dan `tarikStokSemuaCabang` tiap 10 menit,
   * jadi layar akan mengunci dirinya sendiri secara berkala tanpa ada yang
   * menekan apa pun. Yang melihatnya menyimpulkan aplikasinya rusak, dan dia
   * benar.
   *
   * Bawaannya "dari orang". Yang latar sedikit dan namanya diketahui
   * (`sync.js`), sedangkan endpoint yang ditulis nanti hampir pasti lahir dari
   * tombol — jadi yang harus diingat penulisnya adalah pengecualiannya, bukan
   * kelazimannya.
   */
  let _sibukOrang = 0;

  /**
   * MEMUAT MEMBEKUKAN ISI LAYAR (bagian 433). Pemilik 18 Okt 2026: "ketika ada
   * aksi proses loading, masih banyak layar yang saya rasa tidak dibekukan" —
   * memuat, menyimpan, dan mencetak/ekspor; menu samping TETAP bisa dipakai
   * saat memuat (alasan bagian 266: Dashboard pertama ±23 detik tidak boleh
   * menjebak orang); Kasir dikecualikan.
   *
   * Bacaan (HANYA_BACA) tidak menyalakan body.tunggu. Bacaan yang lahir dari
   * TINDAKAN ORANG — dimulai ≤ 1,5 detik sesudah ketukan/ganti pilihan/Enter,
   * atau selagi bacaan orang lain masih berjalan (rantai muat layar) — memberi
   * kelas .memuat pada WADAHNYA saja: modal yang terbuka, atau layar aktif.
   * Menu samping & bilah atas di luar wadah itu, jadi orang tetap bisa pergi.
   * Bacaan timer (sinkron 5 menit, lencana, cek diskon) tidak lahir dari
   * tindakan, jadi layar tidak membeku sendiri secara berkala — penyakit yang
   * sudah pernah terjadi (lihat _sibukOrang di atas). Batas keras 60 detik.
   *
   * Dua jalur yang dulu lolos (penyapu uji-beku-popup, bagian 466):
   * (1) rantai muat layar (API.tugas baca:true) SELALU membekukan wadahnya —
   *     ia hanya dipakai memuat layar, tidak pernah oleh timer, sedangkan muat
   *     awal / bukaLayar dari kode lahir tanpa ketukan dan dulu menggambar
   *     rangka di atas kendali yang hidup;
   * (2) tulisan orang yang SELESAI menyegarkan jendela gestur — muat ulang
   *     sesudah Simpan yang 2–4 detik dulu jatuh di luar 1,5 detik.
   */
  /* BATAS_MEMUAT bukan lagi pelepas biasa (ADR-0606, Paket 3 butir 3.3): kunci memuat lepas saat
     muatannya SELESAI — setiap _mulaiMemuat berpasangan dengan _akhiriMemuat di finally, dan tiap
     panggilan berbatas waktu sendiri. Dulu ia lepas sendiri sesudah 60 dtk padahal laporan menunggu
     sampai 90 dtk + ulang, dan layar yang masih memuat bisa diklik. Sepuluh menit tinggal jaring
     pengaman untuk cacat yang tidak terduga, di atas batas waktu terpanjang (rotasi arsip 300 dtk). */
  const JENDELA_GESTUR = 1500, BATAS_MEMUAT = 600000;
  let _gestur = 0, _bacaOrang = 0;
  if (typeof document !== 'undefined') {
    ['pointerdown', 'change', 'keydown'].forEach((t) => document.addEventListener(t, (e) => {
      if (t === 'keydown' && e.key !== 'Enter') return;
      _gestur = Date.now();
    }, true));
    /* Penahan Enter/Spasi selama .memuat ada di app.js (ADR-0606 butir 3.3), bersama pendengar papan
       ketik lain yang memeriksa body.tunggu. */
  }
  const _dariOrang = () => Date.now() - _gestur < JENDELA_GESTUR || _bacaOrang > 0;
  function _mulaiMemuat() {
    if (typeof document === 'undefined') return null;
    /* Kasir dikecualikan SELURUHNYA — juga tirainya (#tiraiSukses, #tiraiBayar,
       #tiraiUmum …), yang berada di luar #layarKasir. Temuan peninjau-rilis:
       layar sukses membeku selama struk dicetak lewat Bluetooth. */
    const layar = document.querySelector('.layar.aktif');
    if (!layar || layar.id === 'layarKasir') return null;
    const el = document.querySelector('.tirai.tampil .modal') || layar;
    el._memuat = (el._memuat || 0) + 1;
    el.classList.add('memuat');
    clearTimeout(el._batasMemuat);
    el._batasMemuat = setTimeout(() => { el._memuat = 0; el.classList.remove('memuat'); }, BATAS_MEMUAT);
    return el;
  }
  function _akhiriMemuat(el) {
    if (!el) return;
    el._memuat = Math.max(0, (el._memuat || 0) - 1);
    if (!el._memuat) { clearTimeout(el._batasMemuat); el.classList.remove('memuat'); }
  }
  /** Pekerjaan di perangkat (cetak Bluetooth, ekspor berkas, kirim label) membekukan wadahnya juga. */
  async function tahanLayar(fn) {
    const el = _mulaiMemuat();
    try { return await fn(); } finally { _akhiriMemuat(el); }
  }

  /**
   * PANGGILAN YANG HANYA MEMBACA — tidak mengunci layar (bagian 266).
   *
   * Sejak v1.256 (bagian 262) setiap permintaan orang mengunci klik dan
   * pindah menu SEKETIKA. Tujuannya menahan TINDAKAN ganda — satu uuid setoran
   * terpakai di dua cabang karena Terima ditekan dua kali. Tapi kunci yang sama
   * ikut menahan orang di layar yang sedang MEMUAT: diukur 26 Sep 2026, Produk
   * 7 detik dan Dashboard pertama ±23 detik tidak bisa ditinggalkan. Membaca
   * dua kali tidak merusak apa pun; menyimpan dua kali merusak.

   * Keputusan pemilik 26 Sep 2026: kunci hanya saat MENYIMPAN. Daftar ini
   * sengaja DAFTAR PUTIH: aksi yang lupa dicantumkan tetap mengunci (lambat
   * tapi aman), tidak ada aksi tulis yang bisa lolos karena kelalaian. Setiap
   * namanya wajib ada di AMAN_DIULANG juga — dijaga uji.js.
   */
  const HANYA_BACA = new Set([
    'absen_siap', 'daftar_absensi', 'foto_absen', 'foto_absen_hari',
    /* PAKET 12.1: daftar nomor seri / MSISDN bahan — hanya membaca. */
    'nomor_bahan',
    /* ADR-0595: "saya di toko mana?" dari halaman absen HP — hanya membaca. */
    'absen_hp_lokasi',
    'ping', 'tarik_master', 'shift_aktif', 'daftar_shift', 'laporan_shift',
    'stok_terkini', 'kartu_stok', 'daftar_kas', 'laporan_penjualan', 'laporan_nota', 'laporan_pelanggan', 'laporan_kunjungan', 'laporan_produk',
    'laporan_diskon', 'laba_rugi', 'hpp_stok_minus', 'neraca', 'neraca_saldo', 'laporan_tahunan', 'omzet_pajak', 'uji_kebenaran', 'ringkasan_dashboard', 'denyut_nota',
    'daftar_produk', 'produk_satu', 'peta_sku', 'daftar_nama_sku', 'cek_hapus_produk', 'lencana_nav', 'produk_terjual', 'daftar_pelanggan',
    'daftar_supplier', 'daftar_user', 'daftar_peran', 'daftar_cabang_admin',
    'daftar_gaji', 'saldo_poin_gaji', 'poin_slip_gaji', 'daftar_kasbon', 'matriks_pulsa', 'daftar_aset', 'daftar_coa',
    'daftar_setting', 'daftar_piutang', 'daftar_utang', 'daftar_bayar_utang', 'log_audit', 'log_galat', 'harga_janggal', 'transaksi_janggal', 'stok_janggal',
    'daftar_pembelian', 'rincian_pembelian', 'daftar_petugas', 'foto_petugas', 'avatar_akun', 'laporan_poin', 'daftar_transfer',
    'stok_semua_cabang', 'cek_stok_terkini', 'daftar_permintaan', 'daftar_retur_beli', 'daftar_rencana_beli', 'produk_supplier',
    'cari_pembelian', 'data_grafik', 'ukuran_berkas', 'daftar_opname', 'detail_opname',
    'shift_belum_setor', 'arus_kas', 'filter_opname', 'daftar_retur', 'pantau_retur', 'cari_nota', 'daftar_perangkat',
    'daftar_minta_void', 'daftar_lini', 'keadaan_pulsa_pos', 'daftar_sumber_pulsa',
    'daftar_rusak', 'foto_rusak', 'daftar_expired', 'riwayat_rusak', 'kerugian_persediaan', 'riwayat_persetujuan',   /* PAKET 441 — membaca saja */
    'daftar_klaim', 'sumber_klaim', 'ringkas_klaim', 'utang_klaim',   /* PAKET 435.1 — membaca saja */
    'daftar_uji_kecocokan', 'foto_uji_kecocokan',   /* PAKET 464 — membaca saja */
    'shift_pulsa_aktif', 'daftar_shift_pulsa', 'riwayat_koreksi_shift_pulsa', 'foto_pulsa',
    'rincian_shift_pulsa', 'saldo_pulsa_cabang', 'ringkasan_konsolidasi', 'accurate_periode',
    'daftar_jurnal_manual', 'daftar_koreksi', 'buku_besar', 'daftar_akun_bergerak', 'rincian_jurnal', 'jurnal_dokumen', 'rincian_nota',
    'laporan_kiriman_internal',   /* PAKET 18.1 (ADR-0682): layar Kiriman Internal — membaca saja */
    'status_periode',
    /* Pengajuan diskon ke Owner (bagian 288): kasir menanyakan keputusan tiap
       beberapa detik, Owner membaca antreannya — keduanya membaca saja. */
    'cek_diskon',
    /* bagian 445 */
    'data_produksi',
    /* ADR-0606 (Paket 3 butir 3.3): Rekon bank membaca saja (simpan lewat simpan_rekon_bank). Di luar
       daftar ini membuka tab Rekon membekukan dan meredupkan SELURUH aplikasi, tidak seperti tab lain. */
    'rekon_bank'
  ]);
  /** Apakah permintaan ini mengunci layar: dari orang DAN bukan sekadar membaca. */
  const mengunci = (aksi, opsi) => opsi.latar !== true && !HANYA_BACA.has(aksi);
  /* Bacaan yang SENGAJA di luar HANYA_BACA tetapi tidak menulis apa pun di
     server (apiKotakPersetujuan, 11_Admin.gs): dipanggil lonceng tiap layar
     dibuka, jadi tidak boleh ikut membuang simpanan daftar (bagian 500).
     Tujuh berikutnya (bagian 501) juga tidak mengubah data daftar mana pun:
     membuka kunci layar dengan PIN, ekspor, dan bacaan pulsa/impor. (rekon_bank pindah ke
     HANYA_BACA, ADR-0606.) */
  const BACA_LAIN = new Set(['kotak_persetujuan', 'buka_kunci', 'ekspor',
    'template_impor', 'baca_berkas_impor',
    /* bagian 519: absen menulis baris absensi saja — tidak ada daftar tersimpan yang memuatnya. */
    'absen',
    /* ADR-0595: absen dari HP dan ganti PIN absennya — sama, tidak menyentuh daftar tersimpan mana pun.
       ADR-0606: keadaan absen hari ini untuk halaman HP (membaca, tetapi lewat gerbang PIN). */
    'absen_hp', 'absen_hp_pin', 'absen_hp_status']);

  /**
   * JEJAK WAKTU per aksi — bahan diagnosa, bukan hiasan.
   *
   * Dilaporkan pemilik 7 Sep 2026: layar Stok/Produk/Laporan "lebih dari 8
   * detik, kadang gagal". Angka itu sendiri tidak bisa dipakai memperbaiki apa
   * pun, karena ia menggabungkan dua hal yang obatnya BERTOLAK BELAKANG:
   * server yang berpikir lama (perbaiki kuerinya) dan perjalanan yang lama
   * (kurangi jumlah panggilan, gambar dari data lokal). Menebak salah satunya
   * berarti separuh kemungkinan mengerjakan yang sia-sia berhari-hari.
   *
   * Server melaporkan waktunya sendiri lewat `_ms` pada amplop jawaban (lihat
   * `_keluar` di 04_Api.gs); total dikurangi `_ms` adalah perjalanannya.
   *
   * Disimpan DI MEMORI saja, dan dibatasi. Menulisnya ke IndexedDB berarti satu
   * penulisan tambahan pada tiap permintaan — pengukur yang ikut memperlambat
   * apa yang diukurnya. Konsekuensinya jujur: jejaknya hilang saat halaman
   * dimuat ulang, dan itu memang cukup untuk membuka satu layar lalu melihat
   * angkanya.
   */
  const _JEJAK_MAKS = 200;
  const _jejak = [];

  function _catatWaktu(aksi, total, server, galat, ulang) {
    _jejak.push({ aksi, total: Math.round(total),
                  server: server === null || server === undefined ? null : Math.round(server),
                  galat: galat || null, ulang: ulang || 0, waktu: Date.now() });
    if (_jejak.length > _JEJAK_MAKS) _jejak.shift();
  }

  /** Ringkasan per aksi: jumlah, tengah, terburuk — total maupun sisi server. */
  function ringkasanWaktu() {
    const per = {};
    _jejak.forEach(j => {
      const a = per[j.aksi] || (per[j.aksi] = { aksi: j.aksi, n: 0, galat: 0, ulang: 0, total: [], server: [] });
      a.n++;
      if (j.galat) a.galat++;
      a.ulang += j.ulang || 0;
      a.total.push(j.total);
      if (j.server !== null) a.server.push(j.server);
    });
    /* TENGAH, bukan rata-rata: satu permintaan 30 detik yang kena batas waktu
       akan menarik rata-rata sepuluh permintaan sehat ke angka yang tidak
       pernah dialami siapa pun. */
    const tengah = (arr) => {
      if (!arr.length) return null;
      const u = arr.slice().sort((x, y) => x - y);
      return u[Math.floor(u.length / 2)];
    };
    return Object.values(per).map(a => ({
      aksi: a.aksi, n: a.n, galat: a.galat, ulang: a.ulang,
      total: tengah(a.total), server: tengah(a.server),
      /* Perjalanan dihitung dari TENGAH masing-masing, bukan tengah selisihnya.
         Cukup untuk memutuskan sisi mana yang dikerjakan, dan tidak berpura-pura
         lebih teliti daripada itu. */
      jalan: tengah(a.total) === null || tengah(a.server) === null
        ? null : Math.max(0, tengah(a.total) - tengah(a.server)),
      terburuk: Math.max.apply(null, a.total)
    })).sort((x, y) => y.terburuk - x.terburuk);
  }
  const _kabar = () => document.dispatchEvent(
    new CustomEvent('api:sibuk', { detail: { jumlah: _sibuk, orang: _sibukOrang } }));

  /**
   * JAWABAN YANG HILANG DI JALUR GOOGLE — dan mengapa diulang DI SINI.
   *
   * Diukur 13 Sep 2026 (KONTEKS §164). Satu POST ke /exec dijawab Google
   * dengan 302 ke script.googleusercontent.com/macros/echo; hop kedua itulah
   * yang sesekali menjawab 404 atau baru menjawab sesudah 7–69 detik, PADAHAL
   * skripnya sudah selesai (dasbor eksekusi mencatat SELESAI 1 detik pada
   * jam yang sama). Dari sesi Owner pukul 12.00, 6 dari 8 panggilan pembuka
   * gagal "HTTP 404" dalam 18–36 detik. Kodenya tidak salah; jawabannya yang
   * tidak sampai — dan layar yang menyerah pada 404 pertama membuat seluruh
   * aplikasi tampak mati padahal servernya sehat.
   *
   * Pengulangannya di sini, satu pintu yang dilalui SETIAP permintaan — bukan
   * di delapan puluh pemanggil. Yang diulang hanya aksi yang AMAN diulang:
   * pembacaan, dan tulisan yang servernya menjaga duplikat per uuid (kiriman
   * ulang dijawab "duplikat: true", tidak ditulis dua kali). "kirim_penjualan"
   * sengaja TIDAK di daftar: ia sudah dibungkus ulang() di bawah, dan dua lapis
   * berarti sembilan percobaan.
   *
   * Tulisan tanpa penjaga (buka/tutup shift, void, tutup buku, terima transfer,
   * proses permintaan, akun & peran) TIDAK diulang: jawaban yang hilang bukan
   * bukti datanya tidak masuk. Untuk itu pesannya menyebut kemungkinan itu,
   * supaya orang memeriksa dulu sebelum menekan lagi (5 Sep 2026: pembelian
   * 101 baris masuk dua kali karena "gagal" dipercaya begitu saja).
   *
   * Setiap nama di sini harus ada rutenya di 04_Api.gs — dijaga uji.js.
   */
  const AMAN_DIULANG = new Set([
    /* pembacaan */
    'ping', 'tarik_master', 'shift_aktif', 'daftar_shift', 'laporan_shift',
    'stok_terkini', 'kartu_stok', 'daftar_kas', 'laporan_penjualan', 'laporan_nota', 'laporan_pelanggan', 'laporan_kunjungan', 'laporan_produk',
    'laporan_diskon', 'laba_rugi', 'hpp_stok_minus', 'neraca', 'neraca_saldo', 'laporan_tahunan', 'omzet_pajak', 'uji_kebenaran', 'ringkasan_dashboard', 'denyut_nota',
    'daftar_produk', 'produk_satu', 'peta_sku', 'daftar_nama_sku', 'cek_hapus_produk', 'lencana_nav', 'produk_terjual', 'daftar_pelanggan',
    'daftar_supplier', 'daftar_user', 'daftar_peran', 'daftar_cabang_admin',
    'daftar_gaji', 'saldo_poin_gaji', 'poin_slip_gaji', 'daftar_kasbon', 'matriks_pulsa',
    'daftar_aset', 'daftar_coa', 'rekon_bank', 'kotak_persetujuan', 'riwayat_persetujuan',
    'daftar_setting', 'daftar_piutang', 'daftar_utang', 'daftar_bayar_utang', 'log_audit', 'log_galat', 'harga_janggal', 'transaksi_janggal', 'stok_janggal',
    'daftar_pembelian',
    'rincian_pembelian', 'daftar_petugas', 'foto_petugas', 'avatar_akun', 'laporan_poin', 'daftar_transfer',
    'stok_semua_cabang', 'cek_stok_terkini', 'daftar_permintaan', 'daftar_retur_beli',
    'cari_pembelian', 'data_grafik', 'ukuran_berkas', 'daftar_opname', 'detail_opname',
    'shift_belum_setor', 'arus_kas',
    'filter_opname', 'daftar_retur', 'pantau_retur', 'cari_nota', 'daftar_perangkat', 'baca_berkas_impor',
    'daftar_minta_void', 'ubah_perangkat', 'daftar_lini',
    'keadaan_pulsa_pos', 'daftar_sumber_pulsa', 'shift_pulsa_aktif', 'daftar_shift_pulsa',
    'riwayat_koreksi_shift_pulsa',
    'foto_pulsa',
    'rincian_shift_pulsa', 'saldo_pulsa_cabang', 'ringkasan_konsolidasi', 'accurate_periode',
    /* tulisan yang servernya menjaga duplikat per uuid */
    'hitung_ulang_bulan',   /* Paket 5 butir 5.10 — menghitung ulang saldo_bulanan; mengulang = hasil sama */
    'simpan_kas', 'transfer_bank', 'dokumen_kas', 'jurnal_manual', 'daftar_jurnal_manual', 'daftar_koreksi', 'buku_besar', 'daftar_akun_bergerak', 'rincian_jurnal', 'jurnal_dokumen', 'rincian_nota',
    'laporan_kiriman_internal',   /* PAKET 18.1 (ADR-0682): layar Kiriman Internal — membaca saja */
    'status_periode',
    'simpan_pembelian', 'kirim_transfer', 'buat_permintaan',
    /* ADR-0581: draft & pesan PO dijaga uuid-nya (pesan yang diulang dijawab nomor yang sama). */
    'simpan_rencana_beli', 'pesan_rencana_beli', 'daftar_rencana_beli', 'produk_supplier',
    'buat_retur', 'buat_retur_beli', 'buat_opname', 'posting_opname',
    'bayar_piutang', 'bayar_utang',
    /* Pengajuan void dijaga uuid-nya sendiri di MASTER; keputusan yang sudah
       DISETUJUI dijawab "duplikat", tidak pernah membatalkan nota dua kali.
       Justru inilah aksi yang paling perlu diulang otomatis: 404 di tengah
       persetujuan meninggalkan admin menebak apakah notanya jadi batal. */
    'ajukan_void', 'putus_minta_void', 'tarik_minta_void',
    /* PAKET 430.2: pengajuan berkunci uuid, putusan menjawab "duplikat", isian expired
       hanya menulis tanggal yang berbeda — ketiganya aman diulang; tiga lainnya bacaan. */
    'ajukan_rusak', 'putus_rusak', 'isi_expired_pembelian', 'isi_faktur_pajak', 'simpan_isi_2026', 'daftar_rusak', 'foto_rusak', 'daftar_expired',
    'riwayat_rusak', 'kerugian_persediaan',
    /* PAKET 464: berkunci uuid, dan putusan yang sudah tercapai dijawab "duplikat". */
    'kirim_uji_kecocokan', 'tambah_kandidat_uji', 'putus_uji_kecocokan', 'daftar_uji_kecocokan', 'foto_uji_kecocokan',
    /* PAKET 435.1: klaim garansi — buat berkunci uuid per barang, serah/batal/selesai menjawab
       "duplikat" bila keadaannya sudah tercapai, dan potong utang ditandai di baris klaimnya. */
    'buat_klaim', 'serah_klaim', 'batal_klaim', 'selesai_klaim',
    'daftar_klaim', 'sumber_klaim', 'ringkas_klaim', 'utang_klaim',
    /* bagian 288: dua bacaan, dan menarik pengajuan yang sudah ditarik hanya
       memulangkan keadaannya — tidak menulis apa pun untuk kedua kalinya. */
    'cek_diskon', 'batal_diskon',
    /* bagian 445: bacaan modul Produksi, dan tiga tulisan yang servernya menjaga
       duplikat per uuid dokumen (mutasi_stok / jurnal). */
    'data_produksi', 'simpan_produksi', 'isi_saldo_inject', 'cocok_saldo_inject',
    /* PAKET 12.1: bacaan nomor bahan; Keluarkan nomor dijaga per uuid (ulangan = duplikat). */
    'nomor_bahan', 'keluarkan_nomor',
    /* bagian 542: redeem bonus dijaga _sudahDijurnal per uuid, sama dengan isi saldo. */
    'redeem_bonus_inject',
    /* bagian 465: Terima yang diulang dijawab duplikat — baris antrean sudah
       DITERIMA, tidak ada lapisan kedua. */
    'terima_produksi',
    /* bagian 519: absen membawa arahnya — masuk/pulang yang diulang
       memulangkan baris yang sudah ada, tidak menulis kedua kali. */
    'absen_siap', 'absen',
    /* ADR-0595: cek lokasi absen HP hanya membaca. (absen_hp dan absen_hp_pin
       TIDAK di sini: keduanya membawa PIN — lihat TIDAK_DIULANG.) */
    'absen_hp_lokasi',
    /* bagian 520: dua bacaan menu Absensi. */
    'daftar_absensi', 'foto_absen', 'foto_absen_hari',
    /* bagian 521: izin/sakit yang diulang dijawab "sudah" — satu petugas satu
       catatan per tanggal, tidak pernah baris kedua. */
    'catat_izin_absen'
  ]);
  /* Endpoint yang SENGAJA tidak diulang otomatis — seluruhnya MENULIS, dan
     ditetapkan dengan membaca badan fungsinya, bukan menebak dari namanya
     (19 Sep 2026; enam di antaranya menulis lewat fungsi lain — _siapVoid,
     cabutSesi, audit — jadi penyapu penanda sederhana melewatkannya).

     Daftar ini ada bukan untuk dibaca manusia, melainkan supaya endpoint BARU
     tidak bisa lolos tanpa keputusan: uji statis menuntut setiap `case` di
     04_Api.gs muncul di salah satu dari dua daftar ini. Yang tidak terdaftar
     berarti BELUM DIPUTUSKAN, bukan berarti aman — dan sebelum penjaga ini ada,
     sebuah endpoint baca yang lupa didaftarkan akan melempar galat ke layar
     tiap kali Google menjawab 404 sesaat. */
  const TIDAK_DIULANG = new Set([
    /* PAKET 12.1: batal yang diulang menjawab "sudah dibatalkan" untuk yang sebenarnya berhasil. */
    'batal_keluar_nomor',
    'batal_opname', 'batal_pembelian', 'batal_bayar_utang', 'periksa_pembelian', 'batal_permintaan', 'ubah_permintaan', 'batal_transfer', 'batal_rencana_beli',
    'buka_shift', 'buka_shift_pulsa', 'catat_cetak_ulang',
    'buka_kunci', 'catat_keluar_paksa', 'ekspor', 'ganti_cabang', 'ganti_pin',
    /* ADR-0595: ganti PIN absen yang diulang membawa PIN lama yang sudah tidak
       berlaku — terhitung PIN salah dan menakut-nakuti orang yang PIN-nya
       justru sudah berganti. Absen dari HP sama-sama membawa PIN: tulisannya
       memang aman diulang (baris yang sudah ada dipulangkan), tetapi PIN yang
       SALAH dihitung server di tiap kiriman — satu salah ketik yang jawabannya
       hilang di jalan terhitung tiga kali, dan salah ketik berikutnya mengunci
       kodenya 15 menit di depan toko yang masih tutup (temuan peninjau-rilis).
       ADR-0606 (butir 3.2): kiriman ulang absen_hp kini dikerjakan HALAMAN ABSEN
       sendiri, sekali, dengan nomor permintaan yang sama — server mengenali
       ulangannya dan menjawab sama, PIN salah tidak dihitung dua kali. Pengulang
       bawaan di sini tetap MATI untuk absen_hp: ia tidak membawa nomor itu.
       absen_hp_status (cek keadaan di latar, butir 3.1) juga membawa PIN. */
    'absen_hp', 'absen_hp_pin', 'absen_hp_status',
    'hapus_perangkat', 'hapus_shift_pulsa', 'batal_shift_pulsa', 'koreksi_shift_pulsa', 'koreksi_shift', 'koreksi_absen', 'hapus_absen', 'susulan_shift_pulsa', 'rapikan_setoran_ganda', 'impor_master',
    /* ADR-0633: ulangan sesudah ganti nama berhasil tidak menemukan nama lamanya lagi dan menjawab galat. */
    'ganti_nama_sku', 'hapus_nama_sku',
    'kirim_penjualan',
    'logout', 'nonaktifkan_produk', 'hapus_produk', 'otorisasi_diskon', 'proses_permintaan',
    'reset_pin_user', 'rotasi_arsip', 'selesai_hitung', 'setujui_perangkat',
    'siapkan_pulsa_pos', 'simpan_cabang', 'simpan_hitungan',
    /* `simpan_aset` membuat kode baru tiap kali untuk aset yang belum punya
       kode — ulangan sesudah timeout melahirkan aset kedua yang identik.

       `susutkan` MEMANG idempoten (periode yang sudah berjurnal dilewati),
       tapi pemeriksaannya membaca lalu menulis tanpa kunci. Dua panggilan
       yang berbarengan — persis yang dilakukan ulangan otomatis sesudah
       timeout — bisa sama-sama melihat "belum ada jurnal". Jurnal penyusutan
       ganda itu uang di buku, dan membatalkannya jauh lebih mahal daripada
       menyuruh orang menekan tombolnya sekali lagi. */
    'simpan_aset', 'susutkan', 'lepas_aset',
    /* `tandai_galat_dibaca` MEMANG idempoten — menandai yang sudah ditandai
       tidak mengubah apa pun. Yang membuatnya masuk daftar ini barisnya di
       log_audit: tiap ulangan menulis satu BACA_GALAT lagi, dan jejak audit
       yang penuh duplikat dari ulangan otomatis jadi lebih sulit dibaca
       persis saat orang sedang menelusuri sesuatu. */
    'tandai_galat_dibaca', 'balik_jurnal_manual',
    'tandai_harga_ditinjau',   /* Paket 5 butir 5.9 — idempoten di server, tetap tidak diulang diam-diam */
    'tandai_kejadian_ditinjau',   /* Paket 7 butir 7.6 & 7.5 (juga "Tandai semua") — sama */
    'simpan_lini', 'simpan_pelanggan', 'simpan_peran', 'simpan_petugas', 'simpan_foto_petugas', 'simpan_avatar_akun',
    'simpan_produk_lengkap', 'simpan_setting',
    'simpan_sumber_pulsa', 'simpan_supplier', 'simpan_user', 'tambah_cabang',
    'tandai_butuh_pasang', 'tetapkan_cabang_produk', 'template_impor',
    'siapkan_gaji', 'hapus_gaji', 'simpan_gaji', 'bayar_gaji', 'beri_kasbon', 'terima_transfer', 'tutup_buku',
    'tutup_shift', 'tutup_shift_pulsa', 'unggah_accurate', 'unggah_akun_accurate', 'unggah_foto_pulsa', 'hapus_foto_pulsa', 'catat_topup_pulsa',
    'void_penjualan',
    /* Migrasi kode pelanggan (bagian 287): idempoten, tapi tiap panggilan
       menulis satu baris log_audit — ulangan otomatis mengotori jejaknya. */
    /* bagian 288: ulangan otomatis mengajukan dua kali / memutus yang sudah
       diputus dan memulangkan galat untuk keputusan yang sebenarnya berhasil. */
    'ajukan_diskon', 'putus_diskon',
    /* bagian 443: ulangan otomatis mengajukan koreksi dua kali / mengesahkan
       yang sudah disahkan. */
    'putus_koreksi',
    /* bagian 445: aplikasi baru melahirkan sub-akun; batal produksi membalik
       stok & jurnal — jawaban yang hilang bukan bukti tidak terjadi. */
    'simpan_aplikasi_inject', 'hapus_aplikasi_inject', 'batal_produksi',
    /* bagian 465: Tolak membatalkan produksi; ulangan menjawab "sudah
       diputuskan" untuk penolakan yang sebenarnya berhasil. Terima TIDAK di
       sini — ulangannya dijawab duplikat, aman diulang. */
    'tolak_produksi',
    /* bagian 296: ulangan otomatis bisa membuat akun dua kali (kode berikutnya
       berbeda, jadi duplikatnya lolos pemeriksaan kode). */
    'simpan_coa', 'hapus_coa', 'ajukan_coa', 'putus_coa',
    /* bagian 298: ulangan otomatis bisa memposting jurnal selisih dua kali. */
    'koreksi_saldo_pulsa',
    /* bagian 304: kunci yang diulang dijawab STATUS "sudah dikunci" untuk
       penguncian yang sebenarnya berhasil. */
    'simpan_rekon_bank',
    /* bagian 457: buka kunci yang diulang dijawab "tidak sedang dikunci". */
    'buka_rekon_bank'
  ]);

  /* Status yang lahir dari JALUR, bukan dari kode: 404 (echo Google hilang),
     408/429 (antre), 5xx (pintu depan). 400/401/403 bukan — itu jawaban tentang
     permintaannya, dan mengulanginya cuma mengulangi penolakannya. */
  const STATUS_SEMENTARA = new Set([404, 408, 429, 500, 502, 503, 504]);
  /* Dua ulangan, jeda menaik. Yang ketiga kalinya masih gagal berarti Google
     sedang tidak bisa dipakai, dan menunggu lebih lama hanya menahan layar. */
  const JEDA_ULANG_MS = [1500, 4000];
  const _tunggu = (ms) => new Promise(r => setTimeout(r, ms));

  /* TIMEOUT ikut: hop yang lambat 30–69 detik memutus sambungan sementara
     servernya selesai — untuk aksi yang aman diulang, mengulanginya benar. */
  function _sementara(e) {
    if (e.kode === 'HTTP') return STATUS_SEMENTARA.has(e.status);
    return e.kode === 'SERVER_HTML' || e.kode === 'JARINGAN' || e.kode === 'TIMEOUT';
  }

  /* ---------- Permintaan yang tertahan saat tabnya dibekukan ---------- */

  /**
   * BATAS WAKTU YANG TIDAK IKUT MATI BERSAMA TABNYA.
   *
   * `_sekali()` menjaga dirinya dengan `setTimeout(… ctrl.abort())`. Itu cukup
   * selama halamannya hidup, dan tidak cukup sama sekali begitu Chrome
   * MEMBEKUKAN tabnya: tab beku tidak menjalankan apa pun. Timernya tidak
   * berdetak, callback fetch-nya tidak diproses, dan `finally` tidak pernah
   * sampai — jadi `_sibuk` tertinggal di atas nol dan layarnya terkunci
   * "sedang memuat" padahal tidak ada satu pun yang sedang berjalan.
   *
   * Terjadi 18 Sep 2026 pada `setup_pulsa`, di laptop: diukur 196 detik masih
   * menunggu, batas 60 detiknya TIDAK menggigit, dan dasbor eksekusi Apps
   * Script tidak mencatat satu pun doPost pada jam itu — permintaannya bahkan
   * belum sempat berangkat. Empat gejala, satu sebab (KONTEKS bagian 185).
   *
   * Yang bisa diperbuat BUKAN menggigit selama beku — tidak ada kode kita yang
   * jalan di sana — melainkan menggigit begitu tabnya BANGUN. Karena itu
   * ukurannya JAM DINDING, bukan timer: jam dinding tetap maju selama tabnya
   * tidur, timer tidak. Penjaga yang bersandar pada timer untuk menjaga dari
   * matinya timer tidak menjaga apa-apa.
   *
   * Dipasang di sini, satu pintu yang dilalui SETIAP permintaan — bukan di
   * delapan puluh pemanggil.
   */
  const _tertahan = new Set();
/* Sekali saja per pemuatan halaman. Dipasang waktu jawaban PERTAMA tiba —
   berhasil atau gagal — karena yang menandakan susulanRilis sudah lewat
   adalah servernya sempat menjawab, bukan jawabannya bagus. */
let _pernahJawab = false;

  function _periksaTertahan() {
    const kini = Date.now();
    _tertahan.forEach((p) => {
      /* `signal.aborted` yang dibaca, bukan bendera sendiri: satu keadaan
         lebih sedikit, dan yang dibaca persis yang menentukan. */
      if (p.ctrl.signal.aborted) return;
      if (kini - p.mulai < p.batas) return;
      p.ctrl.abort();
    });
  }

  /* Hanya saat tabnya TERLIHAT lagi. Yang masih tersembunyi dibiarkan
     berjalan: tab latar yang sehat memang harus boleh menyelesaikan
     sinkronisasinya, dan membatalkannya di sana berarti sinkronisasi berkala
     mati setiap kali orang berpindah tab. */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) _periksaTertahan();
  });

  /**
   * SATU percobaan: kirim, tunggu, urai. Melempar galat berkode dan tidak
   * menghitung apa pun — penghitung dan jejak milik panggil(), supaya tiga
   * percobaan tetap terbaca sebagai SATU permintaan di layar dan di jejak.
   */
  async function _sekali(aksi, data, opsi) {
    const ctrl = new AbortController();
    /* Panggilan PERTAMA sesudah halaman dimuat menanggung susulanRilis(), yang
       memigrasikan skema sekali per versi. Terukur 44,7 detik — di atas batas
       bawaan 30 detik, jadi orang pertama yang membuka POS sesudah rilis melihat
       "tidak ada jawaban" padahal servernya sedang bekerja, lalu mengulang dan
       membuatnya bekerja dua kali.

       Yang dilonggarkan HANYA nilai BAWAANNYA, dan hanya untuk panggilan pertama.
       Dua batas yang sengaja TIDAK disentuh:

       - batas yang diminta pemanggil. Percobaan pertama memakai Math.max dan
         menimpanya; uji-tertahan langsung merah enam kali, karena pemanggil yang
         meminta satu detik memang bermaksud satu detik. Penjaga yang membatalkan
         niat pemanggilnya lebih berbahaya daripada tidak ada.
       - seluruh panggilan sesudah yang pertama. Batas longgar untuk semuanya
         berarti kasir menunggu dua menit sebelum tahu jaringannya mati — obat
         yang lebih buruk dari penyakitnya. */
    const batas = Math.min(opsi.timeout || (_pernahJawab ? 30000 : 120000), opsi.sisa || Infinity);
    const timer = setTimeout(() => ctrl.abort(), batas);
    /* Didaftarkan supaya `_periksaTertahan()` masih bisa menemukannya kalau
       timer di atas ikut mati bersama tabnya. Dicabut lagi di `finally`. */
    const pantau = { ctrl, mulai: Date.now(), batas };
    _tertahan.add(pantau);
    try {
      const resp = await fetch(CONFIG.API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ aksi, token: _token, data }),
        signal: ctrl.signal,
        redirect: 'follow'
      });
      /* Servernya SEMPAT menjawab, jadi susulanRilis sudah lewat. Dipasang
         SEBELUM status diperiksa: 404 pun membuktikan pintunya menjawab, dan
         yang ditunggu batas 120 detik itu bukan jawaban yang bagus melainkan
         jawaban yang sampai. */
      _pernahJawab = true;
      if (!resp.ok) throw Object.assign(new Error('HTTP ' + resp.status), { kode: 'HTTP', status: resp.status });

      /* Apps Script bisa menjawab HALAMAN HTML dengan status 200.
         ------------------------------------------------------------------
         Terjadi tepat sesudah deploy ulang, saat kuota eksekusi habis, atau saat
         izin skripnya perlu disetujui ulang. Sampai v1.62 `resp.json()` dibiarkan
         melempar apa adanya, dan yang sampai ke kasir adalah

             Unexpected token '<', "<!DOCTYPE "... is not valid JSON

         Itu pesan pengurai JSON, bukan keterangan tentang apa yang terjadi. Yang
         membacanya di lantai toko tidak punya satu pun petunjuk bahwa ini
         keadaan sementara yang akan pulih sendiri — jadi ia menganggap
         aplikasinya rusak, dan berhenti. */
      let j;
      try {
        j = await resp.json();
      } catch (x) {
        throw Object.assign(
          new Error('Server menjawab halaman, bukan data. Biasanya sementara — ' +
                    'terjadi sesaat setelah pembaruan atau saat kuota Apps Script ' +
                    'penuh. Tunggu sebentar lalu coba lagi.'),
          { kode: 'SERVER_HTML' });
      }
      if (!j || !j.ok) {
        if (!j) throw Object.assign(new Error('Server menjawab kosong.'), { kode: 'SERVER_HTML' });
        const e = new Error(j.pesan || 'Permintaan gagal');
        e.kode = j.kode; e.detail = j.detail;
        throw e;
      }
      return j;
    } catch (e) {
      if (e.name === 'AbortError') throw Object.assign(new Error('Server tidak menjawab'), { kode: 'TIMEOUT' });
      if (e.message === 'Failed to fetch') throw Object.assign(new Error('Tidak dapat menghubungi server'), { kode: 'JARINGAN' });
      throw e;
    } finally {
      clearTimeout(timer);
      _tertahan.delete(pantau);
    }
  }

  async function panggil(aksi, data = {}, opsi = {}) {
    if (!_online && !opsi.paksa) {
      throw Object.assign(new Error('Sedang offline'), { kode: 'OFFLINE' });
    }
    const latar = !mengunci(aksi, opsi);
    /* Bacaan dari tindakan orang membekukan isi wadahnya (bagian 433). */
    const bacaO = latar && opsi.latar !== true && _dariOrang();
    let wadahMemuat = null;
    if (bacaO) { _bacaOrang++; wadahMemuat = _mulaiMemuat(); }
    _sibuk++; if (!latar) _sibukOrang++; _kabar();
    const _t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let _msServer = null, _galat = null, _ulang = 0;
    try {
      const bolehUlang = opsi.ulang !== false && AMAN_DIULANG.has(aksi);
      const jeda = (typeof CONFIG !== 'undefined' && CONFIG.JEDA_ULANG_MS) || JEDA_ULANG_MS;
      for (let ke = 0; ; ke++) {
        try {
          /* `total` (bagian 547): batas SELURUH percobaan, bukan tiap percobaan. */
          const j = await _sekali(aksi, data, opsi.total ? { ...opsi, sisa: Math.max(1, opsi.total - (performance.now() - _t0)) } : opsi);
          _msServer = typeof j._ms === 'number' ? j._ms : null;
          return j.data;
        } catch (e) {
          if (bolehUlang && ke < jeda.length && _sementara(e) &&
              !(opsi.total && performance.now() - _t0 + jeda[ke] >= opsi.total)) {
            _ulang++;
            await _tunggu(jeda[ke]);
            continue;
          }
          /* Tulisan tanpa penjaga yang jawabannya hilang: jangan menyuruh
             "coba lagi" — suruh MEMERIKSA. Kode galatnya tetap, hanya pesannya. */
          /* TIMEOUT ikut di sini sejak v1.200: batas waktu yang menggigit
             SESUDAH tabnya bangun tidak tahu apa-apa soal nasib permintaannya
             — ia bisa saja sudah sampai dan sudah ditulis. "Coba lagi" untuk
             tulisan tanpa penjaga persis kalimat yang melahirkan pembelian
             101 baris dua kali (5 Sep 2026). */
          if (!bolehUlang && (e.kode === 'SERVER_HTML' || e.kode === 'TIMEOUT' ||
                              (e.kode === 'HTTP' && STATUS_SEMENTARA.has(e.status)))) {
            e.message = 'Jawaban server hilang di jalan (' +
              (e.kode === 'HTTP' ? 'HTTP ' + e.status :
               e.kode === 'TIMEOUT' ? 'tidak ada jawaban sampai batas waktu' :
               'halaman, bukan data') +
              '). Datanya mungkin sudah masuk — periksa dulu sebelum mengulang.';
          }
          throw e;
        }
      }
    } catch (e) {
      _galat = e.kode || 'GALAT';
      /* Sesi kedaluwarsa diumumkan DI SINI, dan hanya di sini.

         Sampai v1.56 pengumumnya ada di catch milik `kirim()` di sync.js — dan
         kirim() keluar lebih dulu kalau outboxnya kosong. Saat online outbox
         SELALU kosong, jadi tidak ada permintaan yang lahir di sana dan kode
         SESI tidak pernah terlihat siapa pun. Token 12 jam habis di tengah
         shift: membuka Riwayat/Shift/Laporan cuma memunculkan kotak merah di
         dalam layar, tombol Keluar ditolak ("tutup shift dulu"), dan Tutup shift
         gagal karena app.js hanya memulihkan NOTFOUND dan STATUS. Kasir
         terkurung, dan satu-satunya jalan keluar adalah memuat ulang halaman
         sendiri — yang tidak ada yang tahu harus dilakukan.

         `panggil()` adalah satu-satunya pintu yang dilalui SETIAP permintaan,
         termasuk yang ditulis nanti. Dijaga ketat pada kode SESI: menyiarkan
         untuk galat apa pun berarti gangguan jaringan sesaat melempar kasir
         keluar dari shift yang sedang berjalan — persis yang paling tidak boleh
         terjadi di aplikasi offline-first. Kode SESI hanya lahir dari gerbang
         token di _router (04_Api.gs); `login` tidak pernah melewatinya, jadi
         layar login tidak bisa menyiarkannya untuk dirinya sendiri. */
      if (e.kode === 'SESI') document.dispatchEvent(new Event('sesi:berakhir'));
      throw e;
    } finally {
      /* Dicatat di `finally`, jadi permintaan yang GAGAL ikut terukur. Justru
         yang gagal itulah yang paling perlu terlihat: "kadang gagal" adalah
         separuh dari keluhan yang sedang didiagnosa. */
      _catatWaktu(aksi, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - _t0,
                  _msServer, _galat, _ulang);
      _sibuk--; if (!latar) _sibukOrang--; _kabar();
      if (bacaO) { _bacaOrang--; _akhiriMemuat(wadahMemuat); }
      /* Muat ulang sesudah tulisan orang = masih tindakan orang (bagian 466). */
      if (!latar) _gestur = Date.now();
      /* Simpanan layar daftar (bagian 500) dibuang DI SINI, bukan di tiap
         tombol: setiap aksi yang bukan bacaan dan sudah DIKIRIM — juga yang
         gagal, sebab jawaban yang hilang bukan bukti tulisannya tidak masuk.
         Yang offline dilempar sebelum try, jadi tidak sampai ke sini. Titik
         per tombol selalu ada yang terlewat (persetujuan, setoran kas,
         opname): daftar lama tampil lagi sesudah tindakannya sendiri. */
      if (!HANYA_BACA.has(aksi) && !BACA_LAIN.has(aksi) && typeof buangSimpanDaftar === 'function') buangSimpanDaftar();
    }
  }

  /**
   * Hitung SELURUH operasi sebagai sibuk, bukan cuma lama permintaannya.
   *
   * `panggil()` berhenti menghitung begitu jawaban server tiba. Padahal sebagian
   * pekerjaan yang paling lama justru terjadi SESUDAH itu — menulis seluruh
   * katalog ke IndexedDB, atau menyusun ulang tabel ribuan baris. Selama fase itu
   * layar tampak diam tanpa sebab, dan orang menekan tombolnya lagi.
   *
   * Sama pentingnya untuk rantai beberapa permintaan berurutan: tanpa pembungkus
   * ini penghitungnya sempat menyentuh nol di antara dua permintaan, penandanya
   * padam, dan tombolnya terbuka kembali di tengah operasi yang belum selesai.
   *
   * Penurunannya di `finally` — kalau tidak, satu galat membuat aplikasi terkunci
   * "sibuk" selamanya, dan itu jauh lebih buruk daripada masalah yang diobati.
   */
  async function tugas(fn, opsi = {}) {
    /* `baca: true` (bagian 266): rantai yang hanya memuat layar — garis muat
       tetap menyala, pindah menu tidak ditahan. Tulisan di dalamnya tetap
       mengunci lewat panggil(). */
    const latar = opsi.latar === true || opsi.baca === true;
    /* Rantai muat layar dari tindakan orang membekukan wadahnya (bagian 433). */
    const bacaO = opsi.baca === true && opsi.latar !== true;   // selalu dari orang (bagian 466)
    let wadahMemuat = null;
    if (bacaO) { _bacaOrang++; wadahMemuat = _mulaiMemuat(); }
    _sibuk++; if (!latar) _sibukOrang++; _kabar();
    try { return await fn(); }
    finally { _sibuk--; if (!latar) _sibukOrang--; _kabar(); if (bacaO) { _bacaOrang--; _akhiriMemuat(wadahMemuat); } }
  }

  /** Coba ulang dengan jeda menaik — dipakai sinkronisasi latar belakang. */
  async function ulang(fn, kali = 3) {
    let terakhir;
    for (let i = 0; i < kali; i++) {
      try { return await fn(); }
      catch (e) {
        terakhir = e;
        if (['SESI', 'IZIN', 'VALIDASI', 'AUTH'].includes(e.kode)) throw e; // percuma diulang
        await new Promise(r => setTimeout(r, 1000 * Math.pow(2, i)));
      }
    }
    throw terakhir;
  }

  return {
    get online() { return _online; },
    get sibuk()  { return _sibuk; },
    get sibukOrang() { return _sibukOrang; },
    get bacaOrang() { return _bacaOrang; },
    tahanLayar,
    setToken(t) { _token = t; },
    getToken()  { return _token; },
    tugas,

    /* Opsinya diteruskan supaya pemeriksa versi berkala bisa lewat sebagai
       LATAR. Tanpa itu penanda sibuk menyala dan layar mengunci tombolnya
       tiap lima menit tanpa ada yang menekan apa pun — lihat _sibukOrang. */
    ping:            (o)  => panggil('ping', {}, o || {}),
    login:           (d) => panggil('login', d),
    logout:          ()  => panggil('logout'),
    gantiCabang:     (d) => panggil('ganti_cabang', d),
    catatKeluarPaksa:(d) => panggil('catat_keluar_paksa', d),
    gantiPin:        (d) => panggil('ganti_pin', d),
    bukaKunci:       (d) => panggil('buka_kunci', d),

    /* Empat endpoint di bawah dipakai DUA cara: dari tombol, dan dari timer
       sinkronisasi. Karena itu mereka meneruskan `o` — `sync.js` mengisinya
       `{ latar: true }` saat yang memanggil timer. Lihat _sibukOrang di atas. */
    tarikMaster:     (d, o) => panggil('tarik_master', d, { timeout: 60000, ...o }),
    simpanPelanggan: (d) => panggil('simpan_pelanggan', d),

    bukaShift:       (d) => panggil('buka_shift', d),
    tutupShift:      (d) => panggil('tutup_shift', d),
    shiftAktif:      ()  => panggil('shift_aktif'),
    daftarShift:     (d) => panggil('daftar_shift', d),
    laporanShift:    (d) => panggil('laporan_shift', d, { timeout: 90000 }),
    catatCetakUlang: (d, o) => panggil('catat_cetak_ulang', d, o),

    kirimPenjualan:  (d, o) => ulang(() => panggil('kirim_penjualan', d, { timeout: 60000, ...o })),
    voidPenjualan:   (d) => panggil('void_penjualan', d),

    /* Pengajuan void: kasir mengajukan, admin memutuskan dari akunnya sendiri.
       `voidPenjualan` di atas tetap ada untuk yang memang berhak membatalkan
       langsung (Owner, Manajer, Kepala Cabang). */
    ajukanVoid:      (d) => panggil('ajukan_void', d),
    daftarMintaVoid: (d, o) => panggil('daftar_minta_void', d || {}, o || {}),
    putusMintaVoid:  (d) => panggil('putus_minta_void', d),
    tarikMintaVoid:  (d) => panggil('tarik_minta_void', d),
    /* Barang rusak & tanggal expired (PAKET 430.2). Pengajuan membawa foto base64. */
    ajukanRusak:     (d) => panggil('ajukan_rusak', d, { timeout: 120000 }),
    daftarRusak:     (d) => panggil('daftar_rusak', d || {}),
    /* PAKET 441: riwayat gabungan empat sumber, dan bahan laporan Kerugian persediaan. */
    riwayatRusak:    (d) => panggil('riwayat_rusak', d || {}, { timeout: 60000 }),
    kerugianPersediaan: (d) => panggil('kerugian_persediaan', d, { timeout: 60000 }),
    putusRusak:      (d) => panggil('putus_rusak', d, { timeout: 60000 }),
    fotoRusak:       (d) => panggil('foto_rusak', d, { timeout: 60000 }),
    /* Uji kecocokan TG Multi_Fit (PAKET 464). Hasil uji bisa membawa foto base64. */
    kirimUjiKecocokan:  (d) => panggil('kirim_uji_kecocokan', d, { timeout: 120000 }),
    tambahKandidatUji:  (d) => panggil('tambah_kandidat_uji', d),
    putusUjiKecocokan:  (d) => panggil('putus_uji_kecocokan', d),
    daftarUjiKecocokan: () => panggil('daftar_uji_kecocokan', {}),
    fotoUjiKecocokan:   (d) => panggil('foto_uji_kecocokan', d, { timeout: 60000 }),
    isiExpiredPembelian: (d) => panggil('isi_expired_pembelian', d),
    daftarExpired:   (d, o) => panggil('daftar_expired', d || {}, { timeout: 90000, ...o }),
    /* Klaim garansi ke supplier (PAKET 435.1). */
    daftarKlaim:     (d, o) => panggil('daftar_klaim', d || {}, { timeout: 60000, ...o }),
    sumberKlaim:     (d) => panggil('sumber_klaim', d || {}, { timeout: 60000 }),
    ringkasKlaim:    (d, o) => panggil('ringkas_klaim', d || {}, { timeout: 90000, ...o }),
    utangKlaim:      (d) => panggil('utang_klaim', d || {}),
    buatKlaim:       (d) => panggil('buat_klaim', d, { timeout: 60000 }),
    serahKlaim:      (d) => panggil('serah_klaim', d),
    batalKlaim:      (d) => panggil('batal_klaim', d),
    selesaiKlaim:    (d) => panggil('selesai_klaim', d, { timeout: 60000 }),

    stokTerkini:     (d, o) => panggil('stok_terkini', d, { timeout: 60000, ...o }),
    kartuStok:       (d) => panggil('kartu_stok', d),
    /* 120 detik, bukan 30 detik bawaan. Satu pembelian menulis dokumen + satu
       baris item + satu mutasi stok + satu lapisan FIFO PER BARIS, lalu jurnalnya.
       Nota 101 baris menembus 30 detik dengan mudah — dan yang terjadi waktu itu
       bukan gagal: peramban memutus sambungan sementara SERVERNYA SELESAI. Dari
       layar itu terbaca "gagal", orangnya menyimpan lagi, dan pembelian masuk dua
       kali (5 Sep 2026, nota 101 baris senilai Rp 2.743.000). Batas waktu yang
       terlalu pendek pada tulisan yang panjang bukan kehati-hatian; ia pabrik
       dokumen dobel. */
    simpanPembelian: (d) => panggil('simpan_pembelian', d, { timeout: 120000 }),
    batalPembelian:  (d) => panggil('batal_pembelian', d, { timeout: 90000 }),
    periksaPembelian: (d) => panggil('periksa_pembelian', d, { timeout: 90000 }),
    isiFakturPajak:   (d) => panggil('isi_faktur_pajak', d, { timeout: 60000 }),   // PAKET 461
    simpanKas:       (d) => panggil('simpan_kas', d),
    transferBank:    (d) => panggil('transfer_bank', d),
    dokumenKas:      (d) => panggil('dokumen_kas', d),
    rekonBank:       (d) => panggil('rekon_bank', d, { timeout: 60000 }),
    simpanRekonBank: (d) => panggil('simpan_rekon_bank', d, { timeout: 60000 }),
    bukaRekonBank:   (d) => panggil('buka_rekon_bank', d),
    daftarKas:       (d) => panggil('daftar_kas', d),

    laporanPenjualan:(d) => panggil('laporan_penjualan', d, { timeout: 60000 }),
    kirimanInternal: (d) => panggil('laporan_kiriman_internal', d, { timeout: 60000 }),   // PAKET 18.1
    /* Riwayat nota dibaca per rentang dan bisa ratusan baris; batas waktunya
       disamakan dengan laporan penjualan, bukan dengan panggilan kecil. */
    laporanNota:     (d) => panggil('laporan_nota', d, { timeout: 90000 }),
    /* Pemantauan void (bagian 545): LATAR — laporan sebulan semua cabang tidak boleh membekukan
       tombol Setujui/Tolak yang berdiri di layar yang sama. */
    pantauVoid:      (d) => panggil('laporan_nota', d, { latar: true, timeout: 90000 }),
    laporanPelanggan: (d) => panggil('laporan_pelanggan', d, { timeout: 90000 }),   // bagian 396
    laporanKunjungan: (d) => panggil('laporan_kunjungan', d, { timeout: 90000 }),   // bagian 557
    laporanProduk:    (d) => panggil('laporan_produk', d, { timeout: 90000 }),      // bagian 452
    laporanDiskon:   (d) => panggil('laporan_diskon', d, { timeout: 60000 }),
    otorisasiDiskon: (d) => panggil('otorisasi_diskon', d),
    /* Pengajuan diskon ke Owner (bagian 288). Tanya-keputusan berjalan di
       latar: kasir tidak boleh melihat layar terkunci tiap lima detik. */
    ajukanDiskon:      (d) => panggil('ajukan_diskon', d),
    cekDiskon:         (d) => panggil('cek_diskon', d, { latar: true, timeout: 20000 }),
    batalDiskon:       (d) => panggil('batal_diskon', d),
    putusDiskon:       (d) => panggil('putus_diskon', d),
    putusKoreksi:      (d) => panggil('putus_koreksi', d),
    /* Modul Produksi (bagian 445). */
    dataProduksi:          (d) => panggil('data_produksi', d, { timeout: 90000 }),
    simpanProduksi:        (d) => panggil('simpan_produksi', d),
    batalProduksi:         (d) => panggil('batal_produksi', d),
    terimaProduksi:        (d) => panggil('terima_produksi', d),
    tolakProduksi:         (d) => panggil('tolak_produksi', d),
    /* PAKET 12.1: nomor seri / MSISDN bahan. */
    nomorBahan:            (d) => panggil('nomor_bahan', d, { timeout: 90000 }),
    keluarkanNomor:        (d) => panggil('keluarkan_nomor', d),
    batalKeluarNomor:      (d) => panggil('batal_keluar_nomor', d),
    isiSaldoInject:        (d) => panggil('isi_saldo_inject', d),
    redeemBonusInject:     (d) => panggil('redeem_bonus_inject', d),   /* bagian 542 */
    cocokSaldoInject:      (d) => panggil('cocok_saldo_inject', d),
    hapusAplikasiInject:   (d) => panggil('hapus_aplikasi_inject', d),
    simpanAplikasiInject:  (d) => panggil('simpan_aplikasi_inject', d),
    /* cepat = orang membuka layarnya: server memramuat serentak (bagian 492).
       Muat ulang otomatis & lonceng TANPA cepat — kuota Sheets API bersama. */
    kotakPersetujuan:  (o) => panggil('kotak_persetujuan', o && o.cepat === true ? { cepat: true } : {}, { latar: true }),
    /* PAKET 455: riwayat keputusan — membaca saja, dimuat saat tab Riwayat dibuka. */
    riwayatPersetujuan: (d) => panggil('riwayat_persetujuan', d || {}, { timeout: 60000 }),
    koreksiHppBulan: (d) => panggil('hpp_stok_minus', d, { latar: true, timeout: 60000 }),   // bagian 554
    labaRugi:        (d) => panggil('laba_rugi', d, { timeout: 60000 }),
    /* PAKET 461: Laporan Tahunan seluruh usaha, omzet tahun pajak, angka Januari–Juli 2026. */
    laporanTahunan:  (d) => panggil('laporan_tahunan', d, { timeout: 120000 }),
    omzetPajak:      (d) => panggil('omzet_pajak', d, { timeout: 120000 }),
    simpanIsi2026:   (d) => panggil('simpan_isi_2026', d, { timeout: 60000 }),
    neraca:          (d) => panggil('neraca', d, { timeout: 60000 }),
    neracaSaldo:     (d) => panggil('neraca_saldo', d, { timeout: 60000 }),   // bagian 518
    /* Absen petugas (bagian 519): publik, dijaga perangkat. */
    absenSiap:       (d) => panggil('absen_siap', d),
    /* Orangnya berdiri di depan tablet: 45 dtk untuk semua percobaan (dulu ±95, bagian 547). */
    absen:           (d) => panggil('absen', d, { total: CONFIG.ABSEN_TOTAL_MS || 45000 }),
    /* Absen dari HP sendiri (ADR-0595): publik, dijaga kode petugas + PIN absen
       dan lokasi toko. Dipanggil halaman absen.html, bukan layar POS. */
    /* Batas waktu sendiri: halaman absen hanya menjalankan SATU cek lokasi pada satu waktu, dan
       panggilan pertama sesudah halaman dimuat berbatas 120 detik lalu diulang — di jaringan yang
       menggantung "Mencari lokasi…" bertahan bermenit-menit (temuan peninjau-rilis). */
    absenHpLokasi:   (d) => panggil('absen_hp_lokasi', d, { total: CONFIG.ABSEN_LOKASI_TOTAL_MS || 20000 }),
    absenHp:         (d) => panggil('absen_hp', d, { total: CONFIG.ABSEN_TOTAL_MS || 45000 }),
    absenHpPin:      (d) => panggil('absen_hp_pin', d),
    /* Keadaan absen hari ini (ADR-0606 butir 3.1), dipanggil di latar sesudah kode + PIN terisi. */
    absenHpStatus:   (d) => panggil('absen_hp_status', d, { total: CONFIG.ABSEN_LOKASI_TOTAL_MS || 20000 }),
    /* Menu Absensi (bagian 520): izin absensi·lihat. */
    daftarAbsensi:   (d) => panggil('daftar_absensi', d, { timeout: 60000 }),
    fotoAbsensi:     (d) => panggil('foto_absen', d),
    fotoAbsenHari:   (d) => panggil('foto_absen_hari', d, { timeout: 60000 }),   // PAKET 473: tab Foto Harian
    catatIzinAbsen:  (d) => panggil('catat_izin_absen', d),
    koreksiAbsen:    (d) => panggil('koreksi_absen', d),
    hapusAbsen:      (d) => panggil('hapus_absen', d),
    /* 180 dtk (bagian 258): hitung ulang bulan + kartu stok empat cabang bisa
       melewati 90 dtk pada hari yang banyak jurnalnya; batas Apps Script 6 menit. */
    ujiKebenaran:    (d) => panggil('uji_kebenaran', d, { timeout: 180000 }),

    daftarPerangkat: ()  => panggil('daftar_perangkat'),
    setujuiPerangkat:(d) => panggil('setujui_perangkat', d),
    ubahPerangkat:   (d) => panggil('ubah_perangkat', d),
    hapusPerangkat:  (d) => panggil('hapus_perangkat', d),

    /* --- back office --- */
    /* `o` diteruskan supaya bagian BERAT bisa ditarik sebagai latar sesudah
       bagian inti tergambar — tanpa itu layar mengunci diri selama peringkat
       dan stok dihitung, padahal angkanya sudah bisa dibaca. */
    dashboard:         (d, o) => panggil('ringkasan_dashboard', d, Object.assign({ timeout: 90000 }, o || {})),
    /* Denyut nota (ADR-0735): ditanyakan kartu cabang Dashboard tiap 20 detik. LATAR (tidak mengunci layar) dan
       TANPA coba-ulang: yang gagal diam saja, giliran berikutnya yang mencoba lagi. */
    denyutNota:        (d) => panggil('denyut_nota', d, { latar: true, ulang: false, timeout: 15000 }),
    daftarProduk:      (d) => panggil('daftar_produk', d, { timeout: 90000 }),
    produkSatu:        (d) => panggil('produk_satu', d),
    petaSku:           (o) => panggil('peta_sku', {}, o || {}),
    /* `opsi` diteruskan supaya penyegaran berkala bisa lewat sebagai LATAR.
       Tanpa itu lencana yang menyegar diri tiap beberapa menit menyalakan
       penanda sibuk dan mengunci layar tanpa ada yang menekan apa pun.
       Lihat _sibukOrang di atas. */
    lencanaNav:        (o) => panggil('lencana_nav', (o && o.segar) ? { segar: true } : {}, o || {}),   // segar: lewati simpanan 5 menit (bagian 393)
    produkTerjual:     (d) => panggil('produk_terjual', d, { timeout: 90000 }),
    simpanProdukLengkap:(d)=> panggil('simpan_produk_lengkap', d),
    nonaktifkanProduk: (d) => panggil('nonaktifkan_produk', d),
    cekHapusProduk:    (d) => panggil('cek_hapus_produk', d, { latar: true }),
    hapusProduk:       (d) => panggil('hapus_produk', d),
    tandaiButuhPasang: (d) => panggil('tandai_butuh_pasang', d, { timeout: 90000 }),
    tetapkanCabangProduk: (d) => panggil('tetapkan_cabang_produk', d, { timeout: 90000 }),
    daftarNamaSku:     () => panggil('daftar_nama_sku', {}),
    gantiNamaSku:      (d) => panggil('ganti_nama_sku', d, { timeout: 180000 }),   // ribuan baris Case sekaligus
    hapusNamaSku:      (d) => panggil('hapus_nama_sku', d),
    daftarGaji:        (d) => panggil('daftar_gaji', d, { timeout: 60000 }),
    siapkanGaji:       (d) => panggil('siapkan_gaji', d, { timeout: 60000 }),
    hapusGaji:         (d) => panggil('hapus_gaji', d, { timeout: 60000 }),
    saldoPoinGaji:     (d) => panggil('saldo_poin_gaji', d, { latar: true, timeout: 60000 }),   // bagian 555
    poinSlipGaji:      (d) => panggil('poin_slip_gaji', d, { latar: true, timeout: 60000 }),    // PAKET 448.9
    simpanGaji:        (d) => panggil('simpan_gaji', d),
    bayarGaji:         (d) => panggil('bayar_gaji', d, { timeout: 60000 }),
    beriKasbon:        (d) => panggil('beri_kasbon', d, { timeout: 60000 }),
    daftarKasbon:      (d) => panggil('daftar_kasbon', d),
    daftarPelanggan:   ()  => panggil('daftar_pelanggan', {}, { timeout: 60000 }),
    daftarSupplier:    ()  => panggil('daftar_supplier'),
    simpanSupplier:    (d) => panggil('simpan_supplier', d),
    daftarUser:        ()  => panggil('daftar_user'),
    simpanUser:        (d) => panggil('simpan_user', d),
    resetPinUser:      (d) => panggil('reset_pin_user', d, { timeout: 60000 }),
    daftarPeran:       ()  => panggil('daftar_peran'),
    simpanPeran:       (d) => panggil('simpan_peran', d),
    daftarCabangAdmin: ()  => panggil('daftar_cabang_admin'),
    daftarLini:        ()  => panggil('daftar_lini'),
    /* Pulsa di POS (bagian 187) — jangan tertukar dengan dua di atas, yang
       membaca spreadsheet aplikasi lama. `siapkanPulsaPos` membuat berkas
       baru di Drive, dan itu bisa memakan waktu sampai satu menit. */
    keadaanPulsaPos:   ()  => panggil('keadaan_pulsa_pos', {}, { timeout: 60000 }),
    siapkanPulsaPos:   ()  => panggil('siapkan_pulsa_pos', {}, { timeout: 120000 }),
    daftarSumberPulsa: ()  => panggil('daftar_sumber_pulsa', {}, { timeout: 60000 }),
    simpanSumberPulsa: (d) => panggil('simpan_sumber_pulsa', d, { timeout: 60000 }),
    shiftPulsaAktif:   (d) => panggil('shift_pulsa_aktif', d || {}, { timeout: 60000 }),
    bukaShiftPulsa:    (d) => panggil('buka_shift_pulsa', d, { timeout: 90000 }),
    tutupShiftPulsa:   (d) => panggil('tutup_shift_pulsa', d, { timeout: 90000 }),
    daftarShiftPulsa:  (d) => panggil('daftar_shift_pulsa', d || {}, { timeout: 60000 }),
    rincianShiftPulsa: (d) => panggil('rincian_shift_pulsa', d, { timeout: 60000 }),
    saldoPulsaCabang:  ()  => panggil('saldo_pulsa_cabang', {}, { timeout: 60000 }),
    /* Menghapus shift menyentuh tiga sheet berturut-turut di dalam satu kunci;
       batas waktunya mengikuti yang menulis, bukan yang membaca. */
    hapusShiftPulsa:   (d) => panggil('hapus_shift_pulsa', d, { timeout: 90000 }),
    /* Koreksi shift pulsa yang sudah ditutup + riwayatnya (bagian 260). */
    koreksiShiftPulsa: (d) => panggil('koreksi_shift_pulsa', d, { timeout: 90000 }),
    /* Koreksi shift KASIR sekaligus — kas fisik + pembayaran nota (bagian 464). */
    koreksiShift:      (d) => panggil('koreksi_shift', d, { timeout: 90000 }),
    /* Dua pintu lama (bagian 387, 446) — kini dibungkus koreksi_shift. */
    /* Shift yang lupa dicatat, ditambahkan di ujung rantai (bagian 265). */
    susulanShiftPulsa: (d) => panggil('susulan_shift_pulsa', d, { timeout: 90000 }),
    riwayatKoreksiShiftPulsa: (d) => panggil('riwayat_koreksi_shift_pulsa', d, { timeout: 60000 }),
    batalShiftPulsa:   (d) => panggil('batal_shift_pulsa', d, { timeout: 60000 }),
    matriksPulsa:      (d) => panggil('matriks_pulsa', d, { timeout: 90000 }),
    /* Pembacaan, jadi aman diulang — dan memang perlu, sebab meja kerja kas
       memanggilnya tiap kali periodenya berganti. */
    shiftBelumSetor:   (d) => panggil('shift_belum_setor', d || {}, { timeout: 60000 }),
    /* Sekali pakai, dijalankan Owner (bagian 261). */
    rapikanSetoranGanda: (d) => panggil('rapikan_setoran_ganda', d || {}, { timeout: 180000 }),
    arusKas:           (d) => panggil('arus_kas', d || {}, { timeout: 90000 }),
    ringkasanKonsolidasi: (d) => panggil('ringkasan_konsolidasi', d || {}, { timeout: 90000 }),
    /* Berkas xlsx dikirim base64; batas waktunya panjang karena penguraiannya
       terjadi di server dan jaringan toko tidak selalu kencang. */
    unggahAccurate:    (d) => panggil('unggah_accurate', d, { timeout: 120000 }),
    accuratePeriode:   (d) => panggil('accurate_periode', d || {}, { timeout: 60000 }),
    unggahAkunAccurate: (d) => panggil('unggah_akun_accurate', d, { timeout: 120000 }),   // PAKET 476.7
    /* Foto dikirim base64; batas waktunya panjang karena unggahan ke Drive
       melewati jaringan toko yang tidak selalu kencang. */
    unggahFotoPulsa:   (d) => panggil('unggah_foto_pulsa', d, { timeout: 120000 }),
    /* Fotonya dibawa sebagai base64, jadi waktunya dilonggarkan — tapi tidak
       selonggar mengunggah: yang turun sudah dikecilkan di perangkat waktu
       diunggah dulu. */
    fotoPulsa:         (d) => panggil('foto_pulsa', d, { timeout: 60000 }),
    hapusFotoPulsa:    (d) => panggil('hapus_foto_pulsa', d, { timeout: 60000 }),
    catatTopupPulsa:   (d) => panggil('catat_topup_pulsa', d, { timeout: 60000 }),
    simpanLini:        (d) => panggil('simpan_lini', d),
    tambahCabang:      (d) => panggil('tambah_cabang', d, { timeout: 120000 }),
    simpanCabang:      (d) => panggil('simpan_cabang', d),
    daftarSetting:     ()  => panggil('daftar_setting'),
    simpanSetting:     (d) => panggil('simpan_setting', d),
    daftarPiutang:     (d) => panggil('daftar_piutang', d, { timeout: 60000 }),
    bayarPiutang:      (d) => panggil('bayar_piutang', d),
    daftarUtang:       (d) => panggil('daftar_utang', d, { timeout: 60000 }),
    bayarUtang:        (d) => panggil('bayar_utang', d),
    daftarBayarUtang:  (d) => panggil('daftar_bayar_utang', d),
    batalBayarUtang:   (d) => panggil('batal_bayar_utang', d),
    logAudit:          (d) => panggil('log_audit', d, { timeout: 60000 }),
    hargaJanggal:      (d) => panggil('harga_janggal', d),            /* Paket 5 butir 5.9 */
    hitungUlangBulan:  (d) => panggil('hitung_ulang_bulan', d, { timeout: 90000 }),   /* Paket 5 butir 5.10 */
    tandaiHargaDitinjau: (d) => panggil('tandai_harga_ditinjau', d),  /* Paket 5 butir 5.9 */
    transaksiJanggal:  (d) => panggil('transaksi_janggal', d),        /* Paket 7 butir 7.6 */
    /* "Tandai semua" (7.5) menulis sampai 200 tanda dalam satu kunci: 90 dtk, bukan bawaan 30 dtk (peninjau rilis). */
    tandaiKejadianDitinjau: (d) => panggil('tandai_kejadian_ditinjau', d, d && d.daftar ? { timeout: 90000 } : {}),  /* Paket 7 butir 7.6 + 7.5 */
    stokJanggal:       (d) => panggil('stok_janggal', d),             /* Paket 7 butir 7.5 */
    logGalat:          (d) => panggil('log_galat', d, { timeout: 60000 }),
    jurnalManual:      (d) => panggil('jurnal_manual', d, { timeout: 60000 }),
    balikJurnalManual: (d) => panggil('balik_jurnal_manual', d, { timeout: 60000 }),
    daftarJurnalManual:(d) => panggil('daftar_jurnal_manual', d, { timeout: 60000 }),
    daftarKoreksi:     (d) => panggil('daftar_koreksi', d, { timeout: 60000 }),   /* bagian 572 */
    statusPeriode:     ()  => panggil('status_periode', {}),                       /* PAKET 16.1, ADR-0675 */
    bukuBesar:         (d) => panggil('buku_besar', d, { timeout: 60000 }),
    daftarAkunBergerak:(d) => panggil('daftar_akun_bergerak', d, { timeout: 60000 }),
    rincianJurnal:     (d) => panggil('rincian_jurnal', d),   /* bagian 538 */
    jurnalDokumen:     (d) => panggil('jurnal_dokumen', d),   /* Paket 2 butir 2.6 B11 */
    rincianNota:       (d) => panggil('rincian_nota', d),     /* bagian 541 */
    tandaiGalatDibaca: (d) => panggil('tandai_galat_dibaca', d),
    daftarPembelian:   (d) => panggil('daftar_pembelian', d),
    rincianPembelian:  (d) => panggil('rincian_pembelian', d),

    /* --- klaim penjualan per petugas --- */
    daftarPetugas:     ()  => panggil('daftar_petugas'),
    simpanPetugas:     (d) => panggil('simpan_petugas', d),
    fotoPetugas:       (o) => panggil('foto_petugas', {}, o || {}),   // bagian 552, dimuat di latar
    simpanFotoPetugas: (d) => panggil('simpan_foto_petugas', d, { timeout: 60000 }),
    avatarAkun:        (d, o) => panggil('avatar_akun', d || {}, o || {}),   // PAKET 475, akun sendiri dimuat di latar
    simpanAvatarAkun:  (d) => panggil('simpan_avatar_akun', d, { timeout: 60000 }),
    laporanPoin:       (d) => panggil('laporan_poin', d, { timeout: 90000 }),

    tutupBuku:         (d) => panggil('tutup_buku', d, { timeout: 120000 }),
    daftarAset:        (d) => panggil('daftar_aset', d),
    /* Akun Perkiraan (bagian 296). */
    daftarCoa:         (d) => panggil('daftar_coa', d || {}),
    simpanCoa:         (d) => panggil('simpan_coa', d),
    hapusCoa:          (d) => panggil('hapus_coa', d),
    ajukanCoa:         (d) => panggil('ajukan_coa', d),
    putusCoa:          (d) => panggil('putus_coa', d),
    koreksiSaldoPulsa: (d) => panggil('koreksi_saldo_pulsa', d),
    simpanAset:        (d) => panggil('simpan_aset', d),
    /* Sama longgarnya dengan tutup buku: keduanya menjurnal lalu menghitung
       ulang saldo bulanan, dan itu pembacaan sheet penuh. */
    susutkan:          (d) => panggil('susutkan', d, { timeout: 120000 }),
    lepasAset:         (d) => panggil('lepas_aset', d, { timeout: 120000 }),

    /* --- transfer & stok antar cabang --- */
    kirimTransfer:   (d) => panggil('kirim_transfer', d, { timeout: 90000 }),
    terimaTransfer:  (d) => panggil('terima_transfer', d, { timeout: 90000 }),
    batalTransfer:   (d) => panggil('batal_transfer', d, { timeout: 90000 }),
    daftarTransfer:  (d) => panggil('daftar_transfer', d, { timeout: 60000 }),

    /* --- permintaan barang --- */
    buatPermintaan:   (d) => panggil('buat_permintaan', d, { timeout: 60000 }),
    daftarPermintaan: (d) => panggil('daftar_permintaan', d, { timeout: 60000 }),
    /* Timeout sepanjang kirimTransfer, dan itu memang harus: memproses
       permintaan MENJALANKAN kirim transfer — FIFO, mutasi stok, dan jurnalnya
       sekaligus. Timeout yang lebih pendek akan memutus sambungan di tengah
       pekerjaan yang tetap berlanjut di server. */
    prosesPermintaan: (d) => panggil('proses_permintaan', d, { timeout: 90000 }),
    batalPermintaan:  (d) => panggil('batal_permintaan', d, { timeout: 60000 }),
    ubahPermintaan:   (d) => panggil('ubah_permintaan', d, { timeout: 60000 }),
    /* --- rencana pembelian / PO (ADR-0581) --- */
    simpanRencanaBeli: (d) => panggil('simpan_rencana_beli', d, { timeout: 60000 }),
    pesanRencanaBeli:  (d) => panggil('pesan_rencana_beli', d, { timeout: 60000 }),
    batalRencanaBeli:  (d) => panggil('batal_rencana_beli', d, { timeout: 60000 }),
    daftarRencanaBeli: (d) => panggil('daftar_rencana_beli', d, { timeout: 60000 }),
    produkSupplier:    (d) => panggil('produk_supplier', d, { timeout: 90000 }),
    stokSemuaCabang: (d, o) => panggil('stok_semua_cabang', d, { timeout: 60000, ...o }),
    // Menghitung ulang satu SKU di semua cabang — sengaja diberi tenggang panjang
    cekStokTerkini:  (d) => panggil('cek_stok_terkini', d, { timeout: 120000 }),

    /* --- retur pembelian --- */
    buatReturBeli:   (d) => panggil('buat_retur_beli', d, { timeout: 90000 }),
    daftarReturBeli: (d) => panggil('daftar_retur_beli', d, { timeout: 60000 }),
    cariPembelian:   (d) => panggil('cari_pembelian', d, { timeout: 60000 }),

    /* --- grafik, ekspor/impor, arsip --- */
    dataGrafik:      (d, o) => panggil('data_grafik', d, Object.assign({ timeout: 120000 }, o || {})),
    ekspor:          (d) => panggil('ekspor', d, { timeout: 180000 }),
    bacaBerkasImpor: (d) => panggil('baca_berkas_impor', d, { timeout: 120000 }),
    imporMaster:     (d) => panggil('impor_master', d, { timeout: 180000 }),
    templateImpor:   (d) => panggil('template_impor', d, { timeout: 90000 }),
    rotasiArsip:     (d) => panggil('rotasi_arsip', d, { timeout: 300000 }),
    ukuranBerkas:    (d) => panggil('ukuran_berkas', d || {}, { timeout: 120000 }),

    /* --- stok opname --- */
    buatOpname:      (d) => panggil('buat_opname', d, { timeout: 120000 }),
    /* `o.latar` untuk simpan otomatis opname (timer) — tidak mengunci layar (bagian 433). */
    simpanHitungan:  (d, o) => panggil('simpan_hitungan', d, Object.assign({ timeout: 90000 }, o || {})),
    selesaiHitung:   (d) => panggil('selesai_hitung', d, { timeout: 90000 }),
    postingOpname:   (d) => panggil('posting_opname', d, { timeout: 120000 }),
    batalOpname:     (d) => panggil('batal_opname', d),
    daftarOpname:    (d) => panggil('daftar_opname', d, { timeout: 60000 }),
    detailOpname:    (d) => panggil('detail_opname', d, { timeout: 120000 }),
    filterOpname:    (d) => panggil('filter_opname', d),

    /* --- retur --- */
    buatRetur:       (d) => panggil('buat_retur', d, { timeout: 90000 }),
    daftarRetur:     (d) => panggil('daftar_retur', d, { timeout: 60000 }),
    /* Pemantauan retur jual lintas cabang (bagian 545). */
    pantauRetur:     (d) => panggil('pantau_retur', d, { timeout: 90000 }),
    cariNota:        (d) => panggil('cari_nota', d, { timeout: 60000 }),

    /** Jalur umum — untuk aksi baru yang belum punya pembungkus khusus. */
    call: (aksi, d, opsi) => panggil(aksi, d || {}, opsi || {}),

    /**
     * Berapa permintaan yang masih menunggu jawaban.
     *
     * Diekspor demi PENJAGANYA. `_tertahan` yang lupa dicabut di `finally`
     * tidak kelihatan dari mana pun — aplikasinya tetap benar, himpunannya
     * cuma tumbuh terus, dan yang menemukannya adalah tablet kasir yang
     * kehabisan memori setelah seharian. Angka yang tidak bisa dibaca tidak
     * bisa dijaga.
     */
    menunggu: () => _tertahan.size,

    /* --- diagnosa waktu (lihat _jejak di atas) --- */
    ringkasanWaktu,
    jejakWaktu: () => _jejak.slice(),
    kosongkanJejak: () => { _jejak.length = 0; }
  };
})();
