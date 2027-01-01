/**
 * POS SINDIKAT KARTU — absen-hp.js
 * ABSEN DARI HP SENDIRI (ADR-0595, Paket 1 butir 1.3). Halaman absen.html, BUKAN layar POS.
 *
 * Pemilik 30 Nov 2026: absen hanya dari tablet toko membuat semua yang menunggu di depan
 * toko ikut tercatat terlambat bila pemegang kuncinya terlambat. Dari halaman ini petugas
 * absen dengan HP-nya sendiri: kode petugas + PIN absen, hanya di titik lokasi cabangnya,
 * dan fotonya diambil kamera SAAT tombol Absen masuk / Absen keluar ditekan.
 *
 * Halaman ini sengaja TIDAK memuat kode POS (app.js, admin.js, pos.js) dan tidak membuka
 * database POS: HP ini milik petugas, bukan perangkat toko. Yang dipakai hanya config.js
 * (alamat server) dan api.js (pengirimnya) — tanpa token, karena ketiga aksinya publik.
 * Tidak ada daftar nama di sini: nama baru tampil sesudah kode dan PIN cocok.
 *
 * Aturan (lokasi, PIN, jam, status) seluruhnya di server (29_Absensi.gs). Yang dikerjakan
 * di sini: meminta izin kamera dan lokasi, mengambil satu foto, mengirim, dan memajang
 * jawabannya.
 */
(function () {
  'use strict';
  /* config.js lama dari cache (sebelum v1.444.0) belum punya perangkatApple: tanpanya petunjuk bawaan, bukan galat. */
  const appleKini = () => (typeof window.perangkatApple === 'function' ? window.perangkatApple() : '');
  const $ = (q) => document.querySelector(q);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pesan = (wadah, teks, jenis) => { $(wadah).innerHTML = teks ? '<div class="pesan ' + (jenis || 'info') + '">' + esc(teks) + '</div>' : ''; };
  /** Seperti pesan(), dengan bagian tebal: `teks` sudah HTML — hanya untuk kalimat tetap halaman ini. */
  const pesanHtml = (wadah, html, jenis) => { $(wadah).innerHTML = '<div class="pesan ' + (jenis || 'info') + '">' + html + '</div>'; };

  /* Ucapan sesudah absen KELUAR (Paket 460.7). Bahasa santai "kamu" di sini disengaja.
     Kalimatnya bergilir menurut (nomor hari + jumlah kode huruf kode petugas) mod 7: berganti
     tiap hari, dan menekan ulang di hari yang sama memberi kalimat yang sama. SALINAN PERSIS
     di app.js (absen tablet) dan absen-hp.js (absen HP), dijaga uji.js. */
  const PAMIT_ABSEN = [
    'Terima kasih untuk kerja bagusmu hari ini. Tetap semangat, kamu makin hebat.',
    'Kerja kamu hari ini keren. Satu langkah lebih dekat ke impianmu.',
    'Kamu sudah memberi yang terbaik hari ini. Terima kasih, kami bangga sama kamu.',
    'Terima kasih sudah membawa energi positif hari ini. Hal baik sedang menuju kamu.',
    'Toko ini berkembang karena ada orang hebat seperti kamu. Terima kasih, ya.',
    'Keramahanmu bikin toko ini jadi tempat yang menyenangkan. Terima kasih, sukses terus buat kamu.',
    'Kerjaan hari ini beres, mantap. Terima kasih, ya. Sekarang waktunya me time.',
  ];
  function pamitAbsen(r, kode) {
    const hari = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
    const jumlah = String(kode || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const kalimat = r.pulang_awal ? 'Terima kasih untuk hari ini. Semoga urusanmu lancar.' : PAMIT_ABSEN[(hari + jumlah) % PAMIT_ABSEN.length];
    const depan = String(r.nama || '').trim().split(/\s+/)[0];
    return '<div class="abs-pamit"><svg viewBox="0 0 24 24" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/></svg><p>' + kalimat + '</p><strong>Hati-hati di jalan' + (depan ? ', ' + esc(depan) : '') + '.</strong></div>';
  }
  /* PAMIT-ABSEN-AKHIR */
  /* Foto: kotak tengah 120×120, hitam-putih, JPEG. SALINAN PERSIS fotoAbsen() di app.js
     (absen tablet) — halaman ini tidak memuat app.js. uji.js menuntut keduanya sama huruf
     demi huruf: foto dari dua pintu itu ditinjau di layar yang sama. */
  const ABSEN_SISI = 120;
  function fotoAbsen(video) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return '';
    /* Kamera mati/terlepas: bingkai terakhirnya bisa wajah orang SEBELUMNYA (bagian 544). */
    if (video.paused || !video.srcObject || !video.srcObject.getVideoTracks().some((t) => t.readyState === 'live')) return '';
    const s = Math.min(vw, vh);
    const kanvas = document.createElement('canvas');
    kanvas.width = kanvas.height = ABSEN_SISI;
    const g = kanvas.getContext('2d');
    g.drawImage(video, (vw - s) / 2, (vh - s) / 2, s, s, 0, 0, ABSEN_SISI, ABSEN_SISI);
    const img = g.getImageData(0, 0, ABSEN_SISI, ABSEN_SISI), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const y = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = d[i + 1] = d[i + 2] = y;
    }
    g.putImageData(img, 0, 0);
    return kanvas.toDataURL('image/jpeg', 0.7).replace(/^data:image\/jpeg;base64,/, '');
  }

  let aliran = null;          // aliran kamera
  let lok = null;             // { lat, lng, akurasi } terakhir dari HP
  let lokDikirim = null;      // lokasi yang terakhir ditanyakan ke server
  let sibuk = false;
  let menungguCek = false;    // tombol sudah ditekan, menunggu cek kode + PIN yang sedang berjalan (PAKET 472.3)
  let kirimArah = null;       // tombol yang sedang berputar (button.sibuk) selagi kiriman berjalan
  /* Absen yang menunggu PIN baru / jawaban pengganti: { arah, foto }. Bila kiriman terakhirnya
     berakhir TANPA jawaban, `idTerbuka` menyimpan nomor permintaannya: menekan tombol yang sama
     lagi memakai nomor itu, jadi server menjawab sama dan tidak mencatat dua kali (ADR-0606). */
  let tunda = null;

  /* ---------- Arah yang berlaku (ADR-0606, Paket 3 butir 3.1) ----------
     Dua tombol tetap; yang tidak berlaku DIKUNCI. Tombol Absen keluar yang menyala sesudah masuk
     adalah pengingat bahwa absen penutup masih harus ditekan (pemilik). Sumbernya "HP ingat + cek
     server": catatan HP ini sendiri langsung mengunci saat halaman dibuka, lalu begitu kode + PIN
     terisi server memastikan di latar (mis. masuk lewat tablet) dan membetulkan kuncinya. Yang
     disimpan di HP: tanggal, jam, dan KODE petugasnya — bukan PIN. Kode ikut supaya HP yang dipinjam
     rekan tidak mengunci tombol rekan itu dengan catatan pemiliknya (peninjau-rilis): begitu kode
     yang diketik berbeda, catatan itu tidak dipakai. Server tetap hakimnya. */
  const KUNCI_INGAT = 'possk_absen_hp';
  const dua = (n) => String(n).padStart(2, '0');
  const tglHariIni = () => { const d = new Date(); return d.getFullYear() + '-' + dua(d.getMonth() + 1) + '-' + dua(d.getDate()); };
  let hariIni = { masuk: '', pulang: '', kode: '' };
  function bacaIngat() {
    try {
      const s = JSON.parse(localStorage.getItem(KUNCI_INGAT) || 'null');
      hariIni = s && s.tanggal === tglHariIni() ? { masuk: String(s.masuk || ''), pulang: String(s.pulang || ''), kode: String(s.kode || '') }
        : { masuk: '', pulang: '', kode: '' };
    } catch (e) { hariIni = { masuk: '', pulang: '', kode: '' }; }
  }
  function simpanIngat() {
    try { localStorage.setItem(KUNCI_INGAT, JSON.stringify({ tanggal: tglHariIni(), kode: hariIni.kode, masuk: hariIni.masuk, pulang: hariIni.pulang })); }
    catch (e) { /* penyimpanan diblokir: server tetap memastikan saat kode + PIN terisi */ }
  }
  /** Kode yang diketik berbeda dari pemilik catatan HP → catatan itu bukan miliknya: mulai dari "belum masuk". */
  function cocokkanKode() {
    const kode = $('#ahKode').value.trim();
    if (kode && hariIni.kode && kode !== hariIni.kode) { hariIni = { masuk: '', pulang: '', kode: '' }; terapkanTombol(); }
  }
  /** 'masuk' | 'pulang' | '' (hari ini sudah lengkap). */
  const arahBerlaku = () => hariIni.pulang ? '' : hariIni.masuk ? 'pulang' : 'masuk';
  const namaTombol = (arah) => arah === 'pulang' ? 'Absen keluar' : 'Absen masuk';

  /* ---------- Tema toko ---------- */
  function pasangTema(tema) {
    if (tema !== 'gelap' && tema !== 'terang') return;
    if (tema === 'gelap') document.documentElement.dataset.tema = 'gelap';
    else delete document.documentElement.dataset.tema;
    try { localStorage.setItem('possk_tema', tema); } catch (e) { /* penyimpanan diblokir */ }
  }

  /* ---------- Kamera ---------- */
  function pesanKamera(e) {
    const n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') {
      /* iPhone/iPad: izinnya di app Pengaturan (PAKET 454; nama menu dari halaman bantuan Apple berbahasa Indonesia). */
      const ap = appleKini();
      if (ap) return 'Kamera belum diizinkan. Buka Pengaturan ' + ap + ' → App → Safari (atau Chrome) → Kamera, lalu izinkan. ' +
             'Kalau pilihan App tidak ada, Safari dan Chrome ada langsung di daftar Pengaturan. Sesudah itu muat ulang halaman ini.';
      return 'Kamera belum diizinkan. Ketuk ikon di kiri alamat situs → Izin → Kamera → Izinkan, lalu muat ulang halaman ini. ' +
             'Kalau HP menulis "Situs ini tidak dapat meminta izin Anda", tutup dulu tombol atau balon yang mengambang di layar, lalu coba lagi.';
    }
    return 'Kamera depan tidak bisa dipakai di HP ini. Absenlah lewat tablet toko.';
  }
  async function nyalakanKamera() {
    if (aliran && aliran.getVideoTracks().some((t) => t.readyState === 'live')) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { pesan('#ahKameraPesan', pesanKamera(null), 'galat'); return false; }
    try {
      aliran = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      $('#ahVideo').srcObject = aliran;
      pesan('#ahKameraPesan', '');
      return true;
    } catch (e) { pesan('#ahKameraPesan', pesanKamera(e), 'galat'); return false; }
  }
  function matikanKamera() {
    if (aliran) aliran.getTracks().forEach((t) => t.stop());
    aliran = null;
  }

  /* ---------- Lokasi ---------- */
  function pesanLokasi(e) {
    if (e && e.code === 1) {
      const ap = appleKini();
      if (ap) return 'Lokasi belum diizinkan. Buka Pengaturan ' + ap + ' → Privasi & Keamanan → Layanan Lokasi, nyalakan. ' +
             'Lalu pilih Situs Web Safari (atau Chrome) → Saat Menggunakan App. Sesudah itu muat ulang halaman ini. Tanpa lokasi, absenlah lewat tablet toko.';
      return 'Lokasi belum diizinkan. Ketuk ikon di kiri alamat situs → Izin → Lokasi → Izinkan, lalu muat ulang halaman ini. Tanpa lokasi, absenlah lewat tablet toko.';
    }
    return 'Lokasi HP belum terbaca. Nyalakan lokasi (GPS), lalu tunggu sebentar atau muat ulang halaman ini.';
  }
  /* Server menolak lokasi yang kurang teliti. Di iPhone sebab lazimnya sakelar Lokasi Tepat mati (PAKET 454.3). */
  const petunjukTelitiApple = (r) => { const ap = appleKini();
    return ap && r && r.cocok === false && /kurang teliti/.test(String(r.pesan || ''))
      ? ' Di ' + ap + ': Pengaturan → Privasi & Keamanan → Layanan Lokasi → Situs Web Safari (atau Chrome), nyalakan Lokasi Tepat.' : ''; };
  /** Jarak kasar dua titik, meter — hanya untuk memutuskan perlu bertanya ulang ke server atau tidak. */
  const geser = (a, b) => !a || !b ? Infinity
    : Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos(a.lat * Math.PI / 180));
  /* Rem bertanya ke server. Lokasi HP berdenyut tiap detik, dan di dalam ruko bacaannya
     meloncat puluhan meter — syarat "bergeser" saja tidak menahan apa-apa, dan pembatas
     server dipakai SEMUA HP bersama (temuan peninjau-rilis). Jadi:
     - satu pertanyaan pada satu waktu: tidak ada yang baru selagi yang lama belum dijawab;
     - jeda sesudah tiap jawaban: 10 detik bila lokasinya belum cocok, 30 detik bila sudah
       cocok ATAU pertanyaannya gagal (bukan langsung mengulang di denyut berikutnya);
     - saat jedanya habis lokasi TERBARU diperiksa sekali lagi — HP yang diam tidak mengirim
       denyut baru, dan pesan "kurang teliti" tidak boleh tertinggal sesudah GPS-nya membaik;
     - berhenti seluruhnya begitu absen tercatat (hentikanLokasi). */
  const JEDA_LOKASI_MS = (typeof CONFIG !== 'undefined' && CONFIG.ABSEN_JEDA_LOKASI_MS) || 10000;
  const JEDA_LOKASI_TENANG_MS = JEDA_LOKASI_MS * 3;
  let lokBerjalan = false, lokTanyaLagi = 0, lokTimer = null, lokPantau = null, lokSelesai = false, lokTolak = false;
  async function tanyaLokasi() {
    if (!lok || lokBerjalan || lokSelesai || Date.now() < lokTanyaLagi) return;
    /* Bertanya ulang hanya bila ada yang berubah. Sesudah jawaban COCOK: bergeser ≥ 15 m atau
       ketelitian membaik jauh. Sesudah jawaban TIDAK COCOK cukup bergeser ≥ 5 m atau ketelitian
       membaik sedikit saja: tombol absen mati selama jawaban terakhir "tidak cocok", jadi bacaan
       yang membaik (±120 m → ±80 m pada batas toko 100 m) harus sampai ke server — jedanya yang
       menahan seringnya, bukan ambang ini (temuan peninjau-rilis). */
    const ambangGeser = lokTolak ? 5 : 15, ambangTeliti = lokTolak ? 0.95 : 0.6;
    if (lokDikirim && geser(lok, lokDikirim) < ambangGeser && lok.akurasi > lokDikirim.akurasi * ambangTeliti) return;
    const dikirim = lokDikirim = { lat: lok.lat, lng: lok.lng, akurasi: lok.akurasi };
    let jeda = JEDA_LOKASI_TENANG_MS;
    lokBerjalan = true;
    try {
      const r = await API.absenHpLokasi(dikirim);
      if (!r.cocok) jeda = JEDA_LOKASI_MS;
      pasangTema(r.tema);
      lokTolak = r.cocok === false;
      terapkanTombol();
      if (!lokSelesai) pesan('#ahLokasi', r.pesan + petunjukTelitiApple(r), r.cocok ? 'sukses' : 'galat');
    } catch (e) {
      lokDikirim = null;                                  // boleh ditanyakan lagi — sesudah jedanya
      lokTolak = false;                                   // tidak ada jawaban = tidak tahu; server yang memeriksa saat absen
      terapkanTombol();
      if (!lokSelesai) pesan('#ahLokasi', sementara(e) ? 'Lokasi belum bisa diperiksa. Periksa internet HP ini — absen tetap bisa dicoba.'
        : (e.message || 'Lokasi belum bisa diperiksa. Periksa internet HP ini.'), 'galat');
    } finally {
      lokBerjalan = false;
      lokTanyaLagi = Date.now() + jeda;
      clearTimeout(lokTimer);
      if (!lokSelesai) lokTimer = setTimeout(tanyaLokasi, jeda + 50);
    }
  }
  function hentikanLokasi() {
    lokSelesai = true;
    clearTimeout(lokTimer);
    if (lokPantau != null && navigator.geolocation) navigator.geolocation.clearWatch(lokPantau);
    lokPantau = null;
  }
  function pantauLokasi() {
    if (!navigator.geolocation) { pesan('#ahLokasi', 'HP ini tidak bisa memberi lokasi. Absenlah lewat tablet toko.', 'galat'); return; }
    pesan('#ahLokasi', 'Mencari lokasi HP ini…', 'info');
    lokPantau = navigator.geolocation.watchPosition((p) => {
      lok = { lat: p.coords.latitude, lng: p.coords.longitude, akurasi: p.coords.accuracy };
      tanyaLokasi();
    }, (e) => { if (!lok) pesan('#ahLokasi', pesanLokasi(e), 'galat'); },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  }

  /* ---------- Borang ---------- */
  /* Dua tombol absen mati dalam dua keadaan: selagi kiriman berjalan (sibuk), dan selama
     jawaban lokasi TERAKHIR dari server adalah "tidak cocok" (lokTolak) — rancangan layar B
     yang disetujui pemilik. Pertanyaan lokasi yang GAGAL tidak mematikannya: pintu itu hanya
     keterangan, dan orang yang berdiri di depan toko yang masih terkunci tidak boleh tertahan
     karena keterangannya tidak sampai — absennya sendiri tetap diperiksa server. */
  /* SVG kamera diambil dari tombol di absen.html saat halaman dimuat — satu salinan saja. */
  const SVG_KAMERA = (document.querySelector('#ahMasuk svg') || { outerHTML: '' }).outerHTML;
  function tulisTombol(q, teks, berikon) {
    $(q).innerHTML = (berikon ? SVG_KAMERA : '') + '<span>' + esc(teks) + '</span>';
  }
  function terapkanTombol() {
    const berlaku = arahBerlaku(), terkunci = sibuk || menungguCek;
    [['#ahMasuk', 'masuk'], ['#ahPulang', 'pulang']].forEach(([q, arah]) => {
      const b = $(q);
      b.disabled = terkunci || lokTolak || berlaku !== arah;
      b.classList.toggle('utama', berlaku === arah);
      b.classList.toggle('sibuk', terkunci && kirimArah === arah);
    });
    /* Kode dan PIN ikut terkunci: yang sedang diperiksa atau dikirim tidak boleh berganti di tengah jalan. */
    ['#ahKode', '#ahPin', '#ahPinKirim'].forEach((q) => { $(q).disabled = terkunci; });
    /* Ikon kamera hanya selama tombolnya berarti "tekan untuk memotret" (Paket 5 butir 5.11);
       "Sudah masuk/keluar …" terkunci dan tidak memotret, jadi tanpa ikon. textContent dulu
       membuang ikonnya — tulisannya kini di <span>. */
    tulisTombol('#ahMasuk', hariIni.masuk ? 'Sudah masuk ' + hariIni.masuk : hariIni.pulang ? 'Sudah masuk' : 'Absen masuk', !hariIni.masuk && !hariIni.pulang);
    tulisTombol('#ahPulang', hariIni.pulang ? 'Sudah keluar ' + hariIni.pulang : 'Absen keluar', !hariIni.pulang);
    $('#ahKetTombol').innerHTML = berlaku === 'masuk' ? 'Belum absen masuk hari ini.'
      : berlaku === 'pulang' ? 'Tekan <strong>Absen keluar</strong> saat pulang.' : 'Absen hari ini sudah lengkap.';
  }

  /* Cek server di latar: sekali per pasangan kode + PIN yang lengkap, tidak selagi kiriman
     berjalan. Jawaban yang datang sesudah kode/PIN-nya diganti dibuang (tiket). */
  let cekTerakhir = '', cekMilik = '', cekTiket = 0, cekTimer = null, cekJalan = null;
  /* Kotak #ahPesan dipakai bergantian (PAKET 472.2): `pesanCek` = isinya milik cek di latar. Tombol yang
     ditekan atau kode/PIN yang diubah mengambilnya — sesudah itu cek tidak menimpanya lagi. */
  let pesanCek = false, hentiCek = null;
  const berhentiHitungCek = () => { if (hentiCek) hentiCek(); hentiCek = null; };
  function lepasPesanCek() {
    berhentiHitungCek();
    if (pesanCek) pesan('#ahPesan', '');
    pesanCek = false;
  }
  /** `tulis(detik)` sekarang dan tiap detik; memulangkan penghentinya. */
  function hitungDetik(tulis) {
    const mulaiMs = Date.now(), denyut = () => tulis('<strong>' + Math.floor((Date.now() - mulaiMs) / 1000) + ' detik</strong>');
    denyut();
    const t = setInterval(denyut, 1000);
    return () => clearInterval(t);
  }
  /* Bahan pertanyaan "siapa yang berjaga / menggantikan?" dari cek keadaan (PAKET 472.5): untuk kode + PIN itu
     saja dan berumur pendek — jam dan calonnya berubah. Yang lebih tua ditanyakan ke server seperti dulu. */
  const UMUR_BAHAN_MS = 60000;
  let bahan = null;
  function bahanTanya(arah, kode, pin) {
    const umur = bahan ? Date.now() - bahan.pada : 0;
    if (!bahan || bahan.milik !== kode + '|' + pin || umur > UMUR_BAHAN_MS) return null;
    if (arah === 'masuk') return bahan.jaga;
    /* Shiftnya mungkin sudah selesai sejak PIN diperiksa: pada menit terakhir server yang menentukan
       (jam bahan tanpa detik, jadi dihitung sampai ujung menitnya). */
    const g = bahan.ganti, j = /^(\d+)[.:](\d+)/.exec(String((g || {}).jam || ''));
    if (g && j && g.selesai_menit && (+j[1] * 60 + +j[2] + 1) * 60000 + umur >= g.selesai_menit * 60000) return null;
    return g;
  }
  function jadwalCek() {
    clearTimeout(cekTimer);
    lepasPesanCek();
    cekTimer = setTimeout(cekKeadaan, 600);
  }
  async function cekKeadaan() {
    const kode = $('#ahKode').value.trim(), pin = $('#ahPin').value.trim();
    const milik = kode + '|' + pin;
    if (!kode || !/^\d{6}$/.test(pin) || sibuk || milik === cekTerakhir) return;
    cekTerakhir = cekMilik = milik;
    const tiket = ++cekTiket;
    /* Kode atau PIN sudah diganti selagi ditunggu: jawabannya, termasuk "PIN salah", bukan untuk isian yang sekarang. */
    const basi = () => tiket !== cekTiket || milik !== $('#ahKode').value.trim() + '|' + $('#ahPin').value.trim();
    let selesai;
    cekJalan = new Promise((r) => { selesai = r; });
    berhentiHitungCek();
    pesanCek = true;
    hentiCek = hitungDetik((n) => pesanHtml('#ahPesan', 'Memeriksa kode dan PIN… ' + n, 'info'));
    try {
      /* Lokasi ikut bila sudah terbaca: calon penjaga bergantung pada toko tempat HP ini berada. */
      const r = await API.absenHpStatus(Object.assign({ kode, pin }, lok ? { lat: lok.lat, lng: lok.lng, akurasi: lok.akurasi } : {}));
      if (sibuk || basi()) return;
      hariIni = { masuk: String(r.masuk || ''), pulang: String(r.pulang || ''), kode };
      bahan = { milik: kode + '|' + pin, pada: Date.now(), jaga: r.jaga || null, ganti: r.ganti || null };
      simpanIngat();
      terapkanTombol();
      if (pesanCek) { berhentiHitungCek(); pesan('#ahPesan', 'PIN cocok: ' + String(r.nama || kode) + '.', 'sukses'); }
    } catch (e) {
      if (basi()) { if (cekTerakhir === milik) cekTerakhir = ''; return; }
      /* PIN salah atau terkunci diberi tahu sekarang, bukan saat tombol ditekan. Jaringan yang
         gagal didiamkan: catatan HP tetap dipakai, dan server memeriksa saat tombol ditekan. */
      lepasPesanCek();
      if (e.kode === 'AUTH' || e.kode === 'TERKUNCI') { $('#ahPin').value = ''; cekTerakhir = ''; pesan('#ahPesan', e.message, 'galat'); }
      else cekTerakhir = '';
    } finally { selesai(); if (tiket === cekTiket) { cekJalan = null; berhentiHitungCek(); } }
  }
  function kunci(ya) {
    sibuk = ya;
    terapkanTombol();
  }
  /* Keterangan di bawah tombol absen ikut tampil/sembunyi bersama tombolnya (ADR-0606). */
  const tampil = (q, ya) => { $(q).hidden = !ya; if (q === '#ahTombol') $('#ahKetTombol').hidden = !ya; };
  /** Galat "jawaban tidak sampai" — berbeda dari penolakan server: kirimannya mungkin sudah masuk. */
  const sementara = (e) => ['TIMEOUT', 'HTTP', 'SERVER_HTML', 'JARINGAN', 'OFFLINE'].includes(e && e.kode);
  /** Nomor permintaan absen (ADR-0606): kiriman ulang membawa nomor yang sama. */
  const nomorBaru = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);

  function lamaKata(menit) {
    const j = Math.floor(menit / 60), m = menit % 60;
    return (j ? j + ' jam' : '') + (j && m ? ' ' : '') + (m || !j ? m + ' menit' : '');
  }

  /** "Shift pagi" / "Shift malam"; shift KHUSUS (PAKET 449.4) tidak pernah disebut "malam". */
  function namaShiftTanya(s) { return s === 'KHUSUS' ? 'Jam Anda' : s === 'PAGI' ? 'Shift pagi' : 'Shift malam'; }

  /** Pulang sebelum shift selesai: server bertanya siapa penggantinya (nama rekan baru keluar sesudah PIN cocok). */
  function tanyaPengganti(g, peringatan) {
    const calon = g.calon || [], lama = g.sisa_menit ? lamaKata(g.sisa_menit) : '';
    const kepala = lama
      ? '<strong>Anda pulang ' + esc(lama) + ' lebih awal.</strong> ' + namaShiftTanya(g.shift) + ' selesai ' + esc(g.selesai) + ', sekarang ' + esc(g.jam) + '.<br>' +
        (calon.length ? 'Siapa yang menggantikan Anda sampai ' + esc(g.selesai) + '?' : 'Belum ada yang bisa menggantikan. Pengganti Anda harus absen masuk dulu.')
      : 'Pulang sebelum shift selesai — digantikan siapa? Sisa jam shift tercatat sebagai hutang jam kepada teman yang dipilih.';
    const butir = (atr, judul, ket) => '<button type="button" class="tombol abs-lebar abs-pilihan" ' + atr + '><span>' + esc(judul) + '</span>' + (ket ? '<small>' + esc(ket) + '</small>' : '') + '</button>';
    $('#ahGanti').innerHTML = '<p class="petunjuk abs-tanya">' + kepala + '</p>' +
      (peringatan ? '<div class="pesan peringatan abs-lebar">' + esc(peringatan) + '</div>' : '') +
      calon.map((c) => butir('data-ganti="' + esc(c.kode) + '"', c.nama, lama && 'Anda berhutang ' + lama + ' kepada ' + c.nama)).join('') +
      butir('data-ganti=""', 'Tidak digantikan', lama && 'pulang awal ' + lama + ', tanpa hutang') +
      butir('data-kembali="1"', '← Kembali', 'belum dicatat');
    tampil('#ahGanti', true);
    tampil('#ahTombol', false);
  }

  /** Keterangan satu calon penjaga dari saldo pasangan (PAKET 437.1; teks sama dengan tablet). */
  function ketJaga(c, telat) {
    const s = Number(c.saldo) || 0;
    if (s >= telat) return 'hutang ' + c.nama + ' ' + lamaKata(telat) + ' kepada Anda lunas · Anda tidak terlambat';
    if (s > 0) return 'hutang ' + c.nama + ' ' + lamaKata(s) + ' lunas, Anda berhutang ' + lamaKata(telat - s) + ' · tetap terlambat';
    return 'Anda berhutang ' + lamaKata(telat) + ' kepada ' + c.nama + ' · tetap terlambat';
  }

  /** Datang terlambat: server bertanya siapa yang berjaga sejak shift mulai (PAKET 437.1). */
  function tanyaPenjaga(g, peringatan) {
    const calon = g.calon || [], telat = Number(g.terlambat_menit) || 0, lama = lamaKata(telat);
    const butir = (atr, judul, ket) => '<button type="button" class="tombol abs-lebar abs-pilihan" ' + atr + '><span>' + esc(judul) + '</span>' + (ket ? '<small>' + esc(ket) + '</small>' : '') + '</button>';
    $('#ahGanti').innerHTML = '<p class="petunjuk abs-tanya"><strong>Anda datang ' + esc(lama) + ' terlambat.</strong> ' +
      namaShiftTanya(g.shift) + ' mulai ' + esc(g.mulai) + ', sekarang ' + esc(g.jam) + '.<br>' +
      'Siapa yang berjaga untuk Anda sejak ' + esc(g.mulai) + '?</p>' +
      (peringatan ? '<div class="pesan peringatan abs-lebar">' + esc(peringatan) + '</div>' : '') +
      calon.map((c) => butir('data-jaga="' + esc(c.kode) + '"', c.nama, ketJaga(c, telat))).join('') +
      butir('data-jaga=""', 'Tidak ada yang berjaga', 'tercatat terlambat ' + lama + ', tanpa hutang') +
      butir('data-kembali="1"', '← Kembali', 'belum dicatat');
    tampil('#ahGanti', true);
    tampil('#ahTombol', false);
  }

  function tampilHasil(r) {
    matikanKamera();
    hentikanLokasi();
    if (r.arah === 'masuk') hariIni.masuk = String(r.jam || hariIni.masuk);
    else hariIni.pulang = String(r.jam || hariIni.pulang);
    hariIni.kode = $('#ahKode').value.trim();
    simpanIngat();
    /* Dijaga + tidak terlambat = hutang penjaganya lunas (PAKET 437.1). */
    const ket = r.arah === 'masuk'
      ? (r.penjaga && r.status !== 'TERLAMBAT'
          ? 'Dijaga ' + r.penjaga + ' · hutang ' + r.penjaga + ' ' + lamaKata(r.jaga_menit) + ' lunas · tidak terlambat'
          : r.status === 'TERLAMBAT'
            ? 'Terlambat ' + r.terlambat_menit + ' menit' + (r.penjaga ? ' · dijaga ' + r.penjaga + ' · hutang jam ' + r.jaga_menit + ' menit' : '')
            : 'Tepat waktu')
      : !r.pulang_awal ? ''
      : r.pengganti ? 'Digantikan ' + r.pengganti + ' · hutang jam ' + r.hutang_menit + ' menit'
      : 'Pulang sebelum shift selesai';
    $('#ahBorang').hidden = true;
    $('#ahHasil').innerHTML = '<div class="abs-hasil ' + (r.status === 'TERLAMBAT' || r.pulang_awal ? 'kuning' : 'hijau') + '">' +
      '<strong>' + esc(r.nama) + ' — ' + esc(r.arah === 'pulang' ? 'keluar' : 'masuk') + ' ' + esc(r.jam) + '</strong>' +
      (ket || r.sudah ? '<span>' + esc(ket) + (r.sudah ? (ket ? ' · sudah' : 'Sudah') + ' tercatat sebelumnya' : '') + '</span>' : '') +
      '<span>Toko ' + esc(r.toko || r.cabang) + (r.jarak_m != null ? ' · ' + esc(r.jarak_m) + ' m dari titik toko' : '') + '</span></div>' +
      (r.arah === 'pulang' ? pamitAbsen(r, hariIni.kode) : '') +
      '<p class="petunjuk">Absen sudah tercatat. ' +
      (r.arah === 'masuk' ? '<strong>Jangan lupa tekan Absen keluar saat pulang.</strong> ' : '') + 'Halaman ini boleh ditutup.</p>';
    $('#ahHasil').hidden = false;
  }

  /** Satu tekanan pada satu waktu: ketukan kedua selagi yang pertama masih menyiapkan foto diabaikan. */
  let menekan = false;
  async function kirim(arah, pengganti, penjaga) {
    if (sibuk || menekan) return;
    menekan = true;
    try { await kirimSekali(arah, pengganti, penjaga); } finally { menekan = false; }
  }
  async function kirimSekali(arah, pengganti, penjaga) {
    lepasPesanCek();
    pesan('#ahPesan', '');
    const kode = $('#ahKode').value.trim(), pin = $('#ahPin').value.trim();
    if (!kode) return pesan('#ahPesan', 'Isi kode petugas Anda.', 'galat');
    if (!/^\d{6}$/.test(pin)) return pesan('#ahPesan', 'PIN absen 6 angka.', 'galat');
    if (!lok) return pesan('#ahPesan', 'Lokasi HP belum terbaca. Tunggu sampai pesan lokasi di atas berubah, lalu tekan lagi.', 'galat');
    /* Foto diambil SAAT tombol ditekan, SEBELUM menunggu apa pun (PAKET 472.3): yang menunggu boleh bergerak,
       dan kamera atau lokasi yang belum siap ditolak seketika. Jawaban pengganti dan PIN baru memakai foto
       yang sama — orangnya sudah difoto, yang menyusul hanya pertanyaannya. */
    let foto = tunda && tunda.arah === arah ? tunda.foto : '';
    if (!foto) {
      if (!(await nyalakanKamera())) return;
      foto = fotoAbsen($('#ahVideo'));
      if (!foto) return pesan('#ahPesan', 'Kamera belum siap. Tunggu gambarnya muncul, lalu tekan lagi.', 'galat');
    }
    /* Cek latar dan tombol tidak boleh sama-sama menghitung SATU PIN salah (peninjau-rilis): cek yang
       sedang berjalan ditunggu — bila ia menjawab PIN salah, kotak PIN sudah dikosongkan dan pesannya
       tampil, jadi tombol berhenti di sini dan fotonya dibuang. Cek untuk kode/PIN yang sudah diganti tidak
       ditunggu: selama menunggu, cek terjadwal untuk isian baru ikut berjalan dan PIN-nya terhitung dua kali.
       Cek yang baru TERJADWAL tidak perlu dibatalkan: tombol menulis cekTerakhir untuk pasangan yang sama,
       dan cek itu berhenti sendiri. */
    const duaLangkah = !!cekJalan && cekMilik === kode + '|' + pin;
    if (duaLangkah) {
      kirimArah = arah;
      menungguCek = true;
      terapkanTombol();
      const henti = hitungDetik((n) => pesanHtml('#ahPesan', 'Foto sudah diambil. Langkah 1 dari 2: memeriksa kode dan PIN… ' + n, 'info'));
      try { await cekJalan; } finally { henti(); menungguCek = false; kirimArah = null; terapkanTombol(); }
      if ($('#ahPin').value.trim() !== pin) return;
      pesan('#ahPesan', '');
    }
    cekTerakhir = kode + '|' + pin;
    /* Nomor permintaan: baru untuk tiap tekanan, KECUALI tekanan ulang sesudah kiriman yang
       berakhir tanpa jawaban — yang itu memakai nomor lamanya (tidak tercatat dua kali). */
    const dijawab = pengganti !== undefined || penjaga !== undefined;
    const idTerbuka = tunda && tunda.arah === arah && !dijawab && tunda.idTerbuka;
    /* Terlambat / pulang awal: tanya dulu, kirim sekali (PAKET 472.5) — kecuali kiriman sebelumnya belum
       dijawab: yang itu dipastikan dulu ke server dengan nomor lamanya. */
    const tanya = dijawab || idTerbuka ? null : bahanTanya(arah, kode, pin);
    if (tanya) {
      tunda = { arah, foto, jamTanya: String(tanya.jam_tanya || '') };
      return arah === 'masuk' ? tanyaPenjaga(tanya, '') : tanyaPengganti(tanya, '');
    }
    const id = idTerbuka || nomorBaru();
    /* Jam pertanyaan penjaga ikut disimpan: dikirim balik bersama jawabannya (PAKET 437.1). */
    tunda = { arah, foto, jamTanya: tunda && tunda.arah === arah ? tunda.jamTanya : '' };
    kirimArah = arah;
    kunci(true);
    tampil('#ahGanti', false);
    tampil('#ahTombol', true);
    /* Menunggu terlihat (ADR-0606 butir 3.2): detik berjalan, dan lewat 45 detik dikirim ulang
       OTOMATIS sekali dengan nomor yang sama. ±90 detik tanpa jawaban: kotak merah. */
    const mulaiMs = Date.now();
    let ulang = false;
    const tulisTunggu = () => {
      const n = '<strong>' + Math.floor((Date.now() - mulaiMs) / 1000) + ' detik</strong>';
      if (!ulang) pesanHtml('#ahPesan', 'Foto sudah diambil. ' + (duaLangkah ? 'Langkah 2 dari 2: mencatat' : 'Mencatat') + ' di server… ' + n +
        '. Biasanya 5 sampai 8 detik. Jangan tutup halaman ini.', 'info');
      else pesanHtml('#ahPesan', 'Server sedang lambat — dikirim ulang otomatis… ' + n + '. Absen tidak akan tercatat dua kali.', 'peringatan');
    };
    tulisTunggu();
    const detak = setInterval(tulisTunggu, 1000);
    try {
      const data = { kode, pin, arah, foto, lat: lok.lat, lng: lok.lng, akurasi: lok.akurasi, id_minta: id };
      if (pengganti !== undefined) data.pengganti = pengganti;
      /* tanya_jaga: halaman ini mengenal pertanyaan penjaga (server tidak bertanya ke halaman lama). */
      if (arah === 'masuk') data.tanya_jaga = true;
      if (penjaga !== undefined) { data.penjaga = penjaga; data.jam_tanya = tunda.jamTanya || ''; }
      let r;
      try { r = await API.absenHp(data); }
      catch (e) {
        if (!sementara(e)) throw e;
        ulang = true;
        tulisTunggu();
        r = await API.absenHp(data);
      }
      tunda = null;
      tampilHasil(r);
    } catch (e) {
      pesan('#ahPesan', '');
      if (sementara(e)) {
        tunda.idTerbuka = id;
        pesanHtml('#ahPesan', 'Belum ada jawaban dari server. Absen Anda mungkin sudah tercatat. Tekan <strong>' +
          namaTombol(arah) + '</strong> lagi untuk memastikan — tidak akan tercatat dua kali.', 'galat');
        return;
      }
      if (e.kode === 'GANTI_PIN') {
        $('#ahPinNama').textContent = (e.detail && e.detail.nama) ? e.detail.nama + ', ini absen pertama Anda dari HP.' : 'Ini absen pertama Anda dari HP.';
        tampil('#ahGantiPin', true);
        tampil('#ahTombol', false);
        $('#ahPinBaru').value = ''; $('#ahPinUlang').value = '';
        pesan('#ahPinPesan', '');
        kunci(false);
        $('#ahPinBaru').focus();
        return;
      }
      if (e.kode === 'PENGGANTI') { kunci(false); return tanyaPengganti(e.detail || {}, pengganti ? e.message : ''); }
      if (e.kode === 'PENJAGA') {
        kunci(false);
        tunda.jamTanya = String((e.detail || {}).jam_tanya || '');
        return tanyaPenjaga(e.detail || {}, penjaga ? e.message : '');
      }
      tunda = null;
      if (e.kode === 'AUTH' || e.kode === 'TERKUNCI') $('#ahPin').value = '';
      pesan('#ahPesan', e.message || 'Absen gagal.', 'galat');
    } finally {
      clearInterval(detak);
      kirimArah = null;
      if (sibuk) kunci(false); else terapkanTombol();
    }
  }

  async function gantiPin() {
    if (sibuk) return;
    const baru = $('#ahPinBaru').value.trim(), ulang = $('#ahPinUlang').value.trim();
    if (!/^\d{6}$/.test(baru)) return pesan('#ahPinPesan', 'PIN baru 6 angka.', 'galat');
    if (baru !== ulang) return pesan('#ahPinPesan', 'Kedua PIN baru tidak sama. Ketik ulang.', 'galat');
    kunci(true);
    pesan('#ahPinPesan', 'Menyimpan PIN baru…', 'info');
    try {
      await API.absenHpPin({ kode: $('#ahKode').value.trim(), pin: $('#ahPin').value.trim(), pin_baru: baru });
      $('#ahPin').value = baru;
      tampil('#ahGantiPin', false);
      tampil('#ahTombol', true);
      kunci(false);
      /* Absen yang tadi tertahan dilanjutkan dengan PIN baru dan foto yang sama. */
      if (tunda) return kirim(tunda.arah);
      pesan('#ahPesan', 'PIN absen berhasil diganti. Tekan Absen masuk atau Absen keluar.', 'sukses');
    } catch (e) {
      kunci(false);
      /* Jawaban yang hilang di jalan: PIN baru MUNGKIN sudah tersimpan. Menekan Simpan lagi
         mengirim PIN lama — kalau penggantiannya sudah masuk, itu terhitung PIN salah. Jalan
         keluarnya ditulis di layar; "periksa dulu" tidak bisa dikerjakan petugas dari halaman
         ini (temuan peninjau-rilis). */
      pesan('#ahPinPesan', sementara(e)
        ? 'Belum ada jawaban. PIN baru mungkin sudah tersimpan: tekan Batal, isi kotak PIN dengan PIN BARU, lalu tekan tombol absen lagi. Kalau ditolak, pakai PIN lama.'
        : (e.message || 'PIN belum tersimpan.'), 'galat');
    }
  }

  function mulai() {
    $('#ahMasuk').addEventListener('click', () => kirim('masuk'));
    $('#ahPulang').addEventListener('click', () => kirim('pulang'));
    $('#ahPinKirim').addEventListener('click', gantiPin);
    $('#ahPinBatal').addEventListener('click', () => { tunda = null; tampil('#ahGantiPin', false); tampil('#ahTombol', true); });
    $('#ahGanti').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || sibuk) return;
      if (b.dataset.kembali) { tunda = null; tampil('#ahGanti', false); tampil('#ahTombol', true); return; }
      if (b.dataset.ganti !== undefined && tunda) kirim(tunda.arah, b.dataset.ganti);
      if (b.dataset.jaga !== undefined && tunda) kirim(tunda.arah, undefined, b.dataset.jaga);
    });
    /* Kode petugas huruf besar: "pt001" dan "PT001" orang yang sama (server juga menyamakannya). */
    /* Kode memicu cek SAAT DITINGGALKAN (change), bukan tiap ketukan: kode setengah jadi bisa kode rekan
       lain yang nyata, dan cek atasnya menghitung satu PIN salah di akun rekan itu (peninjau-rilis). Ketukan di kotak kode juga
       membatalkan cek yang dijadwalkan kotak PIN — PIN yang diketik lebih dulu tidak boleh membawa kode separuh. */
    $('#ahKode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase(); clearTimeout(cekTimer); lepasPesanCek(); cocokkanKode(); });
    $('#ahKode').addEventListener('change', jadwalCek);
    $('#ahPin').addEventListener('input', jadwalCek);
    bacaIngat();
    terapkanTombol();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#ahBorang').hidden) nyalakanKamera(); });
    nyalakanKamera();
    pantauLokasi();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mulai); else mulai();
})();
