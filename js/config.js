/**
 * POS SINDIKAT KARTU — config.js
 * SATU-SATUNYA file yang perlu Anda ubah setelah deploy Apps Script.
 */
window.CONFIG = {
  // Tempel URL Web App Apps Script di sini (yang berakhiran /exec)
  API_URL: 'https://script.google.com/macros/s/AKfycbyRxkGDwxskyO9FOHP4H-XUj0yH3cWSeL8TmQSmxza81Bw8oq--SRYT-CnGD8m_g34/exec',

  APP_NAMA: 'SINDIKAT KARTU',
  VERSI: '1.444.0',

  // Nama & versi database lokal (IndexedDB)
  DB_NAMA: 'possk',
  // Naikkan setiap kali STORES di db.js bertambah. Kalau lupa, onupgradeneeded
  // tidak pernah jalan di perangkat yang sudah terpasang dan store barunya
  // tidak akan pernah ada di sana — tanpa satu pun pesan galat.
  DB_VERSI: 3,          // v2: store stok_cabang · v3: store petugas (klaim penjualan)

  // Sinkronisasi
  SYNC_INTERVAL_MS: 30000,     // coba kirim outbox tiap 30 detik
  MASTER_POLL_MS: 300000,      // cek pembaruan master tiap 5 menit
  STOK_CABANG_POLL_MS: 600000, // segarkan stok seluruh cabang tiap 10 menit
  LENCANA_POLL_MS: 300000,     // segarkan angka lencana nav tiap 5 menit
  DASH_POLL_MS: 300000,        // segarkan angka Dashboard (inti + monitor) tiap 5 menit — PAKET 446.3
  /* Denyut nota kartu cabang Dashboard (ADR-0735): tiap 20 detik; 10 menit tanpa nota baru → tiap 1 menit. */
  DENYUT_MS: 20000,
  DENYUT_SEPI_MS: 60000,
  DENYUT_SEPI_SESUDAH_MS: 600000,
  /* Peringatan versi (v1.186.0, KONTEKS 166). Tablet yang dibiarkan menyala
     berhari-hari tidak pernah memuat ulang, jadi ia tidak pernah tahu ada
     versi baru — spanduk lama hanya muncul saat Service Worker mengambil
     alih, dan itu cuma terjadi pada pemuatan halaman. Sekarang aplikasinya
     yang bertanya ke server. Ambangnya diputuskan pemilik 13 Sep 2026. */
  VERSI_POLL_MS: 300000,       // tanya versi server tiap 5 menit
  VERSI_TAHAP2_MS: 900000,     // 15 menit tertinggal -> peringatan mendesak
  VERSI_TAHAP3_MS: 1800000,    // 30 menit tertinggal -> layar dikunci
  BATCH_SIZE: 25,              // dokumen per paket kirim
  PERINGATAN_OUTBOX: 50,       // peringatkan bila tertahan lebih dari ini
  PERINGATAN_UMUR_JAM: 24,     // peringatkan bila master lebih tua dari ini

  // Tampilan
  LOCALE: 'id-ID',
  MATA_UANG: 'Rp'
};

/* iPhone atau iPad? Memulangkan "iPhone", "iPad", atau "" (PAKET 454). Dipakai petunjuk izin lokasi dan kamera:
   langkahnya di iOS lewat app Pengaturan, bukan lewat ikon di kiri alamat situs seperti di Android. iPadOS mengaku
   "Macintosh", jadi dikenali dari layar sentuhnya. Satu penolong untuk absen.html dan aplikasi utama. */
window.perangkatApple = function () {
  var n = window.navigator || {}, ua = String(n.userAgent || '');
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && Number(n.maxTouchPoints) > 1)) return 'iPad';
  return '';
};
