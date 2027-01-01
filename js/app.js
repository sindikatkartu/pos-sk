/**
 * POS SINDIKAT KARTU — app.js
 * Perekat seluruh modul: layar, keranjang, pembayaran, shift, laporan.
 */

/* ==================== STATE ==================== */
const APP_STATE = {
  user: null, cabang: null, namaCabang: '', daftarCabang: [],
  izin: {}, flag: {}, perangkat: null,
  setting: {}, pkp: false, tarifPpn: 0, diskonMaks: 0,
  idShift: null, produkTampil: [], indeksSorot: 0, metodeBayar: [],
  daftarCabangSemua: [],
  // Daftar frontliner yang boleh mengklaim penjualan di cabang ini. Diisi dari
  // IndexedDB saat master dimuat, jadi tetap ada walau internet mati.
  daftarPetugas: [], klaimWajib: false, timBaris: null,
  bobotPeran: { PENJUAL: 50, PEMASANG: 50 },
  // uuid nota disiapkan saat layar bayar dibuka, bukan saat disimpan: persetujuan
  // diskon menempel pada uuid, jadi nomornya harus sudah ada sebelum diminta.
  uuidNota: null, sidikNota: null, otorisasiDiskon: null,
  /* Lencana nav: { <id layar>: <berapa yang menunggu tindakan> }. Diisi
     `tarikLencanaNav()`, dibaca penggambar nav dan flyout. Kosong = tidak ada
     yang menunggu ATAU belum sempat ditarik; keduanya digambar sama, dan itu
     disengaja — lihat catatan di `tarikLencanaNav`. */
  lencanaNav: {}
};

const $  = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
/**
 * Nominal rupiah. "Rp" DIKECILKAN dan MENEMPEL angkanya — keputusan pemilik
 * 19 Sep 2026, diukur: "Rp 9.999.999.999" pada --fs-19 selebar 155px, bentuk
 * ini 139px. Hemat 16px, dan itu yang membuat susunan kolom yang sudah
 * disetujui tetap bisa dipertahankan sambil memuat miliaran.
 *
 * Huruf kapitalnya TETAP. "rp" huruf kecil menghemat 3px lagi dan ditolak:
 * singkatan rupiah yang baku "Rp", dan di layar yang dipakai memutuskan soal
 * uang huruf kecil terbaca seperti salah ketik.
 *
 * YANG NEGATIF bertanda minus DI DEPAN dan berwarna `--bahaya` — keputusan
 * pemilik 20 Sep 2026, membalik kurung akuntansi yang dipakai v1.213:
 * "nominal minus jangan pakai ( 8.000.000) tapi -8.000.000 warna merah".
 * Tandanya mendahului "Rp", bukan menyusup di antaranya: -Rp8.000, bukan
 * Rp-8.000. Dulu ini cuma berlaku di Ringkasan Gabungan lewat `rpK()`; dua
 * gaya angka minus yang hidup berdampingan membuat yang membaca laporan
 * bertanya mana yang benar, jadi `rpK` dibuang dan aturannya naik ke sini.
 *
 * MEMULANGKAN HTML, bukan teks. Pemanggil yang menulis ke `textContent` akan
 * menampilkan markupnya mentah. Waktu aturan ini ditulis, klaimnya adalah
 * "ketigabelasnya sudah dipindah ke innerHTML" — dan klaim itu tidak pernah
 * dijaga apa pun. Diukur 20 Sep 2026: ENAM pemanggil masih mengirimnya ke
 * muara teks polos, termasuk layar sukses kasir yang muncul di setiap
 * pembayaran tunai berkembalian. Keenamnya dibetulkan, dan sekarang ada
 * penjaga statis yang menolak `rp(` di baris yang bermuara ke
 * `textContent`/`toast`/`sukses`/`alert`.
 *
 * Yang menambah pemanggil baru: pakai `innerHTML`, atau `rpTeks()` kalau
 * memang butuh teks polos.
 */
/* Dibungkus <span class="angka-uang"> (pemilik, 8 Okt 2026): angka uang berhuruf
   lebar-seragam supaya tidak tertukar dengan angka hitungan di sebelahnya
   ("Nota 9" ↔ "Rata-rata/nota Rp105.778"). Teksnya tidak berubah ("Rp1.234",
   "-Rp8.000"), jadi pembaca textContent tidak tersentuh. Kasir dikecualikan
   di app.css, bukan di sini. Bukan .uang: nama itu SUDAH dipakai kotak isian
   nominal dan tombol pecahan, dan aturan hurufnya ikut mengenai mereka. */
const rp = (n) => {
  const v = Math.round(Number(n) || 0);
  const angka = '<span class="angka-uang">' + (v < 0 ? '-' : '') + '<span class="rp">' + CONFIG.MATA_UANG + '</span>' +
    new Intl.NumberFormat(CONFIG.LOCALE).format(Math.abs(v)) + '</span>';
  return v < 0 ? '<span class="uang-minus">' + angka + '</span>' : angka;
};

/**
 * Modal rata-rata kiriman internal (PAKET 432.2; judul kolomnya "Modal rata-rata" sejak PAKET 439.2): nilai modal ÷ qty, dibulatkan ke sen. Angka bulat ditulis
 * tanpa desimal, yang tidak bulat dua desimal (3.333,33) — aturan yang SAMA di tab Pengiriman, lembar A4,
 * ekspor, rincian kiriman, dan teks salinan. qty 0 → null.
 */
const modalSatuan = (nilai, qty) => (Number(qty) > 0 ? Math.round((Number(nilai) || 0) / Number(qty) * 100) / 100 : null);
const angkaModal = (v) => new Intl.NumberFormat(CONFIG.LOCALE, Number.isInteger(v) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
/** Seperti rp(), tetapi dua desimal bila tidak bulat — hanya untuk modal satuan. */
const rpModal = (v) => '<span class="angka-uang"><span class="rp">' + CONFIG.MATA_UANG + '</span>' + angkaModal(v) + '</span>';

/** Teks polos, untuk tempat yang memang bukan HTML (judul, ekspor, salin). */
const rpTeks = (n) => CONFIG.MATA_UANG + ' ' +
  new Intl.NumberFormat(CONFIG.LOCALE).format(Math.round(Number(n) || 0));
/**
 * Uang di KALIMAT (Paket 2 butir 2.7, pemilik 1 Des 2026): "Rp 1.209.598.411", minus dalam kurung
 * dengan tanda minus "(-Rp 655.000)" — sama dengan rpPesan() di server. Untuk pesan, notifikasi,
 * dan keterangan; angka di kartu, tabel, dan KPI tetap rp().
 */
const rpKalimat = (n) => {
  const x = Math.round(Number(n) || 0);
  /* PAKET 436.1 B6: spasi TAK-PUTUS — "Rp" tidak tertinggal sendirian di ujung baris, angkanya di baris berikut. */
  const t = CONFIG.MATA_UANG + '\u00a0' + new Intl.NumberFormat(CONFIG.LOCALE).format(Math.abs(x));
  return x < 0 ? '(-' + t + ')' : t;
};
/**
 * Lolos-kan teks untuk HTML — termasuk kutip TUNGGAL.
 *
 * Kutip tunggal ditambahkan v1.63. Sebelumnya hanya & < > dan kutip ganda yang
 * ditutup, sementara satu-satunya atribut berkutip tunggal di seluruh frontend
 * justru diisi lewat sini: `data-params='${p}'` pada tombol ekspor (admin.js).
 * Nilai yang masuk ke sana hari ini terbatas bentuknya — kode cabang dan
 * `input[type=date]` — jadi belum bisa dieksploitasi. Tapi yang membuatnya aman
 * bukan pembantunya, melainkan kebetulan; dan pembantu bernama `esc` akan
 * dipakai orang berikutnya untuk atribut mana pun.
 */
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g,
  c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
/* PAKET 14.5 (ADR-0672): di rincian DOKUMEN nama utama = nama katalog (ADR-0042 tetap); nama saat transaksi
   ditulis sebagai baris kecil "dulu: …" hanya bila berbeda — spasi berlebih dan besar-kecil huruf diabaikan, dan baris
   lama yang nama tersimpannya kosong tanpa "dulu". Laporan dan peringkat (per SKU) tidak memakainya. */
const _rapiNama = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const barisDulu = (nama, saat) => {
  const s = _rapiNama(saat);
  return s && s.toLowerCase() !== _rapiNama(nama).toLowerCase()
    ? '<span class="petunjuk nama-dulu" style="display:block;margin:0">dulu: ' + esc(s) + '</span>' : '';
};
const namaDulu = (nama, saat) => esc(nama) + barisDulu(nama, saat);

/**
 * Kasir sebagaimana ditampilkan: NAMA orangnya, dengan kodenya di belakang.
 *
 * Yang disimpan di setiap nota adalah `id_user` (U004), dan itu benar — nama
 * berubah, kode tidak. Tapi yang dibaca manusia harus nama: admin yang membaca
 * "U004" harus menghafal peta kode ke orang, dan peta hafalan adalah tempat
 * kekeliruan lahir tanpa diketahui siapa pun.
 *
 * Kodenya TIDAK dibuang, hanya diredupkan. Dua orang bisa bernama sama, dan
 * kode itulah satu-satunya yang membedakan mereka — juga satu-satunya yang bisa
 * dicocokkan dengan log audit.
 */
function kasirTampil(o) {
  const x = o || {};
  const kode = String(x.id_user || '');
  const nama = String(x.nama || '') || kode;
  if (!kode) return esc(nama);
  if (nama === kode) return esc(kode);
  return esc(nama) + ' <span class="kode-redup">' + esc(kode) + '</span>';
}

function pesan(wadah, teks, jenis = 'info') {
  $(wadah).innerHTML = teks ? `<div class="pesan ${jenis}">${esc(teks)}</div>` : '';
}

const TEKS_MODE_LIHAT = 'Mode lihat: akun ini tidak berjualan, jadi tidak ada yang disimpan.';

function bolehIzin(modul, aksi) {
  const i = APP_STATE.izin;
  if (i['*'] === '*') return true;
  const m = i[modul];
  return m === '*' || (Array.isArray(m) && m.includes(aksi));
}

/**
 * KELUAR DARI AKUN — satu jalur untuk tombol Keluar dan untuk keluar
 * otomatis sesudah tutup shift (bagian 284). Sebelumnya isi ini hanya hidup
 * di dalam penangan tombol Keluar.
 */
async function keluarAkun() {
  // Kosong dengan sengaja: mengakhiri sesi di server itu kebersihan, bukan
  // syarat. Yang menentukan orang benar-benar keluar adalah token yang
  // dibuang di baris berikutnya, dan itu tidak boleh digagalkan jaringan.
  try { await API.logout(); } catch (e) {}
  /* Angka dashboard yang tersimpan di perangkat ikut dibuang (bagian 258). */
  try { localStorage.removeItem('possk_dash_v1'); localStorage.removeItem('possk_lap_v1'); } catch (e) { /* diblokir */ }
  await DB.kvSet('token', null);
  location.reload();
}

/**
 * SESUDAH SHIFT DITUTUP, AKUN SHIFT DIKELUARKAN (bagian 284).
 *
 * Sebabnya diukur, bukan diduga: petugas pagi menutup shift lalu pulang
 * tanpa keluar, dan petugas malam meneruskan di sesi yang sama — seluruh
 * shift malam tercatat atas nama akun pagi (SK03, 25 dan 28 Sep 2026).
 *
 * Hanya akun SHIFT (jenisShiftAkun tidak kosong). Pemilik dan admin yang
 * sesekali memegang laci tidak dikeluarkan. Akun yang memegang dua jenis
 * shift (KASIR_PULSA) baru dikeluarkan kalau yang satunya juga sudah tutup.
 * Ringkasan hasil tutup shift DITAMPILKAN di dialognya, karena angka selisih
 * itulah yang dibaca saat serah terima laci. Dialognya tanpa Batal; menutupnya
 * dengan Esc atau klik di luar tetap berakhir keluar.
 */
async function keluarSesudahTutupShift(ringkas, yangDitutup, tutupPopup) {
  /* tutupPopup (ADR-0644, PAKET 10.1): pop-up Tutup shift tetap terbuka — tombolnya berputar lewat penanda
     sibuk — sampai pemeriksaan di bawah selesai, lalu ditutup tepat sebelum dialog/pesan berikutnya muncul. */
  const lepasPopup = () => { if (tutupPopup) tutupPopup(); };
  const u = APP_STATE.user;
  if (!jenisShiftAkun(u)) { lepasPopup(); return false; }
  let masihBuka = '';
  if (yangDitutup === 'pulsa' && APP_STATE.idShift) masihBuka = 'Shift kasir';
  if (yangDitutup === 'kasir' && bolehIzin('pulsa', 'lihat')) {
    try { const st = await API.shiftPulsaAktif({}); if (st && st.aktif) masihBuka = 'Shift pulsa'; }
    catch (e) {
      /* Gagal membaca = dianggap tidak ada yang buka: keluar tidak merusak
         shift pulsa (shift pulsa milik cabang, bukan milik sesi), sedangkan
         sesi yang tertinggal justru yang sedang dicegah. */
    }
  }
  lepasPopup();
  if (masihBuka) {
    Admin.toast(masihBuka + ' masih buka. Tutup juga, lalu akun ini keluar sendiri.', 'galat');
    return false;
  }
  await Admin.tanya('Shift ditutup',
    `<p>${esc(ringkas)}</p>
     <p class="petunjuk">Akun <strong>${esc(u.nama || '')}</strong> dikeluarkan sekarang, supaya petugas
       berikutnya masuk dengan akunnya sendiri.</p>`,
    { ya: 'Keluar', tanpaBatal: true });
  await keluarAkun();
  return true;
}

/**
 * BUKA SHIFT DI LUAR JAM AKUNNYA — ditanya dulu (bagian 284).
 *
 * Pulang true = lanjutkan membuka shift. "Keluar & ganti akun" mengeluarkan
 * akunnya; Esc/klik di luar hanya membatalkan pembukaan, tanpa keluar.
 * Keduanya memulangkan false dari Admin.tanya, jadi yang memilih Keluar
 * dibedakan dari klik pada tombolnya sendiri (lihat catatan di bawah).
 */
async function konfirmasiJamShift(kini) {
  const u = APP_STATE.user;
  const jenis = jenisShiftAkun(u);
  const d = kini || new Date();
  if (!jenis || jamShiftCocok(jenis, d)) return true;
  const dua = (n) => String(n).padStart(2, '0');
  const lain = jenis === 'PAGI' ? 'malam' : 'pagi';
  const janji = Admin.tanya('Ini akun shift ' + jenis.toLowerCase(),
    `<div class="pesan peringatan">Anda masuk sebagai <strong>${esc(u.nama || '')}</strong>, sekarang pukul
       ${dua(d.getHours())}.${dua(d.getMinutes())} — biasanya jam shift ${lain}.</div>
     <p class="petunjuk">Kalau Anda petugas ${lain}, keluar lalu masuk dengan akun ${lain} Anda.
       Shift yang dibuka akan tercatat atas nama akun ini.</p>`,
    { ya: 'Tetap buka shift', batal: 'Keluar & ganti akun', jenis: 'bahaya' });
  /* Didengar di fase CAPTURE pada document, bukan di tombolnya. Klik sungguhan
     menjalankan microtask di antara dua pendengar: pendengar milik tanya
     menyelesaikan janjinya, lanjutan await di bawah langsung jalan, dan
     pendengar kedua di tombol yang sama baru menyetel tandanya SESUDAH itu —
     "Keluar & ganti akun" terbaca sebagai Esc (tertangkap uji-jam-shift). */
  let pilihKeluar = false;
  const catat = (e) => { if (e.target.closest && e.target.closest('#btnTanyaBatal')) pilihKeluar = true; };
  document.addEventListener('click', catat, true);
  let lanjut;
  try { lanjut = await janji; }
  finally { document.removeEventListener('click', catat, true); }
  if (lanjut) return true;
  if (pilihKeluar) await keluarAkun();
  return false;
}

/**
 * DAFTAR MENU — inti dari "menu muncul sesuai hak akses".
 *
 * `izin`       : syarat MINIMAL agar menu muncul. Perhatikan pilihannya —
 *                menu Produk mensyaratkan `produk.buat`, BUKAN `produk.lihat`, sebab kasir
 *                memang butuh `produk.lihat` untuk berjualan tapi tidak boleh melihat menu
 *                master produk. Prinsip sama dipakai Stok (laporan_stok) dan Pelanggan (.ubah).
 *
 * `admin`      : layarnya digambar oleh admin.js (butuh internet), bukan penanda pembatasan.
 * `backoffice` : benar-benar menu pengelolaan yang tidak boleh dilihat kasir.
 *
 * Dua penanda itu sengaja dipisah karena ada pengecualian penting: **Retur** digambar
 * admin.js tapi justru dikerjakan kasir di depan pelanggan. Menyamakan keduanya akan
 * menutup akses kasir ke pekerjaannya sendiri. **Transfer Barang** sama sejak bagian
 * 337: kasir MENERIMA kiriman di cabangnya (transfer lihat + setujui), jadi menunya
 * bukan lagi milik back office saja (bagian 343).
 *
 * Hasilnya untuk peran bawaan:
 *   Kasir          → Kasir, Riwayat, Retur, Perangkat
 *   Kepala Cabang  → + Dashboard, Stok, Transfer, Pembelian, Pelanggan, Piutang, Laporan
 *   Akunting       → Dashboard, Riwayat, Piutang, Laporan, Keuangan, Audit, Perangkat
 *   Owner          → semuanya
 *
 * `grup`       : hanya untuk tampilan — mengelompokkan menu di laci (☰) supaya
 *                daftar 20 menu milik Owner tetap terbaca. Tidak memengaruhi hak akses.
 */
/* WILAYAH LAYAR (bagian 328, keputusan pemilik 3 Okt 2026). Tiap layar milik
   TOKO (dikerjakan petugas di toko, per cabang), KANTOR (back office: admin &
   pemilik), atau NETRAL (dibuka semua peran). Di layar kantor lencana cabang
   di bilah atas bertulisan "Back Office" — warna latarnya TIDAK berubah
   (pemilik: "tanpa merubah warna latar").

   Tiga daftar tersurat, bukan satu daftar + "sisanya": menu baru yang lupa
   didaftarkan ditolak penjaga di uji.js (bagian 522), bukan diam-diam jatuh ke salah satu
   wilayah. Ini BUKAN bendera `backoffice` di MENU — yang itu soal modul mana
   yang menggambar layarnya, bukan soal siapa yang mengerjakannya (Pulsa dan
   Stok berbendera backoffice, tetapi wilayahnya toko). */
const WILAYAH = {
  toko:   ['kasir', 'riwayat', 'shift', 'pulsa', 'retur', 'pembatalan', 'stok', 'transfer', 'permintaan', 'opname', 'rusak'],
  kantor: ['produk', 'pembelian', 'returbeli', 'kas', 'kiriman', 'piutang', 'utang', 'gaji', 'absen', 'pelanggan', 'supplier', 'petugas',
           'laporan', 'keuangan', 'poin', 'coa', 'jurnal', 'aset', 'accurate', 'konsolidasi',
           'pengguna', 'peran', 'perangkat', 'cabang', 'sistem', 'audit', 'arsip',
           /* Produksi voucher/perdana (bagian 445, keputusan pemilik): dicatat dari
              luar kasir, saldo dari Kas Admin/bank, stoknya selalu SKG01. */
           'produksi'],
  netral: ['dashboard', 'persetujuan', 'akun', 'tentang', 'bantuan', 'pengaturan']
};
const wilayahLayar = (id) => WILAYAH.kantor.includes(id) ? 'kantor' : (WILAYAH.toko.includes(id) ? 'toko' : 'netral');
/* Di HP (≤ 620 px) lencananya "BO" (pemilik 3 Okt 2026, dari ukuran): "Back
   Office" 36 px lebih lebar daripada kode cabang, dan di HP itu memotong
   judul layar — 360 px: 9 → 15 judul terpotong; 412 px: 2 → 8. Dua-duanya
   ditulis, CSS yang memilih; pembaca layar selalu mendapat "Back Office". */
const TEKS_KANTOR = 'Back Office';
/* Nama cabang di JUDUL laporan keuangan (bagian 536, pemilik 23 Nov 2026): server
   mengirim "*" untuk gabungan dan kode pusat untuk Back Office — di judul keduanya
   ditulis namanya, bukan kodenya ("Laba Rugi — 2026-11 · *" terbaca salah ketik). */
const namaCabangBuku = (c) => { const k = String(c == null ? '' : c);
  return k === '*' ? 'Semua cabang' : (kodeCabangPusat() && k === kodeCabangPusat() ? TEKS_KANTOR : k); };
const TEKS_KANTOR_PENDEK = 'BO';
let cabangLencana = '—';
/** Lencana cabang di bilah atas: cabang login, atau "Back Office" di layar kantor. */
function gambarLencanaCabang(id) {
  const l = $('#lncCabang');
  if (!l) return;
  const kantor = wilayahLayar(id) === 'kantor';
  if (kantor) {
    l.innerHTML = '<span class="lnc-panjang">' + TEKS_KANTOR + '</span><span class="lnc-pendek">' + TEKS_KANTOR_PENDEK + '</span>';
    l.setAttribute('aria-label', TEKS_KANTOR);
  } else {
    l.textContent = cabangLencana;
    l.removeAttribute('aria-label');
  }
  l.title = kantor ? 'Wilayah back office · cabang login ' + cabangLencana : 'Cabang login';
  document.body.dataset.wilayah = wilayahLayar(id);
}

const MENU = [
  { id: 'dashboard',  label: 'Dashboard',  grup: 'Ringkasan',  izin: ['laporan_penjualan', 'lihat'], admin: true, backoffice: true },
  /* PERSETUJUAN (bagian 305): satu kotak untuk semua keputusan yang menunggu —
     diskon, void, perangkat, akun baru, pembelian. Terbuka bagi pemegang salah
     satu hak putusnya; Owner (`*`) selalu. Perangkat tidak disebut: hanya
     Owner yang memutusnya, bukan pemegang user·setujui (bagian 163). */
  { id: 'persetujuan', label: 'Persetujuan', grup: 'Ringkasan', izin: ['void', 'setujui'],
    izinAtau: [['void', 'setujui'], ['setting', 'ubah'], ['pembelian', 'setujui'], ['rusak', 'setujui']], admin: true, backoffice: true },
  /* `lihatSaja`: peran mode lihat cukup punya kasir·lihat (Head Admin, bagian 257). */
  { id: 'kasir',      label: 'Kasir',      grup: 'Penjualan',  izin: ['kasir', 'buat'], lihatSaja: ['kasir', 'lihat'] },
  /* "Nota Shift Ini", bukan "Riwayat": isinya hanya nota shift berjalan — riwayat
     lengkap ada di Laporan Penjualan (bagian 305). */
  { id: 'riwayat',    label: 'Nota Shift Ini', grup: 'Penjualan', izin: ['penjualan', 'lihat'] },
  { id: 'shift',      label: 'Shift',      grup: 'Penjualan',  izin: ['shift', 'lihat'] },
  /* Pulsa = meja kerja petugas, bukan konsolidasi — pindah dari grup Konsolidasi
     ke Penjualan, tepat di bawah Shift (bagian 305). */
  { id: 'pulsa', label: 'Pulsa', grup: 'Penjualan', izin: ['pulsa', 'lihat'], admin: true, backoffice: true, modul: true },
  /* Kas PINDAH ke back office di v1.217 (bagian 208).

     Diputuskan pemilik 20 Sep 2026: "petugas yang ada di toko tidak ada
     aktivitas kas, seperti membeli sesuatu, pembayaran supplier. itu semua
     dikerjakan admin saya (back office)." Keperluan rumah tangga toko
     memakai uang talangan yang sengaja tidak dibukukan, lalu di-reimburse —
     jadi laci toko memang tidak pernah dipakai mencatat kas.

     Digantung pada `kas.lihat`, bukan `.buat`: meja kerja ini juga dibaca
     untuk memeriksa mutasi, dan yang boleh membaca lebih luas daripada yang
     boleh mencatat. Tombol catatnya sendiri yang menuntut `.buat`. */
  /* "Kas" lebih sempit daripada isinya, dan itu terukur: layarnya menangani
     EMPAT akun — 1-1100 Kas di Tangan, 1-1150 Kas Admin, 1-1200 Bank, dan
     1-1210 Dana Mengendap QRIS/EDC — dua di antaranya bukan kas. Salah satu
     jenis transaksinya bahkan berbunyi "setor ke bank, pelimpahan QRIS".

     Admin yang mau mencatat transfer bank tidak punya alasan menduga
     tempatnya di menu bernama "Kas"; kalau tidak ketemu ia akan mengira
     sistemnya belum bisa mencatat itu. "Kas & Bank" juga label baku di
     perangkat lunak akuntansi, jadi istilahnya sudah dikenal waktu
     direkonsiliasi dengan Accurate. Keputusan pemilik 21 Sep 2026. */
  { id: 'kas',        label: 'Kas & Bank', grup: 'Keuangan',   izin: ['kas', 'lihat'],               admin: true, backoffice: true },
  /* PAKET 18.1 (ADR-0682): layar induk kiriman internal — saldo R/K Unit Ecer (buku besar 1-1910) dan rincian
     per barang. Izinnya modul sendiri antar_unit (PAKET 439.1), bukan laporan_keuangan; rincian & nilai modal
     hanya bagi lihat_harga_modal (server). */
  { id: 'kiriman',    label: 'Antar Unit', grup: 'Keuangan', izin: ['antar_unit', 'lihat'], admin: true, backoffice: true },
  // Retur: digambar admin.js, tapi BUKAN back office — kasir wajib bisa mengaksesnya.
  { id: 'retur',      label: 'Retur Jual', grup: 'Penjualan',  izin: ['retur', 'buat'],              admin: true },
  /* Pembatalan digantung pada `void.lihat`, bukan `.buat`: kasir melihat
     pengajuannya sendiri, admin gudang & Head Admin melihat antrean yang harus
     DIPUTUSKANNYA — dan mereka tidak pernah boleh membuatnya. Digantung pada
     `.buat`, seluruh antrean itu tersembunyi dari orang yang justru bertugas
     mengerjakannya. Pola yang sama persis dipakai menu Permintaan Barang. */
  /* Bagian 506: `izinBendera` = pintu kedua, [modul, aksi (boleh beberapa — semuanya wajib), bendera].
     Pemegang void LANGSUNG (penjualan·ubah + bendera void_transaksi — syarat apiVoidPenjualan) melihat
     menunya walau tanpa void·lihat; layarnya lalu hanya memajang tombol Void nota, tanpa daftar pengajuan.
     penjualan·lihat ikut dituntut: mencari notanya (apiCariNota) butuh itu. */
  { id: 'pembatalan', label: 'Void Nota', grup: 'Penjualan',  izin: ['void', 'lihat'],
    izinBendera: [['penjualan', ['ubah', 'lihat'], 'void_transaksi']],                                  admin: true },
  { id: 'produk',     label: 'Produk',     grup: 'Persediaan', izin: ['produk', 'buat'],             admin: true, backoffice: true },
  { id: 'stok',       label: 'Stok',       grup: 'Persediaan', izin: ['laporan_stok', 'lihat'],      admin: true, backoffice: true },
  /* "Transfer Barang": bertabrakan dengan tab "Transfer bank" (uang) di Kas & Bank. */
  { id: 'transfer',   label: 'Transfer Barang', grup: 'Persediaan', izin: ['transfer', 'lihat'],     admin: true },
  // Permintaan digantung pada `permintaan.lihat`, bukan `.buat`: admin gudang
  // MEMPROSES permintaan tanpa pernah boleh membuatnya, dan menu yang digantung
  // pada `.buat` akan menyembunyikan seluruh daftar pekerjaannya.
  { id: 'permintaan', label: 'Permintaan Barang', grup: 'Persediaan', izin: ['permintaan', 'lihat'],        admin: true, backoffice: true },
  { id: 'opname',     label: 'Stok Opname', grup: 'Persediaan', izin: ['opname', 'buat'],             admin: true, backoffice: true },
  /* Barang Rusak (PAKET 430.2): TANPA backoffice — Kasir mengajukan dari HP, seperti Void Nota. */
  { id: 'rusak',      label: 'Barang Rusak', grup: 'Persediaan', izin: ['rusak', 'lihat'],           admin: true },
  /* Modul Produksi voucher/perdana (bagian 445): bertanda modul seperti Pulsa. */
  { id: 'produksi',   label: 'Produksi',   grup: 'Persediaan', izin: ['produksi', 'lihat'],          admin: true, backoffice: true, modul: true },
  { id: 'pembelian',  label: 'Pembelian',  grup: 'Persediaan', izin: ['pembelian', 'lihat'],         admin: true, backoffice: true },
  { id: 'returbeli',  label: 'Retur Beli', grup: 'Persediaan', izin: ['pembelian', 'buat'],          admin: true, backoffice: true },
  /* Dua menu, dua layar (bagian 526, keputusan pemilik 21 Nov 2026 — dulu satu
     menu "Mitra" bertab, bagian 432). Masing-masing digantung pada izinnya
     sendiri: Staf Gudang — supplier:'*' tanpa izin pelanggan — masuk lewat
     menu Supplier, tidak lagi menumpang di pintu pelanggan. */
  { id: 'pelanggan',  label: 'Pelanggan',  grup: 'Relasi',     izin: ['pelanggan', 'ubah'],          admin: true, backoffice: true },
  { id: 'supplier',   label: 'Supplier',   grup: 'Relasi',     izin: ['supplier', 'ubah'],           admin: true, backoffice: true },
  /* Grup KARYAWAN (bagian 526): Petugas, Absensi, Gaji — urusan orang, bukan
     uang. Urutan di sidebar = urutan baris di sini. */
  // Petugas digantung pada `petugas.buat`, bukan `.lihat` — kasir memang butuh
  // `petugas.lihat` untuk memilih pramuniaga di layar kasir, tapi tidak boleh
  // membuka master petugas. Pola yang sama dipakai menu Produk.
  { id: 'petugas',    label: 'Petugas',    grup: 'Karyawan',   izin: ['petugas', 'buat'],            admin: true, backoffice: true },
  /* Pemantauan absensi (bagian 520): menu dan izin SENDIRI (keputusan pemilik
     20 Nov 2026) — yang memantau kehadiran belum tentu boleh membuka Gaji.
     Id-nya `absen` supaya memakai IKON.absen yang sama dengan tombol Absen. */
  { id: 'absen',      label: 'Absensi',    grup: 'Karyawan',   izin: ['absensi', 'lihat'],           admin: true, backoffice: true, modul: true },
  { id: 'piutang',    label: 'Piutang',    grup: 'Keuangan',   izin: ['piutang', 'lihat'],           admin: true, backoffice: true },
  // Utang ke supplier — pasangan Piutang, ditambahkan 5 Sep 2026. Sebelumnya
  // pembelian kredit menaikkan saldo Utang Usaha tanpa satu pun layar untuk
  // melunasinya.
  { id: 'utang',      label: 'Utang',      grup: 'Keuangan',   izin: ['utang', 'lihat'],             admin: true, backoffice: true },
  /* "Laporan" di dalam grup "Laporan" tidak mengatakan apa-apa — yang
     bertanya tetap harus membukanya dulu. Dilaporkan pemilik 21 Sep 2026,
     dan ini kasus KEDUA yang sama: "Keuangan" di dalam grup "Keuangan"
     dibetulkan sehari sebelumnya (v1.220). Yang pertama luput karena yang
     memeriksa cuma melihat grup yang baru dibuat, tidak menyisir grup lama.
     Namanya mengikuti apa yang sudah disebut kodenya sendiri: izinnya
     `laporan_penjualan`, dan judul kartunya dulu 'Laporan penjualan'. */
  { id: 'laporan',    label: 'Laporan Penjualan', grup: 'Laporan', izin: ['laporan_penjualan', 'lihat'] },
  /* Grup Laporan sejak bagian 306 (dulu Keuangan): layarnya kini murni
     laporan — jurnal dan tutup buku pindah ke grup Akuntansi. */
  { id: 'keuangan',   label: 'Laporan Keuangan', grup: 'Laporan', izin: ['laporan_keuangan', 'lihat'] },
  /* Label 'Poin & Performa' sejak 9 Sep 2026 — dulu 'Poin', lalu 'Performa'.
     Dua kali berganti karena dua kali salah arah: "Poin" menyempitkan isinya
     (ada omzet, nota, peringkat cabang), sementara "Performa" menyembunyikan
     justru hal yang paling dicari orang saat membuka layar ini. Nama yang
     menyebut keduanya bisa ditemukan lewat kata mana pun. */
  // Id, kunci izin `laporan_poin`, wadah #isiPoin dan jenis ekspor 'poin'
  // SENGAJA tidak ikut berganti: mengganti id memutus rute layar, dan
  // mengganti kunci izin mencabut akses semua peran yang punya.
  { id: 'poin',       label: 'Poin & Performa', grup: 'Laporan',    izin: ['laporan_poin', 'lihat'],      admin: true, backoffice: true },
  /* Akun Perkiraan (bagian 296): Owner menambah/mengubah, Akunting mengajukan,
     peran lain dengan Laporan Keuangan·lihat hanya melihat. */
  { id: 'coa',        label: 'Akun Perkiraan (COA)', grup: 'Akuntansi', izin: ['laporan_keuangan', 'lihat'], admin: true, backoffice: true },
  /* Jurnal & Tutup Buku (bagian 306): yang MENCATAT dan MENGUNCI pembukuan,
     dipisah dari Laporan Keuangan yang hanya membaca. Izinnya tetap izin yang
     dulu membuka tab Jurnal — tidak ada peran yang kehilangan atau mendapat
     akses. Tutup buku tetap bergerbang flag `tutup_buku`. Layar app.js
     (bukan admin.js), sama seperti Laporan Keuangan asalnya. */
  { id: 'jurnal',     label: 'Jurnal & Tutup Buku', grup: 'Akuntansi', izin: ['laporan_keuangan', 'lihat'] },
  /* Aset Tetap menumpang izin `laporan_keuangan`, bukan modul izin sendiri:
     modul baru bertanda `sengaja-manual`, jadi instalasi yang sudah berjalan
     tidak ikut berubah dan tiap peran harus dicentang tangan. Yang mengurus
     aset tetap memang orang yang sama dengan yang menutup buku. */
  { id: 'aset',       label: 'Aset & Amortisasi', grup: 'Akuntansi',  izin: ['laporan_keuangan', 'lihat'], admin: true, backoffice: true },
  /* Gaji & kasbon (bagian 250). Modul izin SENDIRI, bukan menumpang
     laporan_keuangan seperti Aset: gaji orang per orang lebih sempit
     daripada laporan keuangan, dan Akunting yang memegang laporan belum
     tentu boleh melihat gaji rekan kerjanya. */
  { id: 'gaji',       label: 'Gaji',       grup: 'Karyawan',   izin: ['gaji', 'lihat'],              admin: true, backoffice: true },
  /* Diskon jadi tab di Laporan Penjualan (bagian 305) — tidak lagi menu sendiri. */
  /* Grup KONSOLIDASI lahir bersama perpindahan pulsa ke POS (bagian 187).
     Isinya BARU SATU dan itu disengaja: Ringkasan Gabungan, Laporan Pulsa,
     dan Accurate menyusul bersama layarnya masing-masing. Menu untuk layar
     yang belum ada adalah janji palsu — alasan yang sama dipakai saat
     `utang` dibuang dari MODUL di v1.65. */
  /* SATU menu untuk seluruh urusan pulsa — diminta pemilik 18 Sep 2026:
     "pulsa ya semua terkait dengan pulsa kumpul disatu menu". Shift, master
     sumber saldo, dan laporannya jadi tab di dalam satu layar, bukan tiga
     baris di sidebar yang isinya sudah tidak muat di layar mana pun. */
  /* (Pulsa dipindah ke grup Penjualan — lihat di atas, bagian 305.) */
  /* Accurate punya menunya sendiri sejak 19 Sep 2026. Sampai v1.205.0 ia cuma
     kartu di dalam Ringkasan — alasannya waktu itu benar (belum tersambung,
     dan menu yang selalu berbunyi "belum ada apa-apa" cuma memanjangkan
     sidebar), tapi alasan itu habis begitu unggahannya jalan.

     Pemilik memisahkannya dengan kalimat yang jadi aturan: "ringkasan gabungan
     murni rapor". Rapor tidak menerima masukan. Seluruh tombol unggah pindah
     ke sini, dan layar Ringkasan tidak punya satu tombol pun. */
  { id: 'accurate', label: 'Accurate', grup: 'Konsolidasi', izin: ['laporan_keuangan', 'lihat'], admin: true, backoffice: true, modul: true },
  { id: 'konsolidasi', label: 'Ringkasan Gabungan', grup: 'Konsolidasi', izin: ['laporan_keuangan', 'lihat'], admin: true, backoffice: true },
  { id: 'pengguna',   label: 'Pengguna',   grup: 'Sistem',     izin: ['user', 'lihat'],              admin: true, backoffice: true },
  /* Bagian 306: dua kartu yang dulu menumpang di bawah daftar Pengguna.
     Izinnya izin yang sama dengan yang dulu membuka kartunya (daftarPeran &
     daftarPerangkat = user·lihat); MENGUBAH peran tetap setting·ubah, dan
     menyetujui perangkat tetap user·setujui. */
  { id: 'peran',      label: 'Peran & Hak Akses', grup: 'Sistem', izin: ['user', 'lihat'],            admin: true, backoffice: true },
  { id: 'perangkat',  label: 'Perangkat Terdaftar', grup: 'Sistem', izin: ['user', 'lihat'],          admin: true, backoffice: true },
  { id: 'cabang',     label: 'Cabang',     grup: 'Sistem',     izin: ['cabang', 'lihat'],            admin: true, backoffice: true },
  { id: 'sistem',     label: 'Pengaturan Sistem', grup: 'Sistem',     izin: ['setting', 'lihat'],           admin: true, backoffice: true },
  { id: 'audit',      label: 'Audit',      grup: 'Sistem',     izin: ['audit', 'lihat'],             admin: true, backoffice: true },
  { id: 'arsip',      label: 'Arsip',      grup: 'Sistem',     izin: ['setting', 'hapus'],           admin: true, backoffice: true },
  /* `popover: true` — tiga baris ini tidak lagi berdiri di nav sejak v1.148.0;
     mereka menghuni popover kartu pengguna di kaki sidebar. Grupnya tetap
     'Akun' karena `kelompokMenu` masih memakainya untuk urutan, dan karena
     mencabut grupnya akan membuat mereka jatuh ke 'Lainnya' kalau suatu hari
     penyaring popovernya dilepas. */
  { id: 'akun',       label: 'Akun saya',  grup: 'Akun',       izin: null, popover: true },  // selalu tampil
  { id: 'tentang',    label: 'Tentang',    grup: 'Akun',       izin: null, popover: true },  // selalu tampil
  // Manual book & SOP — statis dalam aplikasi, jadi tetap terbaca saat internet
  // mati. Selalu tampil karena kasir baru justru paling butuh ini di hari pertama,
  // saat perannya belum tentu dibekali akses ke menu lain.
  /* Bantuan TIDAK ikut ke popover, atas keputusan pemilik 9 Sep 2026. Alasannya
     sama dengan alasan ia selalu tampil: kasir baru paling membutuhkannya di
     hari pertama, dan sesuatu yang harus ditemukan dulu di balik popover bukan
     sesuatu yang bisa diandalkan hari itu. `mandiri: true` — ia berdiri sendiri
     di kaki nav, dipisah garis, tanpa judul kelompok yang cuma mengulang
     namanya sendiri. */
  { id: 'bantuan',    label: 'Bantuan',    grup: 'Akun',       izin: null, mandiri: true },  // selalu tampil
  { id: 'pengaturan', label: 'Perangkat & Printer', grup: 'Akun',  izin: null, popover: true }   // selalu tampil
];

/** Urutan kelompok di sidebar. Menu bergrup lain (kalau ada) diletakkan di akhir. */
/* 'Akun' dipisah dari 'Sistem': "Akun saya", "Bantuan", "Perangkat" dan
   "Tentang" adalah urusan PRIBADI pemakai — selalu tampil untuk semua peran —
   sementara Sistem berisi pengaturan yang mengubah keadaan seluruh toko.
   Mencampurnya membuat kelompok Sistem panjang dan isinya tidak sederajat. */
/* 'Keuangan' (v1.220) duduk sesudah Relasi dan sebelum Laporan: ia meja
   KERJA, bukan laporan, tapi pekerjaannya bermuara ke laporan yang tepat di
   bawahnya. Keputusan pemilik 20 Sep 2026, sesudah menimbang tiga tempat —
   seluruh urusan uang admin back office dulu tersebar di dua grup yang
   namanya bukan tentang uang (bagian 211). */
/* 'Akuntansi' (bagian 306) sesudah Keuangan: meja kerja pembukuan —
   akun, jurnal penyesuaian, tutup buku, aset — yang hasilnya dibaca di
   Laporan tepat di bawahnya. */
const URUT_GRUP = ['Ringkasan', 'Penjualan', 'Persediaan', 'Relasi', 'Karyawan', 'Keuangan',
                   'Akuntansi', 'Laporan', 'Konsolidasi', 'Sistem', 'Akun'];

/**
 * IKON — digambar sebaris sebagai SVG, BUKAN diambil dari CDN ikon.
 * Alasannya sama dengan alasan grafik dibuat sendiri: aplikasi ini harus tetap
 * utuh saat internet mati. Ikon yang gagal dimuat akan membuat sidebar terlihat
 * rusak persis di saat kasir paling butuh tenang.
 *
 * Semua digambar pada kanvas 24×24 dengan tebal garis seragam (lihat .ikon-svg),
 * supaya tidak terlihat seperti kumpulan ikon dari beberapa sumber berbeda.
 */
/**
 * Tampilkan nota yang ditolak server beserta alasannya.
 *
 * Nota ini sudah dicetak dan uangnya sudah diterima, tapi tidak pernah masuk
 * pembukuan. Yang bisa dilakukan aplikasi hanyalah memastikan seseorang TAHU —
 * memperbaikinya butuh keputusan manusia (buka periode, buka shift, atau input
 * ulang), jadi jangan pernah dicoba diam-diam.
 */
async function tampilkanDitolak() {
  const rows = await DB.outboxDitolak();
  if (!rows.length) return;
  const isi = rows.map(o => `<div class="pesan galat" style="margin-bottom:8px">
      <strong>${esc(o.dokumen?.no_nota || o.uuid)}</strong>
      <div style="font-size:var(--fs-13);margin-top:4px">${esc(o.pesan_galat || 'Tanpa keterangan')}</div>
      <div class="meta-kecil">Dicoba ${o.percobaan || 0}x · ${esc(waktuTampil(o.dibuat).substring(0, 14))}</div>
      <button class="tombol kecil" data-kirim-ulang="${esc(o.uuid)}"
              style="margin-top:8px">Kirim ulang</button>
    </div>`).join('');
  Admin.modal('Nota ditolak server', `
    <p>Nota berikut sudah tercatat di perangkat ini tapi <strong>ditolak server</strong>,
       jadi belum masuk pembukuan. Tunjukkan daftar ini ke pemilik — sebagian butuh
       tindakan di sisi server dulu (mis. periode yang sudah ditutup).</p>
    <p class="petunjuk"><strong>Sesudah sebabnya dibereskan, kirim ulang dari sini —
       jangan diketik ulang di kasir.</strong> Kiriman ulang membawa nomor nota, jam,
       shift, dan pembayaran yang ASLI; nota baru membawa nomor dan jam hari ini,
       sehingga struk yang sudah di tangan pelanggan tidak lagi cocok dengan
       pembukuan. Server menolak uuid yang sama dua kali, jadi menekan tombol ini
       tidak bisa menggandakan notanya.</p>
    ${isi}`);
}

/**
 * Kembalikan satu nota yang DITOLAK ke antrean kirim.
 *
 * Penolakan yang sebabnya di sisi server — periode terkunci, izin peran yang
 * lupa dicentang, setelan `izinkan_stok_minus` yang mati — akan berulang persis
 * sama sampai ada manusia yang mengubah sesuatu. Itulah kenapa jatah
 * percobaannya habis dan statusnya jadi DITOLAK. Begitu manusianya mengubahnya,
 * satu-satunya jalan yang tersisa sampai sekarang adalah mengetik ulang notanya
 * di kasir — dan itu melahirkan nota kedua dengan nomor dan jam yang berbeda,
 * sementara nota aslinya tetap hilang dari pembukuan.
 *
 * Aman diulang: `apiKirimPenjualan` mengenali uuid yang sudah ada dan
 * memasukkannya ke daftar `duplikat`, bukan menulisnya dua kali.
 */
async function kirimUlangDitolak(uuid) {
  const o = await DB.get('outbox', uuid);
  if (!o) return Admin.toast('Nota itu sudah tidak ada di antrean perangkat ini.', 'galat');
  o.status = 'PENDING';
  o.percobaan = 0;
  /* `pesan_galat` SENGAJA tidak dikosongkan di sini. Setiap jalan yang membuat
     notanya tetap tertolak — penolakan per dokumen maupun penolakan setingkat
     paket — sudah menimpanya dengan alasan yang baru di sync.js, dan jalan yang
     TIDAK menimpanya (jaringan mati) juga tidak menampilkannya di mana pun
     karena notanya keluar dari daftar DITOLAK. Baris pengosongan di sini pernah
     ada dan terbukti tidak bisa dibuat merah oleh mutasi mana pun: kode yang
     tidak bisa gagal bukan penjagaan, ia hiasan. */
  await DB.put('outbox', o);
  await Sync.kirimTuntas();   // kiriman yang sedang berjalan tidak memuat nota ini

  const lagi = await DB.get('outbox', uuid);
  if (lagi && lagi.status === 'SYNCED') {
    Admin.toast('Nota ' + (o.dokumen?.no_nota || uuid) + ' masuk pembukuan.', 'sukses');
  } else if (lagi && lagi.percobaan > 0) {
    /* PAKET 465.2e: syaratnya percobaan yang BARU terjadi (dinolkan di atas), bukan `pesan_galat` — pesan itu
       tertinggal dari penolakan lama, jadi kiriman yang belum sampai server pun dulu ditulis "Masih ditolak". */
    /* Ditolak lagi → LANGSUNG kembali ke DITOLAK, tidak menunggu jatah tiga
       percobaan habis.
       Tiga percobaan itu untuk antrean yang berjalan sendiri: penolakan pertama
       bisa saja gara-gara keadaan yang lewat sendiri. Percobaan yang diminta
       MANUSIA bukan itu — manusianya sudah membetulkan sesuatu lalu menekan
       tombol, dan jawabannya sudah didapat. Membiarkannya PENDING berarti
       lencana kembali KUNING "1 menunggu" selama satu menit berikutnya: rupanya
       persis sama dengan antrean sehat, padahal tidak ada yang berubah. Diam
       adalah kegagalan terburuk di sistem kasir. */
    lagi.status = 'DITOLAK';
    await DB.put('outbox', lagi);
    Admin.toast('Masih ditolak: ' + lagi.pesan_galat, 'galat');
  } else {
    /* Tidak terkirim DAN tidak ditolak — jaringannya yang mati. Ini justru
       keadaan yang jatah percobaannya memang untuk itu: biarkan PENDING. */
    /* Akun yang tidak berjualan (Owner, mode lihat) menahan antreannya (PAKET 465.1g): bukan jaringannya. */
    Admin.toast(modeLihat() || !bolehIzin('penjualan', 'buat') ? 'Belum terkirim. Nota menunggu akun kasir masuk di perangkat ini.' : 'Belum terkirim. Nota menunggu jaringan.');
  }
  const sisa = await DB.outboxDitolak();
  if (sisa.length) return tampilkanDitolak();
  Admin.tutupModal();
}

/* ==================== PENANDA SEDANG MEMUAT ====================
 * Masalahnya sederhana dan mahal: setelah menekan tombol tidak ada tanda
 * apa pun, jadi orang menekannya lagi — dan tindakan yang tidak idempoten
 * (buka shift, simpan nota, bayar piutang) terkirim dua kali.
 *
 * Penjagaannya dipasang di SATU tempat, bukan ditempel satu per satu di tiap
 * penangan tombol. Tombol yang ditulis besok ikut terjaga tanpa diingat.
 *
 * Cara kerjanya: saat sebuah tombol diklik, catat jumlah permintaan yang
 * sedang berjalan. Bila sesaat kemudian jumlahnya bertambah, berarti klik
 * itulah yang memulainya — kunci tombolnya sampai semuanya selesai.
 * Tombol yang tidak memanggil server sama sekali tidak tersentuh.
 */
/**
 * SATU BENTUK TABEL untuk seluruh aplikasi.
 *
 * Tata letak kartu di HP (`@media (max-width: 620px)`) berdiri di atas dua hal:
 * baris kepala berada di dalam `<thead>` supaya bisa disembunyikan, dan setiap
 * sel membawa `data-l` supaya nama kolomnya bisa dicetak di depan nilainya.
 * `Admin.tabel` selalu memenuhi keduanya. Sembilan belas tabel yang ditulis
 * tangan — Riwayat, Laporan, Keuangan, Shift, Kas, Neraca, dan modal-modalnya —
 * tidak satu pun memenuhinya.
 *
 * Akibatnya di HP tabel lebar tetap jadi tabel lebar. Dan karena `.gulir-x`
 * sengaja dimatikan penggulingannya di lebar itu (isinya semestinya sudah jadi
 * kartu), tabelnya tidak bisa digulir juga: ia MENDORONG kartunya keluar layar.
 * Dilaporkan pemilik 1 Sep 2026 di layar "Laporan shift" — kartunya 570px di
 * layar 390px, dan sisanya terpotong diam-diam.
 *
 * Diperbaiki di SATU tempat, bukan sembilan belas: setiap tabel yang masuk ke
 * halaman dirapikan begitu digambar. Yang sudah benar dilewati, dan tabel yang
 * ditulis besok ikut terjaga tanpa perlu diingat — alasan yang sama dengan
 * `pasangPenandaSibuk()` di bawah ini.
 */
function rapikanTabel(akar) {
  /* Satu simpul ATAU daftar simpul (pengawas mengirim semua yang baru ditambahkan sekaligus, PAKET 452). */
  const temu = new Set();
  for (const a of Array.isArray(akar) ? akar : [akar]) {
    if (!a || a.nodeType !== 1) continue;
    if (a.matches && a.matches('table:not([data-rapi])')) temu.add(a);
    if (a.querySelectorAll) a.querySelectorAll('table:not([data-rapi])').forEach((t) => temu.add(t));
  }
  const daftar = [...temu];
  if (!daftar.length) return;

  /* PAKET 452 (ADR-0734): BACA SEMUA DULU, BARU TULIS — untuk semua tabel yang datang bersamaan. Dulu tiap baris
     menulis DOM lalu membaca gaya (getComputedStyle di bungkusNamaHp, lebar di lipat kolom): tiap pembacaan sesudah
     penulisan memaksa peramban menghitung ulang seluruh halaman, 100 baris = 100 kali (Produk 3,4 detik per huruf).
     Kini tiga tahap: (1) tulis peran, (2) baca rencana bungkus nama, (3) tulis bungkus + ⋮ baris + kode utuh; lipat
     kolom menyusul dengan tahapnya sendiri. Jumlah hitung ulang tidak lagi ikut jumlah baris atau jumlah tabel —
     dijaga uji-hitung-ulang.mjs. Hasil DOM-nya sama persis dengan yang lama. */
  const kerja = [];
  for (const t of daftar) {
    t.dataset.rapi = '1';

    /* Baris kepala yang ditulis sebagai `<tr><th>` langsung di bawah tabelnya
       masuk ke `<tbody>` menurut penguraian HTML, bukan ke `<thead>`. Ia jadi
       baris biasa: tidak tersembunyi di HP, dan ikut terbawa saat tabelnya
       diurutkan. Syaratnya SEMUA selnya `<th>` — satu `<td>` di antaranya
       berarti itu baris data, bukan kepala. */
    if (!t.tHead) {
      const pertama = t.rows[0];
      if (pertama && pertama.cells.length &&
          [...pertama.cells].every(sel => sel.tagName === 'TH')) {
        t.createTHead().appendChild(pertama);
      }
    }
    if (!t.tHead || !t.tHead.rows[0]) { beriPeranHpDua(t); continue; }

    const judul = [...t.tHead.rows[0].cells].map(sel => sel.textContent.trim());
    for (const tb of t.tBodies) {
      for (const baris of tb.rows) {
        /* Posisi kolom dihitung dengan colspan: sel SESUDAH sel melintang (baris
           "Saldo awal" Rekening koran) bernama kolom tempat ia berdiri, bukan
           kolom ke-i — dulu angka saldo awal di HP berlabel "Sumber". */
        let kol = 0;
        [...baris.cells].forEach((sel) => {
          const lebar = Number(sel.getAttribute('colspan')) || 1;
          /* Sel ber-colspan adalah baris keadaan kosong ("Belum ada data") atau
             judul baris; ia tidak sejajar dengan kolom mana pun dan sudah punya
             aturannya sendiri di CSS. */
          if (!sel.hasAttribute('data-l') && !sel.hasAttribute('colspan')) sel.dataset.l = judul[kol] || '';
          kol += lebar;
        });
      }
    }
    /* BARIS KAKI (bagian 442): di HP baris total jadi kartu juga, jadi tiap
       selnya butuh nama kolom. Posisinya dihitung dengan colspan — sel pertama
       biasanya "Total n bulan" melintang dua-tiga kolom. Sel PERTAMA (melintang
       atau tidak) tidak diberi nama: ia judul kartu totalnya ("Total 2 bulan",
       "Semua cabang"), bukan nilai kolom Bulan/Cabang. */
    if (t.tFoot) {
      for (const baris of t.tFoot.rows) {
        let kol = 0;
        [...baris.cells].forEach((sel) => {
          const lebar = Number(sel.getAttribute('colspan')) || 1;
          if (!sel.hasAttribute('data-l') && lebar === 1 && kol > 0) sel.dataset.l = judul[kol] || '';
          kol += lebar;
        });
      }
    }
    kerja.push({ t, judul, hp: beriPeranHp(t, judul) });
  }
  for (const k of kerja) if (k.hp) for (const x of k.hp) x.potong = x.sj ? rencanaNamaHp(x.sj) : 0;      /* BACA */
  for (const k of kerja) { if (k.hp) selesaiPeranHp(k.hp); utuhkanKode(k.t); }                            /* TULIS */
  pasangLipatKolom(kerja);
}

/* KODE DOKUMEN TIDAK PATAH (PAKET 21.11 butir 4, pemilik 13 Des 2026): "BL-" / "SK02/2612/0001" dulu patah di
   tanda hubung. Kode (huruf besar 2–5, angka opsional, tanda hubung, lalu ≥ 4 huruf besar/angka/"-"/"/") dibungkus
   .kode-utuh (nowrap) di SELURUH tabel (PAKET 22.8 butir 5). v1.427.0 memasangnya hanya di tabel yang punya urutan
   lipat, sebab kode utuh melebarkan tabel yang belum bisa melipat; Paket 22 memberi urutan lipat ke tabel-tabel itu
   (Riwayat transaksi, Riwayat void, Saldo aplikasi per cabang, Nota berdiskon, Jejak audit, …), jadi gerbangnya
   dibuang. Dijaga uji-lebar-tabel.mjs: tidak ada kode yang patah dan tidak ada tabel yang meluber. */
const POLA_KODE = /\b[A-Z]{2,5}\d{0,2}-[A-Z0-9][A-Z0-9/-]{3,}\b/g, ADA_KODE = new RegExp(POLA_KODE.source);
function utuhkanKode(t) {
  for (const tb of t.tBodies) {
    const jalan = document.createTreeWalker(tb, NodeFilter.SHOW_TEXT, { acceptNode: (n) =>
      (!ADA_KODE.test(n.nodeValue) || n.parentElement.closest('.kode-utuh, button, select, textarea, script'))
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    const daftar = [];
    for (let n = jalan.nextNode(); n; n = jalan.nextNode()) daftar.push(n);
    for (const n of daftar) {
      const teks = n.nodeValue, pecah = document.createDocumentFragment();
      let akhir = 0;
      for (const m of teks.matchAll(POLA_KODE)) {
        if (m.index > akhir) pecah.append(teks.slice(akhir, m.index));
        const s = document.createElement('span');
        s.className = 'kode-utuh'; s.textContent = m[0];
        pecah.append(s);
        akhir = m.index + m[0].length;
      }
      if (akhir < teks.length) pecah.append(teks.slice(akhir));
      n.replaceWith(pecah);
    }
  }
}

/**
 * LIPAT KOLOM (PAKET 21.11 butir 3, 21.11a — pemilik 13 Des 2026: "Pas, lanjut 8 tabel", "1 pas"). Tabel yang
 * sesudah tombolnya masuk ⋮ MASIH lebih lebar dari kartunya (layar ≥ 621 px; HP memakai bentuk daftar) melipat
 * kolom pendamping ke bawah kolom induknya — SATU PER SATU menurut urutan di bawah, hanya sampai muat. Diukur
 * dari lebar wadah tabel (= kartunya), bukan lebar layar: sidebar terbuka atau terlipat mengubahnya tanpa layar
 * berubah ukuran; di kartu lebar kolomnya tetap.
 * Kunci "~" = semua kolom yang disebut ada (seperti PERAN_HP). Isi = "Anak>Induk" berurutan.
 * Tampilannya (aturan sesi diskusi): kolom angka membawa nama kolomnya ("Topup 250.000"); nama/kode tanpa nama
 * kolom; pil dan tautan dipindah sebagai elemennya (disalin dari selnya, bentuk & warnanya tetap); 12 px redup,
 * paling banyak 2 baris, teks penuh di tooltip. Baris kaki ikut: sel yang melintang di atas kolom yang dilipat
 * (mis. "Total 2 shift") dikurangi colspan-nya.
 * Salinan lipatan hanya ADA selama kolomnya terlipat — di kartu lebar sel induk tidak membawa teks tambahan.
 */
const LIPAT_KOLOM = [
  ['~Tanggal|No dokumen|Supplier|Cabang|Total|Status', 'Supplier>No dokumen'],
  /* Laporan Pulsa: elemen ketiga 'Status' = kolom teks yang ikut diawasi pemicu 200 px (PAKET 22.14) — catatan
     shift di sana patah sampai 7,9 baris setelah tabelnya muat. */
  ['~Tanggal|Cabang|Shift|Modal awal|Topup|Modal|Penjualan|Margin|Saldo akhir|Selisih kas|Reward|Status',
    'Cabang>Tanggal; Shift>Tanggal; Topup>Modal awal; Reward>Margin; Selisih kas>Saldo akhir; Modal>Penjualan; Modal awal>Saldo akhir', 'Status'],
  ['~Tanggal|Barang jadi|Jadi|Gagal|Aplikasi|Modal/unit|Nilai|Oleh', 'Oleh>Tanggal; Aplikasi>Barang jadi'],
  ['~Tanggal|No PO|Supplier|Cabang|Barang|Estimasi|Status', 'Supplier>No PO; Cabang>Tanggal'],
  ['~Kode|Nama|Telepon|Level harga|Limit kredit|Termin|Piutang', 'Kode>Nama; Termin>Limit kredit'],
  /* PAKET 22.10: pil keterangan tidak lagi dipatah di luar HP — tabel yang jadi meluber melipat satu tingkat lagi. */
  ['~Tanggal|Petugas|Cabang|Shift|Masuk|Pulang|Keterangan', 'Cabang>Petugas; Shift>Tanggal; Pulang>Masuk; Masuk>Tanggal'],
  /* Jaring pengaman (sesi rilis, Paket 22; aktif HANYA bila tidak muat, seperti Mutasi kas 22.6): kode dokumen utuh
     yang panjang ("SK-CB01-A3F/2608/00030") di Jejak audit, dan kolom Terburuk/Gagal di tabel kecepatan Tentang. */
  /* PAKET 429.8: nomor gabungan utuh 36 huruf + lencana Aksi terpanjang meluber 178 px di 1080 (data toko). */
  ['~Waktu|User|Cabang|Aksi|Objek|Perubahan', 'Cabang>User; Aksi>Objek; User>Waktu'],
  ['~Aksi|Kali|Tengah|Server|Perjalanan', 'Perjalanan>Server; Terburuk>Tengah; Gagal>Kali'],
  ['~Aset|Cabang|Harga|Residu|Umur|Per bulan|Akumulasi|Nilai buku|Keadaan',
    'Cabang>Aset; Residu>Harga; Umur>Per bulan; Akumulasi>Nilai buku'],
  ['~Petugas|Gaji pokok|Tunjangan|Bonus + komisi|Potongan kasbon|Diterima|Status',
    'Status>Petugas; Tunjangan>Gaji pokok; Bonus + komisi>Gaji pokok; Potongan kasbon>Diterima'],
  ['~Nota|Barang|Qty|Harga jual|Seharusnya|Selisih|Tanda', 'Qty>Barang; Seharusnya>Harga jual; Tanda>Nota; Selisih>Harga jual'],
  /* Utang › Belum lunas: mock 21.11 menyatakan muat dengan ⋮ saja, tetapi baris "belum diperiksa" memasang pil 122 px
     di kolom aksinya dan tabelnya 727/708 px di 768. Aturan 21.11 butir 3 (masih lebih lebar sesudah ⋮ → kolom
     pendamping dilipat) dengan pola yang disetujui untuk Prapesan, Absensi, dan Aset: Cabang ke bawah kolom utamanya. */
  ['~Cabang|Supplier|Jatuh tempo|Telat|Sisa', 'Cabang>Supplier'],
  /* PAKET 435.1: klaim garansi — di tablet 768 kolom Supplier patah 2–3 baris (catatan sesi diskusi); diawasi
     pemicu 200 px seperti Status Laporan Pulsa, lalu Supplier turun ke bawah kolom induknya. Kolom Cabang dibuang
     (pemilik 17 Des 2026): kodenya terbaca di nomor klaim. */
  ['~No klaim|Barang|Supplier|Status', 'Supplier>Barang', 'Supplier'],
  /* ---- PAKET 22 (disetujui pemilik 13 Des 2026; mock dan ukurannya di PAKET.md 22.6, 22.11, 22.12, 22.14) ----
     Urutan penting: kolomLipatTabel memakai entri PERTAMA yang cocok — entri ber-Cabang ditulis sebelum yang tanpa. */
  // 22.6 — tabel yang lebih lebar dari kartunya
  ['~No nota|Tanggal|Jam|Cabang|Kasir|Shift|Pelanggan|Item|Diskon|Total|Laba kotor|Bayar',
    'Shift>No nota; Cabang>No nota; Jam>Tanggal; Bayar>Total; Item>Total; Diskon>Total'],
  ['~Shift|Cabang|Petugas|Buka|Tutup|Nota|Penjualan|Kas awal|Kas sistem|Kas fisik|Selisih|Status',
    'Shift>Petugas; Cabang>Petugas; Tutup>Buka; Kas awal>Kas sistem; Nota>Penjualan; Status>Selisih; Kas fisik>Kas sistem'],
  ['~Tanggal|Jam|Nota|Petugas|Peran|Cakupan|Poin|Bagian|Omzet', 'Jam>Tanggal; Peran>Petugas; Bagian>Poin; Cakupan>Nota'],
  ['~#|SKU|Nama|Cabang|Kategori|Qty|Nilai modal|Terakhir bergerak', 'SKU>Nama; Kategori>Nama; Cabang>Nama'],
  ['~Petugas|Hadir|Izin|Sakit|Terlambat|Lama terlambat|Pulang awal|Tidak absen pulang', 'Lama terlambat>Terlambat; Izin>Hadir; Sakit>Hadir'],
  ['~Tanggal|No dokumen|Supplier|Faktur asal|Klaim|Persediaan|Selisih|Penyelesaian', 'Faktur asal>No dokumen; Tanggal>No dokumen'],
  /* Rekening koran — kepalanya SAMA PERSIS dengan Kiriman Internal › Mutasi R/K, jadi ikut cocok (dikehendaki, 22.8). */
  ['~Tanggal|Sumber|Keterangan|Cabang|Debit|Kredit|Saldo', 'Cabang>Tanggal; Sumber>Keterangan'],
  /* PAKET 442.1: Buku besar dan Rekening koran SATU cabang tidak punya kolom Cabang, jadi entri di atas tidak
     pernah cocok dan tabelnya tidak pernah melipat (Saldo terpotong di tablet). WAJIB sesudah entri ber-Cabang
     (entri pertama yang cocok menang). '-' = kolom judul tidak dipantau: tanpa itu pemicu 200 px melipat Sumber
     di 768 walau tabelnya muat. */
  ['~Tanggal|Sumber|Keterangan|Debit|Kredit|Saldo', 'Sumber>Keterangan', '-'],
  /* PAKET 443.1: Dashboard › Retur jual & void › Lihat sebagai tabel — delapan kolom, meluber 198 px di 768. */
  ['~Jenis|Nomor|Tanggal|Cabang|Kasir|Nilai|Alasan|Item', 'Cabang>Kasir; Tanggal>Nomor; Jenis>Nomor; Alasan>Item', '-'],
  ['~Cabang|Shift|Tutup|Uang dihitung|Non-tunai|Selisih', 'Tutup>Shift; Cabang>Shift'],
  ['~Tanggal|Cabang|Dari akun|Akun lawan|Nominal|Keterangan', 'Cabang>Tanggal; Dari akun>Akun lawan'],
  ['~Produk|SKU|Cocok untuk|Kategori · merek|Keadaan|Stok|Min / nilai', 'SKU>Produk; Kategori · merek>Produk; Keadaan>Stok'],
  // 22.11 — ⋮ terdorong keluar pandangan
  ['~Kode|Nama perangkat|Pemilik|Cabang|Status|Sinkron terakhir', 'Kode>Nama perangkat; Cabang>Pemilik; Status>Nama perangkat'],
  ['~ID|Nama|Username|Peran|Cabang|Login terakhir', 'ID>Nama; Username>Nama; Cabang>Peran; Login terakhir>Nama'],
  // 22.12 butir 1 — Dokumen pembelian (panel)
  ['~SKU|Nama|Qty|Satuan|Isi|Masuk stok|Harga beli|Subtotal|Modal masuk', 'SKU>Nama; Satuan>Qty; Isi>Masuk stok; Harga beli>Subtotal'],
  // 22.14 — Stok, Produk (dengan dan tanpa kolom Modal), layar Shift (dengan dan tanpa Cabang)
  ['~SKU|Nama|Status|Stok|Min|HPP rata2|Nilai', 'SKU>Nama; Min>Stok; Status>Nama; HPP rata2>Nilai'],
  ['~SKU|Nama|Modal|Eceran|Grosir|Stok|Poin', 'SKU>Nama; Grosir>Eceran; Poin>Stok; Modal>Eceran'],
  ['~SKU|Nama|Eceran|Grosir|Stok|Poin', 'SKU>Nama; Grosir>Eceran; Poin>Stok'],
  ['~Cabang|Shift|Kasir|Buka|Tutup|Nota|Penjualan|Selisih kas', 'Shift>Kasir; Cabang>Kasir; Tutup>Buka'],
  ['~Shift|Kasir|Buka|Tutup|Nota|Penjualan|Selisih kas', 'Shift>Kasir; Tutup>Buka'],
  // 22.14 tingkat 1
  /* PAKET 441.2: + kolom Sumber. Tanpa "Alasan>Sumber" tabelnya 714 px di kartu 708 px (tablet 768). */
  ['~Dokumen|Tanggal|Cabang|SKU|Nama|Qty|Harga modal|Sumber|Alasan', 'SKU>Nama; Tanggal>Dokumen; Cabang>Dokumen; Alasan>Sumber'],
  ['~Tanggal|Jurnal|Asal|Keterangan|Cabang|Nilai', 'Jurnal>Tanggal; Cabang>Asal', 'Asal'],
  ['~Dokumen|Nota asal|Barang|Kondisi|Nilai retur|Uang|Alasan', 'Nota asal>Dokumen; Uang>Nilai retur; Kondisi>Barang'],
  ['~Tanggal|Jenis|Aplikasi|Masuk|Keluar|Keterangan', 'Jenis>Tanggal'],
  ['~Nota|Nilai|Diajukan|Alasan|Status', 'Diajukan>Nota'],
  ['~Nota|Nilai|Bayar|Diajukan → diputus|Nota sesudahnya|Alasan', 'Bayar>Nilai; Nota sesudahnya>Nota'],
  ['~No nota|Tanggal|Jam|Cabang|Kasir|Shift|Nilai|Di-void oleh|Waktu void|Alasan',
    'Shift>No nota; Cabang>No nota; Jam>Tanggal; Waktu void>Di-void oleh'],
  ['~Cabang|Total|Shift terakhir ditutup|Keadaan', 'Shift terakhir ditutup>Cabang; Keadaan>Cabang'],
  ['~Tanggal|Nota|Kasir|Bruto|Diskon|%|Disetujui', 'Tanggal>Nota; %>Diskon'],
  ['~No.|Tanggal|Dari|Ke|Nilai|Biaya|Keterangan', 'Tanggal>No.; Cabang>No.; Biaya>Nilai'],
  // 22.14 tingkat 2
  ['~Jenis|Permintaan|Cabang|Oleh|Nilai', 'Cabang>Permintaan; Oleh>Permintaan; Jenis>Permintaan'],
  ['~Kode|Nama|Jenis|Cabang|Urutan', 'Kode>Nama; Cabang>Nama; Urutan>Jenis'],
  ['~Tanggal|No dokumen|Rute|Item|Status', 'Tanggal>No dokumen; Item>Rute'],
  ['~Tanggal|No dokumen|Rute|Peminta|Kemajuan|Status', 'Tanggal>No dokumen; Peminta>Rute; Kemajuan>Status'],
  ['~Tanggal|No dokumen|Cakupan|Item|Selisih|Status', 'Tanggal>No dokumen; Item>Cakupan; Selisih>Nilai selisih'],
  ['~Aplikasi|Isi saldo|Dipakai produksi|Redeem bonus|Cocokkan|Saldo sekarang', 'Redeem bonus>Dipakai produksi; Cocokkan>Saldo sekarang'],
  ['~Kode|Nama|Peran utama|Kemampuan|Cabang|Telepon', 'Kode>Nama; Telepon>Nama; Cabang>Peran utama'],
  ['~Kode|Nama|Peran|Klaim|Nota|Poin|Omzet', 'Kode>Nama; Klaim>Nota; Peran>Nama'],
  ['~Kasir|Nota|Total diskon|Rata-rata|Tertinggi|Disetujui atasan', 'Rata-rata>Total diskon; Tertinggi>Total diskon; Disetujui atasan>Nota'],
  ['~Pelanggan|Nota|Belanja|Retur|Bersih|Rata-rata/nota|Terakhir', 'Terakhir>Pelanggan; Rata-rata/nota>Bersih; Retur>Belanja'],
  ['~Dokumen|Tanggal|Cabang|Item|Selisih|Kurang|Lebih|Bersih', 'Tanggal>Dokumen; Cabang>Dokumen; Kurang>Bersih; Lebih>Bersih'],
  ['~Berkas|Jumlah sel|Kapasitas|Status|Sheet terbesar', 'Jumlah sel>Kapasitas'],
  ['~Petugas|Poin|Nota|Klaim|Omzet|Rincian peran', 'Klaim>Nota; Rincian peran>Petugas; Laba>Omzet'],
  /* Per produk: kolom per cabang beda per toko, jadi kuncinya pendek — ditulis TERAKHIR supaya entri yang lebih
     khusus menang. */
  ['~Produk|Qty|Omzet', 'Margin>Omzet; Laba>Omzet; Qty>Produk'],
];
function kolomLipatTabel(judul) {
  for (const [k, isi, awas] of LIPAT_KOLOM) {
    if (!k.slice(1).split('|').every((h) => judul.includes(h))) continue;
    const lipat = isi.split(';').map((x) => x.split('>').map((s) => s.trim()))
      .map(([anak, induk]) => ({ anak: judul.indexOf(anak), induk: judul.indexOf(induk), nama: anak }))
      .filter((x) => x.anak >= 0 && x.induk >= 0);
    if (!lipat.length) return null;
    if (awas) lipat.awas = awas;   /* PAKET 22.14: kolom teks yang ikut diawasi pemicu 200 px */
    return lipat;
  }
  return null;
}
/* Sel per KOLOM, dengan colspan: [{ sel, awal, lebar }] — lebar asli disimpan sekali (data-lk-span). */
/* Lipatan membawa TUJUAN sel aslinya (ADR-0610: angka membuka sumbernya sendiri — temuan peninjau rilis v1.427.0):
   atribut tujuan sel anak disalin ke .lk-isi, dan tujuanKlik() melompati sel INDUK yang memuat lipatan, supaya
   ketukan "Reward" yang dilipat di bawah Margin tidak membuka asal angka Margin. Daftarnya = pemilih pencari tujuan
   klik di bawah (klikBarisSumber) dan admin.js (bukaAsalDari); tujuanKlik tinggal di pos.js (dipakai keduanya). */
const LK_TUJUAN = ['data-asal-angka', 'data-buka-sumber', 'data-buka-isi', 'data-lap-saring', 'data-nota', 'data-jurnal',
  'data-bb-akun', 'data-lapshift', 'data-lr-cabang', 'aria-haspopup'];
function selPerKolom(baris) {
  let kol = 0;
  return [...baris.cells].map((sel) => {
    if (!sel.dataset.lkSpan) sel.dataset.lkSpan = String(sel.colSpan || 1);
    const lebar = Number(sel.dataset.lkSpan), x = { sel, awal: kol, lebar };
    kol += lebar;
    return x;
  });
}
function terapkanLipatKolom(t, tingkat) {
  const lipat = t._lipat, aktif = lipat.slice(0, tingkat), anakAktif = new Set(aktif.map((x) => x.anak));
  t.querySelectorAll(':scope > * > tr > * > .lk-isi').forEach((d) => d.remove());
  for (const baris of t.rows) {
    const kol = selPerKolom(baris);
    for (const k of kol) {
      if (k.lebar === 1) k.sel.classList.toggle('lk-sembunyi', anakAktif.has(k.awal));
      else {
        const kurang = [...anakAktif].filter((a) => a >= k.awal && a < k.awal + k.lebar).length;
        k.sel.colSpan = Math.max(1, k.lebar - kurang);
      }
    }
    if (baris.parentElement === t.tHead) continue;
    for (const x of aktif) {
      const anak = kol.find((k) => k.lebar === 1 && k.awal === x.anak), induk = kol.find((k) => k.lebar === 1 && k.awal === x.induk);
      /* PAKET 22.6 (a): sel yang isinya hanya tanda kosong "—" tidak ikut dilipat ("Izin —", "—" di bawah Buka). */
      if (!anak || !induk || (/^[\u2014\u2013-]?$/.test(anak.sel.textContent.trim()) && !anak.sel.querySelector('.lencana, a, img'))) continue;
      const d = document.createElement('div');
      d.className = 'lk-isi' + (x.kanan ? ' lk-kanan' : '');
      d.title = (x.angka ? x.nama + ' ' : '') + anak.sel.textContent.replace(/\s+/g, ' ').trim();
      for (const n of LK_TUJUAN) if (anak.sel.hasAttribute(n)) d.setAttribute(n, anak.sel.getAttribute(n));
      if (anak.sel.classList.contains('baris-klik')) d.classList.add('baris-klik');
      if (x.angka) d.insertAdjacentHTML('beforeend', '<span class="lk-nama">' + esc(x.nama) + '</span> ');
      anak.sel.childNodes.forEach((n) => d.append(n.cloneNode(true)));
      induk.sel.append(d);
    }
  }
  t.dataset.lkTingkat = String(tingkat);
}
/* PAKET 22.14 (pemilik 13 Des 2026, keputusan 2): lipat juga menyala saat KOLOM TEKS UTAMA (peran HP "judul") —
   dan kolom yang diawasi entrinya (elemen ketiga, mis. Status di Laporan Pulsa) — kebagian < min(200 px, lebar yang
   DIBUTUHKAN isinya bila sebaris), bukan hanya saat tabel meluber. Kebutuhannya diukur dengan huruf SEL ITU
   SENDIRI (salinan isi berlebar max-content di dalam selnya; diukur dengan huruf body, Riwayat transaksi melipat
   semua kolomnya di 844–1180). Penghalusan min(…): kolom yang isinya pendek dan sudah utuh tidak memicu lipat.
   Semua salinan dipasang dulu lalu dibaca sekaligus: satu layout, bukan satu per baris. */
/* Salinan pengukur satu kolom: DIPASANG saja di sini (tulis); lebarnya dibaca pemanggil sesudah SEMUA salinan
   dari semua tabel terpasang, lalu dilepas bersama (PAKET 452.2). */
function pasangUkurKolom(t, i) {
  const ukur = [];
  for (const r of [...t.tBodies].flatMap((tb) => [...tb.rows]).slice(0, 40)) {
    const k = selPerKolom(r).find((x) => x.lebar === 1 && x.awal === i);
    if (!k || !k.sel.childNodes.length) continue;
    const d = document.createElement('div');
    d.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;width:max-content;pointer-events:none';
    k.sel.childNodes.forEach((n) => { if (!(n.nodeType === 1 && n.classList.contains('lk-isi'))) d.append(n.cloneNode(true)); });
    d.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    k.sel.append(d);
    ukur.push(d);
  }
  return ukur;
}
/* PAKET 452.2: menerima SATU tabel atau DAFTAR tabel. Semua tabel dihitung bersama, tahap demi tahap — baca lebar
   wadah → tingkat 0 → baca jarak dalam → pasang salinan pengukur → baca lebarnya → lepas → naikkan tingkat hanya
   bagi yang belum muat, diulang. Satu hitung ulang per tahap, berapa pun tabelnya (13 tabel Laporan Penjualan ›
   Per produk dulu 2 detik per ketikan). */
function hitungLipatKolom(tabel) {
  /* BACA: lebar wadah. */
  let ikut = (Array.isArray(tabel) ? tabel : [tabel]).map((t) => {
    const w = t && t.parentElement;
    if (!t || !t._lipat || !t.isConnected || !w) return null;
    /* DIBACA DUA KALI bila nol. Wadah di dalam <details> TERTUTUP (Laporan Penjualan › Per produk) terbaca 0 pada
       pembacaan PERTAMA sesudah gaya isinya ditanya lalu DOM-nya ditulis; pembacaan berikutnya benar (Chrome,
       diukur 24 Des 2026). Selagi tabel dihitung satu per satu hal itu tertutup pembacaan lain; dihitung bersama
       (PAKET 452.2) tabel tertutup jadi dilewati — lipatannya baru dihitung saat dibuka, dan tabelnya melompat. */
    let l = w.clientWidth;
    if (!l) l = w.clientWidth;
    return !l || t.dataset.lkLebar === String(l) ? null : { t, w, l, tingkat: 0 };
  }).filter(Boolean);
  if (!ikut.length) return;
  /* TULIS: kembali ke tingkat 0. */
  ikut.forEach((x) => { x.t.dataset.lkLebar = String(x.l); terapkanLipatKolom(x.t, 0); });
  if (window.matchMedia('(max-width: 620px)').matches) return;
  /* BACA: jarak dalam kepala kolom yang dipantau.
     awas '-' (PAKET 442.1): tidak ada kolom yang dipantau — tabel hanya melipat bila memang tidak muat. */
  ikut.forEach((x) => {
    const t = x.t, kepala = x.kepala = [...t.tHead.rows[0].cells];
    x.pantau = t._lipat.awas === '-' ? [] : [kepala.findIndex((c) => c.dataset.hpPeran === 'judul'),
      t._lipat.awas ? kepala.findIndex((c) => c.textContent.trim() === t._lipat.awas) : -1]
      .filter((i, k, a) => i >= 0 && a.indexOf(i) === k)
      .map((i) => {
        const cs = getComputedStyle(kepala[i]);
        return { i, dalam: parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) };
      });
  });
  /* TULIS salinan pengukur → BACA lebarnya → lepas. */
  ikut.forEach((x) => x.pantau.forEach((p) => { p.ukur = pasangUkurKolom(x.t, p.i); }));
  ikut.forEach((x) => x.pantau.forEach((p) => {
    p.butuh = Math.min(200, p.ukur.reduce((m, d) => Math.max(m, d.getBoundingClientRect().width), 0) + p.dalam);
  }));
  ikut.forEach((x) => x.pantau.forEach((p) => { p.ukur.forEach((d) => d.remove()); p.ukur = null; }));
  /* Putaran: BACA siapa yang belum muat, lalu TULIS satu tingkat lagi untuk mereka saja. */
  const sempit = (x) => x.pantau.some((p) => { const l = x.kepala[p.i].getBoundingClientRect().width; return l > 0 && l < p.butuh - 0.5; });
  while (ikut.length) {
    ikut = ikut.filter((x) => x.tingkat < x.t._lipat.length && (x.w.scrollWidth > x.w.clientWidth || sempit(x)));
    ikut.forEach((x) => terapkanLipatKolom(x.t, ++x.tingkat));
  }
}
/* Dipasang di bingkai berikutnya (requestAnimationFrame), seperti pantauBarSempit: mengubah tabel di dalam
   panggilan pengamat yang sama melahirkan galat "ResizeObserver loop". */
const _pengamatLipatKolom = typeof ResizeObserver === 'function'
  ? new ResizeObserver((es) => requestAnimationFrame(() =>
    hitungLipatKolom(es.map((e) => e.target.querySelector(':scope > table')).filter(Boolean)))) : null;
/* PAKET 452.2: menerima daftar { t, judul } — semua tabel yang datang bersamaan dipasang dan dihitung bersama. */
function pasangLipatKolom(daftar) {
  if (!_pengamatLipatKolom) return;
  const siap = [];
  for (const { t, judul } of daftar) {
    if (!t.parentElement || !t.parentElement.classList.contains('gulir-x')) continue;
    const lipat = kolomLipatTabel(judul);
    if (lipat) siap.push({ t, lipat });
  }
  if (!siap.length) return;
  /* Kolom angka = kolom RATA KANAN (aturan sesi diskusi): ia membawa nama kolomnya; lipatan di bawah kolom induk
     yang rata kanan ikut rata kanan, juga di baris kaki yang sel induknya kosong.
     Nominal di baris KETERANGAN (.meta-kecil) tidak menjadikan kolomnya kolom angka (PAKET 22, ADR-0608): "Nota
     sesudahnya" di Void Nota = lencana + nomor nota + "Rp… · 16 mnt kemudian"; terbaca angka, lipatannya diberi
     label dan ikut aturan satu-baris lipatan berlabel (app.css) — 270 px tak bisa patah, tabelnya meluber di 667. */
  /* BACA rata kanan semua kolom yang terlibat lebih dulu: selPerKolom di bawah MENULIS (data-lk-span). */
  for (const s of siap) {
    const kepala = s.t.tHead.rows[0].cells, kanan = (i) => /^(right|end)$/.test(getComputedStyle(kepala[i]).textAlign);
    s.kanan = s.lipat.map((x) => ({ induk: kanan(x.induk), anak: kanan(x.anak) }));
  }
  for (const s of siap) {
    const t = s.t, baris = [...t.tBodies].flatMap((tb) => [...tb.rows]).slice(0, 5);
    s.lipat.forEach((x, n) => {
      x.kanan = s.kanan[n].induk;
      x.angka = s.kanan[n].anak || t.tHead.rows[0].cells[x.anak].classList.contains('angka') || baris.some((r) => {
        const c = selPerKolom(r).find((k) => k.lebar === 1 && k.awal === x.anak);
        return c && (c.sel.classList.contains('angka') || [...c.sel.querySelectorAll('.rp, .angka-uang')].some((e) => !e.closest('.meta-kecil'))
          || HP_ANGKA.test(c.sel.textContent.trim()));
      });
    });
    t._lipat = s.lipat;
    t.dataset.lkTabel = '';
    _pengamatLipatKolom.observe(t.parentElement);
  }
  /* PAKET 429.7: hitung SEKARANG, sebelum bingkai dilukis — pengamat baru berjalan sesudah layout pertama dan menunda
     ke rAF, jadi tabel tanpa lipatan sempat tampil 2 bingkai lalu melompat. Di luar callback pengamat: tidak bisa
     melahirkan galat "ResizeObserver loop". Pengamat tetap dipakai untuk perubahan ukuran sesudahnya. */
  hitungLipatKolom(siap.map((s) => s.t));
  /* Hitungan awal ini terjadi SEBELUM isi tabel selesai dirapikan (nomor utuh, lencana): tandanya dibuang supaya
     panggilan pertama pengamat (selalu datang sesudah observe) menghitung ulang atas layout akhir — tanpa ini lebar
     wadah yang sama membuatnya melewati hitungan, dan Jejak audit 768 berhenti di tingkat 2, meluber 18 px. */
  siap.forEach((s) => { delete s.t.dataset.lkLebar; });
}

/**
 * DAFTAR RINGKAS DI HP (Paket 5 butir 5.1, ADR-0610). Di ≤ 620 px baris tabel tidak lagi jadi
 * kotak berisi SEMUA kolom: tiap sel mendapat PERAN —
 *   judul (baris 1 kiri) · nilai (baris 1 kanan, angka utama) · aksi (satu tombol di kanan) ·
 *   ket (maks. tiga, baris 2; angka diberi nama kolomnya) · sisa (tersembunyi, dibuka ketuk) ·
 *   aksi-bawah (antrean persetujuan: Setujui/Tolak tetap terlihat di bawah baris, R6).
 * Peran DITULIS per tabel — kolom Admin.tabel `hp:`, tabel tulisan tangan `<th data-hp>` —
 * menurut lampiran potret/paket-5/lampiran-peran.md. Kolom tanpa deklarasi memakai bawaan di
 * bawah. `data-hp="tetap"` pada tabelnya = tabel yang sudah ringkas dibiarkan (R2). Tabel isian
 * (sel berisi kotak isian, R3) dibiarkan dengan sendirinya. Hanya tampilan: tablet/PC tidak
 * membaca atribut ini.
 */
const HP_JUDUL = ['Nama', 'Produk', 'Barang', 'Barang jadi', 'Supplier', 'Pelanggan', 'Petugas', 'Akun', 'Aset', 'Sumber',
  'Aplikasi', 'Bahan', 'Metode', 'Kasir', 'Permintaan', 'Keterangan', 'Galat', 'Berkas', 'Yang berhutang', 'Nama perangkat',
  'Cabang', 'Shift', 'No nota', 'No Nota', 'Nota', 'No dokumen', 'Dokumen', 'Rincian', 'Jenis', 'Bulan', 'Tanggal', 'Kode'];
const HP_NILAI = ['Total', 'Nilai', 'Nominal', 'Sisa', 'Saldo akhir', 'Saldo', 'Diterima', 'Penjualan', 'Omzet', 'Bersih',
  'Netto', 'Nilai buku', 'Eceran', 'Nilai selisih', 'Nilai retur', 'Selisih', 'Laba bersih', 'Jumlah', 'Sisa hutang',
  'Uang dihitung', 'Subtotal', 'Total diskon', 'Diskon', 'Harga modal', 'Nilai modal', 'Saldo buku', 'Saldo sekarang', 'Poin',
  'Margin', 'Kapasitas'];
const HP_KET = ['Status', 'Tanggal', 'Buka', 'Cabang', 'Selisih', 'No dokumen', 'No nota', 'Nota', 'SKU', 'Kode', 'Supplier',
  'Stok', 'Jatuh tempo', 'Telat', 'Kasir', 'Petugas'];
/* aksi-menu = tombol baris tunggal yang di HP dibungkus ⋮ (Mutasi kas "Koreksi balik" — pemilik
   3 Des 2026, kartu: "Koreksi balik ke ⋮ di HP"; di 360 px tombol berteks itu menaikkan baris ke 137 px). */
const HP_PERAN = ['judul', 'nilai', 'ket', 'sisa', 'aksi', 'aksi-bawah', 'aksi-menu'];
/**
 * PERAN PER TABEL — salinan lampiran potret/paket-5/lampiran-peran.md (sesi diskusi, 3 Des 2026),
 * SATU daftar untuk seluruh aplikasi supaya bisa dibaca berdampingan dengan lampirannya.
 * Kunci = kepala kolom berurutan dipisah "|" (kolom tanpa kepala = kosong). Awalan "~" = cocok
 * bila semua kolom yang DISEBUT di perannya ada (untuk tabel berkolom dinamis: per cabang, per
 * aplikasi, per bulan, kolom yang bisa dipilih). Kolom yang tidak disebut = sisa; kolom berkepala
 * kosong/"Aksi" = aksi kecuali disebut lain. "tetap" = dibiarkan berbentuk kotak (R2).
 * `nilai=A|B` = angka utama diambil dari kolom yang TERISI (Debit atau Kredit). `ket=*bulan3` =
 * tiga kolom bulan terakhir. `aksi-bawah=_` = kolom aksi tanpa kepala turun ke bawah baris (R6).
 */
const PERAN_HP = [
  /* PAKET 435.1: klaim garansi (mock 435-b HP) — kolom Modal hanya untuk lihat_harga_modal. */
  ['No klaim|Barang|Supplier|Modal|Status|', 'judul=Barang; nilai=Modal; ket=No klaim,Supplier,Status'],
  // PAKET 441.1 — tab Riwayat menu Barang Rusak (dengan dan tanpa kolom Modal)
  ['Dokumen|Barang|Qty|Sumber|Modal', 'judul=Barang; nilai=Modal; ket=Dokumen,Qty,Sumber'],
  ['Dokumen|Barang|Qty|Sumber', 'judul=Barang; nilai=Qty; ket=Dokumen,Sumber'],
  ['No klaim|Barang|Supplier|Status|', 'judul=Barang; ket=No klaim,Supplier,Status'],
  /* PAKET 17.2: rincian kiriman internal — tiap barang satu kartu ringkas yang menyebut dokumennya. */
  ['Dokumen|Barang|Qty|Modal rata-rata|Nilai modal', 'judul=Barang; nilai=Nilai modal; ket=Dokumen,Qty,Modal rata-rata'],
  /* PAKET 432.2: rincian satu kiriman — kartu per barang. */
  ['Barang|Qty|Modal rata-rata|Nilai modal', 'judul=Barang; nilai=Nilai modal; ket=Qty,Modal rata-rata'],
  ['Jenis|Permintaan|Cabang|Oleh|Nilai|', 'judul=Permintaan; nilai=Nilai; ket=Jenis,Cabang,Oleh; aksi-bawah=_'],
  /* Rincian Jejak audit: isi perubahan utuh dan boleh patah (bagian 550) — bawaan menebak "Sesudah" sebagai
     angka (nowrap) dan teks panjang melebarkan pop-up sampai 2.700 px. */
  ['Kolom|Sebelum|Sesudah', 'tetap'],
  ['Sumber|Saldo awal|Deposit masuk|Saldo akhir|Konsumsi (modal)|Penjualan|Reward', 'judul=Sumber; nilai=Saldo akhir; ket=Saldo awal,Deposit masuk,Penjualan'],
  ['Keterangan|Nominal|', 'judul=Keterangan; nilai=Nominal'],
  /* Audit › Harga janggal, delapan kolom (ADR-0620): lencana Tanda TETAP di baris ringkas (pemilik); Nota membawa
     waktu dan cabang · kasir di baris kecilnya. */
  ['Nota|Barang|Qty|Harga jual|Seharusnya|Selisih|Tanda|', 'judul=Barang; nilai=Selisih; ket=Nota,Qty,Tanda'],
  /* Audit › Transaksi janggal (ADR-0625, 7.6): lencana Jenis tetap terlihat di baris ringkas, seperti Harga janggal. */
  ['Waktu|Jenis|Dokumen|Cabang|Pelaku|Nilai|', 'judul=Dokumen; nilai=Nilai; ket=Jenis,Waktu,Pelaku'],
  /* Audit › Stok janggal (ADR-0626, 7.5): sama — lencana Jenis tetap terlihat; Qty = stok kini barang minus. */
  ['Waktu|Jenis|Rincian|Cabang|Qty|Nilai|', 'judul=Rincian; nilai=Nilai; ket=Jenis,Waktu,Qty'],
  ['Kode|Nama|Jenis|Cabang|Urutan|', 'judul=Nama; ket=Kode,Jenis,Cabang'],
  ['Tanggal|Cabang|Shift|Modal awal|Topup|Modal|Penjualan|Margin|Saldo akhir|Selisih kas|Reward|Status|', 'judul=Tanggal,Shift; nilai=Margin; ket=Cabang,Penjualan,Status'],
  ['~Cabang|Total|Shift terakhir ditutup|Keadaan', 'judul=Cabang; nilai=Total; ket=Keadaan,Shift terakhir ditutup'],
  ['Bulan|Masuk|Keluar|Bersih|Saldo akhir|', 'judul=Bulan; nilai=Saldo akhir; ket=Masuk,Keluar,Bersih'],
  ['~Akun|Total', 'judul=Akun; nilai=Total; ket=*bulan3'],
  ['Cabang|Shift|Tutup|Uang dihitung|Selisih|', 'judul=Cabang; nilai=Uang dihitung; ket=Shift,Tutup,Selisih'],
  ['No.|Tanggal|Cabang|Akun kas|Rincian|Total', 'judul=Rincian; nilai=Total; ket=No.,Tanggal,Cabang'],
  ['Tanggal|Sumber|Keterangan|Cabang|Debit|Kredit|Saldo', 'judul=Keterangan; nilai=Saldo; ket=Tanggal,Debit,Kredit'],
  ['Tanggal|Sumber|Keterangan|Debit|Kredit|Saldo', 'judul=Keterangan; nilai=Debit|Kredit; ket=Tanggal,Saldo'],
  ['Cocok|Tanggal|Keterangan|Cabang|Masuk|Keluar', 'judul=Keterangan; nilai=Masuk|Keluar; ket=Tanggal,Cabang,Cocok'],
  /* PAKET 434.3 (sweep kunci yatim): rekonsiliasi R/K Grosir memakai kata kataRekon() lain — Sudah/Menambah/Mengurangi.
     Tanpa entri ini tabel itu jatuh ke peran otomatis di HP, padahal kembarannya (bank) sudah dideklarasikan. */
  ['Sudah|Tanggal|Keterangan|Cabang|Menambah|Mengurangi', 'judul=Keterangan; nilai=Menambah|Mengurangi; ket=Tanggal,Cabang,Sudah'],
  ['Tanggal|Cabang|Dari akun|Akun lawan|Nominal|Keterangan|', 'judul=Keterangan; nilai=Nominal; ket=Tanggal,Dari akun,Akun lawan; aksi-menu=_'],
  ['Dokumen|Nota asal|Barang|Kondisi|Nilai retur|Uang|Alasan', 'judul=Barang; nilai=Nilai retur; ket=Dokumen,Nota asal,Kondisi'],
  ['Nota|Cabang|Nilai|Diajukan|Alasan|', 'judul=Nota; nilai=Nilai; ket=Cabang,Diajukan,Alasan; aksi-bawah=_'],
  ['Akun|Nota|Nilai', 'tetap'],
  ['Di-void oleh|Nota|Nilai', 'tetap'],
  ['Alasan|Nota|Nilai', 'tetap'],
  ['Nota|Nilai|Bayar|Diajukan → diputus|Nota sesudahnya|Alasan', 'judul=Nota; nilai=Nilai; ket=Diajukan → diputus,Bayar,Alasan'],
  ['Nota|Nilai|Diajukan|Alasan|Status|', 'judul=Nota; nilai=Nilai; ket=Diajukan,Status,Alasan'],
  ['~Nama|Eceran|SKU|Modal|Stok', 'judul=Nama; nilai=Eceran; ket=SKU,Modal,Stok'],
  ['~Nama|Nilai|SKU|Status|Stok', 'judul=Nama; nilai=Nilai; ket=SKU,Status,Stok'],
  ['No dokumen|Dari|Dikirim|Item|', 'judul=No dokumen; ket=Dari,Dikirim,Item'],
  ['Tanggal|No dokumen|Rute|Item|Status|', 'judul=No dokumen; nilai=Status; ket=Tanggal,Rute,Item'],
  ['No dokumen|Untuk|Diminta|Kemajuan|Status|', 'judul=No dokumen; nilai=Status; ket=Untuk,Diminta,Kemajuan'],
  ['Tanggal|No dokumen|Rute|Peminta|Kemajuan|Status|', 'judul=No dokumen; nilai=Status; ket=Tanggal,Rute,Kemajuan'],
  ['Tanggal|No dokumen|Cakupan|Item|Selisih|Nilai selisih|Status|', 'judul=No dokumen; nilai=Nilai selisih; ket=Tanggal,Selisih,Status'],
  ['Tanggal|Barang jadi|Jadi|Gagal|Aplikasi|Modal/unit|Nilai|Oleh|', 'judul=Aplikasi; nilai=Nilai; ket=Tanggal,Barang jadi,Jadi'],
  ['Aplikasi|Saldo buku|', 'judul=Aplikasi; nilai=Saldo buku'],
  ['Tanggal|Jenis|Aplikasi|Masuk|Keluar|Keterangan', 'judul=Aplikasi; nilai=Masuk|Keluar; ket=Tanggal,Jenis,Keterangan'],
  ['Barang jadi|Produksi|Jadi|Gagal|Modal rata-rata|Nilai', 'judul=Barang jadi; nilai=Nilai; ket=Produksi,Jadi,Gagal'],
  ['Aplikasi|Isi saldo|Dipakai produksi|Redeem bonus|Cocokkan|Saldo sekarang', 'judul=Aplikasi; nilai=Saldo sekarang; ket=Isi saldo,Dipakai produksi,Redeem bonus'],
  ['Bahan|Stok|Nilai', 'judul=Bahan; nilai=Nilai; ket=Stok'],
  ['Tanggal|No dokumen|Supplier|Cabang|Total|Status|', 'judul=Supplier; nilai=Total; ket=Tanggal,No dokumen,Status'],
  ['Tanggal|No PO|Supplier|Cabang|Barang|Estimasi|Status|', 'judul=Supplier; nilai=Status; ket=Tanggal,No PO,Estimasi'],
  ['Tanggal|No dokumen|Supplier|Faktur asal|Klaim|Persediaan|Selisih|Penyelesaian', 'judul=Supplier; nilai=Selisih; ket=Tanggal,No dokumen,Faktur asal'],
  ['Kode|Nama|Telepon|Level harga|Limit kredit|Termin|Piutang|', 'judul=Nama; nilai=Piutang; ket=Kode,Telepon,Level harga'],
  ['Kode|Nama|Kontak|Telepon|Termin|', 'judul=Nama; ket=Kode,Kontak,Telepon'],
  ['Kode|Nama|Peran utama|Kemampuan|Cabang|Telepon|', 'judul=Nama; ket=Kode,Peran utama,Cabang'],
  ['Petugas|Hadir|Izin|Sakit|Terlambat|Lama terlambat|Pulang awal|Tidak absen pulang', 'judul=Petugas; ket=Hadir,Terlambat,Tidak absen pulang'],
  ['Tanggal|Petugas|Cabang|Shift|Masuk|Pulang|Keterangan|Aksi', 'judul=Petugas; ket=Tanggal,Masuk,Pulang'],
  ['Yang berhutang|Kepada|Sisa hutang|Aksi', 'judul=Yang berhutang; nilai=Sisa hutang; ket=Kepada'],
  ['Cabang|Pelanggan|Tanggal|Jatuh tempo|Telat|Sisa|', 'judul=Pelanggan; nilai=Sisa; ket=Tanggal,Jatuh tempo,Telat'],
  ['Cabang|Supplier|Tanggal|Jatuh tempo|Telat|Sisa|', 'judul=Supplier; nilai=Sisa; ket=Tanggal,Jatuh tempo,Telat'],
  ['Tanggal|Nota|Omzet', 'judul=Tanggal; nilai=Omzet; ket=Nota'],
  ['Kasir|Nota|Omzet', 'judul=Kasir; nilai=Omzet; ket=Nota'],
  ['Metode|Nominal|Biaya MDR|Netto', 'judul=Metode; nilai=Nominal; ket=Biaya MDR,Netto'],
  ['Cabang|Nota|Omzet|Retur|Laba kotor', 'judul=Cabang; nilai=Omzet; ket=Nota,Retur,Laba kotor'],
  ['SKU|Nama|Qty|Omzet|Margin', 'judul=Nama; nilai=Omzet; ket=SKU,Qty,Margin'],
  ['Dokumen|Tanggal|Nota asal|Jenis|Nilai|Alasan', 'judul=Dokumen; nilai=Nilai; ket=Tanggal,Nota asal,Jenis'],
  ['No Nota|Tanggal|Jam|Kasir|Nilai|Alasan', 'judul=No Nota; nilai=Nilai; ket=Tanggal,Jam,Kasir'],
  ['No nota|Tanggal|Jam|Cabang|Kasir|Shift|Pelanggan|Item|Diskon|Total|Laba kotor|Bayar', 'judul=No nota; nilai=Total; ket=Tanggal,Jam,Kasir,Bayar'],
  ['Shift|Cabang|Petugas|Buka|Tutup|Nota|Penjualan|Kas awal|Kas sistem|Kas fisik|Selisih|Status', 'judul=Petugas; nilai=Penjualan; ket=Buka,Status,Selisih'],
  ['Kode|Nama|Peran|Klaim|Nota|Poin|Omzet|Laba', 'judul=Nama; nilai=Omzet; ket=Peran,Nota,Poin'],
  ['Cabang|Nota|Omzet|Omzet diklaim|Poin|Petugas', 'judul=Cabang; nilai=Omzet; ket=Nota,Omzet diklaim,Poin'],
  ['No nota|Tanggal|Jam|Cabang|Kasir|Shift|Nilai|Di-void oleh|Waktu void|Alasan', 'judul=No nota; nilai=Nilai; ket=Tanggal,Kasir,Di-void oleh'],
  ['No nota|SKU|Nama|Qty|Harga|Subtotal', 'judul=Nama; nilai=Subtotal; ket=No nota,Qty,Harga'],
  ['Kasir|Nota|Total diskon|Rata-rata|Tertinggi|Disetujui atasan', 'judul=Kasir; nilai=Total diskon; ket=Nota,Rata-rata,Tertinggi'],
  ['Tanggal|Nota|Kasir|Bruto|Diskon|%|Disetujui', 'judul=Nota; nilai=Diskon; ket=Tanggal,Kasir,Bruto'],
  ['#|Pelanggan|Nota|Belanja|Retur|Bersih|Rata-rata/nota|Terakhir', 'judul=Pelanggan; nilai=Bersih; ket=Nota,Belanja,Retur'],
  ['~Produk|Qty|Omzet|Laba|Margin', 'judul=Produk; nilai=Omzet; ket=Qty,Laba,Margin'],
  ['Cabang|Penjualan bersih|Laba kotor|Beban|Lain-lain|Laba bersih|Margin', 'tetap'],
  ['Kode|Akun|Saldo awal|Debit|Kredit|Saldo akhir', 'judul=Akun; nilai=Saldo akhir; ket=Kode,Debit,Kredit'],
  ['Dokumen|Tanggal|Cabang|Item|Selisih|Kurang|Lebih|Bersih', 'judul=Dokumen; nilai=Bersih; ket=Tanggal,Cabang,Selisih'],
  ['Dokumen|Tanggal|Cabang|SKU|Nama|Qty|Harga modal|Sumber|Alasan', 'judul=Nama; nilai=Harga modal; ket=Tanggal,Cabang,Qty,Sumber'],
  ['Tanggal|Jurnal|Asal|Keterangan|Cabang|Nilai', 'judul=Keterangan; nilai=Nilai; ket=Tanggal,Asal,Cabang'],
  ['SKU|Nama|Cabang|Kategori|Qty|Nilai modal|Terakhir bergerak', 'judul=Nama; nilai=Nilai modal; ket=SKU,Cabang,Qty'],
  ['#|Cabang|Nota|Omzet|Poin|Petugas', 'judul=Cabang; nilai=Omzet; ket=Nota,Poin,Petugas'],
  ['#|Petugas|Poin|Nota|Klaim|Omzet|Laba|Rincian peran', 'judul=Petugas; nilai=Poin; ket=Nota,Klaim,Omzet'],
  ['Tanggal|Jam|Nota|Petugas|Peran|Cakupan|Poin|Bagian|Omzet', 'judul=Petugas; nilai=Poin; ket=Tanggal,Jam,Nota,Peran'],
  ['Akun|Diajukan|Status|', 'judul=Akun; nilai=Status; ket=Diajukan; aksi-bawah=_'],
  ['Kode|Nama|Tipe|Saldo|', 'judul=Nama; nilai=Saldo; ket=Kode,Tipe'],
  ['Tanggal|Keterangan|Nominal|', 'judul=Keterangan; nilai=Nominal; ket=Tanggal'],
  ['Tanggal|Jenis|Keterangan|Nilai', 'judul=Keterangan; nilai=Nilai; ket=Tanggal,Jenis'],
  ['Aset|Cabang|Harga|Residu|Umur|Per bulan|Akumulasi|Nilai buku|Keadaan|', 'judul=Aset; nilai=Nilai buku; ket=Cabang,Keadaan,Per bulan'],
  ['Petugas|Gaji pokok|Tunjangan|Bonus + komisi|Potongan kasbon|Diterima|Status|Aksi', 'judul=Petugas; nilai=Diterima; ket=Gaji pokok,Tunjangan,Status'],
  ['Petugas|Diberikan|Sudah dipotong|Sisa|Aksi', 'judul=Petugas; nilai=Sisa; ket=Diberikan,Sudah dipotong'],
  ['Bulan|Laba Rugi|Neraca|Terakhir di-upload', 'judul=Bulan; ket=Laba Rugi,Neraca,Terakhir di-upload'],
  ['Akun|POS|Pulsa|Accurate|Gabungan', 'tetap'],
  ['Akun|Nominal|Porsi', 'tetap'],
  ['Keterangan|Nilai', 'tetap'],
  ['ID|Nama|Username|Peran|Cabang|Login terakhir|', 'judul=Nama; ket=Username,Cabang,Peran'],
  ['Kode|Nama|Keterangan|Batas diskon|Harga modal|', 'judul=Nama; ket=Kode,Batas diskon,Harga modal'],
  ['Kode|Nama perangkat|Pemilik|Cabang|Status|Sinkron terakhir|', 'judul=Nama perangkat; nilai=Status; ket=Kode,Cabang,Pemilik'],
  ['Kode|Nama|Alamat|Telepon|Prefix nota|', 'judul=Nama; ket=Kode,Telepon,Prefix nota'],
  ['Kode|Nama|Urutan|', 'judul=Nama; ket=Kode,Urutan'],
  ['Waktu|User|Cabang|Aksi|Objek|Perubahan', 'judul=Aksi; ket=Waktu,User,Objek'],
  ['Terakhir|Galat|Kali|Cabang|', 'judul=Galat; ket=Terakhir,Kali,Cabang'],
  ['Berkas|Jumlah sel|Kapasitas|Status|Sheet terbesar', 'judul=Berkas; nilai=Kapasitas; ket=Jumlah sel,Status,Sheet terbesar'],
  ['Aksi|Kali|Tengah|Server|Perjalanan|Terburuk|Gagal', 'judul=Aksi; nilai=Tengah; ket=Kali,Terburuk,Gagal']
];
/** Peran yang ditulis untuk tabel berkepala `judul` (daftar kepala kolom), atau '' bila tidak ada. */
function peranHpTabel(judul) {
  const kunci = judul.join('|');
  let hasil = '', luas = -1;
  for (const [k, p] of PERAN_HP) {
    if (k === kunci) return p;
    if (k[0] !== '~') continue;
    const perlu = k.slice(1).split('|');
    if (perlu.every((h) => judul.includes(h)) && perlu.length > luas) { hasil = p; luas = perlu.length; }
  }
  return hasil;
}
/* Angka (bukan tanggal/kode/jam berlencana) di keterangan diberi nama kolomnya: "Modal 2.000". */
const HP_ANGKA = /^[−+-]?\s*(Rp)?\s*[\d.]+(,\d+)?\s*(%|x|×)?$/;

/* Tabel tanpa kepala yang tiap barisnya nama + angka (Laba Rugi, Neraca): di HP jadi SATU baris
   nama kiri · angka kanan (Paket 5 butir 5.1, lampiran: "bentuk 4.8 dipertahankan"). Baris judul
   kelompok (sel melintang) tetap aturannya sendiri. */
function beriPeranHpDua(t) {
  if (!t.parentElement || !t.parentElement.classList.contains('gulir-x')) return;
  const baris = [...t.tBodies].flatMap((tb) => [...tb.rows]).filter((r) => !r.querySelector(':scope > td[colspan], :scope > th[colspan]'));
  if (!baris.length || !baris.every((r) => r.cells.length === 2)) return;
  t.dataset.hp = 'dua';
  baris.forEach((r) => { r.cells[0].dataset.hp = 'judul'; r.cells[1].dataset.hp = 'nilai'; });
}

/* PAKET 22.12 butir 2 (ADR-0688, "dimasukkan ke titik 3 semua aja"): tabel yang dibiarkan utuh di HP (`tetap`:
   tabel isian R3, atau yang sudah ringkas R2) tetap memasukkan tombol barisnya ke ⋮ — dulu beriPeranHp keluar
   sebelum sel aksinya diberi peran, jadi Hapus di Ubah prapesan tetap tombol dan terpotong di 768. Kolom berkepala
   kosong/"Aksi" = aksi (R1). Layar Kasir dikecualikan (aturan tetap). */
function aksiTabelTetap(t, judul, baris) {
  if (t.closest('#layarKasir')) return;
  const kol = judul.map((j, i) => (j === '' || j === 'Aksi' ? i : -1)).filter((i) => i >= 0);
  if (!kol.length) return;
  baris.forEach((r) => {
    if (r.cells.length !== judul.length) return;
    kol.forEach((i) => { r.cells[i].dataset.hp = 'aksi'; });
    satuTombolBaris(r);
  });
}
/* PAKET 22.8 butir 2: di daftar HP yang dijepit dua baris hanya NAMA-nya. Sel judul yang punya blok (div/p/br)
   dibungkus: isi sebaris di depan blok pertama → <span class="hp-nama">. Dulu seluruh sel dijepit, jadi nama yang
   patah dua baris mendorong keterangannya (SKU, alasan, baris akun) keluar. br pembatasnya TETAP di DOM dan hanya
   disembunyikan di daftar HP (app.css): dibuang dari DOM, sel berbaris-baris di layar lebar menyatu
   ("Oppo A18Tempered Glass" di Harga janggal — ditemukan saat memeriksa 22.9). */
const BLOK_HP = /^(DIV|P|UL|OL|TABLE|SECTION|BR)$/;
/* PAKET 452.1: rencanaNamaHp hanya MEMBACA (berapa simpul di depan blok pertama yang dibungkus; 0 = tidak
   dibungkus), bungkusNamaHp hanya MENULIS. rapikanTabel memanggil rencana untuk semua sel judul lebih dulu. */
function rencanaNamaHp(td) {
  if (td.querySelector(':scope > .hp-nama')) return 0;
  const anak = [...td.childNodes];
  const i = anak.findIndex((x) => x.nodeType === 1 && (BLOK_HP.test(x.tagName) || getComputedStyle(x).display === 'block'));
  return i <= 0 || !anak.slice(0, i).some((x) => x.textContent.trim()) ? 0 : i;
}
function bungkusNamaHp(td, i) {
  if (!i) return;
  const anak = [...td.childNodes];
  const s = document.createElement('span');
  s.className = 'hp-nama';
  if (td.dataset.no) s.dataset.no = td.dataset.no;
  anak.slice(0, i).forEach((x) => s.appendChild(x));
  td.insertBefore(s, td.firstChild);
}
/* Memulangkan daftar baris yang masih harus diselesaikan selesaiPeranHp (PAKET 452.1), atau null bila tabelnya
   dibiarkan. Fungsi ini hanya MENULIS; tidak ada pembacaan gaya di dalamnya. */
function beriPeranHp(t, judul) {
  if (!t.parentElement || !t.parentElement.classList.contains('gulir-x')) return null;
  const th = [...t.tHead.rows[0].cells];
  const baris = [...t.tBodies].flatMap((tb) => [...tb.rows]).filter((r) => !r.querySelector(':scope > td[colspan]'));
  if (t.dataset.hp === 'tetap') { aksiTabelTetap(t, judul, baris); return null; }
  /* R3: tabel isian dibiarkan. */
  if (baris.some((r) => r.querySelector('input:not([type=checkbox]), select, textarea'))) { t.dataset.hp = 'tetap'; aksiTabelTetap(t, judul, baris); return null; }
  /* Kolom angka: dari kepala/kelas sel, atau dari ISI beberapa baris pertama — tabel tulisan
     tangan jarang memberi kelas `angka` pada sel uangnya (yang ada hanya rp()). */
  const contoh = baris.slice(0, 5);
  const angka = th.map((h, i) => h.classList.contains('angka') || contoh.some((r) => {
    const c = r.cells[i];
    if (!c) return false;
    return c.classList.contains('angka') || !!c.querySelector('.rp, .angka-uang') || HP_ANGKA.test(c.textContent.trim());
  }));
  /* Deklarasi tabel: atribut data-hp-peran="judul=Nama; nilai=Eceran; ket=SKU,Modal,Stok" (Admin.tabel:
     opsi.hpPeran) — kolom menurut kepala kolomnya; yang tidak disebut = sisa, kolom berkepala kosong
     atau "Aksi" = aksi (R1). Tabel yang dideklarasikan TIDAK diisi bawaan: tanpa "nilai=" berarti
     memang tanpa angka utama. Per kolom tetap boleh `<th data-hp>`. */
  /* Kepala berawalan "#" = daftar peringkat (ADR-0647): tanda tangannya dicari dengan DAN tanpa "#", dan
     kolom # berperan `no` — nomornya tampil di depan judul kartu (atribut data-no, digambar CSS), bukan
     kolom sendiri. Atribut, bukan teks: isi sel judul tetap bersih untuk yang membacanya (urut, ukur, cari). */
  const adaNo = judul[0] === '#';
  const tulisan = t.dataset.hpPeran || peranHpTabel(judul) || (adaNo ? peranHpTabel(judul.slice(1)) : '');
  if (tulisan === 'tetap') { t.dataset.hp = 'tetap'; aksiTabelTetap(t, judul, baris); return null; }      /* R2 */
  const dekl = {};
  String(tulisan).split(';').forEach((bag) => {
    const m = bag.split('=');
    if (m.length !== 2 || !HP_PERAN.includes(m[0].trim())) return;
    const p = m[0].trim();
    m[1].split(/[,|]/).map((s) => s.trim()).filter(Boolean).forEach((k) => {
      if (k === '*bulan3') judul.filter((j) => /^[A-Z][a-z]{2} \d{4}$/.test(j)).slice(-3).forEach((j) => { dekl[j] = p; });
      else dekl[k === '_' ? '' : k] = p;
    });
  });
  const ditulis = !!tulisan || th.some((h) => HP_PERAN.includes(h.dataset.hp));
  const peran = th.map((h, i) => {
    if (adaNo && i === 0) return 'no';
    const d = h.dataset.hp || (Object.prototype.hasOwnProperty.call(dekl, judul[i]) ? dekl[judul[i]] : '');
    if (HP_PERAN.includes(d)) return d;
    if (judul[i] === '' || judul[i] === 'Aksi') return 'aksi';      /* R1 */
    return ditulis ? 'sisa' : '';
  });
  const bebas = (i) => peran[i] === '';
  if (!peran.includes('judul')) {
    let i = -1;
    for (const k of HP_JUDUL) { i = judul.findIndex((j, x) => j === k && bebas(x) && !angka[x]); if (i >= 0) break; }
    if (i < 0) i = judul.findIndex((j, x) => bebas(x));
    if (i >= 0) peran[i] = 'judul';
  }
  if (!peran.includes('nilai')) {
    let i = -1;
    for (const k of HP_NILAI) { i = judul.findIndex((j, x) => j === k && bebas(x) && angka[x]); if (i >= 0) break; }
    if (i < 0) { const a = judul.map((j, x) => x).filter((x) => bebas(x) && angka[x]); i = a.length ? a[a.length - 1] : -1; }
    if (i < 0) i = judul.findIndex((j, x) => j === 'Status' && bebas(x));      /* R4 */
    if (i >= 0) peran[i] = 'nilai';
  }
  const nKet = () => peran.filter((p) => p === 'ket').length;
  for (const k of HP_KET) { if (nKet() >= 3) break; const i = judul.findIndex((j, x) => j === k && bebas(x)); if (i >= 0) peran[i] = 'ket'; }
  for (let i = 0; i < peran.length && nKet() < 3; i++) if (bebas(i)) peran[i] = 'ket';
  for (let i = 0; i < peran.length; i++) if (bebas(i)) peran[i] = 'sisa';
  /* Bawaan: satu kolom sisa ditampilkan saja, tidak disembunyikan di balik "+1 lainnya". Tabel
     yang dideklarasikan mengikuti deklarasinya (lampiran menulis sisa tunggal dengan sengaja). */
  if (!ditulis && peran.filter((p) => p === 'sisa').length === 1) peran[peran.indexOf('sisa')] = 'ket';
  th.forEach((h, i) => { h.dataset.hpPeran = peran[i]; });
  const dua = peran.filter((p) => p !== 'aksi' && p !== 'aksi-bawah' && p !== 'no').length === 2 && peran.includes('judul') && peran.includes('nilai')
    && !t.dataset.hpPeran;
  t.dataset.hp = dua ? 'dua' : 'ringkas';
  return baris.map((r) => {
    let sisa = 0;
    const nilaiGanda = peran.filter((x) => x === 'nilai').length > 1;
    [...r.cells].forEach((sel, i) => {
      const p = peran[i] || 'sisa';
      sel.dataset.hp = p === 'aksi-menu' ? 'aksi' : p;
      if (p === 'aksi-menu') sel.dataset.hpMenu = '';
      const teks = sel.textContent.trim();
      if (p === 'sisa' && teks) sisa++;
      if ((p === 'ket' || p === 'sisa') && teks && (angka[i] || HP_ANGKA.test(teks))) sel.dataset.hpNama = '';
      /* Angka utama yang punya PASANGAN ("Debit|Kredit", "Masuk|Keluar") diberi nama kolomnya — dua-duanya positif,
         jadi tanpa nama arah uangnya hilang di HP (peninjau rilis; pemilik 3 Des 2026, "Nama kolom kecil di depan"). */
      if (p === 'nilai' && nilaiGanda && teks) sel.dataset.hpNama = '';
      /* Sel ket/nilai di daftar HP disambung SEBARIS (br disembunyikan, app.css). Dua potong yang tidak berspasi di
         batasnya menyatu: Qty dua barang "2<br>3" terbaca "Qty 23". Pemisah " · " disisipkan, tampil hanya di daftar HP
         (ditemukan saat memeriksa PAKET 22.9 dengan nota dua barang). */
      if (p === 'ket' || p === 'nilai') sel.querySelectorAll('br').forEach((br) => {
        const a = br.previousSibling, b = br.nextSibling;
        if (!a || !b || (a.nodeType === 1 && a.classList.contains('hp-sela'))) return;
        const ta = a.textContent, tb = b.textContent;
        if (!ta || !tb || /\s$/.test(ta) || /^\s/.test(tb)) return;
        const s = document.createElement('span');
        s.className = 'hp-sela';
        s.textContent = ' · ';
        br.before(s);
      });
    });
    if (adaNo) {
      const j = r.querySelector(':scope > td[data-hp="judul"]'), n = r.cells[0] ? r.cells[0].textContent.trim() : '';
      if (j && n) j.dataset.no = n;
    }
    return { r, sisa, sj: r.querySelector(':scope > td[data-hp="judul"]'), potong: 0 };
  });
}
function selesaiPeranHp(daftar) {
  daftar.forEach(({ r, sisa, sj, potong }) => {
    if (sj) bungkusNamaHp(sj, potong);
    satuTombolBaris(r);
    const aksi = r.querySelector(':scope > td[data-hp="aksi"]');
    if (aksi) ukurAksiHp(aksi);
    /* Baris yang SUDAH membuka dokumen tetap membuka dokumennya — rinciannya ada di sana. */
    const bisaKlik = r.classList.contains('baris-klik') || r.matches('[data-buka-sumber], [data-lapshift], [tabindex]');
    if (sisa >= 1 && !bisaKlik) r.dataset.hpLagi = '+' + sisa + ' lainnya';
    else delete r.dataset.hpLagi;
  });
}

/**
 * Pengawas yang menjalankan `rapikanTabel` pada apa pun yang baru digambar.
 *
 * Diletakkan di satu pengawas, bukan dipanggil di puluhan tempat `innerHTML`
 * diisi: yang dipanggil di puluhan tempat selalu terlupa di tempat yang
 * kedua puluh satu. Biayanya kecil — hanya simpul yang BARU ditambahkan yang
 * disisir, dan tabel yang sudah dirapikan ditandai supaya tidak disentuh lagi.
 */
/**
 * Ekspor laporan yang sedang tampil (Paket 5 butir 5.6, PAKET 11.3 / ADR-0649). Laporan menaruh PENANDA
 * `.sumber-unduh` (tombolUnduh) di hasilnya — bukan kartu lagi. Dari penanda itu dibangun:
 *  - menu ⋮ di `idSlot` (ujung kanan baris tab; CSS menampilkannya di HP, dan di Laporan Keuangan juga di
 *    lebar yang tidak memuat Ekspor sebaris dengan Periode/Cabang);
 *  - tombol Ekspor / Cetak A4 di `idBaris` (baris Periode/Cabang, > 620 px), bila diberikan.
 * Tidak ada penanda (atau wadahnya tersembunyi) = keduanya kosong.
 */
function segarkanUnduhHp(idHasil, idSlot, idBaris) {
  const slot = $(idSlot), hasil = $(idHasil), baris = idBaris ? $(idBaris) : null;
  if (!slot || !hasil) return;
  const k = hasil.classList.contains('sembunyi') ? null : hasil.querySelector('.sumber-unduh');
  let isi = '', tombol = '';
  if (k && k.dataset.unduh) {
    let par = {};
    try { par = JSON.parse(k.dataset.params || '{}'); } catch (_) { /* params selalu JSON dari tombolUnduh */ }
    isi = Admin.butirEkspor(k.dataset.unduh, par);
    tombol = Admin.tombolEkspor(k.dataset.unduh, par);
  } else if (k && k.dataset.unduhCetak === 'kerugian') {
    isi = `<button class="popover-item" role="menuitem" data-cetak-kerugian>${ikonAksi('cetak')}<span>Cetak A4</span></button>`;
    tombol = `<button type="button" class="tombol" id="btnCetakKerugian">${ikonAksi('cetak')}<span>Cetak A4</span></button>`;
  } else if (k && k.dataset.unduhCetak === 'tahunan') {
    /* PAKET 461: Ekspor Laporan Tahunan = dokumen A4 dari jawaban yang sama dengan layarnya. Sesudah angka
       Januari–Juli 2026 diisi, mengubahnya lewat ⋮ (butir 16). */
    const ubah = k.dataset.ubahIsi ? `<button class="popover-item" role="menuitem" data-lt-isi>${ikonAksi('ubah')}<span>Ubah angka Januari–Juli 2026</span></button>` : '';
    isi = `<button class="popover-item" role="menuitem" data-lt-cetak>${ikonAksi('cetak')}<span>Cetak A4</span></button>` + ubah;
    tombol = `<span class="ekspor"><button class="tombol kecil" data-ekspor-buka aria-haspopup="true" aria-expanded="false">${ikonAksi('ekspor')}Ekspor${ikonAksi('buka_menu')}</button>
      <div class="ekspor-menu" role="menu"><button role="menuitem" data-lt-cetak>Cetak A4<span>.pdf</span></button></div></span>` +
      (ubah ? Admin.menuTindakan({ id: 'menuLtIsi', idTombol: 'btnLtIsi', kunci: 'ltIsi', isi: ubah }) : '');
  }
  /* PAKET 20a (aturan 7), PAKET 21.12: di HP dan di kartu kerja yang lebih sempit dari 908 px (`bar-sempit`,
     pantauBarSempit) tombol sekunder kartu kerja (`sekunder-hp`, mis. Uji kebenaran) masuk ⋮ ini. */
  const kerja = slot.closest('.kartu-kerja');
  const sekunder = kerja ? [...kerja.querySelectorAll('.saring-baris .sekunder-hp[id]')].filter((b) => !b.classList.contains('sembunyi')) : [];
  if (sekunder.length) isi = sekunder.map((b) => `<button class="popover-item" role="menuitem" data-klik-id="${b.id}">${b.innerHTML}</button>`).join('') + isi;
  /* Digambar ulang hanya bila berubah: pengawasnya berbunyi di tiap perubahan hasil, dan butir Ekspor yang
     sedang terbuka tidak boleh tertutup sendiri karena hasilnya digambar ulang. */
  if (baris && baris.dataset.isi !== tombol) { baris.innerHTML = tombol; baris.dataset.isi = tombol; }
  const kunci = idSlot.replace('#', '');
  slot.innerHTML = isi ? Admin.menuTindakan({ id: 'menu' + kunci, idTombol: 'btn' + kunci, kunci, isi }) : '';
  /* Jalur tab berhenti sebelum ⋮ (CSS 5.6): tab AKTIF digeser masuk pandangan, supaya tidak terpotong di
     ujung jalur ("Laba Rug…", sesi diskusi, pencocokan Paket 5). Tanpa ⋮ jalurnya tidak bergeser. */
  const jalur = slot.parentElement && slot.parentElement.querySelector(':scope > .tab-modal');
  const akt = jalur && jalur.querySelector('button.aktif');
  if (isi && akt && jalur.scrollWidth > jalur.clientWidth) {
    const rj = jalur.getBoundingClientRect(), ra = akt.getBoundingClientRect();
    if (ra.right > rj.right) jalur.scrollLeft += Math.ceil(ra.right - rj.right) + 8;
    else if (ra.left < rj.left) jalur.scrollLeft -= Math.ceil(rj.left - ra.left) + 8;
  }
}

/**
 * PAKET 12.6 (tablet & PC, > 620 px): paragraf yang sama dipotong jadi SATU baris berakhiran "…" dengan
 * "Selengkapnya" di ujung kanan baris itu; diketuk = terbuka penuh dan tautannya jadi "Ringkas". Di sana
 * potongannya meluap MENDATAR (white-space: nowrap), jadi pemeriksanya membaca arah luapan dari gayanya.
 *
 * Paket 5 butir 5.3 (HP saja): `.petunjuk` yang berdiri di kartu atau bar dan lebih dari dua
 * baris dilipat jadi DUA baris + tombol "Selengkapnya". Pelipatnya CSS (hanya ≤ 620 px); di
 * sini hanya calon ditandai dan tombolnya dipasang bila teksnya MEMANG terpotong. Diukur lewat
 * ResizeObserver, bukan sekali saat digambar: layar yang digambar selagi tersembunyi baru punya
 * ukuran ketika ditampilkan, dan HP yang diputar/dilebarkan ke tablet harus melepas tombolnya.
 * Sesudah dibuka tetap terbuka sampai layarnya digambar ulang (simpul baru = terlipat lagi).
 * `.pesan` bukan `.petunjuk` — tidak pernah dilipat. Sel tabel, pop-up, popover, dan layar
 * Kasir tidak disentuh.
 *
 * PAKET 14.3 (ADR-0670): calon yang BERSAUDARA BERURUTAN di satu induk adalah SATU kelompok. Hanya
 * paragraf pertama (kepala, .petunjuk-lipat) yang diamati dan tampil saat terlipat; sisanya (ekor,
 * .petunjuk-ekor) disembunyikan — HANYA selama tombolnya ada (kepala kosong/tersembunyi = ekor tetap tampil, tidak
 * terkunci tanpa pembuka). Ekor diurutkan menurut DOM. Tombolnya satu, ada bila kepala terpotong ATAU kelompoknya
 * punya ekor; aria-controls diperbarui tiap pemeriksaan.
 * Terbuka di tablet/PC: tombol "Ringkas" pindah ke bawah paragraf terakhir. Layar Bantuan bukan calon —
 * ia dibuka untuk dibaca (pemilik 9 Des 2026: "1 A").
 */
const CALON_LIPAT = '.kartu > p.petunjuk, .kartu > div.petunjuk, .bar-alat > p.petunjuk, .catatan-lipat > p.petunjuk';
let _pengamatLipat = null;
function periksaLipat(p) {
  if (!p.isConnected) { _pengamatLipat.unobserve(p); return; }
  if (p.classList.contains('terbuka')) return;
  const n = p.nextElementSibling;
  let tombol = n && n.classList.contains('selengkapnya') ? n : null;
  const ekor = p._ekor = (p._ekor || []).filter((x) => x.isConnected);
  const datar = getComputedStyle(p).whiteSpace === 'nowrap';   /* PAKET 12.6: satu baris di > 620 px */
  const potong = p.clientHeight > 0 && (datar ? p.scrollWidth > p.clientWidth + 1 : p.scrollHeight > p.clientHeight + 1);
  const perlu = p.clientHeight > 0 && (potong || ekor.length > 0);
  if (perlu && !tombol) {
    p.insertAdjacentHTML('afterend', '<button type="button" class="selengkapnya" aria-expanded="false">Selengkapnya</button>');
    tombol = p.nextElementSibling;
  } else if (!perlu && tombol) { tombol.remove(); tombol = null; }
  /* PAKET 14.3: ekor tersembunyi hanya bila ada tombol untuk membukanya. */
  ekor.forEach((x) => { x.hidden = !!tombol; });
  if (tombol) tombol.setAttribute('aria-controls', [p, ...ekor].map((x) => x.id || (x.id = 'petunjuk-' + (++_nomorPetunjuk))).join(' '));
}
let _nomorPetunjuk = 0;
/* Saudara sebelumnya, melompati tombol "Selengkapnya" milik kelompok itu sendiri. */
function _petunjukSebelum(p) {
  let s = p.previousElementSibling;
  if (s && s.classList.contains('selengkapnya')) s = s.previousElementSibling;
  return s;
}
function lipatPetunjuk(akar) {
  if (!akar || akar.nodeType !== 1 || typeof ResizeObserver !== 'function') return;
  const calon = akar.matches(CALON_LIPAT) ? [akar] : akar.querySelectorAll(CALON_LIPAT);
  calon.forEach((p) => {
    if (p.classList.contains('petunjuk-lipat') || p.classList.contains('petunjuk-ekor')
        || p.classList.contains('petunjuk-tentang')
        || p.closest('.modal, td, th, .popover-akun, .layar.kasir, #layarBantuan')) return;
    const sblm = _petunjukSebelum(p);
    const kepala = sblm && (sblm.classList.contains('petunjuk-lipat') ? sblm : sblm._kepala);
    /* Petunjuk yang memuat KENDALI (tombol/isian, mis. "Salin alamat" di Absensi) tidak pernah jadi ekor: kendali
       yang tersembunyi di balik "Selengkapnya" tidak bisa ditemukan. Ia tetap berdiri sendiri seperti sebelum 14.3. */
    const berkendali = !!p.querySelector('button, input, select, textarea');
    if (kepala && kepala.parentElement === p.parentElement && !berkendali) {   /* ekor kelompok yang sudah ada */
      p.classList.add('petunjuk-ekor');
      p._kepala = kepala;
      (kepala._ekor = kepala._ekor || []).push(p);
      kepala._ekor.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      if (_pengamatLipat) periksaLipat(kepala);
      return;
    }
    /* PAKET 22 (ADR-0608): petunjuk berkendali juga tidak dilipat SENDIRI — alasannya sama (kendalinya bisa tersembunyi
       di baris yang terpotong), dan sejak tombol ikon sebaris berkotak 40 px (22.3, margin −10 px) kotaknya menjulur di
       bawah baris: paragraf alamat Absensi yang utuh dua baris terbaca "terpotong" dan mendapat Selengkapnya kedua. */
    if (berkendali) return;
    p.classList.add('petunjuk-lipat');
    /* PAKET 429.9: periksaLipat menyisipkan/membuang "Selengkapnya" dan menyembunyikan ekor — mengubah ukuran yang
       diamati DI DALAM callback melahirkan "ResizeObserver loop" (99+ di Error aplikasi). Ditunda ke bingkai
       berikutnya seperti _pengamatBarSempit; pemeriksaan PERTAMA tetap sinkron di bawah supaya tidak berkedip. */
    if (!_pengamatLipat) _pengamatLipat = new ResizeObserver((es) => requestAnimationFrame(() => es.forEach((e) => periksaLipat(e.target))));
    _pengamatLipat.observe(p);
    periksaLipat(p);
  });
}

/**
 * FILTER HP (Paket 5 butir 5.4): tombol .tombol-filter-hp membuka/menutup panel saringannya di
 * bawah bar (bukan pop-up — hasilnya tetap terlihat). Lencananya = jumlah saringan di panel yang
 * tidak di nilai bawaan (`data-bawaan`). Keadaan buka diingat per panel selama aplikasi hidup:
 * layar yang menggambar ulang bar sesudah saringan diganti tidak menutup panelnya.
 */
const _filterHpBuka = new Set();
function segarkanFilterHp(akar) {
  if (!akar || akar.nodeType !== 1) return;
  const daftar = akar.matches('.tombol-filter-hp') ? [akar] : akar.querySelectorAll('.tombol-filter-hp');
  daftar.forEach((b) => {
    const panel = document.getElementById(b.getAttribute('aria-controls'));
    if (!panel) return;
    const aktif = [...panel.querySelectorAll('select[data-bawaan]')].filter((s) => s.value !== s.dataset.bawaan).length;
    const l = b.querySelector('.lencana-filter');
    if (l) { l.textContent = aktif; l.hidden = !aktif; }
    b.setAttribute('aria-label', aktif ? 'Filter — ' + aktif + ' aktif' : 'Filter');
    const buka = _filterHpBuka.has(panel.id);
    b.setAttribute('aria-expanded', buka ? 'true' : 'false');
    const bar = b.closest('.bar-alat');
    if (bar) bar.classList.toggle('filter-buka', buka);
  });
}
/* Teks bantu kotak cari versi HP (Paket 5 butir 5.8): `data-ph-hp` dipakai ≤ 620 px, teks
   panjang aslinya di tablet/PC. Ditukar saat digambar dan saat lebar layar melintasi 620. */
const _hpSempit = window.matchMedia ? window.matchMedia('(max-width: 620px)') : { matches: false };
function tukarTeksCariHp(akar) {
  if (!akar || akar.nodeType !== 1) return;
  const daftar = akar.matches('[data-ph-hp]') ? [akar] : akar.querySelectorAll('[data-ph-hp]');
  daftar.forEach((el) => {
    if (!el.dataset.phLebar) el.dataset.phLebar = el.placeholder;
    el.placeholder = _hpSempit.matches ? el.dataset.phHp : el.dataset.phLebar;
  });
}
function pasangFilterHp() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.tombol-filter-hp');
    if (!b) return;
    const id = b.getAttribute('aria-controls');
    if (_filterHpBuka.has(id)) _filterHpBuka.delete(id); else _filterHpBuka.add(id);
    segarkanFilterHp(b);
  });
  document.addEventListener('change', (e) => {
    const p = e.target.closest('.panel-filter-hp');
    if (p) document.querySelectorAll(`.tombol-filter-hp[aria-controls="${p.id}"]`).forEach(segarkanFilterHp);
  });
  if (_hpSempit.addEventListener) _hpSempit.addEventListener('change', () => tukarTeksCariHp(document.body));
}

/**
 * DASHBOARD DILIPAT DI HP (Paket 5 butir 5.7, pemilik: "Ikut, mock dulu", lalu "Diingat per HP").
 * Setiap .kartu-dash / .kartu-cab Dashboard bisa dilipat: judulnya (h4) jadi tombol buka/tutup
 * selebar kartu. Kartu yang tertutup tetap menampilkan judul + lencana ringkasnya (".ringkas-dash",
 * atau lencana kuning/merah di isinya; maks. 3) — "2 menunggu", "1 selisih" terbaca tanpa membuka.
 * Bawaan: semua kartu lipat tertutup — Cabang sekilas, yang dulu terbuka, kini bagian kartu cabang bergambar
 * toko yang tidak dilipat (ADR-0735). Buka/tutup DIINGAT per perangkat (localStorage; gagal =
 * bawaan). Hanya tampilan: data tetap satu panggilan `monitor`. Strip peringatan dan KPI bukan
 * kartu lipat. Tablet/PC: semua kartu terbuka, judul bukan tombol (atributnya dilepas).
 */
const KUNCI_LIPAT_DASH = 'possk-dash-lipat';
const TERBUKA_BAWAAN_DASH = [];
function bacaLipatDash() {
  try { return JSON.parse(localStorage.getItem(KUNCI_LIPAT_DASH) || '{}') || {}; } catch (_) { return {}; }
}
function tulisLipatDash(id, buka) {
  try { const s = bacaLipatDash(); s[id] = buka; localStorage.setItem(KUNCI_LIPAT_DASH, JSON.stringify(s)); } catch (_) { /* bawaan saja */ }
}
function kartuDashTerbuka(id) {
  const s = bacaLipatDash();
  return Object.prototype.hasOwnProperty.call(s, id) ? !!s[id] : TERBUKA_BAWAAN_DASH.includes(id);
}
function lipatKartuDash(akar) {
  if (!akar || akar.nodeType !== 1) return;
  const daftar = akar.matches('#layarDashboard :is(.kartu-dash, .kartu-cab)') ? [akar]
    : akar.querySelectorAll('#layarDashboard :is(.kartu-dash, .kartu-cab)');
  daftar.forEach((k) => {
    const h = k.querySelector(':scope > h4');
    if (!h) return;
    const id = k.id || (h.firstChild && h.firstChild.textContent.trim()) || '';
    k.dataset.lipat = id;
    /* Lencana ringkas kartu tertutup — disalin dari isinya, bukan dihitung ulang. */
    const asal = k.querySelector('.ringkas-dash') ? [...k.querySelectorAll('.ringkas-dash .lencana')]
      : [...k.querySelectorAll('.lencana.kuning, .lencana.merah')].filter((l) => !l.closest('h4'));
    let r = k.querySelector(':scope > .ringkas-lipat');
    if (!r) { h.insertAdjacentHTML('afterend', '<div class="ringkas-lipat"></div>'); r = k.querySelector(':scope > .ringkas-lipat'); }
    r.innerHTML = asal.slice(0, 3).map((l) => l.outerHTML).join('');
    terapkanLipatDash(k);
  });
}
function terapkanLipatDash(k) {
  const h = k.querySelector(':scope > h4');
  if (!h) return;
  const hp = _hpSempit.matches, buka = !hp || kartuDashTerbuka(k.dataset.lipat);
  k.classList.toggle('terlipat', !buka);
  if (hp) { h.setAttribute('role', 'button'); h.tabIndex = 0; h.setAttribute('aria-expanded', buka ? 'true' : 'false'); }
  else { h.removeAttribute('role'); h.removeAttribute('tabindex'); h.removeAttribute('aria-expanded'); }
}
function pasangLipatDash() {
  const ganti = (e) => {
    const h = e.target.closest('#layarDashboard :is(.kartu-dash, .kartu-cab) > h4');
    if (!h || !_hpSempit.matches || e.target.closest('button, a, select, input, .seg')) return;
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    if (e.type === 'keydown') e.preventDefault();
    const k = h.parentElement;
    tulisLipatDash(k.dataset.lipat, k.classList.contains('terlipat'));
    terapkanLipatDash(k);
  };
  document.addEventListener('click', ganti);
  document.addEventListener('keydown', ganti);
  if (_hpSempit.addEventListener) _hpSempit.addEventListener('change', () =>
    document.querySelectorAll('#layarDashboard [data-lipat]').forEach(terapkanLipatDash));
}

/* Tombol baris di HP diletakkan mutlak di kanan; barisnya memberi ruang selebar tombol itu
   (--lebar-aksi). Diukur ResizeObserver: tombol berteks ("Terima bayar") jauh lebih lebar dari ⋮,
   dan baris yang digambar selagi layarnya tersembunyi baru punya ukuran saat ditampilkan.
   PAKET 438: penerapannya DITUNDA ke bingkai berikutnya, seperti _pengamatLipat dan _pengamatBarSempit.
   Menulis --lebar-aksi di dalam callback mengubah padding baris → judul patah satu baris lagi → tinggi
   sel aksi (top:0; bottom:0) berubah → pengamat terpicu lagi di bingkai yang sama = galat
   "ResizeObserver loop" (iPhone 440×956, Pembelian lalu Produksi). Bawaan CSS 36px = lebar ⋮, jadi
   bingkai pertama sudah benar untuk hampir semua baris; nilainya hanya ditulis bila berubah. */
let _pengamatAksi = null;
/* PAKET 452 (sisiran pola yang sama): semua lebar DIBACA dulu, baru ditulis. Dulu tiap baris membaca lebar sel
   aksinya lalu menulis --lebar-aksi; penulisan itu memaksa hitung ulang gaya pada pembacaan baris berikutnya —
   100 baris = 100 hitung ulang di tiap gambar ulang tabel (ditemukan uji-hitung-ulang, bukan oleh paketnya). */
function _terapkanLebarAksi(daftar) {
  const ukur = [];
  for (const td of daftar) {
    const tr = td.parentElement;
    if (!td.isConnected || !tr) { _pengamatAksi.unobserve(td); continue; }
    ukur.push([tr, Math.ceil(td.getBoundingClientRect().width)]);
  }
  for (const [tr, w] of ukur) if (w > 0 && tr.style.getPropertyValue('--lebar-aksi') !== w + 'px') tr.style.setProperty('--lebar-aksi', w + 'px');
}
function ukurAksiHp(sel) {
  if (typeof ResizeObserver !== 'function') return;
  if (!_pengamatAksi) _pengamatAksi = new ResizeObserver((es) => requestAnimationFrame(() => _terapkanLebarAksi(es.map((e) => e.target))));
  _pengamatAksi.observe(sel);
}

/* SATU TOMBOL PER BARIS (Paket 5 butir 5.1 di HP; PAKET 21.11 di SEMUA lebar — pemilik 13 Des 2026,
   "dimasukkan ke titik 3 semua aja"): tombol di sel aksi baris masuk ⋮, juga bila tombolnya hanya satu;
   baris yang belum punya ⋮ dibuatkan satu. Tombol aslinya tetap di tempat (disembunyikan CSS) dan butir
   menunya meneruskan ketukan kepadanya, jadi penangannya tidak perlu tahu ia dipanggil dari mana — dan
   tabel yang menggambar tombolnya sendiri ikut tanpa disunting satu per satu. Yang TETAP TERLIHAT (pemilik):
   tombol ikon Pengguna/Peran (`data-tetap-terlihat`), Setujui/Tolak antrean persetujuan di HP (.r6-hp), dan
   Label stiker Produk di PC/tablet (`data-tetap-pc`);
   layar Kasir tidak memakai tabel bergulir, jadi tidak tersentuh. Titik ⋮ jadi merah bila yang masuk
   termasuk tombol bahaya (Hapus/Batal), seperti aturan warna menuTindakan. */
function satuTombolBaris(r) {
  const sel = r.querySelector(':scope > td[data-hp="aksi"]');
  if (!sel || typeof Admin === 'undefined' || !Admin.menuTindakan) return;   /* const Admin tidak menempel di window */
  const tombol = [...sel.querySelectorAll('button.tombol, a.tombol')]
    .filter((b) => !b.closest('.menu-lain, .r6-hp') && !b.hasAttribute('data-tetap-terlihat'));
  if (!tombol.length) return;
  if (!sel.querySelector('.menu-lain') && tombol.some((b) => !b.hasAttribute('data-tetap-pc'))) {
    const k = 'tbm' + Math.random().toString(36).slice(2, 9);
    sel.insertAdjacentHTML('beforeend', Admin.menuTindakan({ id: 'menu' + k, idTombol: 'btn' + k, kunci: 'baris-satu', baris: true, isi: ' ' }));
    const m = sel.querySelector('.menu-lain .popover-menu');
    if (m) m.innerHTML = '';
  }
  const menu = sel.querySelector('.menu-lain .popover-menu');
  if (!menu || menu.querySelector('[data-teruskan]')) return;
  /* data-tetap-pc (Label stiker Produk): di PC/tablet tetap tombol ikon yang memajang jumlah lembarnya
     (ADR-0418, 0423) — memasukkannya ke ⋮ menyembunyikan angka itu; di HP ia masuk ⋮ seperti Paket 5. */
  menu.insertAdjacentHTML('afterbegin', tombol.map((b, k) => {
    const pc = b.hasAttribute('data-tetap-pc');
    b.dataset.asalTombol = String(k);
    b.classList.add(pc ? 'dalam-menu-hp' : 'dalam-menu');
    /* Nama butir = label tombolnya (span tombolBaris: 'Foto', 'Batalkan'), sama dengan butir aksiBaris di baris
       sebelahnya — bukan title-nya ('Lihat foto absen'). Tombol ikon-saja (tanpa span) memakai aria-label. */
    const lbl = b.querySelector(':scope > span');
    const nama = (lbl && lbl.textContent.trim()) || b.getAttribute('aria-label') || b.title || b.textContent.trim();
    const ikon = b.querySelector('svg');
    return `<button type="button" class="popover-item${b.classList.contains('bahaya') ? ' bahaya' : ''}${pc ? ' hanya-hp' : ''}" role="menuitem" data-teruskan="${k}">${
      ikon ? ikon.outerHTML : ''}<span>${esc(nama)}</span></button>`;
  }).join(''));
  const pemicu = sel.querySelector('.menu-lain > [aria-controls]');
  if (pemicu && tombol.some((b) => b.classList.contains('bahaya')) && !/tanda-/.test(pemicu.className)) {
    const kata = 'Tindakan lain — termasuk Hapus atau Batal';
    pemicu.classList.add('tanda-bahaya');
    pemicu.setAttribute('aria-label', kata);
    pemicu.title = kata;
  }
}

/* Ketuk baris ringkas di HP: kolom sisa dibuka/ditutup di tempat (Paket 5 butir 5.1). Tombol,
   tautan, isian, dan menu ⋮ di dalam baris tetap menjalankan dirinya sendiri. */
function pasangBukaBarisHp() {
  document.addEventListener('click', (e) => {
    const terus = e.target.closest('[data-teruskan]');
    if (terus) {
      const asal = terus.closest('tr') && terus.closest('tr').querySelector(`[data-asal-tombol="${terus.dataset.teruskan}"]`);
      if (asal) setTimeout(() => asal.click(), 0);
      return;
    }
    const tr = e.target.closest('tr[data-hp-lagi]');
    if (!tr || !window.matchMedia('(max-width: 620px)').matches) return;
    if (e.target.closest('button, a, select, input, textarea, label, .menu-lain')) return;
    tr.classList.toggle('hp-buka');
    tr.setAttribute('aria-expanded', tr.classList.contains('hp-buka') ? 'true' : 'false');
  });
}

/** PAKET 21.12: kartu kerja yang lebih sempit dari AMBANG_BAR_SEMPIT (atau `data-ambang-sempit`-nya) memindahkan tombol sekundernya ke ⋮ (CSS
 *  `.kartu-kerja.bar-sempit`). Diukur dari LEBAR KARTU — sidebar terbuka atau terlipat mengubahnya tanpa layar
 *  berubah ukuran. Kelasnya dipasang di bingkai BERIKUTNYA (requestAnimationFrame): memasangnya di dalam panggilan
 *  pengamat mengubah tinggi kartu yang sama dan peramban melaporkan "ResizeObserver loop" sebagai galat. */
const AMBANG_BAR_SEMPIT = 908;
const _pengamatBarSempit = typeof ResizeObserver === 'function'
  ? new ResizeObserver((es) => requestAnimationFrame(() => es.forEach((e) => {
    const k = e.target;
    if (k.offsetParent === null) return;   // layar tersembunyi: ukurannya 0, diukur lagi saat tampil
    k.classList.toggle('bar-sempit', k.getBoundingClientRect().width < (Number(k.dataset.ambangSempit) || AMBANG_BAR_SEMPIT));
  }))) : null;

function pasangPengawasUnduhHp() {
  [['#hasilKeuangan', '#keuUnduhHp', '#keuEkspor'], ['#hasilJurnal', '#jrnUnduhHp']].forEach(([h, s, b]) => {
    const el = $(h);
    if (!el) return;
    new MutationObserver(() => segarkanUnduhHp(h, s, b))
      .observe(el, { childList: true, attributes: true, attributeFilter: ['class'] });
    /* Slot Jurnal ada DI DALAM kartu kerjanya; slot Laporan Keuangan di baris tab, kartunya membungkus hasil. */
    const kerja = ($(s) && $(s).closest('.kartu-kerja')) || el.closest('.kartu-kerja');
    if (kerja && _pengamatBarSempit) _pengamatBarSempit.observe(kerja);
  });
}

function pasangPengawasTabel() {
  rapikanTabel(document.body);
  rapikanTanggal(document.body);
  rapikanTabelUang(document.body);
  rapikanSelTanggal(document.body);
  lipatPetunjuk(document.body);
  segarkanFilterHp(document.body);
  tukarTeksCariHp(document.body);
  rapikanIsian(document.body);
  new MutationObserver((daftarUbah) => {
    /* PAKET 452.2: tabel dari SEMUA simpul yang datang bersamaan dirapikan bersama — 13 tabel Laporan Penjualan ›
       Per produk datang sebagai 13 simpul; dirapikan satu per satu, lipat kolomnya dihitung 13 putaran. */
    const baru = [];
    for (const u of daftarUbah) for (const n of u.addedNodes) baru.push(n);
    rapikanTabel(baru);
    for (const n of baru) {
      rapikanTanggal(n);
      rapikanTabelUang(n);
      rapikanSelTanggal(n);
      lipatPetunjuk(n);
      segarkanFilterHp(n);
      tukarTeksCariHp(n);
      lipatKartuDash(n);
      rapikanIsian(n);
    }
  }).observe(document.body, { childList: true, subtree: true });
  /* Paket 5 (HP ringkas): ⋮ unduh (5.6) dan ketuk baris ringkas (5.1). */
  pasangPengawasUnduhHp();
  pasangBukaBarisHp();
  pasangFilterHp();
  pasangLipatDash();
  /* "Selengkapnya" (Paket 5 butir 5.3): membuka petunjuk di atasnya. HP: tombolnya hilang (tidak berubah).
     Tablet & PC (PAKET 12.6): tombolnya jadi "Ringkas", diketuk lagi = kembali satu baris. */
  document.addEventListener('click', (e) => {
    /* "Muat ulang" Jejak audit memakai rupa tautan yang sama, tetapi bukan pembuka "Tentang" (peninjau-rilis). */
    const t = e.target.closest('.tautan-tentang:not([data-audit-muat-ulang]):not([data-lt])');
    const k = t && t.closest('.kartu-kerja');
    if (k) t.setAttribute('aria-expanded', String(k.classList.toggle('tentang-buka')));
    const ganti = e.target.closest('[data-klik-id]');
    if (ganti && !document.body.classList.contains('tunggu')) { const asli = document.getElementById(ganti.dataset.klikId); if (asli) asli.click(); }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.selengkapnya');
    if (!b) return;
    /* PAKET 14.3: tombolnya di bawah kepala (terlipat) atau di bawah ekor terakhir (terbuka). */
    const sblm = b.previousElementSibling;
    const p = sblm && (sblm._kepala || sblm);
    const ekor = (p && p._ekor) || [];
    if (window.matchMedia('(max-width: 620px)').matches) {
      if (p) p.classList.add('terbuka');
      ekor.forEach((x) => { x.hidden = false; });
      b.remove();
      return;
    }
    const buka = !!p && p.classList.toggle('terbuka');
    ekor.forEach((x) => { x.hidden = !buka; });
    if (ekor.length) (buka ? ekor[ekor.length - 1] : p).after(b);
    b.textContent = buka ? 'Ringkas' : 'Selengkapnya';
    b.setAttribute('aria-expanded', buka ? 'true' : 'false');
  });
}

/**
 * SEL TANGGAL TIDAK DIPATAH (bagian 266). Waktu tanggal layar DD-MM-YYYY,
 * peramban boleh memotong baris SESUDAH tanda hubung: kolom sempit menulis
 * "17-09-" lalu "2026" di baris berikutnya — garis miring dulu tidak pernah
 * dipotong. Sel yang isinya SEMATA tanggal (atau tanggal + jam) diberi
 * `sel-tgl` (nowrap). Satu pengawas seperti rapikanTabelUang, bukan puluhan
 * tempat tabel digambar. Sejak bagian 342 layar DD/MM/YY; kedua bentuk tetap
 * dikenali — nowrap tidak merugikan sel bergaris miring.
 */
const POLA_SEL_TGL = /^\d{2}[-/]\d{2}[-/](?:\d{2}|\d{4})(?: \d{2}:\d{2}(?::\d{2})?)?$/;
function rapikanSelTanggal(akar) {
  if (!akar || akar.nodeType !== 1) return;
  const sel = akar.tagName === 'TD' ? [akar] : akar.querySelectorAll ? akar.querySelectorAll('td') : [];
  for (const td of sel) {
    if (!td.classList.contains('sel-tgl') && POLA_SEL_TGL.test(td.textContent.trim())) td.classList.add('sel-tgl');
  }
}

/**
 * TABEL UANG: "Rp" keluar dari sel, satuannya naik ke judul (bagian 262).
 *
 * Aturan pemilik 21 Sep 2026 (bagian 214) dipasang kartu per kartu, dan 24
 * tabel di 17 layar terlewat — termasuk Laporan pulsa yang diubah sesudahnya.
 * Diukur 25 Sep 2026 dengan penyapu. Seperti rapikanTabel: satu pengawas,
 * bukan puluhan tempat innerHTML yang pasti ada yang terlupa.
 *
 * Tabel ber-Rp di SEL (td) → kelas `tabel-uang` (Rp disembunyikan, angka
 * lurus — kepala tabel TIDAK diubah, beda dengan kartu laporan-uang), dan
 * TANPA keterangan "dalam Rupiah" sejak bagian 440 — pemilik 23 Okt 2026:
 * "eliminasi kalimat dalam rupiah itu, disemua layar. karena sudah pasti rupiah
 * tanpa keterangan skalipun". Layar Kasir tidak disentuh (aturan tetap).
 */
function rapikanTabelUang(akar) {
  if (!akar || !akar.querySelectorAll) return;
  const daftar = akar.tagName === 'TABLE' ? [akar] : [...akar.querySelectorAll('table')];
  for (const t of daftar) {
    if (t.classList.contains('tabel-uang') || t.closest('#layarKasir, .laporan-uang')) continue;
    if (!t.querySelector('td .rp')) continue;
    t.classList.add('tabel-uang');
  }
}

/* ==================== KOLOM TANGGAL: DD/MM/YY, PILIH-SAJA ====================
 *
 * Keluhan pemilik, 2 Sep 2026: "input date kok masih mm/dd/yyyy … saya orang
 * indonesia binggung jika melihat tampilan mm/dd/yyyy."
 *
 * Sebabnya BUKAN aplikasi ini. Chrome menggambar `input[type=date]` menurut
 * BAHASA PERAMBAN — bukan `lang` dokumen, bukan `lang` elemennya. Ketiganya
 * sudah diuji satu per satu, dan Chrome berbahasa Inggris tetap menggambar
 * mm/dd/yyyy pada ketiganya.
 *
 * Menyusun ulang ruasnya lewat CSS (`order` pada
 * `::-webkit-datetime-edit-*-field`) MEMANG mengubah rupanya — dan itu jebakan
 * yang hampir saya kirim. Urutan PENGETIKAN tidak ikut berpindah: layarnya
 * menyorot ruas "dd" sementara angka yang diketik masuk ke ruas bulan.
 * Terbukti: mengetik 25 12 2026 menghasilkan nilai `122026-02-05`. Tanggal yang
 * salah diam-diam jauh lebih mahal daripada tanggal yang urutannya asing.
 *
 * Jadi kolomnya diganti: satu kotak teks biasa yang MENAMPILKAN tanggalnya
 * dalam urutan Indonesia, dengan pemilih tanggal BAWAAN lewat `showPicker()`.
 * Sejak bagian 342 kotak itu PILIH-SAJA — lihat rapikanTanggal().
 *
 * Yang TIDAK berubah, dan inilah kenapa cara ini dipilih:
 *   - Elemen `input[type=date]` aslinya TETAP ADA di DOM, dengan id yang sama.
 *     Seluruh kode yang membaca `$('#lapDari').value` tidak perlu tahu apa pun.
 *   - Nilainya tetap `yyyy-MM-dd`, format yang dibaca server.
 *   - Menyetel `.value` dari kode (tombol rentang cepat, misalnya) ikut
 *     memperbarui tampilannya — lihat pembungkus properti di bawah.
 */

/** `yyyy-MM-dd` -> `DD/MM/YY` (standar layar, bagian 342); nilai tak dikenal jadi string kosong. */
function _isoKeRupa(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : '';
}

/**
 * PILIH-SAJA (bagian 342). Pemilik 5 Okt 2026: kotak tanggal "pilih-saja lewat
 * kalender". Kotaknya tidak bisa diketik: diketuk, diklik, atau Enter / Spasi /
 * panah bawah langsung membuka pemilih tanggal bawaan, dan pemilih itu menulis
 * ISO ke elemen aslinya.
 *
 * Sebabnya tahun DUA angka. Kotak yang diketik tidak bisa tahu apakah "051020"
 * sudah selesai (05/10/2020) atau orangnya masih akan mengetik "26" — dan
 * layar yang keburu memuat data tahun 2020 lebih buruk daripada tidak bisa
 * mengetik. Kalender selalu menyerahkan tanggal yang lengkap dan nyata (31/02
 * tidak bisa dipilih), jadi pemeriksa ketikan yang dulu ada di sini ikut dibuang.
 */
function rapikanTanggal(akar) {
  if (!akar || akar.nodeType !== 1) return;
  const daftar = [];
  if (akar.matches && akar.matches('input[type="date"]:not([data-tgl])')) daftar.push(akar);
  if (akar.querySelectorAll) daftar.push(...akar.querySelectorAll('input[type="date"]:not([data-tgl])'));

  for (const asli of daftar) {
    asli.dataset.tgl = '1';

    const bungkus = document.createElement('span');
    bungkus.className = 'kolom-tgl';
    /* Ukuran tetap (v1.181) menempel pada kolom yang TERLIHAT, yaitu pembungkus
       ini — input aslinya tersembunyi di dalamnya. */
    if (asli.classList.contains('kendali-tetap')) bungkus.classList.add('kendali-tetap');
    asli.parentNode.insertBefore(bungkus, asli);
    bungkus.appendChild(asli);

    const rupa = document.createElement('input');
    rupa.type = 'text';
    rupa.className = 'tgl-rupa';
    rupa.readOnly = true;
    rupa.inputMode = 'none';       // tidak memanggil papan ketik di HP
    rupa.placeholder = 'dd/mm/yy';
    rupa.autocomplete = 'off';
    /* Label yang menunjuk kolom aslinya harus tetap menunjuk sesuatu yang bisa
       difokuskan — dan yang dilihat orang sekarang kotak inilah. */
    if (asli.id) rupa.setAttribute('aria-labelledby', asli.id + '_lbl');
    rupa.setAttribute('aria-label', (asli.getAttribute('aria-label') || 'Tanggal') + ' — tekan untuk memilih di kalender');
    rupa.value = _isoKeRupa(asli.value);
    if (asli.disabled) rupa.disabled = true;
    /* PAKET 461 butir 18: kotak tanggal yang dibekukan atau dicairkan BELAKANGAN (Tanggal faktur pajak, PKP sejak)
       ikut tampil beku atau aktif. Dulu hanya dibaca sekali saat dipasang, jadi kotaknya tetap tampak beku. */
    if (typeof MutationObserver === 'function') {
      new MutationObserver(() => { rupa.disabled = asli.disabled; }).observe(asli, { attributes: true, attributeFilter: ['disabled'] });
    }
    bungkus.appendChild(rupa);

    const tombol = document.createElement('button');
    tombol.type = 'button';
    tombol.className = 'tgl-pilih';
    tombol.tabIndex = -1;          // kotak teksnya yang di jalur papan ketik
    tombol.setAttribute('aria-label', 'Buka pemilih tanggal');
    bungkus.appendChild(tombol);

    const bukaPemilih = () => {
      if (asli.disabled) return;
      try { asli.showPicker(); }
      catch (e) { asli.focus(); asli.click(); }
    };
    tombol.addEventListener('click', bukaPemilih);
    rupa.addEventListener('click', bukaPemilih);
    rupa.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); bukaPemilih(); }
    });

    /* Pemilih bawaan menulis ke elemen aslinya; tampilannya menyusul dari sini. */
    asli.addEventListener('change', () => { rupa.value = _isoKeRupa(asli.value); });

    /* Kode lain menyetel `.value` langsung (tombol rentang cepat, pemuatan
       layar). Penyetelan properti tidak membangkitkan event apa pun, jadi
       satu-satunya cara tampilannya ikut adalah menumpangi properti itu.
       Pembacaan diteruskan apa adanya ke pengakses bawaannya — tidak ada
       perilaku yang berubah, hanya bertambah. */
    const asal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    Object.defineProperty(asli, 'value', {
      configurable: true,
      get() { return asal.get.call(this); },
      set(v) { asal.set.call(this, v); rupa.value = _isoKeRupa(asal.get.call(this)); }
    });
  }
}

/**
 * Roda tetikus tidak boleh mengubah isi kolom angka.
 *
 * Peramban memperlakukan `<input type="number">` yang sedang FOKUS sebagai
 * pengatur: menggulir halaman dengan penunjuk di atasnya menaik-turunkan
 * angkanya, terus-menerus, tanpa satu pun tanda bahwa nilainya berubah.
 * Dilaporkan pemilik 6 Sep 2026: "number steppernya suka ngaco angkanya jalan
 * terus".
 *
 * Akibatnya bukan cuma menjengkelkan. Kolom `isi` pada baris pembelian
 * menentukan berapa satuan dasar per satuan beli; angka yang bergeser diam-diam
 * di sana MENGALIKAN stok yang masuk dan MEMBAGI harga modalnya.
 *
 * Yang dilakukan MELEPAS FOKUS, bukan `preventDefault()`. Menahan kejadiannya
 * ikut menahan gulir halamannya — orang lalu mengira layarnya macet, dan itu
 * menukar satu masalah dengan masalah lain. Dengan melepas fokus, halaman tetap
 * bergulir seperti biasa dan angkanya berhenti berubah.
 *
 * Pendengarnya `passive`: ia memang tidak pernah membatalkan apa pun, dan
 * memberitahukannya membuat peramban tidak perlu menunggu keputusan kita
 * sebelum menggulir.
 */
function pasangPenjagaRoda() {
  document.addEventListener('wheel', (e) => {
    const el = e.target;
    if (el && el.tagName === 'INPUT' && el.type === 'number' && el === document.activeElement) {
      el.blur();
    }
  }, { passive: true });
}

function pasangPenandaSibuk() {
  const garis = $('#garisMuat');
  const terkunci = new Set();

  const lepas = () => {
    terkunci.forEach(b => {
      b.classList.remove('sibuk');
      // Jangan hidupkan tombol yang memang dimatikan oleh penangannya sendiri
      // (mis. Selesaikan saat uang kurang). Tandanya: dikunci oleh kita.
      if (b.dataset.kunciOtomatis === '1') { b.disabled = false; delete b.dataset.kunciOtomatis; }
    });
    terkunci.clear();
  };

  /* Penandanya tidak dipadamkan seketika saat penghitung menyentuh nol.
     Satu tindakan sering berupa RANTAI beberapa permintaan — simpan, lalu tarik
     master, lalu muat ulang layar. Di antara dua permintaan penghitungnya sempat
     nol sesaat, dan tanpa jeda ini penandanya berkedip lalu tombolnya terbuka
     kembali di tengah operasi yang belum selesai. Kedipan itu yang terbaca
     sebagai "loading-nya berhenti, seperti tidak ada kejadian".

     Jedanya pendek — cukup menutup celah antar permintaan, tidak sampai membuat
     penandanya terasa menggantung setelah pekerjaannya benar-benar selesai. */
  const JEDA_PADAM = 220;
  let padamNanti = null;

  document.addEventListener('api:sibuk', (e) => {
    if (e.detail.jumlah > 0) {
      clearTimeout(padamNanti); padamNanti = null;
      if (garis) garis.classList.add('jalan');
      return;
    }
    clearTimeout(padamNanti);
    padamNanti = setTimeout(() => {
      padamNanti = null;
      if (garis) garis.classList.remove('jalan');
      lepas();
    }, JEDA_PADAM);
  });

  /* Dibaca sebagai angka dengan tegas. Kalau nilainya bukan angka — API
     diganti, modul dimuat sebagian, atau versi lama tersisa di cache — maka
     `undefined <= undefined` bernilai false dan SETIAP tombol akan terkunci
     selamanya. Kegagalan penanda muat tidak boleh melumpuhkan aplikasinya. */
  const jumlahSibuk = () => Number(API && API.sibuk) || 0;

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || b.classList.contains('sibuk')) return;
    const sebelum = jumlahSibuk();
    // Diperiksa setelah penangannya sempat jalan; kalau tidak ada permintaan
    // yang lahir dari klik ini, tombolnya dibiarkan apa adanya.
    setTimeout(() => {
      if (jumlahSibuk() <= sebelum || !b.isConnected) return;
      b.classList.add('sibuk');
      if (!b.disabled) { b.disabled = true; b.dataset.kunciOtomatis = '1'; }
      terkunci.add(b);
      pasangTunggu();
    }, 0);
  }, true);

  /* ---------- Kunci konteks selama satu TINDAKAN ORANG berjalan ----------
   *
   * Kunci per-tombol di atas hanya menutup tombol yang ditekan. Yang belum
   * dijaga: tombol LAIN dan menu. Petugas menekan Simpan, lalu selagi menunggu
   * pindah menu atau membuka dokumen kedua — dan prosesnya jadi kacau tanpa
   * satu pun galat.
   *
   * DIPAKAI PENGHITUNG ORANG, BUKAN PENGHITUNG SELURUH PERMINTAAN. `tarikMaster`
   * jalan tiap 5 menit dan `tarikStokSemuaCabang` tiap 10 menit; mengikuti
   * penghitung total berarti layar mengunci dirinya sendiri secara berkala
   * tanpa ada yang menekan apa pun. Yang melihatnya menyimpulkan aplikasinya
   * rusak. Lihat _sibukOrang di api.js.
   *
   * Ditunda 350 ms. Tindakan yang selesai dalam sekejap tidak boleh membuat
   * seluruh layar berkedip gelap — kedipan itu terbaca sebagai kerusakan,
   * pelajaran yang sama dengan JEDA_PADAM di atas.
   *
   * Ada batas waktu keras, dan itu bukan kehati-hatian berlebihan: layar yang
   * terkunci SELAMANYA jauh lebih buruk daripada masalah yang diobatinya —
   * peringatan yang sudah tertulis di `tugas()` pada api.js.
   */
  const TUNDA_TUNGGU = 350;
  const BATAS_TUNGGU = 150000;      // permintaan terlama di aplikasi ini 120 detik
  let tundaTunggu = null, batasTunggu = null, padamTunggu = null;

  /* Dibaca dengan tegas, dan jatuh kembali ke penghitung total kalau versinya
     belum mengenal `sibukOrang` — api.js lama yang masih tersisa di cache tidak
     boleh membuat penguncian ini mati diam-diam. */
  const orangSibuk = () => {
    const o = API && API.sibukOrang;
    return Number(o === undefined ? jumlahSibuk() : o) || 0;
  };

  function lepasTunggu() {
    clearTimeout(tundaTunggu); tundaTunggu = null;
    clearTimeout(batasTunggu); batasTunggu = null;
    document.body.classList.remove('tunggu', 'tunggu-redup');
  }

  /* KUNCI SEKETIKA, REDUP MENYUSUL (bagian 262). Sampai v1.255 `tunggu` baru
     menyala 350 ms sesudah permintaan dimulai — dan di jendela itu klik kedua
     masih diterima: satu uuid setoran terpakai di SK01 dan SK03 (bagian 261).
     Pemilik: "selama satu tindakan berjalan ... tidak menerima klik lain, dan
     perpindahan menu ditahan". Sekarang `tunggu` (penahan klik, dibaca semua
     pemeriksa keyboard & menu) dipasang SAAT ITU JUGA; yang ditunda 350 ms
     hanya `tunggu-redup` (tampilan), supaya tindakan sekejap tidak membuat
     layar berkedip. */
  function pasangTunggu() {
    if (tundaTunggu || batasTunggu) return;
    if (orangSibuk() <= 0) return;
    document.body.classList.add('tunggu');
    batasTunggu = setTimeout(() => {
      batasTunggu = null;
      /* Layarnya dibuka kembali, TOMBOLNYA TIDAK. Permintaannya masih
         berjalan di suatu tempat, dan menekan tombol yang sama persis di
         detik itu adalah cara paling mudah melahirkan dokumen kembar —
         persis kejadian pembelian dobel 5 Sep 2026. Tombolnya dilepas
         `lepas()` di atas, saat permintaannya benar-benar selesai. */
      document.body.classList.remove('tunggu', 'tunggu-redup');
    }, BATAS_TUNGGU);
    tundaTunggu = setTimeout(() => {
      tundaTunggu = null;
      if (orangSibuk() <= 0) return;     // sudah selesai sebelum 350 ms — tidak perlu diredupkan
      if (batasTunggu) document.body.classList.add('tunggu-redup');
    }, TUNDA_TUNGGU);
  }

  /* Pendengar TERPISAH dari yang menyalakan garis muat. Garis mengikuti seluruh
     permintaan (sinkronisasi latar pun berhak terlihat); kunci hanya mengikuti
     tindakan orang. Menggabungkan keduanya berarti salah satu ikut salah. */
  document.addEventListener('api:sibuk', (e) => {
    const orang = e.detail.orang === undefined ? e.detail.jumlah : e.detail.orang;
    clearTimeout(padamTunggu); padamTunggu = null;
    /* Permintaan ORANG apa pun — klik tombol, pilihan dropdown, Enter —
       langsung mengunci; bukan hanya yang lahir dari klik tombol. */
    if (Number(orang) > 0) { pasangTunggu(); return; }
    padamTunggu = setTimeout(lepasTunggu, JEDA_PADAM);
  });
}

/** Isi layar Tentang. Versi adalah pertanyaan pertama saat ada laporan masalah:
    tanpa angka yang bisa dibaca sendiri oleh pemakainya, jawabannya selalu tebakan. */
function gambarTentang() {
  const el = $('#isiTentang');
  if (!el) return;
  const pr = APP_STATE.perangkat || {};
  /* PAKET 430.10: baris rupa Pengaturan Sistem (label + keterangan kiri, nilai tebal kanan).
     "Masuk sebagai" memakai NAMA peran (namanya bisa diganti Owner), bukan kodenya — kode
     OWNER/HEAD_ADMIN tetap dipakai gerbang Catatan rilis di bawah. */
  const baris = [
    ['Versi aplikasi', '', 'v' + CONFIG.VERSI],
    // namaCabang jatuh kembali ke kodenya sendiri bila daftar cabang belum tersinkron;
    // tanpa penjagaan ini barisnya terbaca "SK01 · SK01".
    ['Cabang aktif', '', (APP_STATE.cabang || '—') +
      (APP_STATE.namaCabang && APP_STATE.namaCabang !== APP_STATE.cabang
        ? ' · ' + APP_STATE.namaCabang : '')],
    ['Masuk sebagai', '', (APP_STATE.user?.nama || '—') + ' · ' +
      (APP_STATE.user?.nama_peran || APP_STATE.user?.peran || '—')],
    ['Perangkat', 'Kode perangkat tercetak di nomor nota.', (pr.kode || '—') + (pr.nama ? ' · ' + pr.nama : '')],
    ['Versi data lokal', 'Bentuk penyimpanan data di perangkat ini.', String(CONFIG.DB_VERSI)]
  ];
  el.innerHTML = baris.map(([k, b, v]) =>
    `<div class="grup"><label>${esc(k)}</label>${b ? `<span class="set-bantu">${esc(b)}</span>` : ''}` +
    `<p class="set-baca"><b class="nilai-baca">${esc(v)}</b></p></div>`).join('');
  /* Kartu Waktu permintaan berdiri sendiri sesudah kartu utama; tidak digambar selama kosong. */
  $('#kartuWaktu')?.remove();
  const tw = tabelWaktu();
  if (tw) {
    const k = document.createElement('section');
    k.className = 'kartu set-grup set-baris';
    k.id = 'kartuWaktu';
    k.innerHTML = '<div class="set-kepala"><div><b>Waktu permintaan</b><span>Sejak halaman ini terakhir dimuat. ' +
      'Server = lama Apps Script mengerjakannya; perjalanan = sisanya, bolak-balik lewat internet.</span></div></div>' + tw;
    $('#kartuTentang')?.after(k);
  }
  gambarCatatanRilis();
}

/** PAKET 429.2: Catatan rilis di Akun › Tentang — histori singkat per versi (v1.407.0 ke atas), terbaru di atas.
    Hanya Owner & Head Admin, dari KODE peran sesi (nama peran bisa diganti); peran lain: kartunya TIDAK digambar.
    Data = web/catatan-rilis.json (statis, disimpan sw.js), bukan sheet/.gs — tidak menambah beban panggilan server.
    10 versi tampil; "Lihat semua" membuka sisanya di tempat tanpa panggilan apa pun. deploy.sh menolak terbit
    bila entri versinya belum ada. */
const PERAN_CATATAN_RILIS = ['OWNER', 'HEAD_ADMIN'];
let _catatanRilis = null;
async function gambarCatatanRilis() {
  const wadah = $('#layarTentang .petak-tunggal');
  if (!wadah) return;
  const lama = $('#kartuRilis');
  if (lama) lama.remove();
  if (!PERAN_CATATAN_RILIS.includes(String(APP_STATE.user?.peran || ''))) return;
  try {
    if (!_catatanRilis) {
      const r = await fetch('catatan-rilis.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      _catatanRilis = await r.json();
    }
  } catch (e) { return; }
  if ($('#kartuRilis') || !PERAN_CATATAN_RILIS.includes(String(APP_STATE.user?.peran || ''))) return;
  const d = Array.isArray(_catatanRilis) ? _catatanRilis : [];
  const TAMPIL = 10;
  const satu = (r, i) => `<div class="rilis-versi"${i >= TAMPIL ? ' hidden' : ''}>
      <div class="rilis-kepala"><strong>v${esc(r.versi)}</strong><span>${r.tanggal ? esc(tglTampil(r.tanggal)) : ''}</span></div>
      <ul>${(r.isi || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
  const k = document.createElement('section');
  k.className = 'kartu set-grup set-baris';
  k.id = 'kartuRilis';
  k.innerHTML = '<div class="set-kepala"><div><b>Catatan rilis</b><span>Yang berubah di tiap versi, terbaru di atas.</span></div></div>'
    + d.map(satu).join('')
    + (d.length > TAMPIL ? `<button type="button" class="rilis-semua">Lihat semua (${d.length} versi)</button>` : '');
  const semua = k.querySelector('.rilis-semua');
  if (semua) semua.addEventListener('click', () => {
    k.querySelectorAll('.rilis-versi[hidden]').forEach((x) => { x.hidden = false; });
    semua.remove();
  });
  wadah.append(k);
}

/**
 * Waktu permintaan per aksi — alat diagnosa, bukan pajangan.
 *
 * Dilaporkan pemilik 7 Sep 2026: Stok/Produk/Laporan "lebih dari 8 detik,
 * kadang gagal". Yang menentukan obatnya bukan totalnya melainkan PEMBAGIANNYA:
 * server yang berpikir lama diperbaiki di kuerinya, perjalanan yang lama
 * diperbaiki dengan mengurangi jumlah panggilan dan menggambar dari data lokal.
 * Dua arah yang berlawanan, dan menebak berarti separuh kemungkinan salah.
 *
 * Ditaruh di layar Tentang, bukan di konsol peramban: yang bisa menjawab
 * "berapa lama tadi" adalah orang yang mengalaminya di lantai toko, dan ia tidak
 * membuka DevTools. Layar ini juga sudah jadi tempat orang mencari nomor versi
 * saat melapor.
 *
 * Kosong sampai ada permintaan yang lewat — jejaknya di memori dan hilang saat
 * halaman dimuat ulang, jadi urutannya: muat ulang, buka layar yang lambat,
 * baru buka Tentang.
 */
function tabelWaktu() {
  const r = (API.ringkasanWaktu ? API.ringkasanWaktu() : []) || [];
  if (!r.length) return '';
  /* PAKET 430.10: satuan ditulis penuh — "6,0 d" / "900 md" terbaca seperti singkatan rahasia.
     Di bawah sedetik tetap satu angka di belakang koma: 900 md → "0,9 detik". */
  const ms = (v) => v === null || v === undefined ? '—' : desimalTampil(v / 1000, 1) + ' detik';

  /**
   * Kolom yang tidak menambah apa pun DIBUANG, bukan dikecilkan.
   *
   * Dilaporkan pemilik 7 Sep 2026: kolom Aksi terpotong dan tabelnya harus
   * digeser. Tujuh kolom memang tidak muat di kartu selebar ini — tapi dua di
   * antaranya sedang tidak mengatakan apa pun:
   *
   *   - `Terburuk` sama persis dengan `Tengah` untuk tiap baris ber-n=1, dan
   *     hampir semua baris ber-n=1. Kolom yang mengulang tetangganya bukan
   *     informasi, ia cuma memakan lebar yang dibutuhkan nama aksinya.
   *   - `Gagal` kosong di seluruh baris selama tidak ada yang gagal.
   *
   * Keduanya MUNCUL KEMBALI begitu ada isinya — yang dibuang keadaannya, bukan
   * kolomnya. Justru saat ada yang gagal atau ada satu permintaan yang jauh
   * lebih lambat daripada tengahnya, kolom itu yang paling perlu terlihat.
   */
  const adaGagal = r.some(x => (x.galat || 0) > 0);
  const adaTerburuk = r.some(x => x.terburuk !== x.total);

  const kolom = [
    { judul: 'Aksi', isi: (x) => esc(x.aksi) },
    { judul: 'Kali', angka: true, isi: (x) => x.n },
    { judul: 'Tengah', angka: true, isi: (x) => esc(ms(x.total)) },
    { judul: 'Server', angka: true, isi: (x) => esc(ms(x.server)) },
    { judul: 'Perjalanan', angka: true, isi: (x) => esc(ms(x.jalan)) }
  ];
  if (adaTerburuk) kolom.push({ judul: 'Terburuk', angka: true, isi: (x) => esc(ms(x.terburuk)) });
  if (adaGagal) kolom.push({ judul: 'Gagal', angka: true, isi: (x) => x.galat || '' });

  /* `data-l` WAJIB di tiap sel. Di bawah 620px tabelnya berhenti jadi tabel dan
     tiap baris berubah jadi kartu "Nama kolom …… isi"; nama kolomnya diambil
     dari atribut ini (lihat blok TABEL DI HP TEGAK di app.css). Tanpa itu, yang
     terlihat di HP hanya deretan angka telanjang tanpa satu pun keterangan —
     dan itulah keadaan tabel ini sejak v1.116.0. Aturannya sudah tertulis di
     app.css: jangan pasang salah satunya tanpa yang lain. */
  /* Judul dan penjelasannya di kepala kartu #kartuWaktu (gambarTentang). */
  return `<div class="gulir-x"><table class="tabel-kecepatan"><thead><tr>${kolom.map(k =>
      `<th class="${k.angka ? 'angka' : ''}">${esc(k.judul)}</th>`).join('')}</tr></thead>
      <tbody>${r.map(x => `<tr>${kolom.map(k =>
        `<td data-l="${esc(k.judul)}" class="${k.angka ? 'angka' : ''}">${k.isi(x)}</td>`).join('')
      }</tr>`).join('')}</tbody></table></div>`;
}

/* Kamus ikon PINDAH ke pos.js v1.174 — satu sumber untuk sidebar, bar alat,
   tombol tindakan dan baris tabel sekaligus, diambil dari Lucide. Dulu ada tiga
   kamus terpisah (di sini, di pos.js, dan satu lagi di dalam admin.js) yang
   menggambar goresan yang sama dengan angka yang berbeda.
   `IKON` di bawah adalah var global dari pos.js, yang dimuat lebih dulu. */
const svgIkon = (id) =>
  `<svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">${IKON[id] || IKON.pengaturan}</svg>`;

/* `izinAtau` untuk menu yang isinya lebih dari satu master: cukup punya salah
   satu izinnya untuk melihat menunya. Isi layarnya sendiri yang menyaring lagi. */
const menuTampil = () => MENU.filter(m =>
  !m.izin || (m.izinAtau || [m.izin]).some(i => bolehIzin(i[0], i[1])) ||
  (m.izinBendera || []).some(i => [].concat(i[1]).every(a => bolehIzin(i[0], a)) && !!(APP_STATE.flag || {})[i[2]]) ||
  (m.lihatSaja && modeLihat() && bolehIzin(m.lihatSaja[0], m.lihatSaja[1])));

/** Kelompokkan menu yang sudah disaring hak akses, menurut URUT_GRUP. */
function kelompokMenu(daftar) {
  const grup = [];
  daftar.forEach(m => {
    const nama = m.grup || 'Lainnya';
    let g = grup.find(x => x.nama === nama);
    if (!g) grup.push(g = { nama, isi: [] });
    g.isi.push(m);
  });
  const urut = g => { const i = URUT_GRUP.indexOf(g.nama); return i === -1 ? 99 : i; };
  return grup.sort((a, b) => urut(a) - urut(b));
}

/* ---------- Rute #/<layar> ----------------------------------------------
   Alamat layar dibuat bisa disebut. Sebelum ini seluruh aplikasi tinggal di
   satu alamat, jadi tidak ada satu pun cara menautkan "buka layar Piutang":
   tombol Kembali peramban selalu keluar dari aplikasi, memuat ulang halaman
   selalu melempar ke layar pertama, dan menyuruh orang lewat WhatsApp berarti
   menuliskan urutan kliknya.

   Dipakai hash, bukan History API, karena aplikasi ini disajikan GitHub Pages
   sebagai berkas statis: `/piutang` akan dijawab 404 oleh servernya, dan
   satu-satunya penyelamat adalah service worker yang mungkin belum terpasang
   pada kunjungan pertama. Hash tidak pernah sampai ke server sama sekali.  */
/* `#/sistem/absensi`: bagian Pengaturan Sistem yang terbuka (PAKET 12.2) — id layarnya tetap potongan pertama. */
/* PAKET 436.1 B10: `#/laporan/laba-rugi?p=7` — tab (potongan kedua) dan periode (?p=) ikut diingat; lihat Alamat. */
const idDariHash = () => (String(location.hash).match(/^#\/([a-z0-9_-]+)(?:\/[a-z0-9_-]+)?(?:\?[^#]*)?$/i) || [])[1] || '';

/* Hash boleh datang dari LUAR — diketik, ditempel dari obrolan, atau tersimpan
   sebagai bookmark oleh orang yang perannya sejak itu diganti. `bukaLayar`
   sendiri tidak memeriksa izin dan memang tidak boleh: ia dipanggil dari dalam
   aplikasi, tempat menunya sudah disaring. Pintu dari luar inilah satu-satunya
   yang tidak tersaring, jadi penjagaan dipasang di sini. */
const bolehLayar = (id) => menuTampil().some(m => m.id === id);

/** Layar yang SEDANG tergambar. Dipakai router untuk mengenali hash yang
 *  ditulisnya sendiri, supaya tidak ada penggambaran kedua. */
let layarKini = null;

/**
 * JUDUL LAYAR BERGAYA ALAMAT (pemilik 22 Nov 2026, titipan M-1): "Grup › Menu › Tab",
 * mis. "Laporan › Laporan Keuangan › Laba Rugi". Tanpa ikon; bagian induk hanya
 * tulisan (bukan tautan). SATU pintu: semua layar bertab menandai tab aktifnya
 * dengan cara yang sama (.tab-modal button.aktif), jadi tidak ada pemanggil per layar.
 * Di HP — tegak maupun mendatar — CSS hanya memajang nama menunya (judul lama).
 */
let menuJudulLayar = null;
/* ISTILAH LAZIM judul layar (pemilik 27–28 Nov 2026, ADR-0583): "setiap judul
   layar dikasih disertai bahasa lazim dan umum", huruf awal besar. Tampil sebagai
   TOOLTIP judul atas ("Inventory › Stock"), bukan di dalam judulnya — dalam kurung
   judulnya terpotong di tablet. Sidebar tidak (pilihan 1a). Nama yang sudah
   berbahasa Inggris (Dashboard, Shift, Supplier, Accurate, Audit, COA) memakai
   namanya sendiri. Kasir tanpa tooltip (layar Kasir tidak diutak-atik). */
const ISTILAH_LAZIM = {
  grup: { Ringkasan: 'Overview', Penjualan: 'Sales', Persediaan: 'Inventory', Keuangan: 'Finance',
    Relasi: 'Contacts', Karyawan: 'Employees', Laporan: 'Reports', Akuntansi: 'Accounting',
    Konsolidasi: 'Consolidation', Sistem: 'System', Akun: 'Account' },
  menu: { persetujuan: 'Approvals', riwayat: 'Shift Receipts', pulsa: 'Top-up', kas: 'Cash & Bank', kiriman: 'Inter-Unit',
    retur: 'Sales Return', pembatalan: 'Void Receipt', produk: 'Products', stok: 'Stock',
    transfer: 'Stock Transfer', permintaan: 'Stock Request', opname: 'Stock Count', rusak: 'Damaged Goods', produksi: 'Production',
    pembelian: 'Purchases', returbeli: 'Purchase Return', pelanggan: 'Customers', petugas: 'Staff',
    absen: 'Attendance', gaji: 'Payroll', piutang: 'Receivables', utang: 'Payables',
    laporan: 'Sales Report', keuangan: 'Financial Statements', poin: 'Points & Performance',
    jurnal: 'Journal & Closing', aset: 'Assets & Amortization', konsolidasi: 'Consolidated Summary',
    pengguna: 'Users', peran: 'Roles & Permissions', perangkat: 'Registered Devices', cabang: 'Branches',
    sistem: 'System Settings', arsip: 'Archive', akun: 'My Account', tentang: 'About', bantuan: 'Help',
    pengaturan: 'Devices & Printers' },
  /* Per menu, karena label tab berulang antarmenu ("Ringkasan", "Laporan", "Per petugas").
     Tab yang sudah berbahasa Inggris tetap dicantumkan apa adanya: daftar lengkap lebih
     mudah dijaga test daripada daftar kecualian (ADR-0584). */
  tab: {
    absen: { Ringkasan: 'Summary', 'Foto Harian': 'Daily Photos' },   // PAKET 473
    gaji: { 'Slip gaji': 'Payslips', Kasbon: 'Cash Advance' },
    kas: { Ringkasan: 'Overview', Setoran: 'Deposits', Penerimaan: 'Receipts', Pembayaran: 'Payments',
      'Transfer bank': 'Bank Transfer', 'Rekening koran': 'Bank Statement', Rekonsiliasi: 'Reconciliation',
      'Mutasi kas': 'Cash Movements' },
    pembelian: { 'Daftar pembelian': 'Purchase List', Prapesan: 'Pre-Order' },
    returbeli: { 'Riwayat retur beli': 'Purchase Return History', 'Klaim garansi': 'Warranty Claims' },
    rusak: { Pengajuan: 'Requests', Riwayat: 'History' },   // PAKET 441.1
    persetujuan: { Menunggu: 'Pending', Riwayat: 'History' },   // PAKET 455
    kiriman: { Pengiriman: 'Shipments', 'Mutasi Saldo': 'Balance Movements', Rekonsiliasi: 'Reconciliation' },
    utang: { 'Belum lunas': 'Unpaid', 'Riwayat pembayaran': 'Payment History' },
    jurnal: { 'Jurnal penyesuaian': 'Adjusting Entries', 'Daftar koreksi': 'Corrections', 'Status periode': 'Period Status' },
    laporan: { Ringkasan: 'Summary', 'Riwayat transaksi': 'Transaction History', 'Per shift': 'By Shift',
      'Per petugas': 'By Staff', Void: 'Void', Diskon: 'Discounts', 'Per pelanggan': 'By Customer',
      'Per produk': 'By Product', Kunjungan: 'Visits' },
    poin: { 'Peringkat cabang': 'Branch Ranking', 'Per petugas': 'By Staff', 'Rincian klaim': 'Claim Details' },
    keuangan: { 'Buku besar': 'General Ledger', 'Neraca saldo': 'Trial Balance', 'Laba Rugi': 'Profit & Loss',
      Neraca: 'Balance Sheet', 'Laporan Tahunan': 'Annual Report', 'Kerugian persediaan': 'Inventory Loss' },
    produk: { Katalog: 'Catalog', 'Uji kecocokan': 'Fit Testing' },
    pulsa: { Shift: 'Shift', 'Sumber Saldo': 'Balance Sources', Laporan: 'Report', Saldo: 'Balance' },
    produksi: { 'Catat produksi': 'Record Production', 'Saldo aplikasi': 'App Balance', Laporan: 'Report', 'Nomor bahan': 'Serial Numbers' },
    konsolidasi: { Ringkasan: 'Summary', 'Laba Rugi': 'Profit & Loss', Neraca: 'Balance Sheet' },   // PAKET 476.1
    cabang: { 'Daftar cabang': 'Branch List', 'Meja & lini usaha': 'Desks & Business Lines' },
    audit: { 'Jejak audit': 'Audit Trail', 'Error aplikasi': 'App Errors', 'Harga janggal': 'Price Exceptions',
      'Stok janggal': 'Stock Exceptions', 'Transaksi janggal': 'Transaction Exceptions' },
    pengaturan: { Printer: 'Printer', 'Kertas label': 'Label Paper', 'Data & sinkronisasi': 'Data & Sync' },
    /* Bagian Pengaturan Sistem (PAKET 12.2): bukan tab, melainkan daftar bagian ([data-cari-tab]) — dicari dengan cara yang sama. */
    sistem: { 'Identitas usaha': 'Business Identity', 'Pajak & pembukuan': 'Tax & Bookkeeping', 'Struk & cetak': 'Receipt & Printing',
      'Pesan WhatsApp draft grosir': 'Wholesale WhatsApp Draft', 'Penjualan & stok': 'Sales & Stock', Tampilan: 'Appearance',
      'Teks berjalan': 'Running Text', Absensi: 'Attendance', 'Poin petugas': 'Staff Points' }
  }
};
/* Kata cari tambahan per tab (PAKET 448.8): bagian "Bobot peran" berganti nama jadi "Poin petugas" —
   ketikan "bobot" (nama lamanya) dan "rupiah per poin" tetap menemukannya. Tidak ditampilkan. */
const KATA_CARI_TAB = { sistem: { 'Poin petugas': 'bobot peran rupiah per poin nilai poin' },
  keuangan: { 'Laporan Tahunan': 'pajak pph spt sak emkm simulasi tahunan' } };   // PAKET 461
/** Teks tab tanpa angka lencananya ("Gaji24" → "Slip gaji", bagian 551). */
function teksTab(b) {
  const c = b.cloneNode(true);
  c.querySelectorAll('[data-lencana-tab], [data-jumlah-tab]').forEach((x) => x.remove());
  return c.textContent.replace(/\s+/g, ' ').trim();
}
const istilahTab = (idMenu, teks) => ((ISTILAH_LAZIM.tab[idMenu] || {})[teks]) || teks;
/** Tooltip istilah lazim di tombol tab layar yang terbuka (ADR-0584). Tab sering
 *  digambar ulang layarnya, jadi dipasang ulang tiap judul layar diperiksa. */
function pasangTooltipTab(idMenu) {
  const el = $('.layar.aktif');
  if (!el || !idMenu) return;
  el.querySelectorAll('.tab-modal button').forEach((b) => { const t = istilahTab(idMenu, teksTab(b)); if (b.title !== t) b.title = t; });
}
/* PAKET 22.1 (pemilik 13 Des 2026: "kalo pakai mouse kerepotan"): baris tab yang tidak muat mendapat panah
 * ‹ › di ujungnya — HANYA ke arah yang masih ada tab tersembunyi, dan hanya di perangkat ber-mouse (HP & tablet
 * digeser jari). Satu penolong untuk SEMUA .tab-modal: dipasang di jalur tulisJudulLayar yang dilewati tiap
 * layar dan tiap kali tabnya digambar ulang. Panahnya <span>, bukan <button>, supaya tidak tertangkap
 * pemilih '.tab-modal button' (klik tab, judul layar, tooltip). Klik tab yang terpotong menggesernya sampai
 * utuh; tab aktif yang diingat (_tabKartuTerakhir) digeser ke pandangan saat bilahnya pertama terlihat.
 * Roda mouse tegak TIDAK menggeser tab (halaman bisa "tersangkut"). Dijaga uji-panah-tab.mjs. */
const LEBAR_PANAH_TAB = 52;
const mouseHalus = () => !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
function segarkanPanahTab(bar) {
  const kiri = bar.querySelector(':scope > .tab-panah.kiri');
  const kanan = bar.querySelector(':scope > .tab-panah.kanan');
  if (!kiri || !kanan) return;
  const maks = bar.scrollWidth - bar.clientWidth;
  kiri.classList.toggle('tampil', bar.scrollLeft > 1);
  kanan.classList.toggle('tampil', bar.scrollLeft < maks - 1);
}
function geserTabKePandangan(bar, b) {
  const rb = bar.getBoundingClientRect(), r = b.getBoundingClientRect();
  if (!rb.width || !r.width) return;
  if (r.left < rb.left + LEBAR_PANAH_TAB) bar.scrollLeft -= rb.left + LEBAR_PANAH_TAB - r.left;
  else if (r.right > rb.right - LEBAR_PANAH_TAB) bar.scrollLeft += r.right - (rb.right - LEBAR_PANAH_TAB);
}
function pasangPanahTab(akar) {
  if (!akar || !mouseHalus()) return;
  akar.querySelectorAll('.tab-modal').forEach((bar) => {
    if (!bar.querySelector(':scope > .tab-panah')) {
      const buat = (arah) => {
        const s = document.createElement('span');
        s.className = 'tab-panah ' + arah;
        s.setAttribute('aria-hidden', 'true');
        s.innerHTML = '<span>' + (arah === 'kiri' ? ikonAksi('tab_kiri') : ikonAksi('tab_kanan')) + '</span>';
        s.addEventListener('click', (e) => {
          e.stopPropagation();
          bar.scrollBy({ left: (arah === 'kiri' ? -1 : 1) * bar.clientWidth * 0.8, behavior: gayaGulir() });
        });
        return s;
      };
      bar.prepend(buat('kiri'));
      bar.append(buat('kanan'));
      if (!bar._panahTab) {
        bar._panahTab = true;
        bar.addEventListener('scroll', () => segarkanPanahTab(bar), { passive: true });
        bar.addEventListener('click', (e) => {
          const b = e.target && e.target.closest ? e.target.closest('button') : null;
          if (b && b.parentElement === bar) geserTabKePandangan(bar, b);
        });
        if (typeof ResizeObserver === 'function') new ResizeObserver(() => segarkanPanahTab(bar)).observe(bar);
        const aktif = bar.querySelector(':scope > button.aktif');
        if (aktif) geserTabKePandangan(bar, aktif);
      }
    }
    segarkanPanahTab(bar);
  });
}
/** PAKET 436.1 B4 + B5 + translate: dijalankan pengamat global untuk tiap simpul yang ditambahkan.
    B4 — label lepas (`<label>Teks</label>` lalu kolomnya) disambungkan ke kolomnya lewat for/id: ketuk label = kolom
         difokus, pembaca layar mendapat nama kolom. Hanya bila kolomnya SATU-SATUNYA di pembungkus yang sama (atau
         saudara tepat sesudahnya) — ragu = dibiarkan.
    B5 — isian non-login tanpa autocomplete: autocomplete="off" + spellcheck="false" (saran isi-otomatis Chrome
         Android menutupi isian; garis merah ejaan di nama barang/SKU). Isian yang sudah punya autocomplete (login,
         PIN) tidak disentuh.
    translate="no" — sel tabel, <code>, dan .kode-utuh/.kode-redup yang isinya satu kode (SKU, barcode, nomor nota): penerjemah peramban
         tidak mengubah "SK01-SLW/2612/00071" atau "CHG-001". */
let _idLabelOtomatis = 0;
const KOLOM_ISIAN = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), select, textarea';
const POLA_KODE_SEL = /^(?=.*\d)[A-Z0-9][A-Z0-9._\/-]{3,}$/;
function rapikanIsian(n) {
  if (!n || n.nodeType !== 1) return;
  const semua = (sel) => (n.matches(sel) ? [n] : []).concat(Array.from(n.querySelectorAll(sel)));
  for (const l of semua('label:not([for])')) {
    if (l.querySelector('input, select, textarea')) continue;   // label membungkus kolomnya: sudah tersambung
    let k = l.nextElementSibling && l.nextElementSibling.matches(KOLOM_ISIAN) ? l.nextElementSibling : null;
    if (!k && l.parentElement) {
      const kk = Array.from(l.parentElement.children).filter((c) => c.matches(KOLOM_ISIAN));
      if (kk.length === 1) k = kk[0];
    }
    if (!k) continue;
    if (!k.id) k.id = 'isianOtomatis' + (++_idLabelOtomatis);
    l.htmlFor = k.id;
  }
  for (const i of semua('input[type=text], input[type=search], input[type=number], input[type=tel], input[type=email], input:not([type]), textarea')) {
    if (i.hasAttribute('autocomplete')) continue;
    i.setAttribute('autocomplete', 'off');
    if (!i.hasAttribute('spellcheck')) i.setAttribute('spellcheck', 'false');
  }
  for (const c of semua('td, code, .kode-utuh, .kode-redup')) {
    if (c.childElementCount || c.hasAttribute('translate')) continue;
    if (POLA_KODE_SEL.test(c.textContent.trim())) c.setAttribute('translate', 'no');
  }
}
function tulisJudulLayar() {
  const h = $('#judulLayar');
  if (!h) return;
  const m = menuJudulLayar;
  const el = m && m.id !== 'kasir' ? $('.layar.aktif') : null;
  const tabEl = el ? Array.from(el.querySelectorAll('.tab-modal button.aktif')).find((b) => b.offsetParent !== null) : null;
  /* Lencana hitungan ada DI DALAM tombol tab: tanpa dibuang, judulnya "Gaji24" (bagian 551). */
  const tab = tabEl ? teksTab(tabEl) : '';
  if (el) { pasangTooltipTab(m.id); pasangPanahTab(el); }
  const kunci = m ? [m.grup || '', m.label, tab].join('|') : '';
  if (h.dataset.jejak === kunci && h.childNodes.length) return;
  h.dataset.jejak = kunci;
  h.textContent = '';
  if (!m) { document.title = 'SINDIKAT KARTU'; return; }
  const tambah = (kelas, teks, hias) => { const s = document.createElement('span'); s.className = kelas; s.textContent = teks; if (hias) s.setAttribute('aria-hidden', 'true'); h.appendChild(s); };
  /* Kasir dikecualikan (pemilik 22 Nov 2026): layar Kasir tidak diutak-atik, judulnya
     tetap "Kasir" saja di semua lebar — tanpa grup di depannya. Dijaga uji-judul-alamat. */
  if (m.grup && m.id !== 'kasir') { tambah('jl-induk jl-grup', m.grup); tambah('jl-pisah jl-pisah-grup', '›', true); }
  tambah(tab ? 'jl-induk jl-menu' : 'jl-kini jl-menu', m.label);
  if (tab) { tambah('jl-pisah jl-pisah-tab', '›', true); tambah('jl-kini jl-tab', tab); }
  ringkasJudulLayar();
  /* Istilah lazim sebagai TOOLTIP, bukan di dalam judul (ADR-0583): dalam kurung,
     47 judul terpotong di tablet 768 px; pemilik memilih "hanya saat kursor diarahkan". */
  /* Tab ikut (ADR-0584): dulu berhenti di menu, jadi tooltipnya "Inventory › Purchases"
     di bawah judul tiga bagian. */
  h.title = m.id === 'kasir' ? '' : [m.grup && (ISTILAH_LAZIM.grup[m.grup] || m.grup), ISTILAH_LAZIM.menu[m.id] || m.label,
    tab && istilahTab(m.id, tab)].filter(Boolean).join(' › ');
  /* PAKET 436.1 B9: judul tab peramban ikut layar — di PC semua tab dulu bernama "SINDIKAT KARTU". */
  document.title = (tab ? m.label + ' › ' + tab : m.label) + ' — SINDIKAT KARTU';
}
/* Huruf induk disamakan dengan bagian yang dibuka (ADR-0583), jadi di tablet tegak
   judul terpanjang tidak muat ("Laporan › Laporan Keuangan › Kerugian persediaan"
   di 768 px). HANYA bila tidak muat, nama GRUP disembunyikan — menu dan tab tetap
   utuh. Diukur ulang tiap judul ditulis dan tiap ukuran jendela berubah. */
function ringkasJudulLayar() {
  const h = $('#judulLayar');
  if (!h) return;
  h.classList.remove('jl-ringkas');
  if (h.scrollWidth > h.clientWidth + 1) h.classList.add('jl-ringkas');
}
window.addEventListener('resize', () => ringkasJudulLayar(), { passive: true });
let _jadwalJudulLayar = 0;
const pengamatJudulLayar = typeof MutationObserver === 'function' ? new MutationObserver(() => {
  if (_jadwalJudulLayar) return;
  _jadwalJudulLayar = requestAnimationFrame(() => { _jadwalJudulLayar = 0; tulisJudulLayar(); Alamat.tulis(); });
}) : null;

/* ---------- Kelompok nav yang bisa dilipat --------------------------------
   Menu OWNER lebih panjang dari layar laptop dan terpotong di tengah sebuah
   kelompok — `.sisi-isi` sudah punya bayang gulir untuk itu, tapi menggulir
   bukan jawaban bagi orang yang sepanjang hari cuma memakai dua kelompok.

   Keadaannya per PERANGKAT, bukan per akun: PC kasir dan tablet gudang punya
   kebiasaan berbeda, dan alasan yang sama sudah dipakai untuk keadaan lipat
   sidebar. Ditaruh di localStorage, bukan IndexedDB, karena ia dibaca saat
   nav digambar — sebelum satu pun `await` sempat berjalan. */
const KUNCI_NAV_GRUP = 'possk_nav_grup';

function bacaLipatGrup() {
  try { return JSON.parse(localStorage.getItem(KUNCI_NAV_GRUP)) || {}; }
  catch (e) { return {}; }   /* rusak atau diblokir = semua terbuka */
}
function simpanLipatGrup(peta) {
  try { localStorage.setItem(KUNCI_NAV_GRUP, JSON.stringify(peta)); } catch (e) { /* diblokir */ }
}

/** Bayang tepi sidebar tampil hanya bila memang ada isi tersembunyi di sisi itu (ADR-0584). */
function tandaiGulirSisi() {
  const n = $('.sisi-isi');
  if (!n) return;
  n.classList.toggle('ada-atas', n.scrollTop > 1);
  n.classList.toggle('ada-bawah', n.scrollTop + n.clientHeight < n.scrollHeight - 1);
}
function bangunNav() {
  const daftar = menuTampil();

  /* Tiga saringan atas SATU daftar yang sudah disaring hak akses — bukan tiga
     daftar terpisah. Menu yang lolos izin tapi tidak masuk salah satu dari tiga
     ini akan HILANG tanpa jejak; itu sebabnya `mandiri` dan `popover` dibaca
     sebagai pengecualian dari kelompok, bukan sebagai daftar tersendiri. */
  const diGrup   = daftar.filter(m => !m.popover && !m.mandiri);
  const mandiri  = daftar.filter(m => m.mandiri);

  /* Kelompok yang memuat layar yang sedang dituju DIPAKSA terbuka. Melipatnya
     berarti item aktifnya tidak terlihat sama sekali — orang membuka aplikasi
     dan tidak menemukan tanda di mana dirinya berada. */
  const tuju = idDariHash();
  const layarAwal = bolehLayar(tuju) ? tuju : (diGrup[0] || daftar[0]).id;
  const grupAktif = (daftar.find(m => m.id === layarAwal) || {}).grup;
  const lipat = bacaLipatGrup();

  const itemHtml = (m) =>
    /* TAUTAN sungguhan, bukan tombol: Ctrl+klik membuka layar itu di tab
       baru, dan tombol Kembali bekerja.
       tabindex=-1 pada semuanya: satu item saja yang boleh menerima Tab
       (roving tabindex), dan `bukaLayar` yang menentukan mana.

       TANPA `title=` sejak v1.151.0. Dulu ia yang menggantikan label saat
       sidebar terlipat; sekarang flyout yang melakukannya, dan dua tooltip
       untuk satu ikon berarti gelembung peramban muncul menimpa flyout
       setengah detik kemudian. Namanya tidak hilang bagi pembaca layar:
       `.item-nama` tetap ADA di dokumen saat terlipat, cuma disembunyikan
       secara visual — bukan `display:none`, yang mencabutnya dari pohon
       aksesibilitas.

       Kotak lencananya SELALU digambar, kosong dan `hidden`. Menyisipkan dan
       mencabut simpul tiap kali angkanya berubah berarti penggambar lencana
       harus tahu urutan anak `<a>`; menyalakan `hidden` tidak. */
    /* Penanda MODUL, diminta pemilik 19 Sep 2026: "supaya orang awam sekalipun
       tahu kalau itu modul". Sejak v1.211.0 ia bukan lencana kata di sebelah
       nama melainkan PIL YANG MELINGKUPI namanya — sebabnya ditulis panjang di
       app.css. Di sini yang tersisa cuma kelas penanda, keterangan hover, dan
       teks untuk pembaca layar.

       `title` DITEMPELKAN KE `.item-nama`, bukan ke `<a>`-nya. Bagian 124
       membuang `title=` dari item nav justru karena gelembung bawaan muncul
       menimpa flyout setengah detik kemudian saat sidebar terlipat. Di mode
       terlipat `.item-nama` terklip jadi 1px, jadi ia tidak pernah bisa
       ter-hover — gelembungnya tidak pernah lahir, dan cacat lama itu tidak
       kembali. */
    `<li><a class="item-nav${m.modul ? ' modul' : ''}" href="#/${m.id}" data-layar="${m.id}" tabindex="-1">` +
    /* Istilah lazim ikut di title yang sama (ADR-0584) — tetap di .item-nama, alasannya di atas. */
    `${svgIkon(m.id)}<span class="item-nama" title="${esc([ISTILAH_LAZIM.menu[m.id] || m.label, m.modul ? 'Modul tambahan' : ''].filter(Boolean).join(' · '))}">${esc(m.label)}</span>` +
    /* Pil itu penanda VISUAL — ia berkata "ini lain", bukan "ini modul".
       Kalimatnya tetap ada bagi pembaca layar, dan itu yang membuat
       penandanya tetap punya arti bagi yang tidak bisa melihat bentuknya. */
    `${m.modul ? '<span class="hanya-pembaca">, modul tambahan</span>' : ''}` +
    `<span class="sisi-lencana" data-lencana="${m.id}" hidden></span></a></li>`;

  $('#navSisi').innerHTML = kelompokMenu(diGrup).map((g, i) => {
    /* Judul kelompok jadi <h2> berisi <button> yang dirujuk <ul>-nya lewat
       aria-labelledby. Tanpa itu pembaca layar mengumumkan "daftar, 7 butir"
       tujuh kali tanpa pernah menyebut kelompok mana — dan justru pengelompokan
       itulah yang membuat menu sepanjang ini bisa dipakai.
       Tombolnya <button aria-expanded/aria-controls>, pola disclosure baku:
       judul yang bisa diklik tapi bukan tombol adalah jebakan bagi keyboard. */
    const idGrup = 'navGrup' + i, idDaftar = 'navDaftar' + i;
    const buka = g.nama === grupAktif || lipat[g.nama] !== false;
    return `<h2 class="sisi-grup">` +
      `<button class="sisi-grup-tombol" id="${idGrup}" data-grup="${esc(g.nama)}"` +
      ` aria-expanded="${buka}" aria-controls="${idDaftar}">` +
      `<svg class="ikon-svg tanda-lipat" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>` +
      `<span title="${esc(ISTILAH_LAZIM.grup[g.nama] || g.nama)}">${esc(g.nama)}</span>` +
      /* Jumlah tugas di grup ini — tampil hanya saat grupnya tertutup (bagian 393). */
      `<span class="sisi-lencana" data-lencana-grup="${esc(g.nama)}" hidden></span></button></h2>` +
      `<ul class="sisi-daftar${buka ? '' : ' tutup'}" id="${idDaftar}" aria-labelledby="${idGrup}">` +
      g.isi.map(itemHtml).join('') +
      `</ul>`;
  }).join('') +
  /* Item mandiri: berdiri di kaki nav, dipisah garis, TANPA judul kelompok yang
     cuma akan mengulang namanya sendiri. `aria-label` menggantikan
     `aria-labelledby` supaya daftarnya tetap punya nama bagi pembaca layar. */
  (mandiri.length
    ? `<ul class="sisi-daftar sisi-mandiri" aria-label="Bantuan">` +
      mandiri.map(itemHtml).join('') + `</ul>`
    : '');

  bangunPopoverAkun(daftar);
  /* Angka yang sudah di tangan dipasang lagi: nav yang digambar ulang lahir
     tanpa lencana, dan menunggu tarikan berikutnya berarti angkanya berkedip
     hilang setiap kali menu berubah. */
  gambarLencanaNav();

  bukaLayar(layarAwal);
}

/* ---------- Cari menu dan tab (PAKET 11.6, ADR-0652) ----------------------
   Pemilik 8 Des 2026: "tombol search untuk mencari menu atau fitur". Kotak di atas daftar menu sidebar; hasilnya
   menggantikan daftar menu di tempat. Sumbernya yang SUDAH ada, tanpa daftar baru dan tanpa server:
   - menu = menuTampil() — daftar yang sama dengan sidebar, sudah disaring izin;
   - tab  = kunci ISTILAH_LAZIM.tab[menu] (daftar tab per menu yang dijaga test ADR-0584 dan uji-cari-menu terhadap
     tab yang sungguh tampil), disaring izin oleh saringan yang SAMA dengan bilah tabnya (TAB_TERSARING);
   - kata = nama menu, grup, tab, dan istilah Inggris ketiganya.
   Pencarian tidak boleh jadi jalan tahu adanya menu/tab yang tidak berhak dibuka. */
const TAB_TERSARING = {
  keuangan: (t) => (t !== 'Kerugian persediaan' || bolehTabKerugian()) && (t !== 'Laporan Tahunan' || bolehTabTahunan()),
  pulsa: (t) => Admin.tabPulsaBoleh().some((x) => x[1] === t),
  kas: (t) => Admin.tabKasBoleh().some((x) => x[1] === t),
  sistem: (t) => Admin.bagianSistemBoleh(t),
  rusak: () => bolehIzin('rusak', 'setujui'),   // PAKET 441.1: tanpa izin ini layarnya tidak bertab
};
function daftarCariMenu() {
  const out = [], tabs = [];
  menuTampil().forEach((m) => {
    const grup = m.grup || '';
    const ing = [ISTILAH_LAZIM.menu[m.id] || '', ISTILAH_LAZIM.grup[grup] || ''];
    out.push({ id: m.id, menu: m.label, grup, tab: '', kata: [m.label, grup].concat(ing).join(' ').toLowerCase() });
    const peta = ISTILAH_LAZIM.tab[m.id] || {}, saring = TAB_TERSARING[m.id];
    Object.keys(peta).filter((t) => !saring || saring(t)).forEach((t) =>
      tabs.push({ id: m.id, menu: m.label, grup, tab: t, kata: [m.label, grup, t, peta[t], (KATA_CARI_TAB[m.id] || {})[t] || ''].concat(ing).join(' ').toLowerCase() }));
    /* Topik Bantuan (PAKET 12.5): dibaca dari daftar topik yang dirakit dari index.html — satu sumber. */
    if (m.id === 'bantuan') $$('#layarBantuan [data-bt-topik]').forEach((b) =>
      tabs.push({ id: m.id, menu: m.label, grup, tab: b.dataset.cariTab, kata: [m.label, grup, b.dataset.cariTab].concat(ing).join(' ').toLowerCase() }));
  });
  return out.concat(tabs);   /* hasil menu di atas hasil tab */
}
/* Pemecah katanya satu, di pos.js (kataKueri, PAKET 463). Nama kataCari TETAP dideklarasikan di berkas ini dan
   TIDAK di pos.js: service worker memperbarui berkas satu per satu, dan pos.js baru yang bertemu app.js v1.448.0
   (yang punya const kataCari) akan menggagalkan seluruh app.js dengan "already been declared". */
const kataCari = (q) => kataKueri(q);
/** Teks dengan bagian yang cocok disorot (<mark>); aman — tiap potong di-escape. */
function sorotCari(teks, kata) {
  const s = String(teks), k = s.toLowerCase(), tanda = new Array(s.length).fill(false);
  kata.forEach((w) => { let i = k.indexOf(w); while (w && i !== -1) { for (let j = i; j < i + w.length; j++) tanda[j] = true; i = k.indexOf(w, i + 1); } });
  let html = '', buka = false;
  for (let i = 0; i < s.length; i++) {
    if (tanda[i] !== buka) { html += tanda[i] ? '<mark>' : '</mark>'; buka = tanda[i]; }
    html += esc(s[i]);
  }
  return html + (buka ? '</mark>' : '');
}
const CariMenu = { hasil: [], pilih: 0 };
function gambarCariMenu() {
  const inp = $('#inpCariMenu'), w = $('#hasilCariMenu'), kata = kataCari(inp.value);
  if (!kata.length) { tutupHasilCariMenu(); return; }
  CariMenu.hasil = daftarCariMenu().filter((x) => kata.every((k) => x.kata.includes(k)));
  CariMenu.pilih = 0;
  $('#navSisi').hidden = true;
  w.hidden = false;
  inp.setAttribute('aria-expanded', 'true');
  w.innerHTML = CariMenu.hasil.length
    ? '<ul class="cari-daftar">' + CariMenu.hasil.map((x, i) => `<li><a class="cari-item${i ? '' : ' terpilih'}" id="cariMenu${i}" role="option" aria-selected="${i ? 'false' : 'true'}"
        href="#/${x.id}" data-cari-i="${i}" tabindex="-1">${svgIkon(x.id)}<span class="cari-teks"><span class="cari-judul">${sorotCari(x.menu, kata)}${x.tab
          ? '<span class="cari-pisah" aria-hidden="true"> › </span><strong>' + sorotCari(x.tab, kata) + '</strong>' : ''}</span>${x.grup
          ? '<span class="cari-grup">' + sorotCari(x.grup, kata) + '</span>' : ''}</span></a></li>`).join('') + '</ul>' +
      `<p class="cari-kaki">${CariMenu.hasil.length} hasil · Enter membuka yang pertama</p>`
    : '<p class="cari-kosong">Tidak ada menu yang cocok</p>';
  inp.setAttribute('aria-activedescendant', CariMenu.hasil.length ? 'cariMenu0' : '');
}
function pilihCariMenu(arah) {
  const n = CariMenu.hasil.length;
  if (!n) return;
  CariMenu.pilih = (CariMenu.pilih + arah + n) % n;
  $$('#hasilCariMenu .cari-item').forEach((a, i) => {
    const ini = i === CariMenu.pilih;
    a.classList.toggle('terpilih', ini); a.setAttribute('aria-selected', ini ? 'true' : 'false');
    if (ini) a.scrollIntoView({ block: 'nearest' });
  });
  $('#inpCariMenu').setAttribute('aria-activedescendant', 'cariMenu' + CariMenu.pilih);
}
/** Kosongkan kotak dan kembalikan daftar menunya, sama persis seperti sebelum mengetik (ia hanya disembunyikan). */
function tutupHasilCariMenu(kosongkan) {
  const inp = $('#inpCariMenu');
  if (kosongkan && inp) inp.value = '';
  $('#hasilCariMenu').hidden = true;
  $('#hasilCariMenu').innerHTML = '';
  $('#navSisi').hidden = false;
  CariMenu.hasil = [];
  if (inp) { inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); }
}
/** Tab dipilih lewat pintu yang dipakai klik tab: tombolnya diklik begitu layar siap dan tabnya tergambar. */
function pilihTabSesudahBuka(id, tab) {
  const batas = Date.now() + 10000;
  const coba = () => {
    if (layarKini !== id) return;   /* orangnya sudah pindah layar lagi */
    const el = $('.layar.aktif');
    /* [data-cari-tab] = daftar bagian Pengaturan Sistem (PAKET 12.2): teks tombolnya memuat ringkasan, jadi namanya dibaca dari atribut. */
    const b = el && Array.from(el.querySelectorAll('.tab-modal button, [data-cari-tab]')).find((x) => x.offsetParent !== null && (x.dataset.cariTab || teksTab(x)) === tab);
    if (b && !document.body.classList.contains('tunggu')) { if (!b.classList.contains('aktif')) b.click(); return; }
    if (Date.now() < batas) setTimeout(coba, 100);
  };
  coba();
}
function bukaHasilCariMenu(i) {
  const x = CariMenu.hasil[i];
  if (!x) return;
  tutupHasilCariMenu(true);
  bukaLayar(x.id);
  if (x.tab) pilihTabSesudahBuka(x.id, x.tab);
  /* Fokus pindah ke layar (laci HP sudah ditutup bukaLayar). Kecuali Kasir: bukaLayar sudah memfokus kotak
     scan-nya, dan memindah fokus ke layar membuat scan pertama hilang tanpa pesan (temuan peninjau-rilis). */
  const el = x.id === 'kasir' ? null : $('.layar.aktif');
  if (el) { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); }
}
/** Ikon kaca pembesar: laci dibuka atau sidebar dibentangkan bila perlu, lalu kotaknya difokus. */
function fokusCariMenu() {
  if (window.matchMedia('(max-width: 1024px)').matches) { if (!$('#sisi').classList.contains('buka')) bukaLaci(); }
  else if ($('#app').classList.contains('sisi-lipat')) terapkanLipat(false);
  const inp = $('#inpCariMenu');
  inp.focus(); inp.select();
}

/** Isi popover kartu pengguna: menu pribadi saja.
 *  Pemilih tema dicabut dari sini 10 Sep 2026 (pemilik): satu tempat saja, di
 *  Pengaturan > Setelan toko. Yang diterapkan ke layar tetap `terapkanTema`,
 *  dipanggil saat master ditarik. */
function bangunPopoverAkun(daftar) {
  const isi = (daftar || menuTampil()).filter(m => m.popover);
  $('#popoverIsi').innerHTML = isi.map(m =>
    `<a class="popover-item" role="menuitem" href="#/${m.id}" data-layar="${m.id}">` +
    `${svgIkon(m.id)}<span>${esc(m.label)}</span></a>`).join('');
}

function bukaPopoverAkun() {
  /* Gelembung nav tidak boleh menumpuk di atas popover — di tangkapan layar
     pemilik 9 Sep 2026 "Sistem · Cabang" menggantung tepat di atas kartu
     pengguna yang barusan dibuka. */
  sembunyiFlyoutSisi();
  siapkanGantiCabang();
  $('#popoverAkun').hidden = false;
  $('#btnKartuUser').setAttribute('aria-expanded', 'true');
  const f = $('#popoverAkun').querySelector('a, button, input');
  if (f) f.focus();
}
function tutupPopoverAkun(kembalikanFokus) {
  if ($('#popoverAkun').hidden) return;
  $('#popoverAkun').hidden = true;
  $('#btnKartuUser').setAttribute('aria-expanded', 'false');
  /* Fokus dikembalikan hanya bila ia masih DI DALAM popover. Menutup karena
     orang mengklik layar lain, lalu merebut fokusnya kembali ke kartu
     pengguna, adalah kursor yang melompat tanpa sebab. */
  if (kembalikanFokus && $('#popoverAkun').contains(document.activeElement)) {
    $('#btnKartuUser').focus();
  }
}

/**
 * Ganti cabang sesi, TANPA login ulang (bagian 280).
 *
 * `apiGantiCabang` sudah lengkap di server sejak 6 Sep 2026 dan tidak
 * disentuh di sini. Yang dicabut 9 Sep 2026 (KONTEKS §113-114) adalah
 * PEMANGGILNYA di layar — waktu itu tombolnya hidup di SELURUH layar
 * termasuk Kasir, dan kasir yang lupa baru pindah cabang bisa membayar
 * nota yang mendarat di cabang yang salah tanpa sadar.
 *
 * Versi ini sengaja lebih sempit dari yang dicabut: `bolehGantiCabang()`
 * menolak tombolnya sendiri saat layar sedang Kasir ATAU ada shift aktif.
 * Karena jalan ke Bayar/Buka shift/Tutup shift tidak pernah tersentuh,
 * tidak perlu Mode Tinjau (peringatan berlapis) yang dulu menyertainya —
 * risiko yang dijaganya tidak pernah muncul di sini.
 *
 * Fungsi-fungsi ini di LINGKUP ATAS berkas, bukan di dalam pasangEvent():
 * bukaPopoverAkun() (di atas) memanggil siapkanGantiCabang() dan keduanya
 * harus saling terlihat. Menaruhnya di dalam pasangEvent() melempar
 * ReferenceError setiap kali popover dibuka — popovernya gagal terbuka
 * SAMA SEKALI, tertangkap uji-menu-lipat.mjs (galat halaman + popover tidak
 * pernah terbuka saat sidebar dilipat).
 */
function bolehGantiCabang() {
  return !!APP_STATE.flag?.akses_lintas_cabang &&
         (APP_STATE.daftarCabang || []).length > 1 &&
         layarKini !== 'kasir' && !APP_STATE.idShift;
}

function siapkanGantiCabang() {
  const grup = $('#grupGantiCabang');
  if (grup) grup.hidden = !bolehGantiCabang();
}

async function mulaiGantiCabang(kode, tombol) {
  const semua = $$('#modalUmum [data-cabang]');
  semua.forEach(b => { b.disabled = true; });
  if (tombol) tombol.classList.add('sibuk');
  try {
    const d = await API.gantiCabang({ cabang: kode });
    /* Sesi LOKAL diperbarui di sini, bukan dibiarkan menyusul tarikan
       berikutnya. mulai() (ujung berkas ini) memulihkan sesi dari
       DB.kvGet('sesi') saat halaman dimuat ulang, SEBELUM satu permintaan
       pun terkirim ke server — tanpa baris ini, muat ulang di bawah
       membawa APP_STATE.cabang kembali ke yang LAMA sampai sesi berikutnya.
       nama_cabang ikut, kalau tidak tooltip sidebar tetap menyebut toko lama. */
    const sesi = await DB.kvGet('sesi', null);
    if (sesi) { sesi.cabang = kode; sesi.nama_cabang = (d && d.nama_cabang) || ''; await DB.kvSet('sesi', sesi); }
    /* Cabang pilihan DIINGAT untuk login berikutnya (keputusan pemilik 30 Sep
       2026, bagian 281). apiLogin mendahulukan cabang_terakhir kiriman
       perangkat di atas baris perangkat di server; tanpa baris ini login
       sesudahnya diam-diam membawa orangnya kembali ke cabang lama. */
    await DB.kvSet('cabang_terakhir', kode);
    location.reload();
  } catch (e) {
    Admin.toast(e.message || 'Gagal pindah cabang.', 'galat');
    semua.forEach(b => { b.disabled = false; });
    if (tombol) tombol.classList.remove('sibuk');
  }
}

/* ---------- Lencana nav & flyout mode terlipat (poin 5 & 7) ---------------
   Dua hal berbeda yang berbagi satu sumber angka, jadi ditulis berdampingan.
*/

/** Tulis angka lencana ke nav yang SUDAH ada. Tidak menggambar ulang navnya:
 *  `bangunNav()` memanggil `bukaLayar()` di ujungnya, dan menggambar ulang
 *  hanya untuk satu angka berarti setiap penyegaran berkala melempar layar
 *  yang sedang dibuka kembali ke layar awal. */
function gambarLencanaNav(dariServer) {
  const peta = APP_STATE.lencanaNav || {};
  gambarLonceng(Number(peta.persetujuan) || 0, dariServer);
  $$('#navSisi [data-lencana]').forEach(el => {
    const n = Number(peta[el.dataset.lencana]) || 0;
    el.hidden = !n;
    /* Angkanya dipotong di 99+. Lencana empat angka melebarkan dirinya sampai
       nama menunya terpotong, dan "berapa persisnya" bukan pertanyaan yang
       dijawab lencana — itu pertanyaan untuk layarnya. */
    if (n) el.innerHTML = (n > 99 ? '99+' : String(n)) +
      '<span class="hanya-pembaca"> menunggu tindakan</span>';
  });
  /* Judul grup (bagian 393): jumlah lencana menu yang TAMPIL di dalamnya —
     dibaca dari daftarnya sendiri, jadi menu yang tidak boleh dibuka akun ini
     tidak ikut terhitung. */
  $$('#navSisi [data-lencana-grup]').forEach(el => {
    const ul = el.closest('h2')?.nextElementSibling;
    let n = 0;
    if (ul) ul.querySelectorAll('[data-lencana]').forEach(x => { n += Number(peta[x.dataset.lencana]) || 0; });
    el.hidden = !n;
    el.textContent = n > 99 ? '99+' : String(n);
    el.title = n + ' menunggu tindakan';
  });
  $$('[data-lencana-tab]').forEach(el => isiLencanaTab(el, peta));
}

let _lencanaTerakhir = 0;

/**
 * Tarik angka lencana dari server.
 *
 * DIAM saat gagal, dan angka lama DIPERTAHANKAN. Dua alasan: lencana adalah
 * petunjuk, bukan catatan — kotak merah untuknya melatih orang mengabaikan
 * kotak merah; dan mengosongkannya saat jaringan tersendat membuat angkanya
 * berkedip hilang-muncul, yang terbaca sebagai "pekerjaannya sudah beres".
 *
 * `latar: true` untuk yang dipicu timer dan perpindahan layar. Tanpa itu
 * penanda sibuk menyala dan layar mengunci diri sendiri tiap lima menit tanpa
 * ada yang menekan apa pun — lihat _sibukOrang di api.js.
 */
/* ==================== GALAT YANG SENYAP (bagian 219) ====================
 *
 * LATAR BELAKANG. v1.225.0 terbit dengan tombol "Aset tetap baru" yang MATI,
 * dan tidak ada yang tahu selama sehari penuh. Ditekan, tidak terjadi apa-apa.
 * Satu-satunya jejaknya sebaris merah di konsol peramban yang tidak pernah
 * dibuka siapa pun — tidak ada galat di server, tidak ada keluhan, tidak ada
 * satu pun angka yang berubah.
 *
 * Yang ditangkap di sini HANYA yang tidak tertangkap siapa pun: `error` yang
 * lolos sampai window, dan promise yang gagal tanpa catch. Kegagalan yang
 * sudah jadi toast merah ke petugas TIDAK ikut — itu percakapan yang sudah
 * terjadi, dan mencampurnya membuat catatan ini ramai oleh hal normal sampai
 * yang sungguhan tenggelam.
 *
 * Antreannya menumpang denyut `tarik_master` yang sudah jalan tiap 5 menit,
 * jadi ongkos servernya NOL panggilan tambahan (bagian 167-168).
 */

/* Batas di KLIEN, bukan cuma di server. Yang dijaga di sini ukuran
   permintaan: antrean tanpa batas pada halaman yang galatnya beruntun akan
   membengkakkan denyut yang justru harus tetap ringan. */
const GALAT_MAKS_JENIS = 20;

/* Sidik jari HARUS sama bentuknya dengan `_sidikGalat` di 01_Util.gs — nomor
   baris dibuang, sebab bundel yang dibangun ulang menggesernya dan galat yang
   sama akan terhitung sebagai jenis baru tiap rilis. Yang di sini cuma untuk
   menggabung sebelum dikirim; yang menentukan tetap server. */
function _sidikGalatKlien(pesan, sumber) {
  return String(pesan || '').trim() + '|' + String(sumber || '').replace(/:\d+(:\d+)?$/, '');
}

/* Antrean hidup di memori DAN di localStorage. Alasannya: galat yang paling
   mahal justru yang membuat halamannya tidak bisa dipakai lagi, dan orang
   memuat ulang sebelum denyut berikutnya sempat jalan. Yang cuma di memori
   hilang bersama halaman yang ia coba laporkan. */
const GALAT_KUNCI = 'possk_galat';

function antreanGalat() {
  try { return JSON.parse(localStorage.getItem(GALAT_KUNCI) || '[]') || []; }
  /* Mode privat, kuota penuh, atau isi yang rusak: antrean kosong adalah
     jawaban yang benar. Melempar di sini menjatuhkan denyut sinkronisasi
     gara-gara catatan galat — menukar satu keluhan senyap dengan satu toko
     yang berhenti bekerja. */
  catch (e) { return []; }
}

/* Kuota penuh atau mode privat membuat `setItem` MELEMPAR — dan itu sengaja
   dibiarkan lolos ke `catatGalat`, yang membungkus seluruh jalur ini. Sebuah
   try/catch kedua sempat ditulis di sini; uji mutasi membuktikan ia membuat
   penjagaan "tidak melingkar" mustahil dibuat merah oleh mutasi mana pun —
   dua jaring bertumpuk untuk satu lubang, dan yang di bawah menyembunyikan
   apakah yang di atas masih ada. Fungsi ini hanya dipanggil dari `catatGalat`,
   jadi jaring itu memang berlebih. */
function simpanAntreanGalat(a) {
  localStorage.setItem(GALAT_KUNCI, JSON.stringify(a.slice(0, GALAT_MAKS_JENIS)));
}

function kosongkanAntreanGalat() {
  /* Sama seperti di atas: gagal mengosongkan berarti antreannya terkirim
     dua kali, dan server menggabungnya lewat sidik jari. Itu akibat yang
     jauh lebih ringan daripada melempar di tengah denyut. */
  try { localStorage.removeItem(GALAT_KUNCI); } catch (e) { /* lihat alasannya di atas */ }
}

/* PEMULIH POSISI LAYAR (PAKET 474, foto pemilik 1 Jan 2027: seluruh layar tablet tersangkut ±20 px terlalu ke atas).
   Halaman ini tidak pernah bergulir sendiri — yang bergulir hanya wadah di dalamnya — jadi scrollY atau offsetTop
   yang bukan nol selalu sisa dari peramban. PEMICUNYA BELUM TERBUKTI: kejadian pertama tiap pembukaan dicatat ke
   Audit › Error aplikasi, dan angka di sana yang menentukan, bukan dugaan.
   Selama kolom ketik fokus atau layar diperbesar TIDAK disentuh: di sana peramban memang menggeser halaman.
   Halaman Absen HP (absen.html) memang bergulir dan tidak memuat berkas ini. */
const PosisiLayar = (() => {
  const JEDA = 300;
  let tunda = null, pemicuAwal = '', tercatat = false, tinggiDihitung = false;
  const vv = () => window.visualViewport || null;
  const geser = () => Math.max(window.scrollY || 0, vv() ? vv().offsetTop : 0);
  const diperbesar = () => !!vv() && Math.abs(vv().scale - 1) > 0.01;
  const mengetik = () => {
    const e = document.activeElement;
    return !!e && (e.isContentEditable || e.tagName === 'TEXTAREA' ||
      (e.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|range|color|file|image)$/.test(e.type)));
  };
  /* Kurang dari satu piksel = pembulatan peramban, bukan tergeser. */
  const tergeser = () => geser() >= 1 && !diperbesar() && !mengetik();
  const ruangBawah = () => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom)';
    document.body.appendChild(d);
    const n = getComputedStyle(d).paddingBottom;
    d.remove();
    return n;
  };
  const angka = () => 'scrollY ' + Math.round(window.scrollY) + ', offsetTop ' + Math.round(vv() ? vv().offsetTop : 0) +
    ', innerHeight ' + window.innerHeight + ', visualViewport ' + Math.round(vv() ? vv().height : 0) +
    ', html ' + document.documentElement.offsetHeight + ', ruang bawah ' + ruangBawah();
  const pulihkan = async (pemicu) => {
    if (!tergeser()) { if (!geser()) tinggiDihitung = false; return; }
    const sebelum = tercatat ? '' : angka();
    window.scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 60));
    if (tergeser() && !tinggiDihitung) {
      /* Sekali per kejadian: tinggi kerangka diukur ulang, lalu dikembalikan di bingkai yang sama. */
      tinggiDihitung = true;
      const app = document.getElementById('app');
      if (app) { app.style.height = 'calc(100% - 1px)'; void app.offsetHeight; app.style.height = ''; }
      window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 60));
    }
    if (tercatat) return;
    tercatat = true;
    catatGalat('Layar tergeser', 'pemulih posisi', 'pemicu ' + pemicu + '; ' + sebelum + '; ' +
      (geser() < 1 ? 'pulih' : 'BELUM pulih, sisa ' + Math.round(geser())));
  };
  /** Ditunda supaya papan ketik selesai menutup; pemicu PERTAMA yang dicatat, bukan ekornya. */
  const periksa = (pemicu) => {
    if (!tunda) pemicuAwal = pemicu;
    clearTimeout(tunda);
    tunda = setTimeout(() => { tunda = null; pulihkan(pemicuAwal); }, JEDA);
  };
  const pasang = () => {
    if (vv()) ['resize', 'scroll'].forEach((j) => vv().addEventListener(j, () => periksa('visualViewport ' + j)));
    ['resize', 'scroll', 'pageshow'].forEach((j) => window.addEventListener(j, () => periksa(j)));
    document.addEventListener('focusout', () => periksa('focusout'));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') periksa('layar tampak lagi'); });
  };
  return { periksa, pasang };
})();

/* Penjaga terhadap DIRINYA SENDIRI: seluruh isi `catatGalat` dibungkus
   try/catch, jadi tidak ada satu pun lemparan yang lolos ke window.onerror
   untuk memanggilnya lagi. Lingkaran yang ditakutkan tidak bisa terbentuk.

   Sebuah bendera `_sedangCatatGalat` sempat ditulis di sini sebagai penjaga
   KEDUA. Uji mutasi membuktikan ia tidak pernah mengubah apa pun — dicabut,
   seluruh ujinya tetap hijau — jadi dibuang. Kode yang tidak bisa dibuat
   merah adalah kode yang tidak dijaga siapa pun, dan yang membacanya nanti
   akan mengira ia menahan sesuatu. Yang benar-benar menahan: try/catch. */
function catatGalat(pesan, sumber, jejak) {
  try {
    const p = String(pesan || '').trim();
    if (!p) return;
    const sidik = _sidikGalatKlien(p, sumber);
    const a = antreanGalat();
    const ada = a.filter(x => x.sidik === sidik)[0];
    if (ada) { ada.jumlah = (ada.jumlah || 1) + 1; simpanAntreanGalat(a); return; }
    /* Batasnya ada SATU, di `simpanAntreanGalat` (slice). Penjaga kedua
       sempat ditulis di sini juga; uji mutasi membuktikan ia tidak pernah
       mengubah apa pun, sebab slice sudah memotong sebelum disimpan — dan
       kode yang tidak bisa dibuat merah adalah kode yang tidak dijaga
       siapa pun. */
    a.push({
      sidik,
      pesan: p.substring(0, 300),
      sumber: String(sumber || '').substring(0, 200),
      jejak: String(jejak || '').substring(0, 800),
      versi: (typeof CONFIG !== 'undefined' && CONFIG.VERSI) ? String(CONFIG.VERSI) : '',
      layar: (location.hash || '').replace(/^#\/?/, '').substring(0, 40),
      jumlah: 1
    });
    simpanAntreanGalat(a);
  } catch (e) {
    /* Sengaja diam. Pencatat galat yang berisik saat gagal adalah sumber galat
       berikutnya, dan inilah yang benar-benar memutus lingkarannya. */
  }
}

function pasangPenangkapGalat() {
  /* DUA penangkap, dan keduanya wajib. `error` tidak pernah melihat promise
     yang gagal, dan `unhandledrejection` tidak pernah melihat galat sinkron.
     Memasang salah satunya saja meninggalkan separuh galat tetap senyap —
     dan separuh yang ditinggalkan justru yang lebih sering di kode yang
     penuh `async` seperti ini. Ada penjaga di uji.js yang menuntut keduanya. */
  window.addEventListener('error', (e) => {
    try {
      const sumber = (e.filename || '') + (e.lineno ? ':' + e.lineno : '');
      catatGalat(e.message || String(e.error || 'galat tanpa pesan'), sumber,
                 e.error && e.error.stack ? e.error.stack : '');
    /* Penangkap galat yang sendirinya melempar memanggil dirinya lagi lewat
       window.onerror, dan seterusnya sampai halamannya mati. */
    } catch (x) { /* lihat alasannya di atas */ }
  });
  window.addEventListener('unhandledrejection', (e) => {
    try {
      const r = e.reason;
      const pesan = r && r.message ? r.message : String(r);
      catatGalat('Promise gagal: ' + pesan, (r && r.fileName) || '',
                 r && r.stack ? r.stack : '');
    /* Sama seperti penangkap di atas: tidak boleh melempar, apa pun
       bentuk `reason` yang datang. */
    } catch (x) { /* lihat alasannya di atas */ }
  });
}

async function tarikLencanaNav(latar, segar) {
  if (!API.online) return;
  _lencanaTerakhir = Date.now();
  try {
    /* segar: lewati simpanan server 5 menit — sesudah aksi yang menyelesaikan tugas (bagian 393). */
    const d = await API.lencanaNav(Object.assign(latar ? { latar: true } : {}, segar ? { segar: true } : {}));
    APP_STATE.lencanaNav = d.lencana || {};
    gambarLencanaNav(true);
  } catch (e) { /* sengaja diam — lihat catatan di atas */ }
}

/** Segarkan setelah berpindah layar, tapi paling cepat sekali per menit.
 *  Yang dikejar: angka yang turun sesudah orang menyetujui perangkat atau
 *  menerima kiriman, tanpa perlu satu penangan khusus di tiap layar yang
 *  mengubahnya — dan tanpa satu permintaan tiap kali menu diklik. */
function segarkanLencanaNav() {
  if (Date.now() - _lencanaTerakhir < 60000) return;
  tarikLencanaNav(true);
}

let timerLencana = null;
/* ==================== DASHBOARD: PENYEGARAN OTOMATIS (PAKET 446.3) ====================
   Pemilik 23 Des 2026: "tambahkan auto refresh tiap 5 menit". Syaratnya di SINI karena layar yang terbuka
   dan kunci layar milik berkas ini: Dashboard terbuka, tab terlihat, layar tidak terkunci, online. Jarak
   5 menit dihitung Admin dari PERCOBAAN terakhir (pemuatan apa pun mengulangnya), jadi pewaktu ini cukup
   bertanya tiap 30 detik. Tab yang kembali terlihat langsung bertanya. Penyegaran BUKAN aktivitas: kunci
   layar tetap jatuh sesudah satu jam diam, dan di sana penyegaran berhenti (ADR-0406, ADR-0415). */
let timerSegarDash = 0, segarDashTerpasang = false;
/** Syarat hidup Dashboard — dipakai penyegaran 5 menit, gambar toko, dan denyut nota (admin.js, ADR-0735). */
function dashHidup() {
  return layarKini === 'dashboard' && document.visibilityState === 'visible' && !KunciLayar.terkunci && API.online;
}
/* Syaratnya terpenuhi lagi (tab kembali terlihat, kunci layar dibuka, koneksi kembali): gambar toko hidup lagi
   dan denyut nota bertanya sekali langsung. Pewaktunya milik admin.js dan hanya satu — login kedua tidak menumpuk. */
function bangunDenyutDash() {
  if (typeof Admin !== 'undefined' && typeof Admin.bangunDenyutDash === 'function') Admin.bangunDenyutDash();
}
function periksaSegarDash() {
  if (!dashHidup()) return;
  if (typeof Admin === 'undefined' || typeof Admin.segarkanDashOtomatis !== 'function') return;
  Admin.segarkanDashOtomatis(CONFIG.DASH_POLL_MS);
}
function mulaiSegarDash() {
  if (timerSegarDash) clearInterval(timerSegarDash);      // login kedua di tab yang sama tidak menumpuk pewaktu
  timerSegarDash = setInterval(periksaSegarDash, 30000);
  if (!segarDashTerpasang) {
    segarDashTerpasang = true;
    document.addEventListener('visibilitychange', periksaSegarDash);
    ['visibilitychange', 'kunci:lepas', 'koneksi:berubah'].forEach((j) => document.addEventListener(j, bangunDenyutDash));
  }
}

function mulaiLencanaNav() {
  /* clearInterval dulu: login kedua di tab yang sama akan menumpuk timer, dan
     timer yang menumpuk melipatgandakan permintaan tanpa satu pun tanda. */
  if (timerLencana) clearInterval(timerLencana);
  /* bangunNav() → bukaLayar() → segarkanLencanaNav() BARU SAJA menarik
     (bagian 497): sampai v1.365 di sini ditarik lagi tanpa syarat — dua
     tarikan lencana_nav yang sama (3,5 + 6,4 dtk server) pada detik yang sama
     dengan dasbor. Ditarik hanya bila belum ada tarikan semenit terakhir. */
  if (Date.now() - _lencanaTerakhir >= 60000) tarikLencanaNav(false);
  /* PENYETUJU diperiksa tiap 60 detik SELAMA layarnya terlihat (bagian 305):
     kasir yang menunggu persetujuan diskon berdiri di depan pembeli, dan 5
     menit terlalu lama. Yang lain tetap 5 menit. Tab tersembunyi = tidak ada
     panggilan — ongkos server hanya untuk perangkat yang sedang dipakai. */
  let n = 0;
  timerLencana = setInterval(() => {
    n++;
    const penyetuju = bolehLayar('persetujuan');
    if (penyetuju ? document.visibilityState === 'visible' : n % Math.round(CONFIG.LENCANA_POLL_MS / 60000) === 0) tarikLencanaNav(true);
  }, 60000);
}

/* ==================== ABSEN PETUGAS (bagian 519) ====================
   Pemilik 20 Nov 2026: tanpa akun & PIN — pilih nama, lalu SATU tombol yang
   sekaligus mengambil foto dari kamera depan. Tidak ada tombol ambil foto,
   ulangi, atau galeri. Perangkat tanpa kamera / izin kamera ditolak = absen
   ditolak. Foto 120×120 hitam-putih JPEG, jam dari server.

   Pop-up memakai Admin.modal di atas layar apa pun: keranjang, nota, dan shift
   tidak disentuh. Kamera dimatikan begitu modalnya hilang lewat jalan mana
   pun (Batal, Escape, klik luar, modal lain menimpa) — dijaga pengamat DOM,
   bukan penangan tiap tombol. */
const ABSEN_SISI = 120;
let _absenAliran = null, _absenData = null, _absenPengamat = null;
/* Giliran pop-up: naik tiap dibuka DAN tiap dibereskan. Kamera butuh 1–3 detik
   untuk menyala; kalau pop-upnya keburu ditutup, aliran yang datang belakangan
   milik giliran yang sudah lewat dan langsung dimatikan (peninjau-rilis).
   Menutup modal hanya mencabut kelas `tampil` — isinya tetap di DOM, jadi
   "elemennya masih ada" bukan tanda pop-upnya masih terbuka. */
let _absenGiliran = 0;
/* Kiriman absen sedang menunggu jawaban server (bagian 544). Selama itu Batal, Ganti
   nama, klik luar, dan Escape terkunci: yang sudah dikirim tidak bisa ditarik, dan pop-up
   yang tertutup membuat petugas mengira absennya batal padahal tercatat. */
let _absenMenunggu = false;
const tahanEscAbsen = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); } };
function kunciAbsen(ya) {
  _absenMenunggu = ya;
  document.removeEventListener('keydown', tahanEscAbsen, true);
  if (ya) document.addEventListener('keydown', tahanEscAbsen, true);
  $$('#absGanti, #absKirim, #absPilih button, #modalUmum.modal-absen .aksi-modal button').forEach((b) => { b.disabled = ya; });
}
/** Gambar berhenti + tanda "foto sudah diambil"; kameranya sendiri tetap hidup untuk mencoba lagi. */
function bekukanAbsen(ya) {
  const v = $('#absVideo'), t = $('#absTanda');
  if (t) t.hidden = !ya;
  if (v) { if (ya) v.pause(); else if (v.srcObject && v.paused) v.play().catch(() => { /* kamera dicabut */ }); }
}

function matikanKameraAbsen() {
  if (_absenAliran) { _absenAliran.getTracks().forEach((t) => t.stop()); _absenAliran = null; }
}
/* Pop-up absen hilang (jalan mana pun): kamera mati, gaya & pengamatnya dilepas.
   Terpisah dari matikanKameraAbsen: sesudah absen berhasil kameranya sudah
   mati tetapi pop-upnya masih terbuka menunggu OK. */
function bereskanAbsen() {
  _absenGiliran++;
  matikanKameraAbsen();
  if (_absenPengamat) { _absenPengamat.disconnect(); _absenPengamat = null; }
  $('#modalUmum').classList.remove('modal-absen');
  if (_absenMenunggu) kunciAbsen(false);   /* sesudah kelasnya dicabut: tombol modal LAIN tidak ikut dinyalakan */
  $('#tiraiUmum').removeEventListener('click', klikLuarAbsen);
  _absenFoto = '';
}
/* Klik di luar kotak menutup pop-up absen (titipan bagian 519). Hanya pop-up
   ini: modal isian lain sengaja tidak menutup saat tirainya tersentuh. */
function klikLuarAbsen(e) { if (e.target === e.currentTarget && !_absenMenunggu) Admin.tutupModal(); }

function pesanKameraAbsen(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') {
    const ap = perangkatApple();   /* PAKET 454: di iPhone/iPad izinnya di app Pengaturan */
    if (ap) return 'Kamera belum diizinkan. Buka Pengaturan ' + ap + ' → App → Safari (atau Chrome) → Kamera, lalu izinkan. ' +
           'Kalau pilihan App tidak ada, Safari dan Chrome ada langsung di daftar Pengaturan. Sesudah itu buka Absen lagi.';
    return 'Kamera belum diizinkan. Ketuk ikon di kiri alamat situs → Izin → Kamera → Izinkan, lalu buka Absen lagi. ' +
           'Kalau tablet menulis "Situs ini tidak dapat meminta izin Anda", tutup dulu tombol atau balon yang ' +
           'mengambang di layar (pintasan pena, balon chat), lalu coba lagi.';
  }
  return 'Absen hanya dari perangkat berkamera — pakai tablet toko.';
}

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
/** Satu bingkai video → kotak tengah 120×120, hitam-putih, JPEG base64. */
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

const arahAbsen = (p) => (!p.masuk ? 'masuk' : !p.pulang ? 'pulang' : '');

/* Daftar nama. `lain` = true menampilkan petugas cabang LAIN (bagian 520):
   yang absen di tablet ini aktif di cabang ini untuk hari ini. Daftar utamanya
   tetap pendek — petugas cabang lain di balik satu tombol. */
function gambarPilihAbsen(lain) {
  const d = _absenData;
  const tamu = d.lain || [];
  bekukanAbsen(false);
  $('#absNama').textContent = '';
  $('#absAksi').hidden = true;
  $('#absPilih').hidden = false;
  const nama = (p) => `<button type="button" class="tombol" data-abs-kode="${esc(p.kode)}">
      <span>${esc(p.nama)}</span>${p.masuk ? `<small>${p.pulang ? 'pulang ' + esc(p.pulang) : 'masuk ' + esc(p.masuk)}${p.cabang_absen ? ' · ' + esc(p.cabang_absen) : ''}</small>` : ''}</button>`;
  if (lain) {
    $('#absPilih').innerHTML = `<p class="petunjuk abs-tanya">Petugas cabang lain. Yang belum absen hari ini: dengan absen masuk di sini, Anda tercatat bertugas di cabang ini.</p>` +
      tamu.map(nama).join('') +
      '<button type="button" class="tombol abs-lebar" data-abs-lain="0"><span>← Petugas cabang ini</span></button>';
    return;
  }
  $('#absPilih').innerHTML = (d.petugas.length ? d.petugas.map(nama).join('')
    : '<p class="petunjuk">Belum ada petugas aktif di cabang ini.</p>') +
    (tamu.length ? '<button type="button" class="tombol abs-lebar" data-abs-lain="1"><span>Petugas cabang lain…</span></button>' : '');
}

function pilihNamaAbsen(kode) {
  const p = _absenData.petugas.concat(_absenData.lain || []).find((x) => x.kode === kode);
  if (!p) return;
  const arah = arahAbsen(p);
  $('#absNama').textContent = p.nama;
  $('#absPilih').hidden = true;
  $('#absAksi').hidden = false;
  const b = $('#absKirim');
  b.dataset.kode = p.kode;
  b.dataset.arah = arah;
  b.disabled = !arah;
  /* Ikon kamera selama tombolnya memotret (Paket 5 butir 5.11); yang sudah lengkap terkunci, tanpa ikon. */
  b.innerHTML = arah ? svgIkon('kamera') + '<span>' + esc('Absen ' + arah + ' — ' + p.nama) + '</span>'
                     : '<span>' + esc('Sudah masuk ' + p.masuk + ' dan pulang ' + p.pulang) + '</span>';
}

/* Foto yang sudah diambil disimpan selama pertanyaan "digantikan siapa?" / "siapa yang
   berjaga?" terbuka: jawabannya dikirim ulang dengan foto YANG SAMA, tanpa kamera lagi.
   _absenJamTanya = jam pertanyaan penjaga ("HH:MM:SS"), dikirim balik bersama jawabannya —
   server memakainya sebagai jam masuk (PAKET 437.1). */
let _absenFoto = '', _absenJamTanya = '';

/** 60 → "1 jam", 80 → "1 jam 20 menit". */
const lamaAbsen = (m) => { const j = Math.floor(m / 60), s = m % 60; return [j ? j + ' jam' : '', s ? s + ' menit' : ''].filter(Boolean).join(' ') || '0 menit'; };

/* Bahan pertanyaan pengganti yang dibawa absen_siap (bagian 544), dengan jam berjalan
   sejak jawaban server — BUKAN jam tablet. null = tidak pulang awal / server lama. */
function gantiSiapAbsen(kode) {
  const g = _absenData && _absenData.ganti && _absenData.ganti[kode];
  const w = /T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(String((_absenData || {}).waktu || ''));
  if (!g || !w) return null;
  const kini = Math.floor((+w[1] * 3600 + +w[2] * 60 + +(w[3] || 0) + (performance.now() - _absenData._terima) / 1000) / 60);
  if (kini >= g.selesai_menit) return null;
  const dua = (n) => String(n).padStart(2, '0');
  return { ...g, sisa_menit: g.selesai_menit - kini, jam: dua(Math.floor(kini / 60)) + '.' + dua(kini % 60) };
}

/* Bahan pertanyaan penjaga dari absen_siap (PAKET 437.1), dengan jam berjalan sejak jawaban
   server — bentuknya SAMA dengan detail galat PENJAGA. null = tidak terlambat / tanpa calon. */
function jagaSiapAbsen(kode) {
  const g = _absenData && _absenData.jaga;
  const w = /T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(String((_absenData || {}).waktu || ''));
  if (!g || !w) return null;
  /* PAKET 449.3: petugas berjam khusus tidak ikut hutang jam — terlambatnya dihitung server dari
     jamnya sendiri, dan ia tidak ditanya siapa yang berjaga. */
  if (((_absenData.petugas || []).concat(_absenData.lain || []).find((x) => x.kode === kode) || {}).khusus) return null;
  const det = Math.floor(+w[1] * 3600 + +w[2] * 60 + +(w[3] || 0) + (performance.now() - _absenData._terima) / 1000);
  const kini = Math.floor(det / 60), shift = kini < g.batas_shift ? 'PAGI' : 'MALAM';
  const mulai = shift === 'PAGI' ? g.pagi : g.malam, telat = kini - mulai;
  const calon = (g.calon || []).filter((c) => c.kode !== kode);
  if (telat <= g.tol || !calon.length) return null;
  const dua = (n) => String(n).padStart(2, '0'), jm = (m) => dua(Math.floor(m / 60)) + '.' + dua(m % 60);
  return { calon: calon.map((c) => ({ ...c, saldo: ((g.saldo || {})[c.kode] || {})[kode] || 0 })), shift,
           mulai_menit: mulai, mulai: jm(mulai), jam: jm(kini), terlambat_menit: telat,
           jam_tanya: dua(Math.floor(det / 3600)) + ':' + dua(Math.floor(det / 60) % 60) + ':' + dua(det % 60) };
}

/** Keterangan satu calon penjaga dari saldo pasangan (PAKET 437.1, teks disetujui pemilik). */
function ketJagaAbsen(c, telat) {
  const s = Number(c.saldo) || 0;
  if (s >= telat) return 'hutang ' + c.nama + ' ' + lamaAbsen(telat) + ' kepada Anda lunas · Anda tidak terlambat';
  if (s > 0) return 'hutang ' + c.nama + ' ' + lamaAbsen(s) + ' lunas, Anda berhutang ' + lamaAbsen(telat - s) + ' · tetap terlambat';
  return 'Anda berhutang ' + lamaAbsen(telat) + ' kepada ' + c.nama + ' · tetap terlambat';
}

/** "Shift pagi" / "Shift malam"; shift KHUSUS (PAKET 449.4) tidak pernah disebut "malam". */
const namaShiftTanyaAbsen = (s) => (s === 'KHUSUS' ? 'Jam Anda' : s === 'PAGI' ? 'Shift pagi' : 'Shift malam');

/** Datang terlambat (PAKET 437.1): siapa yang berjaga sejak shift mulai? */
function tanyaPenjagaAbsen(g) {
  const calon = g.calon || [], telat = Number(g.terlambat_menit) || 0, lama = lamaAbsen(telat);
  _absenJamTanya = String(g.jam_tanya || '');
  $('#absAksi').hidden = true;
  $('#absPilih').hidden = false;
  const butir = (atr, judul, ket) => `<button type="button" class="tombol abs-lebar abs-pilihan" ${atr}><span>${esc(judul)}</span>${ket ? '<small>' + esc(ket) + '</small>' : ''}</button>`;
  $('#absPilih').innerHTML = `<p class="petunjuk abs-tanya"><strong>Anda datang ${esc(lama)} terlambat.</strong> ${namaShiftTanyaAbsen(g.shift)} mulai ${esc(g.mulai)}, sekarang ${esc(g.jam)}.<br>` +
    `Siapa yang berjaga untuk Anda sejak ${esc(g.mulai)}?</p>` +
    calon.map((c) => butir(`data-abs-jaga="${esc(c.kode)}"`, c.nama, ketJagaAbsen(c, telat))).join('') +
    butir('data-abs-jaga=""', 'Tidak ada yang berjaga', 'tercatat terlambat ' + lama + ', tanpa hutang') +
    butir('data-abs-kembali="1"', '← Kembali', 'belum dicatat');
}

/** Pulang sebelum shift selesai (hutang jam, pemilik 20 Nov 2026; teks bagian 544). */
function tanyaPenggantiAbsen(g) {
  const calon = g.calon || [], lama = g.sisa_menit ? lamaAbsen(g.sisa_menit) : '';
  $('#absAksi').hidden = true;
  $('#absPilih').hidden = false;
  const kepala = lama
    ? `<strong>Anda pulang ${esc(lama)} lebih awal.</strong> ${namaShiftTanyaAbsen(g.shift)} selesai ${esc(g.selesai)}, sekarang ${esc(g.jam)}.<br>` +
      (calon.length ? `Siapa yang menggantikan Anda sampai ${esc(g.selesai)}?` : 'Belum ada yang bisa menggantikan. Pengganti Anda harus absen masuk dulu.')
    : 'Pulang sebelum shift selesai — digantikan siapa? Sisa jam shift tercatat sebagai hutang jam kepada teman yang dipilih.';
  const butir = (atr, judul, ket) => `<button type="button" class="tombol abs-lebar abs-pilihan" ${atr}><span>${esc(judul)}</span>${ket ? '<small>' + esc(ket) + '</small>' : ''}</button>`;
  $('#absPilih').innerHTML = `<p class="petunjuk abs-tanya">${kepala}</p>` +
    calon.map((c) => butir(`data-abs-ganti="${esc(c.kode)}"`, c.nama, lama && 'Anda berhutang ' + lama + ' kepada ' + c.nama)).join('') +
    butir('data-abs-ganti=""', 'Tidak digantikan', lama && 'pulang awal ' + lama + ', tanpa hutang') +
    butir('data-abs-kembali="1"', '← Kembali', 'belum dicatat');
}

/** Keterangan hasil absen MASUK; dijaga + tidak terlambat = hutang penjaganya lunas (PAKET 437.1). */
const ketMasukAbsen = (r) => r.penjaga && r.status !== 'TERLAMBAT'
  ? 'Dijaga ' + r.penjaga + ' · hutang ' + r.penjaga + ' ' + lamaAbsen(r.jaga_menit) + ' lunas · tidak terlambat'
  : r.status === 'TERLAMBAT'
    ? 'Terlambat ' + r.terlambat_menit + ' menit' + (r.penjaga ? ' · dijaga ' + r.penjaga + ' · hutang jam ' + r.jaga_menit + ' menit' : '')
    : 'Tepat waktu';

/* Jawaban yang hilang bisa berarti sudah tercatat (bagian 547). Mengulang aman:
   arahnya ikut dikirim, server memulangkan catatan yang sama. */
const pesanAbsenGagal = (e) => ['TIMEOUT', 'HTTP', 'SERVER_HTML'].includes(e.kode)
  ? 'Belum ada jawaban. Absen mungkin sudah tercatat. Tekan Absen lagi untuk memastikan.' : e.message || 'Absen gagal.';

/** Panggil `tulis(detik)` sekarang dan tiap detik; memulangkan penghentinya (PAKET 472.6). */
function detikAbsen(tulis) {
  const mulai = performance.now(), denyut = () => tulis(Math.floor((performance.now() - mulai) / 1000));
  denyut();
  const t = setInterval(denyut, 1000);
  return () => clearInterval(t);
}

async function kirimAbsen(pengganti, penjaga) {
  if (_absenMenunggu) return;
  const b = $('#absKirim'), giliran = _absenGiliran;
  const dijawab = pengganti !== undefined || penjaga !== undefined;
  const foto = !dijawab ? fotoAbsen($('#absVideo')) : _absenFoto;
  if (!foto) { $('#absPesan').innerHTML = `<div class="pesan galat">${esc('Kamera belum siap. Tunggu gambarnya muncul, lalu tekan lagi.')}</div>`; return; }
  _absenFoto = foto;
  bekukanAbsen(true);
  $('#absPesan').innerHTML = '';
  /* Pulang awal: tanya dulu, kirim sekali. Server tetap memeriksa ulang. */
  if (pengganti === undefined && b.dataset.arah === 'pulang') {
    const g = gantiSiapAbsen(b.dataset.kode);
    if (g) return tanyaPenggantiAbsen(g);
  }
  /* Datang terlambat (PAKET 437.1): tanya penjaganya dulu, kirim sekali. */
  if (!dijawab && b.dataset.arah === 'masuk') {
    const g = jagaSiapAbsen(b.dataset.kode);
    if (g) return tanyaPenjagaAbsen(g);
  }
  $('#absPilih').hidden = true;
  $('#absAksi').hidden = false;
  kunciAbsen(true);
  /* Hitungan detik di tombolnya (PAKET 472.6): yang menunggu tahu layarnya masih bekerja. */
  const henti = detikAbsen((n) => { if (giliran === _absenGiliran && b.isConnected) b.textContent = 'Mencatat… ' + n + ' detik'; });
  $('#absPesan').innerHTML = '<div class="pesan info">Foto sudah diambil — Anda boleh bergerak. Jam dicatat server…</div>';
  const lepas = () => { clearTimeout(lambat); if (giliran === _absenGiliran) kunciAbsen(false); };
  const lambat = setTimeout(() => {
    if (giliran === _absenGiliran) $('#absPesan').innerHTML = '<div class="pesan peringatan">Server lambat, masih mencoba. Jangan pergi dulu.</div>';
  }, CONFIG.ABSEN_LAMBAT_MS || 10000);
  try {
    const kirim = { id_perangkat: await idPerangkat(), kode_petugas: b.dataset.kode, arah: b.dataset.arah, foto };
    if (pengganti !== undefined) kirim.pengganti = pengganti;
    /* tanya_jaga: aplikasi ini mengenal pertanyaan penjaga (server tidak bertanya ke tablet lama). */
    if (b.dataset.arah === 'masuk') kirim.tanya_jaga = true;
    if (penjaga !== undefined) { kirim.penjaga = penjaga; kirim.jam_tanya = _absenJamTanya; }
    const r = await API.absen(kirim);
    /* Pop-upnya sudah berganti/hilang paksa: hasilnya jangan menimpa pop-up orang lain. */
    if (giliran !== _absenGiliran) { clearTimeout(lambat); Admin.toast('Absen ' + r.arah + ' ' + r.nama + ' tercatat ' + r.jam + '.', 'sukses'); return; }
    lepas();
    matikanKameraAbsen();
    _absenFoto = '';
    const ket = r.arah === 'masuk' ? ketMasukAbsen(r)
      : !r.pulang_awal ? ''
      : r.pengganti ? 'Digantikan ' + r.pengganti + ' · hutang jam ' + r.hutang_menit + ' menit'
      : 'Pulang sebelum shift selesai';
    $('#absIsi').innerHTML = `<div class="abs-hasil ${r.status === 'TERLAMBAT' || r.pulang_awal ? 'kuning' : 'hijau'}">
        <strong>${esc(r.nama)} — ${r.arah === 'pulang' ? 'keluar' : 'masuk'} ${esc(r.jam)}</strong>
        ${ket || r.sudah ? `<span>${esc(ket)}${r.sudah ? (ket ? ' · sudah' : 'Sudah') + ' tercatat sebelumnya' : ''}</span>` : ''}</div>${r.arah === 'pulang' ? pamitAbsen(r, b.dataset.kode) : ''}`;
    $('#modalUmum .aksi-modal').innerHTML = '<button type="button" class="tombol utama" data-tutup="1">' + ikonAksi('setujui') + '<span>OK</span></button>';
  } catch (e) {
    if (giliran !== _absenGiliran) { clearTimeout(lambat); Admin.toast(pesanAbsenGagal(e), 'galat'); return; }
    lepas();
    $('#absPesan').innerHTML = '';
    if (e.kode === 'PENGGANTI') {
      tanyaPenggantiAbsen(e.detail || {});
      if (pengganti) $('#absPesan').innerHTML = `<div class="pesan peringatan">${esc(e.message)}</div>`;
      return;
    }
    if (e.kode === 'PENJAGA') {
      tanyaPenjagaAbsen(e.detail || {});
      if (penjaga) $('#absPesan').innerHTML = `<div class="pesan peringatan">${esc(e.message)}</div>`;
      return;
    }
    _absenFoto = '';
    bekukanAbsen(false);
    pilihNamaAbsen(b.dataset.kode);
    $('#absPesan').innerHTML = `<div class="pesan galat">${esc(pesanAbsenGagal(e))}</div>`;
  } finally { henti(); }
}

async function bukaAbsen() {
  bereskanAbsen();
  const giliran = _absenGiliran;
  _absenData = null;
  Admin.modal('Absen', `<div id="absIsi" class="abs-isi">
      <p class="petunjuk">Ketuk nama Anda. Foto diambil otomatis saat tombol Absen ditekan.</p>
      <div class="abs-kamera"><video id="absVideo" autoplay playsinline muted></video>
        <span class="abs-nama-besar" id="absNama"></span><span class="abs-tanda" id="absTanda" hidden>✓ Foto sudah diambil</span></div>
      <div id="absPesan"></div>
      <div id="absPilih" class="abs-grid-nama"><p class="petunjuk" id="absSiapkan">Menyiapkan kamera dan daftar petugas… 0 detik</p></div>
      <div id="absAksi" class="abs-aksi" hidden>
        <button type="button" class="tombol" id="absGanti">← Ganti nama</button>
        <button type="button" class="tombol utama" id="absKirim"></button></div>
    </div>`, '<button type="button" class="tombol" data-tutup="1">' + ikonAksi('batal') + '<span>Batal</span></button>');
  $('#modalUmum').classList.add('modal-absen');
  const tirai = $('#tiraiUmum');
  /* #absIsi, bukan #absVideo: sesudah berhasil videonya diganti hasil, dan
     pop-upnya masih milik absen sampai di-OK. */
  _absenPengamat = new MutationObserver(() => {
    if (!tirai.classList.contains('tampil') || !$('#absIsi')) bereskanAbsen();
  });
  _absenPengamat.observe(tirai, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
  tirai.addEventListener('click', klikLuarAbsen);

  const tolak = (teks) => {
    matikanKameraAbsen();
    $('#absPilih').innerHTML = '';
    $('#absPesan').innerHTML = `<div class="pesan galat">${esc(teks)}</div>`;
  };
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return tolak(pesanKameraAbsen(null));
  const siapkan = $('#absSiapkan');
  const henti = detikAbsen((n) => { siapkan.textContent = 'Menyiapkan kamera dan daftar petugas… ' + n + ' detik'; });
  const [kam, siap] = await Promise.allSettled([
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }),
    idPerangkat().then((id) => API.absenSiap({ id_perangkat: id }))
  ]);
  henti();
  const video = $('#absVideo');
  if (giliran !== _absenGiliran || !video) {
    if (kam.status === 'fulfilled') kam.value.getTracks().forEach((t) => t.stop());
    return;
  }
  if (kam.status === 'fulfilled') { _absenAliran = kam.value; video.srcObject = _absenAliran; }
  if (siap.status === 'rejected') return tolak(siap.reason && siap.reason.message || 'Daftar petugas tidak terbaca.');
  if (kam.status === 'rejected') return tolak(pesanKameraAbsen(kam.reason));
  _absenData = siap.value;
  _absenData._terima = performance.now();
  $('#modalUmum h3').textContent = 'Absen — ' + (_absenData.nama_cabang || _absenData.cabang);
  gambarPilihAbsen();
  $('#absIsi').addEventListener('click', (e) => {
    const n = e.target.closest('[data-abs-kode]');
    if (n) return pilihNamaAbsen(n.dataset.absKode);
    const l = e.target.closest('[data-abs-lain]');
    if (l) return gambarPilihAbsen(l.dataset.absLain === '1');
    if (_absenMenunggu) return;
    const g = e.target.closest('[data-abs-ganti]');
    if (g) return kirimAbsen(g.dataset.absGanti);
    const jg = e.target.closest('[data-abs-jaga]');
    if (jg) return kirimAbsen(undefined, jg.dataset.absJaga);
    if (e.target.closest('[data-abs-kembali]')) { _absenFoto = ''; bekukanAbsen(false); $('#absPesan').innerHTML = ''; return pilihNamaAbsen($('#absKirim').dataset.kode); }
    if (e.target.closest('#absGanti')) { _absenFoto = ''; return gambarPilihAbsen(); }
    if (e.target.closest('#absKirim')) kirimAbsen();
  });
}

/* ==================== LONCENG (bagian 305) ====================
   Angka keputusan yang menunggu, di kepala SEMUA layar — hanya untuk akun yang
   boleh menyetujui sesuatu. Diklik: daftar ringkas dari kotak_persetujuan;
   keputusannya diambil di layar Persetujuan (satu tempat, satu cara). */
/* PAKET 468.9: lonceng bergoyang SEKALI saat angkanya naik. Pembandingnya angka terakhir dari SERVER untuk akun dan
   cabang yang sama — angka pertama, dan gambar ulang nav tanpa server (dariServer kosong), tidak pernah bergoyang. */
let _loncengLalu = { kunci: null, n: 0 };
function goyangLonceng() {
  const b = $('#btnLonceng'), i = b && b.querySelector('svg');
  /* Menunya sedang terbuka = animasinya sudah dipakai: kelasnya tidak akan pernah dilepas animationend. */
  if (!i || b.hidden || b.getAttribute('aria-expanded') === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  b.classList.add('goyang');
  i.addEventListener('animationend', () => b.classList.remove('goyang'), { once: true });
}
function gambarLonceng(n, dariServer) {
  const b = $('#btnLonceng');
  if (!b) return;
  b.hidden = !bolehLayar('persetujuan');
  if (dariServer) {
    const kunci = ((APP_STATE.user || {}).id_user || '') + '|' + (APP_STATE.cabang || '');
    if (_loncengLalu.kunci === kunci && n > _loncengLalu.n) goyangLonceng();
    _loncengLalu = { kunci, n };
  }
  const a = $('#loncengAngka');
  if (a) { a.hidden = !n; a.textContent = n > 99 ? '99+' : String(n); }
  b.setAttribute('aria-label', n ? n + ' menunggu persetujuan' : 'Tidak ada yang menunggu persetujuan');
}
function tutupPopoverLonceng() {
  const p = $('#popoverLonceng');
  if (p && !p.hidden) { p.hidden = true; $('#btnLonceng')?.setAttribute('aria-expanded', 'false'); }
}
async function bukaPopoverLonceng() {
  const p = $('#popoverLonceng'), b = $('#btnLonceng');
  if (!p || !b) return;
  if (!p.hidden) return tutupPopoverLonceng();
  p.hidden = false; b.setAttribute('aria-expanded', 'true');
  p.innerHTML = '<div aria-busy="true" style="padding:8px">' + rangkaBaris(3, ['82%']) + '</div>';
  const NAMA = { diskon: 'Diskon', void: 'Void', perangkat: 'Perangkat', coa: 'Akun baru', pembelian: 'Pembelian' };
  try {
    const butir = ((await API.kotakPersetujuan()) || {}).butir || [];
    p.innerHTML = `<div class="lonceng-kepala">Menunggu keputusan Anda <strong>${butir.length}</strong></div>` +
      (butir.length ? butir.slice(0, 8).map((x) => `<button type="button" class="lonceng-butir" data-lonceng-buka="1">
        <span class="lencana">${esc(NAMA[x.jenis] || x.jenis)}</span>
        <span class="lonceng-teks">${esc(x.judul)}<span class="meta-kecil">${esc(x.peminta || '')}${x.cabang ? ' · ' + esc(x.cabang) : ''} · ${esc(waktuTampil(x.waktu))}</span></span></button>`).join('')
        : '<p class="petunjuk" style="margin:8px">Tidak ada yang menunggu.</p>') +
      `<button type="button" class="tombol lonceng-semua" data-lonceng-buka="1">Buka Persetujuan${butir.length > 8 ? ' (' + butir.length + ')' : ''}</button>`;
  } catch (e) { p.innerHTML = `<div class="pesan galat" style="margin:8px">${esc(e.message)}</div>`; }
}

/**
 * FLYOUT saat sidebar terlipat.
 *
 * Menggantikan tooltip bawaan peramban, yang punya tiga masalah di rel 68px:
 * ia baru muncul sesudah jeda satu detik, ia tidak pernah muncul untuk fokus
 * papan ketik, dan ia tidak bisa memuat apa pun selain teks datar — sementara
 * yang hilang saat dilipat bukan cuma nama menunya, melainkan juga NAMA
 * KELOMPOKNYA (judul kelompok berubah jadi garis 1px) dan angka lencananya.
 *
 * `position: fixed`, bukan absolut di dalam sidebar. `.sisi-isi` bergulir
 * dengan `overflow-y:auto`, dan apa pun yang digambar di dalamnya terpotong di
 * tepi rel selebar 68px itu. Karena fixed, letaknya dihitung dari
 * getBoundingClientRect tiap kali ditampilkan — dan disembunyikan saat navnya
 * digulir, karena letak yang dihitung sekali akan tertinggal di belakang.
 *
 * `aria-hidden`: namanya sudah diumumkan `.item-nama` yang tetap ada di
 * dokumen. Mengumumkannya dua kali membuat pembaca layar menyebut tiap menu
 * dua kali.
 */
/**
 * Boleh tidaknya flyout muncul. TIGA syarat, dan ketiganya lahir dari kerusakan
 * yang dilaporkan pemilik 9 Sep 2026: "flyout sidebar nyangkut ketika diswipe".
 *
 * 1. Kelas `sisi-lipat` saja TIDAK CUKUP. Di layar sempit sidebar berubah jadi
 *    LACI, dan CSS lacinya mengembalikan seluruh label — tapi kelas
 *    `sisi-lipat` tetap menempel, karena keadaan lipat tersimpan per perangkat
 *    dan tidak ada yang mencabutnya saat lebar layar berubah. Jadi gelembungnya
 *    muncul di sebelah menu yang labelnya sudah terbaca jelas: dua nama untuk
 *    satu baris. Yang ditanya di sini LEBARNYA, bukan kelasnya — itu satu-satunya
 *    yang benar di semua breakpoint sekaligus.
 * 2. Perangkat sentuh tidak punya "berhenti di atas". Satu ketukan menembakkan
 *    mouseover lalu TIDAK PERNAH menembakkan mouseout, jadi gelembungnya
 *    tertinggal menggantung — persis "nyangkut" yang dilaporkan. `(hover: hover)`
 *    memisahkan tetikus sungguhan dari jari.
 * 3. Sidebar yang sedang jadi laci tidak pernah berflyout, apa pun lebarnya.
 */
function bolehFlyout() {
  const sisi = $('.sisi');
  if (!sisi || !$('#app').classList.contains('sisi-lipat')) return false;
  if (sisi.classList.contains('buka')) return false;      // sedang jadi laci
  if (sisi.offsetWidth > 100) return false;               // labelnya sudah terbaca sendiri
  /* Ditangkap dan DIABAIKAN dengan sengaja: peramban yang tidak punya
     matchMedia (atau melarangnya) tidak boleh mematikan flyout sama sekali —
     dua syarat di atas sudah cukup ketat. Yang hilang cuma penyaring sentuh. */
  try { if (!window.matchMedia('(hover: hover)').matches) return false; } catch (e) { /* tanpa matchMedia: lanjut */ }
  return true;
}

function tampilFlyoutSisi(a) {
  const el = $('#flyoutSisi');
  if (!el || !a || !bolehFlyout()) return;
  const id = a.dataset.layar;
  const m = MENU.find(x => x.id === id);
  const n = Number((APP_STATE.lencanaNav || {})[id]) || 0;
  el.innerHTML =
    (m && m.grup ? `<span class="flyout-grup">${esc(m.grup)}</span>` : '') +
    `<span class="flyout-nama">${esc((m && m.label) || a.textContent.trim())}</span>` +
    (n ? `<span class="sisi-lencana">${n > 99 ? '99+' : n}</span>` : '');
  el.hidden = false;
  const r = a.getBoundingClientRect();
  el.style.top = Math.round(r.top + r.height / 2) + 'px';
  el.style.left = Math.round(r.right + 8) + 'px';
}

function sembunyiFlyoutSisi() {
  const el = $('#flyoutSisi');
  if (el && !el.hidden) el.hidden = true;
}

/** Item nav yang BENAR-BENAR terjangkau — dipakai roving tabindex dan panah.
 *
 *  Item di kelompok yang terlipat dikeluarkan. Panah yang tetap melewatinya
 *  memindahkan fokus ke elemen yang tidak terlihat: kursornya hilang, dan
 *  tekanan Enter berikutnya membuka layar yang tidak pernah dilihat orangnya.
 *
 *  Diperiksa lewat CLASS, bukan lewat tata letak (`offsetParent`). Saat nav
 *  digambar ulang, atau selama layar login masih menutupi sidebar, seluruh
 *  sidebar belum punya tata letak sama sekali — pemeriksaan berbasis tata letak
 *  akan menjawab "tidak ada satu pun item" dan meninggalkan nav tanpa titik
 *  masuk Tab. */
const itemNav = () => $$('#navSisi a[data-layar]')
  .filter(a => !a.closest('.sisi-daftar')?.classList.contains('tutup'));

/** Hanya SATU item yang boleh bertabindex 0, dan itu titik masuk Tab ke nav. */
function pindahTitikTab(el) {
  const item = itemNav();
  if (!item.length) return;
  item.forEach(x => { x.tabIndex = -1; });
  (el && item.indexOf(el) !== -1 ? el : item[0]).tabIndex = 0;
}

/* ==================== ALAMAT: tab, periode, dan posisi gulir (PAKET 436.1 B10) ====================
   Pemilik memilih "Terima" (16 Des 2026): tab dan saringan diingat di alamat halaman, posisi gulir pulih saat Back.
   - Alamat DITULIS dengan replaceState (tidak menambah langkah riwayat): Back tetap pindah ke layar sebelumnya,
     lalu layar itu dibuka kembali di tab, periode, dan posisi gulir terakhirnya.
   - Tab ditulis hanya bila BUKAN tab pertama, periode hanya bila diganti orang — alamat bawaan tetap `#/kas`.
   - Kasir, Pengaturan Sistem, dan Bantuan dilewati: Kasir tidak diutak-atik, dua lainnya punya bagiannya sendiri.
   - Pulih: tab diklik dan periode dipilih SETELAH layarnya menggambar (ditunggu ≤ 8 dtk), gulir dipulihkan saat
     isinya sudah cukup tinggi. Hanya untuk Back/Maju dan alamat yang dibuka langsung; klik menu = dari atas. */
const Alamat = {
  LEWATI: ['kasir', 'sistem', 'bantuan'],
  gulir: {},           // hash → scrollTop terakhir layar itu
  periodeDiubah: {},   // id layar → periode pernah diganti orang pada kunjungan ini
  dariRiwayat: false,
  _slug: (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
  _layar: (id) => document.getElementById('layar' + id[0].toUpperCase() + id.slice(1)),
  _tab(el) {
    const tb = Array.from(el.querySelectorAll('.tab-modal')).find((t) => t.offsetParent !== null);
    if (!tb) return null;
    const tombol = Array.from(tb.querySelectorAll('button')).filter((b) => b.offsetParent !== null);
    return { tombol, aktif: tombol.find((b) => b.classList.contains('aktif')) };
  },
  _periode: (el) => Array.from(el.querySelectorAll('select.periode-pilih')).find((s) => s.offsetParent !== null),
  /** Tulis keadaan layar aktif ke alamat (tanpa langkah riwayat baru). */
  tulis() {
    const id = layarKini;
    if (!id || Alamat.LEWATI.includes(id) || idDariHash() !== id) return;
    const el = Alamat._layar(id);
    if (!el) return;
    let h = '#/' + id;
    const t = Alamat._tab(el);
    if (t && t.aktif && t.aktif !== t.tombol[0]) { const s = Alamat._slug(teksTab(t.aktif)); if (s) h += '/' + s; }
    const p = Alamat._periode(el);
    if (p && Alamat.periodeDiubah[id]) {
      let v = p.value;
      if (v === 'kustom') {
        const r = Periode._kustom[p.id], d = r && document.getElementById(r.o.dari), s = r && r.o.sampai && document.getElementById(r.o.sampai);
        v = d && s && d.value && s.value ? 'kustom.' + d.value + '.' + s.value : '';
      }
      if (v) h += '?p=' + encodeURIComponent(v);
    }
    if (location.hash !== h) history.replaceState(null, '', h);
  },
  /** Dipanggil bukaLayar SEBELUM layar berganti: posisi gulir layar lama disimpan atas alamatnya. */
  simpan(idLama) {
    if (!idLama || Alamat.LEWATI.includes(idLama)) return;
    const el = Alamat._layar(idLama);
    if (el) Alamat.gulir['#/' + idLama + (location.hash.startsWith('#/' + idLama) ? location.hash.slice(2 + idLama.length) : '')] = el.scrollTop;
  },
  /** Dipanggil bukaLayar SESUDAH layar dibuka: pulihkan tab/periode dari alamat, dan gulir bila datang dari riwayat. */
  pulihkan(id) {
    const dariRiwayat = Alamat.dariRiwayat;
    Alamat.dariRiwayat = false;
    Alamat.periodeDiubah[id] = false;
    if (Alamat.LEWATI.includes(id)) return;
    const hash = location.hash;
    const m = hash.match(/^#\/[a-z0-9_-]+(?:\/([a-z0-9_-]+))?(?:\?p=([^&#]*))?$/i) || [];
    let tab = m[1] || '', per = m[2] ? decodeURIComponent(m[2]) : '';
    const gulir = dariRiwayat ? Alamat.gulir[hash] : null;
    if (!tab && !per && !gulir) return;
    const el = Alamat._layar(id);
    if (!el) return;
    const batas = Date.now() + 8000;
    const langkah = () => {
      if (layarKini !== id || Date.now() > batas) return true;
      if (tab) {
        const t = Alamat._tab(el);
        const b = t && t.tombol.find((x) => Alamat._slug(teksTab(x)) === tab);
        if (!b) return false;
        if (!b.classList.contains('aktif')) b.click();
        tab = '';
        return false;   // tunggu isi tab baru tergambar
      }
      if (per) {
        const p = Alamat._periode(el);
        if (!p || !p.dataset.periodeSiap) return false;
        const k = per.match(/^kustom\.(\d{4}-\d{2}-\d{2})\.(\d{4}-\d{2}-\d{2})$/);
        const r = Periode._kustom[p.id];
        /* Alamat bisa datang dari luar (ditempel, bookmark): rentangnya wajib lolos aturan yang SAMA dengan kalender
           Kustom — tanggal sungguhan, dari ≤ sampai, tidak sesudah hari ini, ≤ maksHari (ADR-0637, ADR-0641; temuan
           peninjau v1.433.0). Yang tidak lolos diabaikan: periode bawaan layar tetap. */
        const sah = (x) => tanggalLokal(new Date(x + 'T00:00:00')) === x;
        const lolos = k && r && sah(k[1]) && sah(k[2]) && k[1] <= k[2] && k[2] <= tanggalLokal(new Date())
          && (!r.o.maksHari || _lamaHariIso(k[1], k[2]) <= r.o.maksHari);
        if (lolos) { Periode.isi(r.o, k[1], k[2]); r.selesai(); }
        else if (!k && Array.from(p.options).some((o) => o.value === per) && p.value !== per) { p.value = per; p.dispatchEvent(new Event('change', { bubbles: true })); }
        Alamat.periodeDiubah[id] = true;
        per = '';
        return false;
      }
      if (gulir) {
        if (el.scrollHeight - el.clientHeight < gulir) return false;   // isinya belum setinggi itu
        el.scrollTop = gulir;
      }
      return true;
    };
    if (langkah()) return;
    const mo = new MutationObserver(() => { if (langkah()) { mo.disconnect(); clearTimeout(akhir); } });
    mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    const akhir = setTimeout(() => mo.disconnect(), 8000);
  }
};
document.addEventListener('change', (e) => {
  if (e.isTrusted && e.target && e.target.matches && e.target.matches('select.periode-pilih') && layarKini) {
    Alamat.periodeDiubah[layarKini] = true;
    requestAnimationFrame(() => Alamat.tulis());
  }
}, true);

let _tanyaPindahJalan = false;
function bukaLayar(id) {
  /* Pengaturan Sistem dengan perubahan belum disimpan (PAKET 12.2): pindah layar ditanya dulu, dari jalur mana pun
     (menu, tombol Kembali peramban, cari menu, lencana). Alamatnya dikembalikan tanpa memicu hashchange. */
  if (layarKini === 'sistem' && id !== 'sistem' && typeof Admin !== 'undefined' && Admin.adaUbahanSistem && Admin.adaUbahanSistem()) {
    if (idDariHash() !== 'sistem') history.replaceState(null, '', '#/sistem');
    if (_tanyaPindahJalan) return;
    _tanyaPindahJalan = true;
    Admin.tanyaBuangUbahanSistem().then((ok) => { _tanyaPindahJalan = false; if (ok) bukaLayar(id); }, () => { _tanyaPindahJalan = false; });
    return;
  }
  if (layarKini !== id) Alamat.simpan(layarKini);   // PAKET 436.1 B10
  layarKini = id;
  PosisiLayar.periksa('pindah layar');   /* PAKET 474 */
  batalCari();         /* PAKET 452.3: gambar tabel yang masih menunggu jeda ketik dibuang saat pindah layar */
  Lompat.pindah(id);   /* PAKET 444.1: baris yang dimaksud lompatan dilepas saat pindah ke layar lain */
  /* Pita hasil back office tidak dibawa ke Kasir (bagian 473): di sana pita
     melayang, dan tiga pita sisa menutup kotak scan barcode. */
  if (id === 'kasir') { const pita = $('#pitaTumpuk'); if (pita) pita.innerHTML = ''; }
  sembunyiFlyoutSisi();
  segarkanLencanaNav();
  /* Hash disamakan DI SINI, bukan di penangan klik menu. Layar juga dibuka
     dari lencana bar atas, dari tombol di dalam layar lain, dan dari susulan
     rilis — kalau hashnya hanya ikut saat menu diklik, alamat di bilah alamat
     berbohong tepat pada jalur yang paling sering dipakai. */
  if (idDariHash() !== id) location.hash = '#/' + id;
  if (id === 'bantuan') bukaBantuan();   /* PAKET 12.5 */

  let aktif = null;
  /* Ruang lingkupnya `#sisi`, bukan `#navSisi`: sejak v1.148.0 tiga layar
     pribadi hidup di popover kartu pengguna, dan tautan di sana berhak atas
     penanda "sedang di sini" yang sama. */
  $$('#sisi a[data-layar]').forEach(a => {
    const ini = a.dataset.layar === id;
    a.classList.toggle('aktif', ini);
    /* aria-current MENDAMPINGI class 'aktif', tidak menggantikannya: yang satu
       untuk mata (batang biru + huruf tebal), yang satu untuk pembaca layar.
       Warna dan tebal huruf tidak pernah sampai ke pembaca layar. */
    if (ini) { a.setAttribute('aria-current', 'page'); aktif = a; }
    else a.removeAttribute('aria-current');
  });
  /* Layar yang tidak punya item nav (dibuka dari dalam layar lain) tetap harus
     meninggalkan satu titik masuk Tab — kalau tidak, seluruh nav hilang dari
     jangkauan keyboard sampai layar berganti lagi. */
  pindahTitikTab(aktif);

  $$('.layar').forEach(l => l.classList.remove('aktif'));
  const el = $('#layar' + id[0].toUpperCase() + id.slice(1));
  if (el) el.classList.add('aktif');
  /* PAKET 13.3: isi layar pudar-masuk 0,18 dtk (Kasir seketika); ingatan angka/daftar layar lama dilupakan. */
  if (el && typeof Gerak !== 'undefined') Gerak.layar(el, id);

  const m = MENU.find(x => x.id === id);
  menuJudulLayar = m || null;
  tulisJudulLayar();
  Alamat.pulihkan(id);   // PAKET 436.1 B10: tab/periode dari alamat; gulir bila lewat Back
  /* Tab baru tergambar sesudah data layarnya tiba, dan berganti saat ditekan:
     layar yang aktif diamati, judulnya ditulis ulang bila tab aktifnya berubah.
     Kasir tidak bertab dan tidak diamati (aturan tetap: Kasir tidak diutak-atik). */
  if (pengamatJudulLayar) {
    pengamatJudulLayar.disconnect();
    if (el && id !== 'kasir') pengamatJudulLayar.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  }
  gambarLencanaCabang(id);
  tutupLaci();
  /* Fokusnya TIDAK dikembalikan ke kartu pengguna: layar sudah berganti, dan
     melompatkan kursor kembali ke kaki sidebar sesudahnya tidak menolong
     siapa pun. */
  tutupPopoverAkun(false);

  if (m && m.admin) return Admin.muat(id);
  /* Laporan memuat sendiri saat pertama dibuka, dengan periode yang terpilih
     di dropdown (bawaannya Hari ini) — layar laporan yang terbuka kosong dan
     menunggu ditekan adalah langkah yang tidak perlu ada. Pembukaan berikutnya
     membiarkan rentang yang sedang dilihat. */
  /* Lewat API.tugas(baca) seperti layar back office (ADR-0606, Paket 3 butir 3.3): dibuka lewat tombol
     Kembali atau alamat (tanpa ketukan di halaman), tiga layar ini dulu tidak dikunci sama sekali
     selama memuat pertama. */
  if (id === 'laporan' && !LAP.dari) return API.tugas(() => terapkanPeriodeLaporan($('#lapPeriode')?.value || 'hari'), { baca: true });
  /* Alasan yang sama persis dengan Laporan di atas, diterapkan ke Keuangan
     21 Sep 2026: layar yang terbuka kosong dan menunggu ditekan adalah
     langkah yang tidak perlu ada. `!keuTerakhir` membuatnya sekali saja —
     pembukaan berikutnya membiarkan tab yang sedang dilihat, dan tidak
     menambah satu pun panggilan server. */
  if (id === 'keuangan' && !keuTerakhir) return API.tugas(() => pilihTabKeu('labarugi'), { baca: true });
  /* Alasan yang sama untuk Jurnal & Tutup Buku (bagian 306): dimuat sekali
     saat pertama dibuka; berikutnya yang memuat ulang adalah periode/cabang. */
  /* Juga bila masih menampilkan angka tersimpan (gagal diperbarui): tandanya
     menyuruh membuka ulang, jadi membuka ulang wajib memuat (bagian 369). */
  if (id === 'jurnal' && (!jrnDimuat || $('#hasilJurnal')?.dataset.basi)) { jrnDimuat = true; return API.tugas(() => muatTabJrn(), { baca: true }); }
  if (id === 'riwayat') return gambarRiwayat();
  if (id === 'pengaturan') {
    pasangTabKartu($('#layarPengaturan .petak'), 'pengaturan', { printer: 'Printer', label: 'Kertas label', data: 'Data & sinkronisasi' },   // bagian 432
      'Pengaturan di layar ini hanya berlaku untuk perangkat ini.');
    return perbaruiInfoData();
  }
  if (id === 'shift') return periksaShift();
  if (id === 'tentang') return gambarTentang();
  if (id === 'kasir') { $('#inpCari').focus(); Tahanan.segarkanLencana(); }
}

/* ---------- Sidebar: laci (layar sempit) & lipat (layar lebar) ---------- */

/** Elemen yang membuka laci — fokus dikembalikan ke sini saat laci ditutup. */
let pemicuLaci = null;

/** Yang bisa menerima fokus DI DALAM sidebar, dalam urutan tampil. */
const fokusSisi = () => Array.from($('#sisi').querySelectorAll(
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'))
  .filter(el => el.offsetParent !== null || el === document.activeElement);

function bukaLaci() {
  /* Disimpan SEBELUM fokus dipindahkan. */
  pemicuLaci = document.activeElement;
  $('#sisi').classList.add('buka');
  $('#tiraiSisi').classList.add('buka');
  $('#btnLaci').setAttribute('aria-expanded', 'true');
  /* Fokus masuk ke dalam laci. Tanpa ini pembaca layar tetap membaca halaman
     di belakang tirai, dan Tab pertama membawa orang ke bar atas yang justru
     sedang tertutup — mereka menekan Enter pada tombol yang tidak terlihat. */
  /* PAKET 436.1 B3: di layar sentuh yang pertama BUKAN kotak cari menu (keyboard akan menutupi laci). */
  const f = fokusSisi();
  const pertama = mouseHalus() ? f[0] : f.find((el) => !el.matches('input, textarea'));
  if (pertama) pertama.focus();
}
function tutupLaci() {
  const tadinyaBuka = $('#sisi').classList.contains('buka');
  $('#sisi').classList.remove('buka');
  $('#tiraiSisi').classList.remove('buka');
  $('#btnLaci').setAttribute('aria-expanded', 'false');
  /* Fokus dikembalikan HANYA kalau lacinya memang tadi terbuka. `tutupLaci()`
     dipanggil pada tiap pergantian layar, termasuk di layar lebar yang lacinya
     tidak pernah ada — merebut fokus di sana akan melempar kursor orang keluar
     dari kolom yang sedang diketiknya. */
  if (tadinyaBuka && pemicuLaci && document.contains(pemicuLaci)) {
    /* Kecuali fokusnya sudah dipindahkan ke DALAM layar oleh yang memanggil —
       `bukaLayar('kasir')` menaruhnya di kotak cari, dan itu tujuan yang lebih
       baik daripada tombol ☰. */
    if (!$('#sisi').contains(document.activeElement)) { /* sudah pindah, biarkan */ }
    else pemicuLaci.focus();
  }
  if (tadinyaBuka) pemicuLaci = null;
}

/** Keadaan lipat diingat per perangkat — PC kasir sempit dan tablet gudang
 *  punya kebiasaan berbeda, dan tidak ada yang mau melipatnya tiap pagi. */
async function terapkanLipat(lipat, simpan = true) {
  $('#app').classList.toggle('sisi-lipat', !!lipat);
  /* Dilipat: kotak cari jadi ikon — hasil yang sedang tampil dibuang, daftar menu kembali (ADR-0652). */
  if (lipat && $('#inpCariMenu') && $('#inpCariMenu').value) tutupHasilCariMenu(true);
  /* Flyout cuma hidup di mode terlipat. Membentangkan sidebar sementara
     gelembungnya masih terbuka meninggalkannya menggantung di tengah layar,
     menunjuk item yang sekarang punya labelnya sendiri. */
  sembunyiFlyoutSisi();
  $('#btnLipat').setAttribute('title', lipat ? 'Bentangkan menu (Ctrl+B)' : 'Lipat menu (Ctrl+B)');
  $('#btnLipat').innerHTML = lipat
    ? '<svg class="ikon-svg" viewBox="0 0 24 24"><path d="M4 5h16M4 12h16M4 19h16"/></svg>'
    : '<svg class="ikon-svg" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9.5 4v16"/></svg>';
  if (simpan) await DB.kvSet('sisi_lipat', !!lipat);
}

/* ==================== IDENTITAS PERANGKAT ====================
 *
 * Id ini adalah SATU-SATUNYA hal yang membuat perangkat dikenali. Kehilangannya
 * tidak menampilkan galat apa pun — yang terjadi, login berikutnya ditolak
 * dengan "Perangkat ini belum disetujui", dan sebuah baris MENUNGGU baru lahir
 * di daftar Owner. Audit 16 Sep 2026: 22 baris perangkat untuk segelintir alat,
 * dengan satu nama yang sama muncul lima kali.
 *
 * Karena itu dua lapis pertahanan, dan keduanya murah:
 *
 * 1. MINTA PENYIMPANAN AWET. Tanpa itu penyimpanan situs berstatus
 *    "best-effort" dan peramban berhak membuangnya sendiri. Diperiksa di PC
 *    pemilik 16 Sep 2026: navigator.storage.persisted() menjawab FALSE.
 * 2. CADANGAN DI localStorage. IndexedDB dan localStorage tidak selalu hilang
 *    bersamaan; yang selamat memulihkan yang hilang. Dua-duanya hilang hanya
 *    kalau data situs memang dihapus dengan sengaja — dan itu memang berarti
 *    perangkat baru.
 */
async function mintaPenyimpananAwet() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch (e) { return null; }   // peramban yang memblokir penyimpanan situs
}

async function idPerangkat() {
  mintaPenyimpananAwet();        // sengaja TIDAK ditunggu — tidak menahan login
  let id = await DB.kvGet('id_perangkat', null);

  /* IndexedDB kosong tapi localStorage masih ingat: dipulihkan, BUKAN dibuat
     baru. Inilah yang menyelamatkan perangkat yang sudah disetujui dari harus
     disetujui ulang dari nol. */
  if (!id) {
    try { id = localStorage.getItem('id_perangkat') || null; } catch (e) { id = null; }
    if (id) await DB.kvSet('id_perangkat', id);
  }

  if (!id) {
    id = 'DEV-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
    await DB.kvSet('id_perangkat', id);
  }

  /* Ditulis ulang TIAP KALI, bukan cuma saat dibuat: perangkat yang sudah
     terdaftar sebelum cadangan ini ada belum punya salinannya. */
  try { localStorage.setItem('id_perangkat', id); } catch (e) { /* diblokir */ }
  return id;
}
const namaPerangkat = () => (navigator.userAgentData?.platform || navigator.platform || 'Perangkat') +
                            ' · ' + (screen.width + 'x' + screen.height);

/* ==================== LOGIN ==================== */
let pinBuffer = '';

function gambarPin() {
  $('#titikPin').innerHTML = Array.from({ length: 6 },
    (_, i) => `<span class="${i < pinBuffer.length ? 'isi' : ''}"></span>`).join('');
  /* OK dimatikan selama PIN belum genap 6 digit.
     Dibiarkan hidup, satu-satunya keluaran yang bisa dicapai adalah pesan
     "PIN 6 digit." — dan tombol yang hanya bisa menghasilkan galat itu jebakan,
     bukan tombol. Lebih jelas mematikannya: enam titik di atasnya sudah
     memberitahu berapa lagi yang kurang. */
  const okBtn = $('.papan-pin button[data-pin="masuk"]');
  if (okBtn) okBtn.disabled = pinBuffer.length < 6;
}

/* Penjaga login ganda. Dulu digit ke-6 yang memulai login, tapi pinBuffer tetap
   berisi 6 angka selama menunggu server — satu ketukan lagi memicu login KEDUA dengan
   PIN yang sama: dua sesi, dua token, dua kali mulaiSesi() berjalan bersamaan,
   dan token pertama menggantung. Penanda sibuk per-tombol tidak menolong di sini
   karena tombol yang ditekan berikutnya adalah tombol yang berbeda. */
let _sedangLogin = false;

/* SIDIK PIN UNTUK LOGIN OFFLINE (bagian 379, tinjauan keamanan S1).
   Dulu login tanpa internet cukup mencocokkan USERNAME pemakai terakhir —
   PIN apa pun diterima, dan siapa pun yang memegang perangkat bisa masuk
   memakai sesi tersimpan. Kini setiap login daring yang berhasil menyimpan
   SIDIK PIN (PBKDF2-SHA256 ber-garam lewat WebCrypto — bukan PIN-nya), dan
   login offline hanya masuk bila PIN yang diketik cocok. Lima PIN salah
   berturut-turut mengunci login offline 15 menit, seperti di server. */
const SIDIK_PIN_PUTARAN = 150000, SIDIK_MAKS_GAGAL = 5, SIDIK_KUNCI_MENIT = 15;
const _heks = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
async function sidikPin(pin, garam) {
  const enc = new TextEncoder();
  const kunci = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bit = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(garam),
    iterations: SIDIK_PIN_PUTARAN }, kunci, 256);
  return _heks(new Uint8Array(bit));
}
async function simpanSidikPin(username, pin) {
  const garam = _heks(crypto.getRandomValues(new Uint8Array(16)));
  await DB.kvSet('sidik_pin', { username: String(username).toLowerCase(), garam, sidik: await sidikPin(pin, garam) });
  await DB.kvSet('gagal_offline', null);
}
/** true = cocok, false = salah, null = belum ada sidik untuk username ini. */
async function cocokSidikPin(username, pin) {
  const s = await DB.kvGet('sidik_pin', null);
  if (!s || s.username !== String(username).toLowerCase()) return null;
  return (await sidikPin(pin, s.garam)) === s.sidik;
}

/* AKUN TANPA SIDIK PIN (ADR-0592, Paket 1 butir 1.4b). Sidik di atas tersimpan
   di perangkat, dan PIN cuma 6 angka: pemegang tablet bisa menyalinnya lalu
   mencoba sejuta kemungkinan di luar, tanpa satu pun batas percobaan. Untuk
   kasir risikonya diterima — tanpa sidik ia tidak bisa berjualan saat internet
   mati. Untuk Owner dan akun yang mengawasi tanpa berjualan (tanda "mode
   lihat" — hari ini Head Admin) tidak ada yang ditukar: mereka tidak
   berjualan, sedangkan PIN-nya membuka semuanya. Akibat yang diterima pemilik
   (30 Nov 2026): tanpa internet akun-akun itu tidak bisa masuk DAN tidak bisa
   membuka kunci layar — menunggu internet, atau Keluar. Kode peran Head Admin
   hidup di data, jadi dikenali dari tandanya, bukan dari namanya. */
const tanpaSidikPin = (peran, flag) => String(peran || '') === 'OWNER' || !!(flag && flag.mode_lihat);
/** Simpan sidik untuk akun yang boleh; BUANG sidik lama milik akun yang tidak
    boleh (tersimpan sebelum aturan ini ada). `pin` kosong = tidak menyimpan. */
async function catatSidikPin(username, pin, peran, flag) {
  if (tanpaSidikPin(peran, flag)) {
    const s = await DB.kvGet('sidik_pin', null);
    if (s && s.username === String(username || '').toLowerCase()) await DB.kvSet('sidik_pin', null);
    return;
  }
  if (pin) await simpanSidikPin(username, pin);
}

/* ==================== KUNCI LAYAR (bagian 406) ====================
   Pemilik 15 Okt 2026: perangkat back office yang ditinggal terbuka tidak
   boleh terbuka sampai berjam-jam. Diam 1 jam di layar mana pun KECUALI Kasir
   → layar ditutup, dibuka dengan PIN akun yang sama. Halaman di belakangnya
   tetap utuh (bukan keluar): borang setengah diisi tidak hilang, antrean nota
   dan sinkron tetap jalan. Keadaan terkunci disimpan di perangkat — tanpa itu
   memuat ulang halaman melompati kuncinya. Diam juga dihitung dari waktu
   aktivitas terakhir yang disimpan: tablet yang tidur semalam terkunci saat
   bangun. Offline: PIN dicocokkan dengan sidik login offline (bagian 379),
   dengan penghitung salah yang sama. */
const KunciLayar = (() => {
  const DIAM_MS = 60 * 60 * 1000, SIMPAN_MS = 30 * 1000;
  let terakhir = Date.now(), tersimpan = 0, terkunci = false, terpasang = false;
  const dikecualikan = () => layarKini === 'kasir';
  const simpan = (k, v) => DB.kvSet(k, v).catch(() => { /* penyimpanan diblokir: penghitung di memori tetap jalan */ });
  function catatTerakhir(paksa) {
    if (!paksa && Date.now() - tersimpan < SIMPAN_MS) return;
    tersimpan = Date.now();
    simpan('kunci_terakhir', terakhir);
  }
  function aktif() { if (terkunci) return; terakhir = Date.now(); catatTerakhir(false); }
  function periksa() {
    if (terkunci || !APP_STATE.user) return;
    if (dikecualikan()) { terakhir = Date.now(); catatTerakhir(false); return; }
    if (Date.now() - terakhir >= DIAM_MS) kunci();
  }
  function kunci() {
    terkunci = true;
    simpan('terkunci', { id_user: APP_STATE.user.id_user });
    $('#kunciNama').textContent = (APP_STATE.user.nama || APP_STATE.user.username || '');
    $('#kunciPin').value = '';
    pesan('#kunciPesan', '');
    $('#kunciLayar').hidden = false;
    setTimeout(() => $('#kunciPin').focus(), 50);
  }
  function lepas() {
    terkunci = false;
    terakhir = Date.now();
    catatTerakhir(true);
    simpan('terkunci', null);
    $('#kunciLayar').hidden = true;
    /* Kartu cabang Dashboard berhenti selama terkunci; kabar ini membangunkannya (ADR-0735). */
    document.dispatchEvent(new Event('kunci:lepas'));
  }
  async function bukaOffline(pin) {
    /* Akun tanpa sidik (ADR-0592): ditolak lebih dulu, juga bila sidik lamanya
       masih tertinggal di perangkat ini. */
    if (tanpaSidikPin(APP_STATE.user.peran, APP_STATE.flag)) {
      return pesan('#kunciPesan', 'Tanpa internet, akun ini tidak bisa membuka kunci. Tunggu internet kembali, atau tekan Keluar.', 'galat');
    }
    const gagal = (await DB.kvGet('gagal_offline', null)) || { n: 0, sampai: 0 };
    const sisa = Math.ceil((Number(gagal.sampai || 0) - Date.now()) / 60000);
    if (sisa > 0) return pesan('#kunciPesan', 'Tanpa internet — terlalu banyak PIN salah. Coba lagi dalam ' + sisa + ' menit, atau tunggu internet.', 'galat');
    const cocok = await cocokSidikPin(APP_STATE.user.username, pin).catch(() => null);
    if (cocok === true) { await DB.kvSet('gagal_offline', null); return lepas(); }
    if (cocok === false) {
      const n = Number(gagal.n || 0) + 1;
      await DB.kvSet('gagal_offline', { n: n >= SIDIK_MAKS_GAGAL ? 0 : n,
        sampai: n >= SIDIK_MAKS_GAGAL ? Date.now() + SIDIK_KUNCI_MENIT * 60000 : 0 });
      return pesan('#kunciPesan', 'Tanpa internet — PIN salah.', 'galat');
    }
    pesan('#kunciPesan', 'Tanpa internet, PIN belum bisa diperiksa di perangkat ini. Tunggu internet kembali.', 'galat');
  }
  async function buka() {
    const tbl = $('#kunciBuka');
    if (tbl.disabled) return;
    const pin = $('#kunciPin').value.trim();
    if (!/^\d{6}$/.test(pin)) return pesan('#kunciPesan', 'PIN 6 digit.', 'galat');
    tbl.disabled = true;
    try {
      await API.bukaKunci({ pin });
      lepas();
    } catch (e) {
      if (e.kode === 'JARINGAN' || e.kode === 'OFFLINE') await bukaOffline(pin);
      else pesan('#kunciPesan', e.kode === 'AUTH' ? 'PIN salah.' : e.message, 'galat');
    } finally {
      tbl.disabled = false;
      $('#kunciPin').value = '';
    }
  }
  function keluar() {
    if (APP_STATE.idShift) {
      return pesan('#kunciPesan', 'Shift masih buka. Buka kunci dengan PIN, lalu tutup shift sebelum keluar.', 'galat');
    }
    simpan('terkunci', null);
    keluarAkun();
  }
  /** Login baru (daring/offline): diam dihitung dari sekarang, kunci lama dibuang. */
  async function segarkan() {
    terakhir = Date.now();
    await simpan('kunci_terakhir', terakhir);
    await simpan('terkunci', null);
  }
  /** Penangan kunci (tombol Buka, Enter, Keluar, penahan ketikan) dipasang
   *  SEKALI dan SEBELUM layar bisa terkunci — pulihkan() mengunci di awal
   *  mulaiSesi, jauh sebelum mulai(); tanpa ini tombol Buka mati selama
   *  dialog "PIN masih PIN awal" menunggu di bawah lapisan kunci (catatan
   *  peninjau-rilis atas perbaikan sebelumnya). */
  function pasang() {
    if (!terpasang) {
      terpasang = true;
      ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((nama) => document.addEventListener(nama, (e) => {
        if (!terkunci) return aktif();
        /* Selagi terkunci, ketikan & sentuhan di luar kotak kunci tidak sampai ke
           aplikasi di belakangnya (pintasan keyboard layar back office). */
        if (!(e.target && e.target.closest && e.target.closest('#kunciLayar'))) {
          e.stopPropagation();
          if (nama === 'keydown') e.preventDefault();
        }
      }, { capture: true, passive: nama === 'wheel' || nama === 'touchstart' }));
      setInterval(periksa, 30 * 1000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') periksa(); });
      $('#kunciBuka').addEventListener('click', buka);
      $('#kunciPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') buka(); });
      $('#kunciKeluar').addEventListener('click', keluar);
    }
  }
  async function mulai() {
    pasang();
    const t = await DB.kvGet('terkunci', null).catch(() => null);
    terakhir = Number(await DB.kvGet('kunci_terakhir', 0).catch(() => 0)) || Date.now();
    if (t && t.id_user === APP_STATE.user.id_user) kunci();
    else periksa();
  }
  /** Kunci yang tersimpan dipulihkan PALING AWAL saat sesi dibuka — sebelum
   *  data dimuat dan sebelum dialog apa pun (catatan peninjau-rilis: dulu baru
   *  di ujung mulaiSesi, jadi isi layar sempat terbaca di belakang dialog "PIN
   *  masih PIN awal"). Diam 1 jam dinilai belakangan di mulai(), sesudah layar
   *  pertamanya diketahui (Kasir dikecualikan). */
  async function pulihkan() {
    pasang();
    const t = await DB.kvGet('terkunci', null).catch(() => null);
    if (t && APP_STATE.user && t.id_user === APP_STATE.user.id_user) kunci();
  }
  /** Sesi berakhir (token habis 04.00) selagi terkunci: lapisan kunci DIANGKAT
   *  supaya dialog "Sesi berakhir" terlihat dan bisa ditekan. Tanpa ini PIN
   *  yang benar pun dijawab "sesi berakhir", Keluar ditolak karena shift buka,
   *  dan tablet tanpa tombol Esc terkurung (catatan peninjau-rilis). Tidak ada
   *  yang terbuka: tokennya sudah mati, berikutnya layar login. */
  function lepasPaksa() {
    terkunci = false;
    simpan('terkunci', null);
    $('#kunciLayar').hidden = true;
  }
  return { mulai, segarkan, periksa, pulihkan, lepasPaksa, get terkunci() { return terkunci; },
           /* Untuk uji peramban: mundurkan aktivitas terakhir tanpa menunggu sejam; buka kunci tanpa PIN. */
           _mundur: (ms) => { terakhir -= ms; }, _lepas: lepas };
})();

async function login(pakaiPassword = false) {
  if (_sedangLogin) return;
  const username = $('#inpUsername').value.trim();
  if (!username) return pesan('#pesanLogin', 'Username wajib diisi.', 'galat');
  const kredensial = pakaiPassword ? { password: $('#inpPassword').value } : { pin: pinBuffer };
  if (!pakaiPassword && pinBuffer.length < 6) return pesan('#pesanLogin', 'PIN 6 digit.', 'galat');

  pesan('#pesanLogin', 'Menghubungi server…', 'info');

  /* Tombolnya menandai DIRINYA SENDIRI, tidak menumpang pasangPenandaSibuk().
   *
   * Penanda otomatis itu menyalakan pemintal pada tombol yang kliknya
   * MELAHIRKAN permintaan, diperiksa satu gilir sesudah kliknya. Di sini
   * `idPerangkat()` (baca IndexedDB) ditunggu lebih dulu, jadi pada saat
   * diperiksa belum ada permintaan apa pun dan tombolnya dilewati — hasilnya
   * tombol OK yang tidak berubah sedikit pun selama beberapa detik menunggu
   * jaringan seluler. `_sedangLogin` memang sudah menolak panggilan kedua, tapi
   * penolakan yang tidak terlihat sama saja dengan tombol yang rusak: pemakainya
   * tidak punya cara membedakan "sedang jalan" dari "tidak bereaksi", lalu
   * menekan berkali-kali. Dijaga uji uji-login.mjs.
   */
  const tblLogin = pakaiPassword ? $('#btnLoginPassword')
                                 : $('.papan-pin button[data-pin="masuk"]');
  if (tblLogin) { tblLogin.classList.add('sibuk'); tblLogin.disabled = true; }

  _sedangLogin = true;
  try {
    const d = await API.login({
      username, ...kredensial,
      id_perangkat: await idPerangkat(),
      nama_perangkat: namaPerangkat(),
      cabang: await DB.kvGet('cabang_terakhir', null)
    });
    API.setToken(d.token);
    await DB.kvSet('token', d.token);
    /* PAKET 463.8: kapan sesi ini habis menurut jam PERANGKAT INI (sekarang + selisih dari server). Server lama
       tidak mengirim sisa_md: sesinya disimpan tanpa `habis` dan memakai jalur lama (dialog "Sesi berakhir"). */
    if (Number(d.sisa_md) > 0) d.habis = Date.now() + Number(d.sisa_md);
    await DB.kvSet('sesi', d);
    /* Sidik PIN untuk login offline berikutnya (bagian 379). Gagal menyimpan
       sidik tidak boleh menggagalkan login — akibatnya cuma login offline
       ditolak sampai login daring berikutnya. */
    try { await catatSidikPin(username, pakaiPassword ? '' : kredensial.pin, d.user && d.user.peran, d.flag); } catch (e) { /* tanpa WebCrypto */ }
    await DB.kvSet('cabang_terakhir', d.cabang);
    await laporkanKeluarPaksa();
    await KunciLayar.segarkan();
    await mulaiSesi(d);
  } catch (e) {
    pinBuffer = ''; gambarPin();
    if (e.kode === 'PERANGKAT_MENUNGGU') {
      pesan('#pesanLogin', e.message + ' Perangkat sudah terdaftar otomatis — minta Owner menyetujuinya, lalu coba lagi.', 'galat');
    } else if (e.kode === 'JARINGAN' || e.kode === 'OFFLINE') {
      /* Login offline: perangkat ini pernah login sebagai orang ini, DAN PIN-nya
         cocok dengan sidik yang disimpan saat login daring (bagian 379). Masa
         berlaku sesi sengaja tidak dipaksakan di sini: kasir harus tetap bisa
         berjualan offline keesokan harinya. */
      const sesiLama = await DB.kvGet('sesi', null);
      if (sesiLama && sesiLama.user.username === username) {
        const gagal = (await DB.kvGet('gagal_offline', null)) || { n: 0, sampai: 0 };
        const sisa = Math.ceil((Number(gagal.sampai || 0) - Date.now()) / 60000);
        /* Owner dan akun "mode lihat" tidak masuk tanpa internet (ADR-0592) —
           juga bila sidik lamanya masih tertinggal di perangkat ini. */
        const tanpa = tanpaSidikPin(sesiLama.user.peran, sesiLama.flag);
        const cocok = sisa > 0 || pakaiPassword || tanpa ? null : await cocokSidikPin(username, kredensial.pin).catch(() => null);
        if (sisa > 0) {
          pesan('#pesanLogin', 'Offline — terlalu banyak PIN salah. Coba lagi dalam ' + sisa + ' menit, atau tunggu internet.', 'galat');
        } else if (cocok === true) {
          await DB.kvSet('gagal_offline', null);
          pesan('#pesanLogin', 'Offline — masuk memakai sesi tersimpan. Sinkronisasi akan berjalan saat internet kembali.', 'info');
          API.setToken(sesiLama.token);
          await KunciLayar.segarkan();
          /* PAKET 463.8: masuk tanpa server TIDAK memasang batas jam. Wi-Fi yang tersambung tanpa internet
             membuat navigator.onLine tetap true, dan sesi tersimpan yang sudah lewat jam 04.00 akan
             mengeluarkan kasir lagi di setiap layar yang menyala. Saat internet kembali server yang
             menolak (dialog "Sesi berakhir"); login daring berikutnya memasang batas yang baru. */
          await mulaiSesi(Object.assign({}, sesiLama, { habis: 0 }));
        } else if (cocok === false) {
          const n = Number(gagal.n || 0) + 1;
          await DB.kvSet('gagal_offline', { n: n >= SIDIK_MAKS_GAGAL ? 0 : n,
            sampai: n >= SIDIK_MAKS_GAGAL ? Date.now() + SIDIK_KUNCI_MENIT * 60000 : 0 });
          pesan('#pesanLogin', 'Offline — PIN salah.', 'galat');
        } else if (tanpa) {
          pesan('#pesanLogin', 'Offline — akun ini hanya bisa masuk saat internet tersedia.', 'galat');
        } else {
          pesan('#pesanLogin', 'Offline — perangkat ini belum menyimpan sidik PIN untuk masuk tanpa internet. ' +
            'Masuk sekali saat internet tersedia' + (pakaiPassword ? ' (login offline hanya dengan PIN)' : '') + '.', 'galat');
        }
      } else {
        pesan('#pesanLogin', 'Tidak dapat menghubungi server dan belum ada sesi tersimpan di perangkat ini.', 'galat');
      }
    } else {
      pesan('#pesanLogin', e.message, 'galat');
    }
  } finally {
    _sedangLogin = false;
    if (tblLogin) {
      tblLogin.classList.remove('sibuk');
      /* JANGAN sekadar `disabled = false`. Jalur galat mengosongkan pinBuffer
         lalu menggambar ulang papan PIN, dan gambarPin() yang menentukan OK
         hidup atau mati (mati sampai enam digit penuh). Menghidupkannya di sini
         akan mengembalikan tombol yang hanya bisa menghasilkan "PIN 6 digit." */
      if (pakaiPassword) tblLogin.disabled = false; else gambarPin();
    }
  }
}

/**
 * HAK AKSES DIPERBARUI TANPA LOGIN ULANG (bagian 292).
 *
 * Dipanggil dari denyut tarik master (sync.js, tiap 5 menit). Dulu izin, flag,
 * dan batas diskon hanya dibaca saat login, jadi peran yang diubah Owner baru
 * berlaku sesudah kasir keluar-masuk — sementara server sudah memakai yang
 * baru dan menolak notanya. Sesi tersimpan ikut diperbarui, supaya tablet yang
 * dimuat ulang tanpa jaringan tidak kembali ke batas lama.
 */
async function terapkanHakSesi(hak) {
  if (!hak || !hak.flag || !APP_STATE.user) return;
  const maksLama = APP_STATE.diskonMaks;
  APP_STATE.izin = hak.izin || APP_STATE.izin;
  APP_STATE.flag = hak.flag;
  APP_STATE.diskonMaks = Number(hak.flag.diskon_maks_persen || 0);
  try {
    const s = await DB.kvGet('sesi', null);
    if (s) { s.izin = APP_STATE.izin; s.flag = APP_STATE.flag; await DB.kvSet('sesi', s); }
  } catch (e) { /* penyimpanan gagal: berlaku sampai muat ulang, denyut berikutnya mengulang */ }
  /* Layar bayar yang sedang terbuka digambar ulang — batas yang turun harus
     langsung memunculkan permintaan persetujuan, bukan menunggu kasir menyentuh
     sesuatu. */
  if (maksLama !== APP_STATE.diskonMaks && $('#tiraiBayar') && $('#tiraiBayar').classList.contains('tampil')) {
    gambarRingkasBayar();
  }
}

/* ---------- PAKET 463.8: sesi yang SUDAH habis langsung ke layar masuk ----------
   Batas jam 04.00 dulu hanya diketahui server: aplikasi dibuka dari token tersimpan, angka Dashboard terakhir
   tampil, lalu permintaan pertama ditolak dan dialog "Sesi berakhir" menutupnya. Selama jeda itu angkanya
   terbaca siapa pun yang memegang tablet, tanpa PIN (pemilik 29 Des 2026). Aturan jam 04.00 tidak berubah. */
const PESAN_SESI_HABIS = 'Masuk berlaku sampai jam 4 pagi. Silakan masuk lagi.';
const KUNCI_PESAN_MASUK = 'possk_pesan_masuk';
/** Sesi tersimpan sudah lewat batasnya. Tanpa internet TIDAK dianggap habis: aplikasi tetap terbuka (ADR-0379). */
function sesiSudahHabis(habis) {
  const h = Number(habis);
  return h > 0 && Date.now() >= h && navigator.onLine !== false;
}
/** Catat shift yang masih terbuka, buang token, lepas layar kunci. Nota yang belum terkirim tidak disentuh. */
async function tutupSesiHabis(sesi) {
  try { KunciLayar.lepasPaksa(); } catch (e) { /* layar kunci belum terpasang */ }
  try {
    /* Saat dibuka APP_STATE.idShift belum terisi: id-nya dari simpanan, pengguna dan cabangnya dari sesi. */
    const idShift = APP_STATE.idShift || await bacaShiftTersimpan(sesi && sesi.user && sesi.user.id_user, sesi && sesi.cabang);
    if (idShift) {
      await antrikanKeluarPaksa({ sebab: 'SESI_BERAKHIR', id_shift: idShift,
        id_user: (sesi && sesi.user && sesi.user.id_user) || '', cabang: (sesi && sesi.cabang) || '' });
    }
  } catch (e) { console.warn('Catatan shift menggantung gagal disimpan:', e.message); }
  try { await DB.kvSet('token', null); } catch (e) { /* sesinya sudah mati di server */ }
}
let _menutupSesiHabis = false;
/** Bangun dari tidur: bila sesinya sudah habis, layar aplikasi ditutup DI SINI JUGA, sebelum menunggu apa pun. */
function periksaSesiBangun() {
  if (_menutupSesiHabis || !APP_STATE.user || !sesiSudahHabis(APP_STATE.sesiHabis)) return;
  _menutupSesiHabis = true;
  $('#app').classList.add('sembunyi');
  document.documentElement.classList.add('sesi-tutup');   // dialog dan panel di luar #app ikut tertutup (app.css)
  try { sessionStorage.setItem(KUNCI_PESAN_MASUK, PESAN_SESI_HABIS); } catch (e) { /* mode privat */ }
  const sesi = { user: APP_STATE.user, cabang: APP_STATE.cabang };
  tutupSesiHabis(sesi).then(() => location.reload(), () => location.reload());
}

async function mulaiSesi(d) {
  APP_STATE.user = d.user;
  APP_STATE.cabang = d.cabang;
  APP_STATE.sesiHabis = Number(d.habis) || 0;   // PAKET 463.8
  APP_STATE.daftarCabang = d.daftar_cabang || [d.cabang];
  APP_STATE.izin = d.izin || {};
  APP_STATE.flag = d.flag || {};
  APP_STATE.perangkat = d.perangkat;
  APP_STATE.diskonMaks = Number(d.flag?.diskon_maks_persen || 0);
  /* Sidik PIN lama milik Owner / akun "mode lihat" dibuang begitu sesinya
     dimulai — termasuk sesi tersimpan saat aplikasi dibuka (ADR-0592, 1.4b). */
  catatSidikPin(d.user && d.user.username, '', d.user && d.user.peran, d.flag).catch(() => {});

  $('#layarLogin').classList.add('sembunyi');
  $('#app').classList.remove('sembunyi');
  await KunciLayar.pulihkan();   // bagian 415 — sebelum data & dialog apa pun

  lukisAvatarAkun('', '*');   /* PAKET 475: gambar orang polos dulu; avatarnya menyusul di latar */
  $('#namaUser').textContent   = d.user.nama;
  $('#peranUser').textContent  = d.user.nama_peran;
  $('#namaUser').title         = d.user.nama;
  $('#lncUser').textContent    = d.user.nama + ' · ' + d.user.nama_peran;
  cabangLencana = d.cabang;
  gambarLencanaCabang(layarKini);
  /* Di bawah nama toko: NOMOR VERSI, bukan kode cabang.
     Kode cabangnya tidak hilang — ia ada di lencana header (#lncCabang) dan di
     kartu "Cabang aktif" di layar Perangkat, dua tempat yang memang dilihat
     saat orang mempertanyakan cabang. Yang selama ini tidak punya tempat sama
     sekali justru nomor versinya, padahal setiap laporan dari lapangan harus
     dimulai dengan menebak versi mana yang sedang dipakai orang itu — dan
     tebakan itu salah tepat ketika perangkatnya belum sempat memuat ulang. */
  $('#sisiVersi').textContent = 'Versi ' + CONFIG.VERSI;
  $('#sisiVersi').title       = 'Versi aplikasi · cabang ' + d.cabang +
                                (d.nama_cabang ? ' (' + d.nama_cabang + ')' : '');

  await terapkanLipat(await DB.kvGet('sisi_lipat', false), false);
  /* Setelan TERSIMPAN dibaca SEBELUM bangunNav() (bagian 437). bangunNav
     membuka layar terakhir — sering Dashboard — dan dashboard menggambar
     SEKETIKA dari simpanan localStorage (sinkron), sedangkan setelan ini dari
     IndexedDB (asinkron). Dibaca di awal muatMaster() (bagian 391) masih kalah
     cepat: Tren per cabang tergambar satu panel "Semua" lalu baru terpisah
     Ecer/Grosir. muatMaster() tetap membacanya lagi sesudah tarikan. */
  try { APP_STATE.setting = await DB.kvGet('setting', {}); bacaSettingKeState(); }
  catch (e) { /* setelan lokal tak terbaca: muatMaster menyusul */ }
  bangunNav();
  $('#btnTutupBuku').classList.toggle('sembunyi', !APP_STATE.flag.tutup_buku);

  await muatMaster();
  /* SESUDAH muatMaster(): daftar cabang lengkapnya (`daftarCabangSemua`) baru
     terisi di dalamnya, dari store lokal `cabang_list`. Dipasang lebih awal,
     dropdownnya kosong dan penyaringnya tidak pernah muncul. */
  pasangPilihCabangLaporan();
  pasangTabKerugian();
  pasangTabTahunan();
  muatAvatarAkun();   /* PAKET 475: sesudah masternya, supaya tidak memperlambat login */
  Sync.mulai();
  Sync.tarikStok();
  /* Ditunda 15 detik (bagian 497): stok cabang lain boleh basi asal jamnya
     tertulis (bagian 156), dan simpanan sesi sebelumnya masih ada di IndexedDB
     — tidak perlu berebut lantai server dengan dasbor pada detik pertama. */
  setTimeout(() => Sync.tarikStokSemuaCabang(true), 15000);
  mulaiLencanaNav();
  mulaiSegarDash();
  await periksaShift();
  await gambarProduk('');
  gambarKeranjang();
  await perbaruiInfoData();

  if (d.user.wajib_ganti_pin) {
    // Kasus yang sama seperti shift: jangan sebut nama menu, antar saja.
    if (await Admin.tanya('PIN Anda masih PIN awal',
          '<p class="petunjuk">Sebaiknya segera diganti — PIN awal sama untuk semua akun baru.</p>',
          { ya: 'Ganti sekarang', batal: 'Nanti' })) {
      menujuKartu('akun', 'kartuAkun', '#pinLama');
    }
  }
  await KunciLayar.mulai();   // bagian 406 — sesudah layar pertama terbuka
}

/**
 * Turunkan seluruh nilai yang dipakai layar dari APP_STATE.setting.
 *
 * Dipisah supaya bisa dipanggil ULANG setiap kali master ditarik, bukan hanya
 * saat login. Bobot peran dipakai dialog Tim untuk pratinjau pembagian; kalau ia
 * tertinggal, layar memperlihatkan angka yang berbeda dari yang akan dicatat
 * server — dan itu justru yang dijanjikan tidak mungkin terjadi.
 */
/**
 * Pasang tema tampilan. Satu sakelar milik pemilik, berlaku di semua perangkat.
 *
 * Nilainya datang dari setelan `tema` lewat tarik_master, jadi perangkat lain
 * mengikutinya pada sinkronisasi berikutnya — bukan seketika. Yang berubah cuma
 * satu atribut di <html>; seluruh warna hidup di token CSS dan ikut sendiri.
 *
 * Disalin ke localStorage supaya pemasang di <head> punya sesuatu untuk dibaca
 * sebelum gambar pertama. Tanpa itu ada kilatan putih setiap kali aplikasi
 * dibuka — beberapa puluh kali sehari di toko bermode gelap.
 *
 * Dibungkus try: peramban yang memblokir penyimpanan situs membuat localStorage
 * MELEMPAR, bukan mengembalikan null. Gagal di sini berarti kedipannya kembali,
 * bukan aplikasinya mati.
 */
function terapkanTema(nilai) {
  const gelap = String(nilai) === 'gelap';
  const sebelum = document.documentElement.dataset.tema || 'terang';
  const sesudah = gelap ? 'gelap' : 'terang';
  if (gelap) document.documentElement.dataset.tema = 'gelap';
  else       delete document.documentElement.dataset.tema;

  /* Bilah alamat peramban dan bilah status Android ikut warnanya. Tanpa ini,
     aplikasi gelap masih dibingkai putih di layar penuh. Nilainya dibaca dari
     token `--bg` yang SEDANG berlaku — warna bilah atas aplikasi sejak bagian 527 — bukan
     angka tersendiri: sampai v1.157 di sini tertulis warna hampir hitam, lebih gelap
     dari bilah atas, jadi bilah statusnya terlihat sebagai pita
     lain. Pemasang di <head> index.html memasang nilai yang sama lebih awal,
     untuk aplikasi yang dipasang ke layar utama. */
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const panel = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    meta.setAttribute('content', panel || (gelap ? '#0a0b0c' : '#eeeff0'));
  }

  try { localStorage.setItem('possk_tema', sesudah); } catch (e) { /* diblokir */ }

  /* Warna kotak dan teks berubah seketika karena token CSS. Grafik TIDAK — ia
     SVG yang sudah tergambar. Tanpa siaran ini, pemilik yang sedang membuka
     Dashboard saat menyalakan mode gelap melihat grafik terang tertinggal di
     tengah layar yang sudah gelap. Disiarkan hanya bila BERUBAH: menggambar
     ulang grafik pada tiap sinkronisasi lima menit adalah kedipan tanpa sebab. */
  if (sebelum !== sesudah) {
    document.dispatchEvent(new CustomEvent('tema:berubah', { detail: sesudah }));
  }
}

/**
 * TEKS BERJALAN di bilah atas (bagian 511). Pesan-pesan pemilik dari setelan
 * `teks_berjalan`, berjalan kanan ke kiri di wadah `.isi-tengah` antara judul
 * layar dan lencana. Tidak menambah baris: tinggi bilah tetap. Sejak bagian
 * 514 tiap pesan membawa warna levelnya sendiri, satu putaran warna-warni.
 *
 * Kosong = wadahnya kembali jadi pengisi ruang biasa. TIDAK disembunyikan:
 * wadah itu yang mendorong lencana ke kanan, dan tanpa dia lencananya
 * menempel di judul.
 *
 * Isi hanya ditulis ulang bila TEKSNYA berubah. Fungsi ini dipanggil tiap
 * tarikan master (5 menit); menulis ulang tiap kali memulai putarannya dari
 * awal, dan pesan panjang tidak pernah terbaca sampai ujung.
 */
/* LEVEL_WARNA_PESAN & uraiTeksBerjalan tinggal di pos.js (bagian 514):
   layar Pengaturan (admin.js) memakainya juga, dan admin.js tidak boleh
   bergantung pada fungsi app.js. */
function terapkanTeksBerjalan(st) {
  const wadah = document.querySelector('.bar-atas .isi-tengah');
  if (!wadah) return;
  const bar = wadah.parentNode;
  const pesan = uraiTeksBerjalan(st.teks_berjalan, st.teks_berjalan_warna);
  if (!pesan.length) {
    wadah.className = 'isi-tengah';
    wadah.removeAttribute('role');
    delete wadah.dataset.teks;
    wadah.innerHTML = '';
    bar.classList.remove('ada-teks');
    return;
  }
  wadah.className = 'isi-tengah teks-berjalan' +
    (String(st.teks_berjalan_tebal) === 'true' ? ' tebal' : '');
  bar.classList.add('ada-teks');
  const kunci = pesan.map((p) => p.warna + '|' + p.teks).join('\n');
  if (wadah.dataset.teks === kunci) return;
  wadah.dataset.teks = kunci;
  wadah.setAttribute('role', 'marquee');
  /* Kecepatan tetap kira-kira 8 huruf per detik; pesan pendek tidak melesat. */
  const panjang = pesan.map((p) => p.teks).join(' • ').length;
  wadah.style.setProperty('--durasi', Math.max(12, Math.round(panjang * 0.12)) + 's');
  /* Pemisah • berwarna biasa; hanya pesannya yang berwarna level. Tanpa ikon (PAKET 470). */
  wadah.innerHTML = '<div class="rel"><span>' +
    pesan.map((p) => '<span class="tw-' + p.warna + '">' + esc(p.teks) + '</span>').join(' • ') +
    '</span></div>';
}

function bacaSettingKeState() {
  const st = APP_STATE.setting || {};
  terapkanTema(st.tema);
  terapkanTeksBerjalan(st);
  /* PAKET 461: PKP dinilai pada TANGGAL hari ini (setelan pkp_mulai), bukan hanya nyala/mati —
     nota sebelum tanggal pengukuhan tidak ber-PPN. */
  const kini = new Date();
  const hariIni = kini.getFullYear() + '-' + String(kini.getMonth() + 1).padStart(2, '0') + '-' + String(kini.getDate()).padStart(2, '0');
  APP_STATE.pkp = PAJAK.pkpPada(st, hariIni);
  APP_STATE.tarifPpn = Number(st.tarif_ppn || 0);
  APP_STATE.ppnTermasuk = String(st.ppn_termasuk) === 'true';
  APP_STATE.ppnBebas = String(st.ppn_dipungut_kategori || '').split('|').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const brs = $('#brsPpn');
  if (brs) brs.style.display = APP_STATE.pkp ? 'flex' : 'none';
  /* PAKET 461: PPN di dalam harga tidak menambah total — labelnya menyebut itu. */
  if (brs && brs.firstElementChild) brs.firstElementChild.textContent = APP_STATE.ppnTermasuk ? 'Termasuk PPN' : 'PPN';

  APP_STATE.klaimWajib = String(st.klaim_petugas_wajib) === 'true';

  // Disaring sama ketatnya dengan server: nilai negatif atau tak berhingga
  // membatalkan seluruh setting, bukan cuma dirinya.
  let b = {};
  try { b = JSON.parse(st.bobot_peran_klaim || '{}'); } catch (e) { b = {}; }
  const bersih = {}; let jml = 0, sah = true;
  PERAN_TIM.forEach(k => {
    // Kunci hilang = tidak sah, sama seperti server. Dua semantik berbeda untuk
    // satu setting berarti layar dan catatan bisa memberi angka yang berbeda.
    if (!b || !Object.prototype.hasOwnProperty.call(b, k)) { sah = false; return; }
    const v = Number(b[k]);
    if (!isFinite(v) || v < 0) { sah = false; return; }
    bersih[k] = v; jml += v;
  });
  APP_STATE.bobotPeran = (sah && jml > 0) ? bersih : { PENJUAL: 50, PEMASANG: 50 };
}

/* PEMILIH CABANG & MODE TINJAU DICABUT — 9 Sep 2026, atas permintaan pemilik.

   Yang dicabut: `pasangPemilihCabang`, `modeTinjau`, `tanyaTinjau`,
   `gambarModeTinjau`, `APP_STATE.cabangKerja`, dan kunci kv `cabang_kerja`.

   Sebab pertama, dari lapangan: dropdown pramuniaga di layar kasir berisi
   petugas CABANG LAIN, dan tidak ada yang bisa menjelaskannya dari layar.
   Mekanismenya — `apiTarikMaster` menyaring `petugas` menurut `sesi.cabang`,
   jadi muatannya per cabang; tapi kunci cachenya `versi_master` yang GLOBAL.
   Berpindah cabang tidak mengubah nomor versi, jadi tarikan berikutnya dijawab
   "tidak ada perubahan" dan perangkat itu menyimpan daftar petugas cabang
   tempat ia kebetulan terakhir menarik master. Racun yang menetap sampai ada
   yang menekan Tarik ulang data master — dan tidak ada satu pun tanda di layar
   yang menyebut sebabnya. Jebakan yang sama persis dengan §105.

   Sebab kedua: cabang aktif per SESI memang bukan pola yang dipakai toko ini.
   Melihat cabang lain sudah tersedia lewat penyaring cabang di Dashboard,
   Stok, dan Laporan — laporan lintas cabang, operasional satu cabang. Untuk
   BEKERJA di cabang lain: keluar, lalu masuk lagi; login membawa
   `cabang_terakhir` dan servernya yang menentukan.

   `apiGantiCabang` di server DIBIARKAN. Ia tidak lagi punya pemanggil dari
   layar, dan mencabut endpoint yang masih dirujuk uji server hanya menambah
   risiko tanpa menambah keamanan apa pun. */

async function muatMaster() {
  /* Setelan TERSIMPAN dibaca DULU, sebelum tarikan jaringan (bagian 391).
     bangunNav() sudah membuka layar terakhir — sering Dashboard — dan
     tarikMaster() bisa beberapa detik; selama itu APP_STATE.setting kosong,
     jadi Tren per cabang menggambar satu panel "Semua" (toko_grosir belum
     terbaca) dan tidak digambar ulang. Dibaca lagi di bawah sesudah tarikan. */
  try { APP_STATE.setting = await DB.kvGet('setting', {}); bacaSettingKeState(); }
  catch (e) { /* setelan lokal tak terbaca: tunggu tarikan di bawah */ }
  /* Penanda versinya membawa cabang sejak v1.144.0 (05_Master.gs), jadi
     perangkat yang cabangnya berganti otomatis menarik ulang — termasuk yang
     sudah terlanjur menyimpan daftar petugas cabang lain. Tidak ada tambalan
     sekali-jalan di sini: dua mekanisme untuk satu aturan cepat atau lambat
     berselisih, dan yang di server berlaku untuk SEMUA perangkat sekaligus. */
  try { await Sync.tarikMaster(); }
  catch (e) { console.warn('Master tidak dapat ditarik:', e.message); }

  APP_STATE.setting = await DB.kvGet('setting', {});
  bacaSettingKeState();

  await bacaCabangKeState();
  await bacaLiniKeState();

  const pel = await DB.all('pelanggan');
  /* Disimpan untuk jendela cari pelanggan (bagian 286) — dibaca dari sini,
     bukan dari IndexedDB setiap kali jendelanya dibuka. */
  APP_STATE.pelanggan = pel || [];
  /* Dropdown tetap berisi SEMUA pelanggan, tidak disaring jenis toko: nota
     tahan yang membawa pelanggan dari jenis toko lain harus pulih apa adanya.
     Menyetel .value ke kode yang tidak punya <option> diam-diam menjadi ''. */
  $('#selPelanggan').innerHTML = '<option value="">Pelanggan umum</option>' +
    // Labelnya ikut dinormalkan supaya tidak bertentangan dengan kolom level di
    // sebelahnya: memilih pelanggan lama membuat #selLevel berbunyi "Grosir",
    // dan label yang tetap berbunyi "(reseller)" hanya membingungkan kasir.
    urutkanOleh(pel, p => p.nama)
      .map(p => `<option value="${esc(p.kode)}">${esc(p.nama)} (${esc(Harga.normalLevel(p.level_harga))})</option>`).join('');
  gambarTombolPelanggan();

  /* Daftar petugas. Store `petugas` baru ada sejak DB_VERSI 3; perangkat yang
     belum sempat memutakhirkan skema lokalnya tidak boleh gagal memuat kasir
     hanya karena satu store belum ada. */
  try { APP_STATE.daftarPetugas = await DB.all('petugas'); }
  catch (e) { APP_STATE.daftarPetugas = []; console.warn('Daftar petugas belum tersedia:', e.message); }
  gambarPilihanPetugas();

  const opsiCabangBuku = (APP_STATE.flag.akses_lintas_cabang ? '<option value="*">Semua cabang</option>' : '') +
    APP_STATE.daftarCabang.slice().sort(urutNama).map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  /* Pilihan "Back Office" (bagian 330): buku pusat — bank, Kas Admin, R/K,
     beban kantor — bisa dilihat sendirian. Hanya akun lintas cabang; servernya
     menolak yang lain.
     Jurnal & Tutup Buku ikut mendapatkannya sejak bagian 331 (pemilik 4 Okt
     2026: "1.1 perlu"): borang jurnal manual memakai pilihan ini sebagai
     cabang jurnal baru, jadi penyesuaian beban kantor bisa dijurnal langsung
     ke pusat. Servernya (apiJurnalManual) memang sudah menerima cabang itu. */
  const opsiPusat = (APP_STATE.flag.akses_lintas_cabang && kodeCabangPusat())
    ? `<option value="${esc(kodeCabangPusat())}">${TEKS_KANTOR}</option>` : '';
  $('#jrnCabang').innerHTML = opsiCabangBuku + opsiPusat;
  /* Rinci per cabang (PAKET 476 butir 9): cabang jadi kolom; hanya bila ada lebih dari satu untuk dibandingkan. */
  $('#keuCabang').innerHTML = opsiCabangBuku + opsiPusat + (APP_STATE.flag.akses_lintas_cabang && APP_STATE.daftarCabang.length + (opsiPusat ? 1 : 0) > 1
    ? `<option value="${RINCI_CABANG}">Rinci per cabang</option>` : '');
  aturRinciCabang();

  if (!$('#lncJumlahProduk').textContent) $('#lncJumlahProduk').textContent = (await DB.jumlah('produk')) + ' produk';   /* sesudahnya diisi gambarProduk() (PAKET 457.8 c) */
}

/* ==================== PRODUK ==================== */
/**
 * Isi dropdown kategori di layar kasir dari katalog lokal.
 *
 * Digambar ulang hanya bila daftarnya benar-benar berubah — kalau tidak, pilihan
 * yang sedang aktif akan tereset setiap kali kasir mengetik satu huruf.
 */
function isiKategoriKasir(produk) {
  const el = $('#kasirKategori');
  if (!el) return;
  const daftar = [...new Set(produk.map(p => (p.kategori || '').trim()).filter(Boolean))].sort();
  const sidik = daftar.join('|');
  if (el.dataset.sidik === sidik) return;
  el.dataset.sidik = sidik;
  const dipilih = el.value;
  el.innerHTML = '<option value="">Semua kategori</option>' +
    daftar.map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join('');
  if (daftar.includes(dipilih)) el.value = dipilih;
}

/**
 * Daftar tipe HP yang cocok, dengan yang SEDANG DICARI di depan.
 *
 * Baris keterangan di kartu produk dipotong elipsis. Untuk tempered glass
 * multi-fit yang cocok belasan tipe, urutan apa adanya berarti tipe yang barusan
 * diketik kasir justru yang terpotong — daftarnya panjang, dan yang dicari bisa
 * ada di urutan kesebelas. Yang mengandung kueri karena itu didahulukan.
 *
 * `penuh` dipakai untuk atribut `title`: yang tidak muat di layar tetap bisa
 * dibaca tanpa membuka apa pun.
 */
function cocokDidahulukan(p, q) {
  const semua = [];
  /* PAKET 463.2: kolom tipe HP sering berisi beberapa tipe sekaligus ("Redmi 9 / Poco X3 / …"). Dipecah di
     " / " supaya tipe yang SEDANG DICARI bisa ditaruh di depan — sebagai satu teks utuh, yang dicari bisa
     ada di urutan kesebelas dan terpotong. */
  if (p.tipe_hp) String(p.tipe_hp).split(' / ').forEach(t => { if (t.trim()) semua.push(t.trim()); });
  (p.kompatibel || []).forEach(k => { if (k && k.tipe) semua.push(String(k.tipe)); });
  if (!semua.length) return { ringkas: '', penuh: '' };

  /* Yang paling banyak memuat kata ketikan di depan; yang sama banyaknya tetap pada urutan asalnya. */
  const kata = kataCari(q);
  const jumlah = (t) => { const s = t.toLowerCase(); let n = s.includes(kata.join(' ')) ? 1 : 0; kata.forEach(k => { if (s.includes(k)) n++; }); return n; };
  const urut = kata.length
    ? semua.map((t, i) => ({ t, i, n: jumlah(t) })).sort((a, b) => b.n - a.n || a.i - b.i).map(x => x.t)
    : semua;

  const TAMPIL = 4;
  const sisa = urut.length - TAMPIL;
  return {
    ringkas: urut.slice(0, TAMPIL).map(esc).join(', ') + (sisa > 0 ? ` +${sisa} lagi` : ''),
    penuh: urut.join(', ')
  };
}

/**
 * Tandai kolom bar alat kasir yang sedang TIDAK di nilai bawaannya.
 *
 * Keempat kolom itu menyebut nama fieldnya sendiri selama masih bawaan
 * ("Semua kategori", "Harga Eceran", "Pelanggan umum", "Tanpa pramuniaga"),
 * dan berhenti menyebutnya begitu diisi — yang tersisa cuma "Grosir" atau
 * sebuah nama. Justru di keadaan itulah kolomnya paling perlu terlihat.
 *
 * Bawaannya string kosong untuk tiga kolom, dan 'eceran' untuk tingkat
 * harga — bukan kosong, karena harga selalu punya tingkat.
 */
function tandaiKendaliKasir() {
  const tandai = (el, bukanBawaan) => el && el.classList.toggle('disetel', !!bukanBawaan);
  tandai($('#kasirKategori'), $('#kasirKategori')?.value);
  tandai($('#selLevel'), $('#selLevel')?.value && $('#selLevel').value !== 'eceran');
  tandai($('#selPelanggan'), $('#selPelanggan')?.value);
  tandai($('#selPetugas'), $('#selPetugas')?.value);
  gambarTombolPelanggan();
}

/**
 * TOMBOL PILIH PELANGGAN (bagian 286) — cermin dari #selPelanggan.
 * Dropdown yang tersembunyi tetap sumber nilainya; tombol ini hanya
 * menampilkan nama yang terpilih dan tanda kuning bila bukan "Pelanggan
 * umum". Digambar dari tandaiKendaliKasir(), satu titik yang dilewati semua
 * jalur yang mengubah pelanggan — termasuk yang datang dari kode (nota tahan,
 * reset keranjang), yang tidak memicu 'change'.
 */
/** Sel pelanggan: nama dengan kode kecil di bawahnya; kode tak dikenal ditulis kodenya; kosong = "umum". */
function selPelangganKode(kode) {
  const nama = namaPelangganKode(kode);
  return nama ? esc(nama) + `<div class="meta-kecil">${esc(kode)}</div>` : esc(kode || 'umum');
}

function gambarTombolPelanggan() {
  const b = $('#btnPilihPelanggan'), s = $('#selPelanggan');
  if (!b || !s) return;
  const kode = s.value;
  const p = kode ? (APP_STATE.pelanggan || []).find(x => String(x.kode) === String(kode)) : null;
  const nama = kode ? (p ? p.nama : (s.selectedOptions[0]?.textContent || kode)) : 'Pelanggan umum';
  const nm = b.querySelector('.nm');
  if (nm) nm.textContent = nama;
  b.title = kode ? nama + ' — tekan untuk mengganti pelanggan'
                 : 'Cari pelanggan: nama, kode, atau nomor HP';
  b.classList.toggle('disetel', !!kode);
}

/**
 * JENDELA CARI PELANGGAN (bagian 286).
 *
 * Isinya disaring JENIS TOKO (setelan toko_grosir): di toko grosir hanya
 * pelanggan grosir, di toko ecer hanya pelanggan eceran. "Pelanggan umum"
 * selalu ada selama kotak carinya kosong. Pencarian: nama, kode, atau nomor
 * HP (cocokPelanggan, pos.js). Enter memilih hasil teratas — kasir yang
 * mengetik nomor lengkap tidak perlu menyentuh daftar sama sekali.
 */
const BATAS_DAFTAR_PELANGGAN = 100;
function daftarPelangganToko() {
  const jenis = jenisToko(APP_STATE.cabang, APP_STATE.setting);
  const semua = urutkanOleh(APP_STATE.pelanggan || [], p => p.nama);
  return { jenis, daftar: jenis ? semua.filter(p => Harga.normalLevel(p.level_harga) === jenis) : semua };
}
function sorotCocok(teks, kata) {
  const t = String(teks == null ? '' : teks), q = String(kata || '').trim();
  if (!q) return esc(t);
  let i = t.toLowerCase().indexOf(q.toLowerCase()), n = q.length;
  if (i < 0) {
    /* Nomor HP: cari angkanya, bukan ketikannya ("+62 852" di dalam "0852…"). */
    const qd = angkaTelepon(q).replace(/^0/, '');
    if (qd.length >= 3 && /^[\d\s+\-().]+$/.test(t)) { i = t.indexOf(qd); n = qd.length; }
  }
  if (i < 0) return esc(t);
  return esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + n)) + '</mark>' + esc(t.slice(i + n));
}
function gambarDaftarPilihPelanggan() {
  const w = $('#daftarPilihPelanggan'), info = $('#infoPilihPelanggan');
  if (!w) return;
  const kata = ($('#cariPelanggan')?.value || '').trim();
  const { jenis, daftar } = daftarPelangganToko();
  const cocok = daftar.filter(p => cocokPelanggan(p, kata));
  const tampil = cocok.slice(0, BATAS_DAFTAR_PELANGGAN);
  const kini = $('#selPelanggan')?.value || '';
  if (info) {
    info.textContent = (jenis === 'grosir' ? 'Toko grosir — hanya pelanggan grosir. '
                       : jenis === 'eceran' ? 'Toko ecer — hanya pelanggan eceran. ' : '') +
      (kata ? cocok.length + ' ditemukan' : daftar.length + ' pelanggan') +
      (cocok.length > tampil.length ? ', ' + tampil.length + ' pertama ditampilkan — ketik untuk mempersempit.' : '.');
  }
  const umum = kata ? '' :
    `<button type="button" data-pilih-pelanggan="" class="${kini ? '' : 'terpilih'}">
       <span class="isi"><strong>Pelanggan umum</strong><span class="sub">tanpa nama pelanggan</span></span></button>`;
  w.innerHTML = umum + tampil.map(p => `
    <button type="button" data-pilih-pelanggan="${esc(p.kode)}" class="${String(p.kode) === kini ? 'terpilih' : ''}">
      <span class="isi"><strong>${sorotCocok(p.nama, kata)}</strong>
        <span class="sub">${p.telepon ? sorotCocok(p.telepon, kata) + ' · ' : ''}${sorotCocok(p.kode, kata)}</span></span>
      <span class="lencana">${esc(Harga.normalLevel(p.level_harga))}</span>
    </button>`).join('') +
    (!umum && !tampil.length ? '<div class="kosong">Tidak ada pelanggan yang cocok.</div>' : '');
}
function pilihPelangganDariJendela(kode) {
  const s = $('#selPelanggan');
  if (!s) return;
  s.value = kode || '';
  Admin.tutupModal();
  /* Lewat 'change', jalur yang sama dengan dropdown dulu: level harga,
     keranjang, dan daftar produk mengikuti tanpa jalur kedua. */
  s.dispatchEvent(new Event('change'));
  $('#btnPilihPelanggan')?.focus();
}
function bukaPilihPelanggan() {
  /* Dialog layar Kasir: tetap pop-up (ADR-0648 — layar Kasir tidak diutak-atik), kecualian yang dinamai. */
  Admin.modal('Pilih pelanggan', `
    <input type="search" id="cariPelanggan" placeholder="Nama, kode, atau nomor HP"
           autocomplete="off" inputmode="search" aria-label="Cari pelanggan">
    <p class="petunjuk" id="infoPilihPelanggan" style="margin:8px 0 0"></p>
    <div class="daftar-pilih-pelanggan" id="daftarPilihPelanggan" role="listbox" aria-label="Pelanggan"></div>`,
    undefined, { kasirTetapPopup: true });
  gambarDaftarPilihPelanggan();
  const inp = $('#cariPelanggan');
  inp.addEventListener('input', gambarDaftarPilihPelanggan);
  inp.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const pertama = $('#daftarPilihPelanggan [data-pilih-pelanggan]');
    if (pertama) pilihPelangganDariJendela(pertama.dataset.pilihPelanggan);
  });
  $('#daftarPilihPelanggan').addEventListener('click', e => {
    const b = e.target.closest('[data-pilih-pelanggan]');
    if (b) pilihPelangganDariJendela(b.dataset.pilihPelanggan);
  });
  inp.focus();
}

/**
 * true bila produk boleh dijual di cabang yang sedang aktif di perangkat ini.
 *
 * Lapis KEDUA. Yang pertama di server: `apiTarikMaster` sudah tidak mengirim
 * SKU khusus cabang lain, dan penanda versinya memuat kode cabang sehingga
 * berpindah cabang menarik ulang katalog. Lapis ini menjaga jendela di antara
 * keduanya — cabang baru dipilih, katalog lama masih di IndexedDB — supaya
 * barang yang tidak dijual di sini tidak sempat masuk keranjang, lalu ditolak
 * server saat sinkron. Kosong atau '*' = semua cabang.
 */
function produkDijualDiSini(p) {
  /* Bahan produksi (bagian 445) keluar lewat modul Produksi — dan di cabang
     produksi SAJA juga dijual ke grosir, misalnya voucher zero (bagian 465).
     Syaratnya di sini, bukan di kolom cabang SKU: bahan yang SKU-nya berlaku
     semua cabang tetap tidak muncul di Kasir toko lain. Bawaan SKG01 sama
     dengan cabangProduksi() di server. */
  if (String(p?.kategori || '').trim() === 'Bahan Produksi') {
    const produksi = String(APP_STATE.setting?.cabang_produksi || 'SKG01').trim().toUpperCase();
    if (String(APP_STATE.cabang || '').trim().toUpperCase() !== produksi) return false;
  }
  const c = String(p?.cabang || '').trim();
  if (!c || c === '*') return true;
  const kini = String(APP_STATE.cabang || '').trim().toUpperCase();
  if (!kini) return true;
  return c.split(',').some(k => k.trim().toUpperCase() === kini);
}

/* PAKET 452.4 (ADR-0734): tiap gambar BERNOMOR URUT, dan hanya yang TERBARU yang boleh menulis.
   Fungsi ini menunggu IndexedDB tiga kali; dua panggilan yang berjalan bersamaan (jeda ketik 120 md lalu Enter,
   atau stok:diperbarui yang datang di tengah pindaian) dulu selesai dalam urutan yang tidak tentu: daftar kata
   LAMA menimpa daftar kata baru, dan barcode yang cocok persis masuk keranjang DUA kali (diukur uji-kasir-cari).
   _kueriTampil = kata yang daftarnya sedang tampil — penangan Enter memakainya supaya tidak mengambil
   produkTampil milik kata lain. */
let _urutGambarProduk = 0, _kueriTampil = null;
/** PAKET 457.8: layar Kasir sedang tampil dan tidak ada yang menutupinya (dialog, panel, layar kunci, sedang memuat). */
function kasirBebas() {
  return $('#layarKasir').classList.contains('aktif') && !document.body.classList.contains('tunggu')
    && !document.querySelector('.tirai.tampil')
    && !['#kunciLayar', '#kunciVersi'].some((s) => { const el = $(s); return el && el.getClientRects().length > 0; });
}
/** PAKET 457.8 g: di layar sentuh petunjuk "(F2)" dan "(F12)" tidak ditulis; tombol pintasnya tetap bekerja. */
const layarSentuh = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
async function gambarProduk(kueri) {
  const urut = ++_urutGambarProduk;
  const basi = () => urut !== _urutGambarProduk;
  const semuaProduk = (await DB.all('produk')).filter(produkDijualDiSini);
  const stok = await DB.all('stok');
  const petaStok = Object.fromEntries(stok.map(s => [s.key, s.qty]));
  /* BEDAKAN "belum tahu" dari "nol".
     Daftar stok dari server hanya memuat SKU yang punya mutasi — barang yang
     belum pernah masuk pembelian/opname tidak punya baris sama sekali. Dulu
     keduanya sama-sama digambar "stok ?", sehingga barang yang stoknya memang
     habis terlihat seperti data yang belum termuat, dan setelah dijual pun
     tetap "?" alih-alih minus. Begitu stok pernah ditarik sekali, tidak adanya
     baris ARTINYA nol; "?" disisakan hanya untuk keadaan yang benar-benar tidak
     diketahui, yaitu belum pernah menarik stok sama sekali. */
  const stokSiap = !!(await DB.kvGet('stok_diperbarui', null));
  const q = (kueri || '').toLowerCase().trim();
  /* Sudah ada gambar yang lebih baru: yang ini tidak menulis apa pun dan TIDAK memasukkan barang. */
  if (basi()) return;

  isiKategoriKasir(semuaProduk);
  const kat = $('#kasirKategori')?.value || '';
  const semua = kat ? semuaProduk.filter(p => (p.kategori || '') === kat) : semuaProduk;

  let hasil, cocok;
  if (!q) {
    cocok = semua; hasil = semua.slice(0, 60);
  } else {
    /* Barcode persis selalu menang — inilah yang membuat scanner terasa instan.
       Sengaja dicari di SELURUH katalog, bukan cuma kategori yang sedang dipilih:
       saringan kategori adalah alat bantu melihat, dan tidak boleh membuat barang
       yang barcode-nya sudah discan jadi tidak ketemu. */
    /* SKU ikut dicocokkan persis, bukan cuma barcode.
       Sejak label barcode dicetak dari SKU (produk tanpa barcode pabrik),
       men-scan label toko sendiri akan jatuh ke daftar hasil pencarian di bawah
       alih-alih langsung masuk keranjang — fiturnya jalan tapi terasa rusak.
       Barcode tetap didahulukan: kalau sebuah barcode pabrik kebetulan sama
       dengan SKU produk lain, yang menang barang yang barcode-nya dipindai. */
    const cocokBarcode = semuaProduk.filter(p => String(p.barcode).toLowerCase() === q);
    const persis = cocokBarcode.length
      ? cocokBarcode
      : semuaProduk.filter(p => String(p.sku).toLowerCase() === q);
    if (persis.length === 1) {
      /* DITANDAI, supaya Enter yang datang sesudah ini tahu bahwa kolomnya
         dikosongkan PROGRAM, bukan memang kosong. Tanpa penanda ini, jari yang
         menekan Enter sesudah barcode masuk sendiri akan menambahkan
         `produkTampil[0]` — produk pertama katalog, barang yang sama sekali
         lain. Audit 5 Sep 2026. */
      APP_STATE.baruAutoTambah = true;
      tambahKeKeranjang(persis[0]); $('#inpCari').value = ''; return gambarProduk('');
    }
    /* PAKET 463.2: satu pencari (temukanProduk, pos.js) — per kata, dan URUT menurut kecocokan SEBELUM dipotong
       60. Dipotong dulu, yang paling cocok bisa tidak pernah tampil. */
    cocok = temukanProduk(semua, q); hasil = cocok.slice(0, 60);
  }
  /* PAKET 464: kandidat kecocokan — hanya saat hasilnya nol, atau semua TG teruji untuk tipe itu habis di sini. */
  const stokDari = (sku) => { const n = petaStok[sku + '|']; return n === undefined || n === null ? (stokSiap ? 0 : null) : n; };
  const uji = q ? await kandidatUntukKueri(q, semuaProduk, semua, cocok, stokDari) : null;
  const catatanSah = q ? await catatanSahUntukKueri(q, semuaProduk) : null;   // PAKET 466
  if (basi()) return;
  /* Barang yang mencatat tipe itu tidak ada: yang kena per kata bukan jawabannya. Kandidat tidak tampil dua kali. */
  if (uji) {
    const kand = new Set(uji.daftar.map((c) => c.sku));
    /* NOL: yang dibuang hanya TG Multi_Fit yang tidak mencatat tipe itu (kena karena pencocokan per kata). Barang lain
       tetap tampil: "LCD Reno 8 / 8 Pro" memang yang dicari, walau tipenya tidak terbaca utuh. */
    cocok = cocok.filter((p) => !kand.has(String(p.sku)) && !(uji.sebab === 'NOL' && POLA_MULTI_FIT.test(p.nama)));
    hasil = cocok.slice(0, 60);
  }
  /* PAKET 457.8 c — penghitung mengikuti yang tampil: tanpa saringan = produk yang dijual di sini; dengan kata cari
     atau kategori = yang cocok; yang cocok lebih dari 60 (batas daftar) = "60 dari 214". Dulu diisi sekali dari
     seluruh katalog: satu hasil pencarian tetap bertuliskan "4 produk". */
  { const l = $('#lncJumlahProduk'); if (l) l.textContent = uji && !cocok.length ? uji.daftar.length + ' belum teruji' : (q || kat) && cocok.length > 60 ? '60 dari ' + cocok.length : cocok.length + ' produk'; }

  /* Kandidat ikut urutan panah dan Enter; `_uji` = dibuka panel ujinya, bukan masuk keranjang. */
  APP_STATE.produkTampil = uji ? hasil.concat(uji.daftar.map((c) => ({ sku: c.sku, _uji: c.kunci }))) : hasil;
  APP_STATE.indeksSorot = 0;
  _kueriTampil = q;
  const level = Keranjang.level;

  // Stok cabang lain dari cache — dipakai menandai "ada di cabang lain" saat stok di sini habis
  const lain = await DB.all('stok_cabang');
  if (basi()) return;
  const petaLain = {};
  lain.forEach(s => {
    if (s.cabang === APP_STATE.cabang || s.qty <= 0) return;
    (petaLain[s.sku] = petaLain[s.sku] || []).push(s);
  });

  const kartuUji = !uji ? '' : `<div class="uk-judul"><b>${esc(uji.judul)}</b>Barang di bawah mungkin cocok. Coba dulu ke HP pelanggan sebelum dijual.</div>` +
    uji.daftar.map((c, i) => {
      const p = semuaProduk.find((x) => String(x.sku) === c.sku);
      return `<div class="kartu-produk kartu-uji ${!hasil.length && i === 0 ? 'sorot' : ''}" data-sku="${esc(c.sku)}" data-uji="${esc(c.kunci)}">
      <div class="kiri-produk">
        <div class="nama">${esc(c.nama)}${selaPil()}<span class="lencana kuning">${c.menunggu ? 'menunggu disahkan' : 'belum teruji'}</span></div>
        <div class="meta">${c.jenis.length ? 'Cocok di ' + esc(c.jenis.join(', ')) : 'Usulan'} · ${esc(c.sku)}</div>
        ${c.catatan ? `<div class="catatan-uji"><b>Catatan:</b> ${esc(c.catatan)}</div>` : ''}
      </div>
      <div class="kanan-produk">
        <div class="harga">${rp(Harga.pilihLevel(p.harga, level))}</div>
        <div class="baris-stok">${lencanaStok(stokDari(c.sku), p.stok_min, { awalan: 'stok ', kosong: 'stok ?', tombol: true, sku: c.sku, ikon: svgIkon('cabang') })}</div>
      </div>
    </div>`;
    }).join('');
  $('#daftarProduk').innerHTML = hasil.length ? hasil.map((p, i) => {
    const qty = stokDari(p.sku);
    const harga = Harga.pilihLevel(p.harga, level);
    const diLain = petaLain[p.sku] || [];
    // Yang paling menolong kasir: saat barang habis di sini, langsung terlihat cabang mana yang punya
    const petunjukLain = (qty !== null && qty <= 0 && diLain.length)
      ? `<div class="ada-di-lain">ada di ${diLain.slice(0, 3).map(s => esc(s.cabang) + ' (' + s.qty + ')').join(', ')}${
          diLain.length > 3 ? ' +' + (diLain.length - 3) : ''}</div>` : '';

    /* SATU baris keterangan, bukan dua. Sebelumnya identitas produk dan daftar
       kecocokan menempati barisnya sendiri-sendiri, dan kartunya jadi 106px:
       lima produk per layar dari katalog 3.310. Sekarang satu baris terpotong
       elipsis — yang terlihat sekaligus naik lebih dari dua kali lipat.

       Yang terpotong tidak hilang: `title` membawa teks utuhnya, dan tipe yang
       SEDANG DICARI didahulukan (`cocokDidahulukan`) supaya justru bagian yang
       dicari kasir bukan yang lenyap di ujung baris. */
    const cocok = cocokDidahulukan(p, q);
    const sah = catatanSah && catatanSah(p);
    const keterangan = [
      esc(p.sku),
      p.merek ? esc(p.merek) : '',
      (p.satuan_lain || []).length ? p.satuan_lain.map(s => esc(s.nama)).join('/') : '',
      cocok.ringkas ? 'cocok: ' + cocok.ringkas : ''
    ].filter(Boolean).join(' · ');

    return `<div class="kartu-produk ${i === 0 ? 'sorot' : ''}" data-sku="${esc(p.sku)}">
      <div class="kiri-produk">
        <div class="nama">${esc(p.nama)}</div>
        <div class="meta"${cocok.penuh ? ` title="${esc(cocok.penuh)}"` : ''}>${keterangan}</div>
        ${sah ? `<div class="catatan-uji"><b>Catatan ${esc(sah.tipe)}:</b> ${esc(sah.catatan)}</div>` : ''}
        ${petunjukLain}
      </div>
      <div class="kanan-produk">
        <div class="harga">${rp(harga)}</div>
        <div class="baris-stok">
          ${lencanaStok(qty, p.stok_min, { awalan: 'stok ', kosong: 'stok ?',
            tombol: true, sku: p.sku, ikon: svgIkon('cabang') })}
        </div>
      </div>
    </div>`;
  }).join('') + kartuUji : kartuUji || '<p style="color:var(--teks-redup);text-align:center;padding:36px 0">Tidak ada produk cocok</p>';

  /* Bukan cuma saat kolomnya diubah orang: memilih pelanggan menyetel tingkat
     harga dari kode, dan perubahan yang datang dari kode tidak memicu
     'change'. Digambar ulang di sini, di satu titik yang dilewati semua
     jalur itu. */
  tandaiKendaliKasir();
  tandaiKeranjang();
}

/* ==================== INTIP STOK ANTAR CABANG ==================== */

async function lihatStokCabangLain(sku, paksaSegar = false) {
  const produk = await DB.get('produk', sku);
  const nama = produk ? produk.nama : sku;

  const gambar = (rows, waktu, realtime) => {
    const daftar = APP_STATE.daftarCabangSemua.length ? APP_STATE.daftarCabangSemua
                                                      : [...new Set(rows.map(r => r.cabang))];
    const peta = {};
    rows.forEach(r => { peta[r.cabang] = (peta[r.cabang] || 0) + (r.qty || 0); });

    Admin.modal(`Stok — ${nama}`, `
      <p class="petunjuk">
        ${realtime
          ? '<span class="lencana hijau">baru dihitung</span>' + selaPil() + 'Angka ini dihitung ulang langsung dari mutasi stok tiap cabang.'
          : `<span class="lencana kuning">ringkasan</span>${selaPil()}Diperbarui ${esc(waktuTampil(waktu))}.
             Tekan "Cek terkini" sebelum menjanjikan barang ke pelanggan.`}
      </p>
      <div class="gulir-x"><table>
        <thead><tr><th>Cabang</th><th class="angka">Stok</th><th></th></tr></thead>
        <tbody>${daftar.map(c => {
          const q = peta[c] ?? 0;
          const sini = c === APP_STATE.cabang;
          return `<tr>
            <td>${esc(c)}${sini ? selaPil() + '<span class="lencana">cabang ini</span>' : ''}</td>
            <td class="angka" style="font-size:var(--fs-17);font-weight:700;${q > 0 ? '' : 'color:var(--teks-redup)'}">${q}</td>
            <td>${q > 0 ? '<span class="lencana hijau">tersedia</span>' : '<span class="lencana">kosong</span>'}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>`,
      `<button class="tombol" data-tutup="1">${ikonAksi('batal')}<span>Tutup</span></button>
       ${/* PAKET 464: hanya barang Multi_Fit yang mencatat tipe HP. */ produk && typeof kandidatKecocokan === 'function' && POLA_MULTI_FIT.test(produk.nama) && produk.tipe_hp
          ? `<button class="tombol" data-lapor-cocok="${esc(sku)}">${ikonAksi('peringatan')}<span>Tidak cocok</span></button>` : ''}
       <button class="tombol utama" id="btnCekStokTerkini" data-sku="${esc(sku)}">${ikonAksi('segarkan')}<span>Cek terkini</span></button>`);
  };

  if (paksaSegar) {
    Admin.modal(`Stok — ${nama}`,
      '<p class="petunjuk">Menghitung ulang dari seluruh cabang… ini bisa memakan beberapa detik.</p>');
    try {
      const d = await API.cekStokTerkini({ sku });
      gambar(d.stok, d.waktu, true);
      await Sync.tarikStokSemuaCabang();
    } catch (e) {
      Admin.modal(`Stok — ${nama}`, `<div class="pesan galat">${esc(e.message)}</div>`);
    }
    return;
  }

  const rows = await Sync.stokCabangLain(sku);
  const waktu = await DB.kvGet('stok_cabang_diperbarui', null);
  gambar(rows, waktu, false);
}

/* ==================== UJI KECOCOKAN DI KASIR (PAKET 464) ====================
   Kandidat (kandidatKecocokan, pos.js) hanya tampil saat TG yang teruji tidak bisa dijual: (a) ketikan menyebut tipe
   HP dan hasilnya nol, atau (b) semua TG teruji untuk tipe itu habis di cabang ini. Kartunya bertanda "belum teruji"
   dan mengetuknya membuka panel uji, bukan memasukkan barang. Hasilnya menunggu disahkan Owner/Head Admin. */
const PESAN_UJI_OFFLINE = 'Hasil uji butuh internet. Simpan lagi saat tersambung.';
let _memoKandidat = { kunci: null, isi: null }, _ujiKasir = null, _fotoUji = null;
async function kandidatKasir(produk) {
  const uji = (await DB.kvGet('uji_kecocokan', null)) || [];
  const kunci = [await DB.kvGet('versi_master', '0'), APP_STATE.cabang, produk.length, uji.map((u) => u.uuid + u.status + (u.catatan || '')).join()].join('|');
  if (_memoKandidat.kunci !== kunci) _memoKandidat = { kunci, isi: kandidatKecocokan(produk, uji) };
  return _memoKandidat.isi;
}
/** Tipe HP di ketikan ini, dihitung sekali per ketikan: kandidat dan catatan yang disahkan sama-sama menanyakannya. */
function tipeKueriKasir(k, q) {
  if (_memoKandidat.q !== q) { _memoKandidat.q = q; _memoKandidat.t = tipeDalamKueri(k.tipe, q); }
  return _memoKandidat.t;
}
/**
 * PAKET 466: catatan yang sudah DISAHKAN untuk tipe HP di ketikan ini, sebagai fungsi (produk) => { tipe, catatan } | null.
 * null bila tidak ada satu pun. Tipenya wajib masih tercatat di barangnya: laporan "tidak cocok" yang disahkan mencabutnya.
 */
async function catatanSahUntukKueri(q, produk) {
  if (!q || typeof kandidatKecocokan !== 'function' || !produk.some((p) => POLA_MULTI_FIT.test(p.nama))) return null;
  const k = await kandidatKasir(produk);
  if (!k.sah || !k.sah.size) return null;
  const t = tipeKueriKasir(k, q);
  if (!t) return null;
  return (p) => {
    const c = k.sah.get(String(p.sku) + '|' + t.kunci);
    return c && uraiTipeHp(p.tipe_hp).some((x) => rapatTipeHp(x.penuh) === t.kunci) ? { tipe: t.penuh, catatan: c } : null;
  };
}
/**
 * Kandidat untuk ketikan ini: null, atau { sebab: 'NOL'|'HABIS', tipe, judul, daftar }.
 * @param stokDari (sku) => jumlah di cabang ini, atau null bila belum diketahui
 */
async function kandidatUntukKueri(q, produk, dalamSaringan, cocok, stokDari) {
  if (typeof kandidatKecocokan !== 'function') return null;   // pos.js v1.449 di tengah pembaruan: Kasir tetap jalan
  if (!q || !produk.some((p) => POLA_MULTI_FIT.test(p.nama))) return null;
  const k = await kandidatKasir(produk), t = tipeKueriKasir(k, q);
  if (!t) return null;
  /* Yang dihitung "ada hasilnya" hanya barang yang benar-benar mencatat tipe itu. Pencari mencocokkan per KATA: "oppo
     reno 8 pro" juga kena barang bertipe "Redmi NOTE 9 PRO / Oppo Reno 8", dan hasilnya tidak pernah nol. */
  const ekor = rapatTipeHp(t.penuh.replace(MEREK_HP, ''));
  const menyebut = (nama) => ekor.length > 2 ? rapatTipeHp(nama).indexOf(ekor) !== -1 : String(nama).toLowerCase().split(/[^a-z0-9]+/).includes(ekor);   // "A5" harus kata utuh
  const jumlahHasil = cocok.filter((p) => uraiTipeHp(p.tipe_hp).some((x) => rapatTipeHp(x.penuh) === t.kunci) ||
    (!POLA_MULTI_FIT.test(p.nama) && menyebut(p.nama))).length;
  const oleh = new Map(produk.map((p) => [String(p.sku), p])), tampil = new Set(dalamSaringan.map((p) => String(p.sku)));
  let daftar = k.daftar.filter((c) => c.kunci === t.kunci && c.menunggu !== 'TIDAK' && tampil.has(c.sku) &&
    sisaMenyebut(t.sisa, t.kosa, [c.nama, c.sku, oleh.get(c.sku).kategori].join(' ')));
  if (jumlahHasil) {
    const teruji = k.teruji.get(t.kunci) || [];
    if (!teruji.length || teruji.some((sku) => { const n = stokDari(sku); return n === null || n > 0; })) return null;
    daftar = daftar.filter((c) => stokDari(c.sku) > 0);
  }
  if (!daftar.length) return null;
  daftar.sort((a, b) => (stokDari(b.sku) > 0) - (stokDari(a.sku) > 0) || b.jenis.length - a.jenis.length || stokDari(b.sku) - stokDari(a.sku) || urutNama(a.nama, b.nama));
  const jenis = [...new Set(daftar.map((c) => jenisTg(c.nama)))];
  return { sebab: jumlahHasil ? 'HABIS' : 'NOL', tipe: t.penuh, daftar,
           judul: jumlahHasil ? 'Stok TG yang teruji habis di sini'
             : 'Belum ada TG ' + (jenis.length === 1 && t.sisa.some((s) => s !== 'tg') ? jenis[0] + ' ' : '') + 'teruji untuk ' + t.penuh };
}

/** Pilihan penguji: petugas yang bekerja di cabang ini hari ini. Penjual nota yang sedang dilayani terpilih lebih dulu. */
function opsiPenguji() {
  const kini = (Keranjang.petugasNota[0] || {}).kode || '';
  const daftar = (APP_STATE.daftarPetugas || []).filter((p) => p && (!p.tamu_tanggal || p.tamu_tanggal === tanggalLokal()));
  return '<option value="">Pilih petugas</option>' + urutkanOleh(daftar, (p) => p.nama).map((p) =>
    `<option value="${esc(p.kode)}"${p.kode === kini ? ' selected' : ''}>${esc(p.nama)} · ${esc(p.kode)}</option>`).join('');
}
const isianUjiBersama = () => `
  <div class="grup"><label for="ukPetugas">Diuji oleh *</label><select id="ukPetugas">${opsiPenguji()}</select></div>
  <div class="grup"><label>Foto terpasang (boleh dikosongkan)</label>
    <input type="file" id="ukFoto" accept="image/*" capture="environment" hidden>
    <div class="rusak-ambil" id="ukFotoWadah"><button class="tombol" type="button" id="btnFotoUji">${ikonAksi('kamera')}<span>Ambil foto</span></button></div></div>`;
const uuidBaru = () => (crypto.randomUUID ? crypto.randomUUID() : 'U' + Date.now() + Math.random().toString(36).slice(2));

async function bukaUjiKecocokan(sku, kunci) {
  const p = await DB.get('produk', sku);
  const k = _memoKandidat.isi, c = k && k.daftar.find((x) => x.sku === String(sku) && x.kunci === kunci);
  if (!p || !c) return;
  /* Sudah diuji dan menunggu disahkan: barangnya bisa langsung dijual, tanpa uji kedua. */
  if (c.menunggu) return tambahKeKeranjang(p);
  _ujiKasir = { uuid: uuidBaru(), sku: c.sku, tipe: c.tipe, laporan: false, hasil: '' }; _fotoUji = null;
  Admin.panel('Uji kecocokan', `
    <p class="uk-barang">${esc(c.nama)} → ${esc(c.tipe)}</p>
    <p class="petunjuk">${esc(c.sku)}. ${c.jenis.length ? 'Jenis lain segrup yang sudah cocok: ' + esc(c.jenis.join(', ')) + '.' : 'Usulan dari menu Produk.'}</p>
    <label>Hasil setelah dicocokkan ke HP (perekat jangan dibuka dulu)</label>
    <div class="uk-hasil" role="group" aria-label="Hasil">${[['COCOK', 'Cocok'], ['CATATAN', 'Cocok dengan catatan'], ['TIDAK', 'Tidak cocok']].map(([v, t]) =>
      `<button type="button" data-uk-hasil="${v}" aria-pressed="false">${t}</button>`).join('')}</div>
    <div class="grup"><label for="ukCatatan" id="ukCatatanLabel">Catatan</label><input type="text" id="ukCatatan" maxlength="200" placeholder="mis. tepi bawah kurang 1 mm"></div>
    ${isianUjiBersama()}
    <p class="petunjuk">Hasil ini menunggu disahkan. Nama Anda dicatat supaya bisa ditanya bila perlu.</p>
    <div id="pesanUji"></div>`,
    `<button class="tombol" data-tutup="1">${ikonAksi('batal')}<span>Batal</span></button><button class="tombol" id="btnSimpanUji">${ikonAksi('simpan')}<span>Simpan hasil</span></button>` +
    `<button class="tombol utama" id="btnSimpanUjiJual">${ikonAksi('tambah')}<span>Simpan &amp; masukkan keranjang</span></button>`, { sempit: true });
}

/** Lapor tipe yang TERCATAT cocok ternyata tidak pas. Data teruji tidak berubah sebelum disahkan. */
async function bukaLaporTidakCocok(sku) {
  const p = await DB.get('produk', sku);
  if (!p) return;
  const daftar = uraiTipeHp(p.tipe_hp);
  if (daftar.length < 2) return Admin.toast('Barang ini hanya mencatat satu tipe HP. Minta admin mengubahnya lewat menu Produk.', 'galat');
  /* Kata yang tersisa harus menyebut barang ini: "reno 8 pro" pada barang yang hanya mencatat Reno 8 tidak memilihkan
     Reno 8 — laporan yang disahkan akan mengeluarkan tipe yang benar. */
  const t0 = tipeDalamKueri(new Map(daftar.map((t) => [rapatTipeHp(t.penuh), t.penuh])), $('#inpCari')?.value || '');
  const dicari = t0 && sisaMenyebut(t0.sisa, t0.kosa, [p.nama, p.sku, p.kategori].join(' ')) ? t0 : null;
  _ujiKasir = { uuid: uuidBaru(), sku: String(p.sku), laporan: true, hasil: 'TIDAK' }; _fotoUji = null;
  Admin.panel('Laporkan tidak cocok', `
    <p class="uk-barang">${esc(p.nama)}</p>
    <p class="petunjuk">${esc(p.sku)}. Pakai ini bila tipe HP tercatat cocok, tetapi TG ternyata tidak pas.</p>
    <div class="grup"><label for="ukTipe">Tipe HP yang tidak pas *</label><select id="ukTipe">${dicari ? '' : '<option value="">Pilih tipe HP</option>'}${daftar.map((t) =>
      `<option${dicari && rapatTipeHp(t.penuh) === dicari.kunci ? ' selected' : ''}>${esc(t.penuh)}</option>`).join('')}</select></div>
    <div class="grup"><label for="ukCatatan">Apa yang tidak pas *</label><input type="text" id="ukCatatan" maxlength="200" placeholder="mis. lubang kamera meleset 2 mm"></div>
    ${isianUjiBersama()}
    <p class="petunjuk" id="ukTetap"></p>
    <div id="pesanUji"></div>`,
    `<button class="tombol" data-tutup="1">${ikonAksi('batal')}<span>Batal</span></button><button class="tombol utama" id="btnSimpanUji">${ikonAksi('kirim')}<span>Kirim laporan</span></button>`, { sempit: true });
  const tulis = () => { $('#ukTetap').textContent = 'Laporan ini menunggu disahkan. Sampai disahkan, ' + ($('#ukTipe').value || 'tipe itu') + ' tetap tercatat cocok.'; };
  $('#ukTipe').addEventListener('change', tulis);
  tulis();
}

async function simpanUjiKecocokan(jual) {
  const u = _ujiKasir;
  if (!u) return;
  const salah = (t) => { pesan('#pesanUji', t, 'galat'); Admin.toast(t, 'galat'); };
  const catatan = $('#ukCatatan').value.trim(), petugas = $('#ukPetugas').value, tipe = u.laporan ? $('#ukTipe').value : u.tipe;
  if (!tipe) return salah('Pilih tipe HP yang tidak pas.');
  if (!u.hasil) return salah('Pilih hasilnya dulu: Cocok, Cocok dengan catatan, atau Tidak cocok.');
  if (u.hasil !== 'COCOK' && catatan.length < 3) return salah(u.laporan ? 'Tulis apa yang tidak pas.' : 'Catatan wajib diisi untuk hasil ini.');
  if (!petugas) return salah('Pilih siapa yang mengujinya.');
  /* Tanpa internet barangnya tetap bisa dijual; hanya hasil ujinya yang belum tersimpan. */
  const putus = async () => {
    if (!jual) return salah(PESAN_UJI_OFFLINE);
    _ujiKasir = null; _fotoUji = null;
    Admin.tutupModal();
    const p = await DB.get('produk', u.sku);
    if (p) await tambahKeKeranjang(p);
    Admin.toast('Barang masuk keranjang. ' + PESAN_UJI_OFFLINE, 'galat');
  };
  if (!API.online) return putus();
  const tombol = $$('#btnSimpanUji, #btnSimpanUjiJual');
  tombol.forEach((b) => { b.disabled = true; });
  try {
    const d = await API.kirimUjiKecocokan({ uuid: u.uuid, sku: u.sku, tipe, laporan: u.laporan, hasil: u.hasil, catatan, petugas,
                                            foto: _fotoUji ? { data: _fotoUji, mime: 'image/jpeg' } : undefined });
    /* Perangkat ini tidak menunggu tarikan master berikutnya: pasangannya langsung terbaca "menunggu disahkan". */
    const lama = (await DB.kvGet('uji_kecocokan', null)) || [];
    if (d && d.uuid) await DB.kvSet('uji_kecocokan', lama.filter((x) => x.uuid !== d.uuid).concat([d]));
    _ujiKasir = null; _fotoUji = null;
    Admin.tutupModal();
    if (jual) { const p = await DB.get('produk', u.sku); if (p) await tambahKeKeranjang(p); }
    Admin.toast(u.laporan ? 'Laporan terkirim. Menunggu disahkan.' : 'Hasil uji terkirim. Menunggu disahkan.');
    gambarProduk($('#inpCari').value);
  } catch (e) {
    tombol.forEach((b) => { b.disabled = false; });
    if (u.hasil === 'TIDAK' && $('#btnSimpanUjiJual')) $('#btnSimpanUjiJual').disabled = true;
    if (['JARINGAN', 'OFFLINE', 'TIMEOUT'].includes(e.kode)) return putus();
    salah(e.message);
  }
}
document.addEventListener('click', (e) => {
  const lapor = e.target.closest('[data-lapor-cocok]');
  if (lapor) return bukaLaporTidakCocok(lapor.dataset.laporCocok);
  const h = e.target.closest('[data-uk-hasil]');
  if (h && _ujiKasir) {
    _ujiKasir.hasil = h.dataset.ukHasil;
    $$('[data-uk-hasil]').forEach((b) => { b.classList.toggle('pas', b === h); b.setAttribute('aria-pressed', String(b === h)); });
    $('#ukCatatanLabel').textContent = _ujiKasir.hasil === 'COCOK' ? 'Catatan' : 'Catatan *';
    $('#btnSimpanUjiJual').disabled = _ujiKasir.hasil === 'TIDAK';   // yang tidak pas tidak dijual
    return;
  }
  if (e.target.closest('#btnFotoUji')) return $('#ukFoto')?.click();
  if (e.target.closest('#btnSimpanUji')) return simpanUjiKecocokan(false);
  if (e.target.closest('#btnSimpanUjiJual')) return simpanUjiKecocokan(true);
});
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'ukFoto') return;
  const f = e.target.files && e.target.files[0], u = _ujiKasir;
  e.target.value = '';
  if (!f) return;
  try {
    const data = await Admin.kecilkanGambar(f, 1280, 0.72);
    if (_ujiKasir !== u || !$('#ukFotoWadah')) return;   // panelnya sudah ditutup atau berganti barang
    _fotoUji = data;
    $('#ukFotoWadah').innerHTML = `<img alt="Foto terpasang" src="data:image/jpeg;base64,${data}">
      <button type="button" class="tombol" id="btnFotoUji">${ikonAksi('kamera')}<span>Ambil ulang foto</span></button>`;
  } catch (x) { Admin.toast(x.message, 'galat'); }
});

async function tambahKeKeranjang(produk, qty = 1, satuan = null) {
  try {
    Keranjang.tambah(produk, {
      qty, satuan,
      daftarSatuan: produk.satuan_lain || [],
      daftarTier: produk.tier || []
    });
    gambarKeranjang();
  } catch (e) {
    Admin.toast(e.message, 'galat');
  }
}

/* ==================== NOTA DITAHAN ====================
 *
 * Diminta kasir lewat pemilik, 10 Sep 2026: "hold/keep transaksi yang belum
 * selesai karena urusan belum selesai dengan pembeli, sehingga ada yang
 * memotong antrean". Keranjang yang sedang dilayani disimpan sebentar, kasir
 * melayani orang berikutnya, lalu keranjang tadi dilanjutkan.
 *
 * Keputusan pemilik (AskUserQuestion, hari yang sama):
 *   1. Disimpan DI PERANGKAT INI (IndexedDB `kv`, kunci `nota_tahan`) — bukan
 *      sheet di server. Tahanan hanya bermakna di kasir yang sama pada hari
 *      yang sama; tidak butuh sinkron, tidak membebani server, tetap jalan
 *      saat internet mati, dan bertahan walau tab ditutup.
 *   2. Dibuang saat TUTUP SHIFT — kasir diberi tahu jumlahnya sebelum
 *      menutup. Tahanan bukan nota: tidak ada nomor nota, poin, stok, atau
 *      HPP yang tersentuh sampai Bayar ditekan seperti biasa.
 *   3. "Lanjutkan" saat keranjang aktif masih berisi → keranjang aktif
 *      DITAHAN dulu otomatis (tukar), tidak ditumpuk, tidak dibuang diam-diam.
 *
 * Yang disimpan adalah RUJUKAN baris (sku, varian, satuan, qty, diskon,
 * harga manual, tim), bukan objek produk beserta harganya. Saat dilanjutkan,
 * tiap baris dibangun ulang lewat `Keranjang.tambah` dari katalog SEKARANG:
 * harga yang berubah selama ditahan mengikuti harga baru (kasir diberi tahu),
 * SKU yang sudah nonaktif / tidak dijual di cabang ini dilepas dengan toast.
 * Stok TIDAK dipesan saat ditahan — menahan stok membuat barang "hilang" dari
 * kasir lain untuk transaksi yang belum tentu jadi.
 *
 * Paling banyak TAHANAN_MAKS per perangkat: daftar yang bisa tumbuh tanpa
 * batas berubah jadi tempat sampah, dan yang ke-11 hampir pasti sudah pergi.
 */
/* ==================== KIRIM KE WHATSAPP (bagian 344) ====================
 * Kasir grosir lewat pemilik, 5 Okt 2026: draft / keranjang grosir "bisa
 * dishare melalui whatsapp langsung dari tablet kasir", dan sesudah bayar ada
 * pilihan "cetak struk atau kirim struk ke whatsapp atau dua duanya".
 * Keputusan pemilik (kuesioner): TOKO GROSIR SAJA; langsung ke nomor
 * pelanggan bila ada (tanpa nomor: kasir memilih kontak di WhatsApp); isi
 * rincian harga + total; draft di daftar Tahanan juga bisa dikirim; pilihan
 * struk di layar Bayar, diingat per tablet; kepala & kaki STRUK sama dengan
 * kertas, kepala & kaki DRAFT diatur di Pengaturan Sistem.
 *
 * Pesannya disusun di perangkat dari data yang sudah ada di sini — tanpa
 * server, jadi tetap jalan saat internet putus (WhatsApp yang mengirimkannya
 * nanti). Tidak ada yang tersimpan atau berubah di mana pun.
 *
 * Tanggal: DRAFT memakai bentuk layar (DD/MM/YY) — pesan yang dibaca hari itu;
 * STRUK memakai bentuk kertas (DD/MM/YYYY) — bukti yang disimpan pelanggan.
 */
const tokoGrosirIni = () => jenisToko(APP_STATE.cabang, APP_STATE.setting) === 'grosir';
const KirimWa = (() => {
  /* Bawaan = benih `wa_draft_kepala` / `wa_draft_kaki` di 00_Config.gs (ada
     uji yang menjaga keduanya sama). Dipakai hanya bila setelannya belum turun
     ke perangkat; setelan yang SENGAJA dikosongkan pemilik berarti tanpa. */
  const KEPALA_BAWAAN = '*{usaha} — {cabang}*\n*DRAFT PESANAN — bukan struk*';
  /* PAKET 429.12: "({tanggal})" dibuang — tanggal draft sudah tertulis di baris ketiga pesan. */
  const KAKI_BAWAAN = '_Belum dibayar. Harga sesuai tanggal draft; bila pesanan dikonfirmasi di hari lain, harga mengikuti hari konfirmasi._';
  const angka = (n) => ribuan(Math.round(Number(n) || 0));

  /** Nomor WhatsApp internasional tanpa tanda: 0812… / +62 812… / 812… → 62812…; selain itu ''. */
  function nomor(tel) {
    let d = String(tel || '').replace(/\D/g, '');
    if (d.startsWith('0')) d = '62' + d.slice(1);
    else if (d.startsWith('8')) d = '62' + d;
    return /^62\d{8,13}$/.test(d) ? d : '';
  }
  /** {usaha} {cabang} {tanggal} {jam} {pelanggan} — kata lain dibiarkan apa adanya. */
  function isi(templat, nilai) {
    return String(templat == null ? '' : templat)
      .replace(/\{(usaha|cabang|tanggal|jam|pelanggan)\}/g, (m, k) => String(nilai[k] == null ? '' : nilai[k]));
  }
  /** Blok dipisah satu baris kosong; baris kosong DI DALAM blok dibuang. */
  const gabung = (blok) => blok
    .map((b) => b.map((x) => String(x == null ? '' : x).replace(/\s+$/, '')).filter((x) => x.trim()).join('\n'))
    .filter(Boolean).join('\n\n');

  function barisBarang(baris) {
    const out = [];
    (baris || []).forEach((b, i) => {
      const q = Number(b.qty) || 0, h = Number(b.harga_satuan) || 0;
      out.push((i + 1) + '. ' + (b.nama || b.sku || ''));
      out.push('    ' + q + ' ' + (b.satuan || '') + ' × ' + angka(h) + ' = ' + angka(q * h));
      if (Number(b.diskon) > 0) out.push('    Diskon −' + angka(b.diskon));
    });
    return out;
  }

  /** Draft dari keranjang yang sedang terbuka. */
  function dataKeranjang() {
    const t = Keranjang.total(), kini = new Date();
    return { tanggal: tanggalLokal(kini), jam: kini.toTimeString().slice(0, 5), pelanggan: (Keranjang.pelanggan && Keranjang.pelanggan.nama) || '',
             baris: Keranjang.baris.map((b) => ({ nama: b.nama, sku: b.sku, qty: b.qty, satuan: b.satuan, harga_satuan: b.harga_satuan, diskon: b.diskon || 0 })),
             bruto: t.bruto, diskon: (t.diskon_item || 0) + (t.diskon_nota || 0), ppn: t.ppn || 0, total: t.total };
  }
  /** Draft dari sebuah tahanan — harga YANG DITAHAN, bukan katalog sekarang. */
  function dataTahanan(t) {
    const baris = t.baris || [];
    const bruto = baris.reduce((a, b) => a + (Number(b.qty) || 0) * (Number(b.harga_satuan) || 0), 0);
    const diskon = baris.reduce((a, b) => a + (Number(b.diskon) || 0), 0) + (Number(t.diskon_nota) || 0);
    const total = Number(t.total) || 0;
    return { tanggal: t.tanggal, jam: t.jam, pelanggan: (t.pelanggan && t.pelanggan.nama) || '', baris,
             bruto, diskon, ppn: Math.max(0, Math.round(total - (bruto - diskon))), total };
  }

  /* opsi.setting / opsi.namaCabang (PAKET 429.12): pratinjau Pengaturan Sistem memakai penyusun YANG SAMA atas
     setelan yang sedang diketik dan cabang grosir contohnya — tanpa mengubah APP_STATE. */
  function teksDraft(d, opsi = {}) {
    const s = opsi.setting || APP_STATE.setting || {};
    /* Nama cabang lewat setelan wa_nama_cabang milik bagian WhatsApp sendiri, bukan milik struk (ADR-0695).
       Dikosongkan → {cabang} dibuang BERSAMA pemisahnya: "*SINDIKAT KARTU*", bukan "*SINDIKAT KARTU — *". */
    const cabang = namaCabangStruk(s.wa_nama_cabang, opsi.cabang || APP_STATE.cabang || '',
      opsi.namaCabang || opsi.cabang || APP_STATE.namaCabang || APP_STATE.cabang || '');
    const nilai = { usaha: s.nama_usaha || 'SINDIKAT KARTU', cabang,
                    tanggal: tglTampil(d.tanggal), jam: d.jam || '', pelanggan: d.pelanggan || '' };
    const tanpaCabang = (t) => (cabang ? String(t) : String(t)
      .replace(/[ \t]*[\u2014\u2013-][ \t]*\{cabang\}/g, '').replace(/\{cabang\}[ \t]*[\u2014\u2013-][ \t]*/g, ''));
    const kepala = isi(tanpaCabang(s.wa_draft_kepala === undefined ? KEPALA_BAWAAN : s.wa_draft_kepala), nilai);
    const kaki = isi(tanpaCabang(buangTanggalKakiWa(s.wa_draft_kaki === undefined ? KAKI_BAWAAN : s.wa_draft_kaki)), nilai);
    return gabung([
      [kepala, (nilai.tanggal + ' ' + nilai.jam).trim(), d.pelanggan ? 'Pelanggan: ' + d.pelanggan : ''],
      barisBarang(d.baris),
      ['Subtotal: Rp ' + angka(d.bruto), d.diskon > 0 ? 'Diskon: Rp ' + angka(d.diskon) : '',
       d.ppn > 0 ? (ppnDiDalamNota({ ppn: d.ppn, total: d.total, netto: d.bruto - d.diskon }) ? 'Termasuk PPN' : 'PPN') + ': Rp ' + angka(d.ppn) : '', '*Total: Rp ' + angka(d.total) + '*'],
      [kaki]
    ]);
  }

  /** Struk sesudah bayar — kepala & kaki SAMA dengan struk kertas (print.js). */
  function teksStruk(n) {
    const s = APP_STATE.setting || {};
    /* PAKET 429.11 butir 8: pembuka cabang & jumlah barang dari print.js (satu sumber dengan kertas). Tanpa ASCII —
       WhatsApp membaca semua huruf. Penutup: TIAP baris dimiringkan sendiri; _…_ yang melintasi baris baru tampil
       sebagai garis bawah mentah di WhatsApp. */
    const S = typeof Struk !== 'undefined' ? Struk : {};
    const pembuka = S.pembukaCabang ? S.pembukaCabang(s.pembuka_struk, APP_STATE.cabang) : '';
    const perBaris = (t) => String(t || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const t = n._total || {};
    const pkp = String(s.pkp).toLowerCase() === 'true';
    const bayar = barisBayar(n)
      .map((b) => labelMetode(b.metode) + ': Rp ' + angka(b.jumlah));
    if (Number(n._kembali) > 0) bayar.push('Kembali: Rp ' + angka(n._kembali));
    if (n.jatuh_tempo) bayar.push('Jatuh tempo: ' + tglCetak(n.jatuh_tempo));
    if (Number(n.garansi_hari) > 0) bayar.push('Garansi ' + n.garansi_hari + ' hari (s.d. ' + tglCetak(n.garansi_sampai) + ')');
    return gabung([
      ['*' + String(s.nama_usaha || 'SINDIKAT KARTU').toUpperCase() + '*',
       ...(pembuka ? perBaris(pembuka)
         : [[s.alamat_usaha, s.telepon_usaha].map((x) => String(x || '').trim()).filter(Boolean).join(' · ')]),
       pkp && String(s.npwp || '').trim() ? 'NPWP ' + String(s.npwp).trim() : '',
       namaCabangStruk(s.nama_cabang_struk, APP_STATE.cabang, APP_STATE.namaCabang || APP_STATE.cabang || '')],
      ['*STRUK* ' + (n.no_nota || ''),
       tglCetak(n.tanggal) + ' ' + String(n.jam || '').slice(0, 5) + ' · Kasir: ' + ((APP_STATE.user && APP_STATE.user.nama) || ''),
       n.kode_pelanggan && n.kode_pelanggan !== 'C001' ? 'Pelanggan: ' + (n._nama_pelanggan || n.kode_pelanggan) : ''],
      barisBarang(n.item),
      [S.jumlahBarang ? S.jumlahBarang(n.item) : '',
       'Subtotal: Rp ' + angka(t.bruto), Number(t.diskon_item) > 0 ? 'Diskon item: Rp ' + angka(t.diskon_item) : '',
       Number(n.diskon_nota) > 0 ? 'Diskon nota: Rp ' + angka(n.diskon_nota) : '',
       Number(n.ppn) > 0 ? (ppnDiDalamNota({ ppn: n.ppn, total: n.total, ppn_termasuk: t.ppn_termasuk,
         netto: (Number(t.bruto) || 0) - (Number(t.diskon_item) || 0) - (Number(n.diskon_nota) || 0) }) ? 'Termasuk PPN' : 'PPN') + ': Rp ' + angka(n.ppn) : '', '*Total: Rp ' + angka(n.total) + '*'],
      bayar,
      /* Cadangan SAMA dengan kertas (print.js): footer kosong tetap 'Terima kasih'. */
      perBaris(String(s.footer_struk || '').trim() || 'Terima kasih').map((x) => '_' + x + '_')
    ]);
  }

  /** Nomor pelanggan: dari objeknya, atau dicari di daftar pelanggan perangkat menurut kodenya. */
  async function teleponPelanggan(p) {
    if (!p) return '';
    if (p.telepon) return String(p.telepon);
    if (!p.kode) return '';
    /* Urutan cari sama dengan Lanjutkan: kode apa adanya, lalu kode barunya
       (tahanan dari sebelum migrasi bagian 287) — lalu daftar lengkapnya. */
    try {
      const r = (await DB.get('pelanggan', p.kode)) || (await DB.get('pelanggan', kodePelangganBaku(p.kode))) ||
                (await DB.all('pelanggan')).find((x) => String(x.kode) === String(p.kode));
      return r && r.telepon ? String(r.telepon) : '';
    } catch (e) { return ''; }
  }

  /** Buka WhatsApp: ke nomor itu bila sah, kalau tidak WhatsApp yang menanyakan kontaknya. */
  function buka(teks, tel) {
    const n = nomor(tel);
    const url = 'https://wa.me/' + n + '?text=' + encodeURIComponent(teks);
    let w = null;
    try { w = window.open(url, '_blank'); } catch (e) { w = null; }
    if (w) { try { w.opener = null; } catch (e) { /* jendela lintas asal */ } }
    return { url, nomor: n, terbuka: !!w };
  }
  function kirim(teks, tel) {
    const r = buka(teks, tel);
    if (!r.terbuka) Admin.toast('WhatsApp tidak terbuka — izinkan pop-up untuk POS ini, lalu coba lagi.', 'galat');
    return r;
  }

  /**
   * STRUK sebagai GAMBAR kertas bergerigi (bagian 393), lewat lembar Bagikan
   * Android — `wa.me` hanya bisa membawa teks. Keputusan pemilik: kontaknya
   * DIPILIH KASIR di lembar itu, tidak lagi langsung ke nomor pelanggan
   * (menggantikan bagian 344 untuk struk; draft tetap teks ke nomor).
   *
   * Hasil { cara: 'gambar' | 'batal' | 'teks' | 'ketuk', terbuka }:
   *   gambar — lembar Bagikan terbuka dengan gambarnya;
   *   batal  — kasir menutup lembarnya: TIDAK diganti teks diam-diam;
   *   ketuk  — peramban menolak karena izin ketukan kedaluwarsa (sesudah
   *            menyimpan nota) — kasir menekan tombol di layar sukses;
   *   teks   — perangkat tidak bisa berbagi berkas (atau gambarnya gagal):
   *            cara lama, teks ke nomor pelanggan.
   */
  async function struk(n, tel) {
    const bisa = typeof Struk !== 'undefined' && typeof Struk.gambar === 'function' &&
                 typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && typeof File === 'function';
    if (bisa) {
      let berkas = null;
      try {
        const b = await Struk.gambar(n);
        berkas = new File([b], 'struk-' + String(n.no_nota || 'nota').replace(/[^\w-]+/g, '_') + '.png', { type: 'image/png' });
      } catch (e) { console.warn('Gambar struk gagal, kirim teks:', e.message); }
      if (berkas && navigator.canShare({ files: [berkas] })) {
        try {
          await navigator.share({ files: [berkas], text: 'Struk ' + (n.no_nota || '') });
          return { cara: 'gambar', terbuka: true };
        } catch (e) {
          if (e && e.name === 'AbortError') return { cara: 'batal', terbuka: true };
          if (e && e.name === 'NotAllowedError') return { cara: 'ketuk', terbuka: false };
          console.warn('Bagikan struk gagal, kirim teks:', e && e.message);
        }
      }
    }
    const r = buka(teksStruk(n), tel);
    return { cara: 'teks', terbuka: r.terbuka, url: r.url };
  }

  return { nomor, isi, teksDraft, teksStruk, dataKeranjang, dataTahanan, teleponPelanggan, buka, kirim, struk, KEPALA_BAWAAN, KAKI_BAWAAN };
})();

/* Pilihan struk di layar Bayar (bagian 344) — toko grosir saja, diingat per tablet. */
const PILIHAN_STRUK = { cetak: 'Selesaikan & Cetak', wa: 'Selesaikan & Kirim', keduanya: 'Selesaikan, Cetak & Kirim' };
async function aturPilihanStruk(pilih) {
  const grosir = tokoGrosirIni();
  $('#grupStrukKirim')?.classList.toggle('sembunyi', !grosir);
  let p = 'cetak';
  if (grosir) {
    try { p = pilih || (await DB.kvGet('struk_kirim', 'cetak')); } catch (e) { p = pilih || 'cetak'; }
    if (!PILIHAN_STRUK[p]) p = 'cetak';
    if (pilih) { try { await DB.kvSet('struk_kirim', p); } catch (e) { /* cukup untuk sesi ini */ } }
  }
  APP_STATE.strukKirim = p;
  $$('#segStrukKirim [data-struk-kirim]').forEach((b) => b.classList.toggle('pas', b.dataset.strukKirim === p));
  const btn = $('#btnSelesaikan');
  if (btn) btn.textContent = PILIHAN_STRUK[p];
}

const TAHANAN_MAKS = 10;
const Tahanan = (() => {
  const KUNCI = 'nota_tahan';
  /* TOKO GROSIR (bagian 344, pemilik 5 Okt 2026): draft pesanan WhatsApp
     bertahan lewat tutup shift — pelanggan bisa baru membalas di shift malam —
     tetapi HANYA di hari yang sama, "karena hari berikutnya bisa saja berganti
     harga". Yang dari hari sebelumnya dibuang di sini, satu pintu untuk semua
     pembaca daftar. Toko ecer tidak berubah: dibuang saat tutup shift. */
  const daftar = async () => {
    const d = await DB.kvGet(KUNCI, []);
    const semua = Array.isArray(d) ? d : [];
    if (!tokoGrosirIni()) return semua;
    const hari = tanggalLokal(new Date());
    const kini = semua.filter((t) => t.tanggal === hari);
    if (kini.length !== semua.length) await simpan(kini);
    return kini;
  };
  const simpan = (d) => DB.kvSet(KUNCI, d);

  /** Potret keranjang aktif — cukup untuk dibangun ulang, tanpa objek produk. */
  function potret(label) {
    const t = Keranjang.total();
    const now = new Date();
    return {
      id: 'T' + now.getTime() + Math.floor(Math.random() * 1000),
      waktu: now.toISOString(), tanggal: tanggalLokal(now),
      jam: now.toTimeString().substring(0, 5),
      label: String(label || '').trim().slice(0, 40),
      cabang: APP_STATE.cabang || '', id_user: APP_STATE.user?.id_user || '',
      level: Keranjang.level, level_tangan: Keranjang.levelTangan, level_pelanggan: Keranjang.levelDariPelanggan,
      pelanggan: Keranjang.pelanggan ? { kode: Keranjang.pelanggan.kode, nama: Keranjang.pelanggan.nama } : null,
      diskon_nota: Keranjang.diskonNota,
      petugas_nota: Keranjang.petugasNota.slice(),
      pemasang_nota: Keranjang.pemasangNota,
      baris: Keranjang.baris.map(b => ({
        sku: b.sku, kode_varian: b.kode_varian || '', nama: b.nama, qty: b.qty, satuan: b.satuan,
        harga_satuan: b.harga_satuan, harga_manual: !!b.hargaManual, diskon: b.diskon || 0,
        tim: (b.tim || []).map(x => ({ kode: x.kode }))
      })),
      jumlah_item: t.jumlah_item, total: t.total
    };
  }

  /** Simpan keranjang aktif sebagai tahanan, lalu kosongkan keranjang. */
  async function tahan(label) {
    if (Keranjang.kosong) { Admin.toast('Keranjang kosong — tidak ada yang ditahan.', 'galat'); return null; }
    const d = await daftar();
    if (d.length >= TAHANAN_MAKS) {
      Admin.toast(`Sudah ${TAHANAN_MAKS} nota ditahan. Lanjutkan atau buang salah satu dulu.`, 'galat');
      return null;
    }
    const t = potret(label);
    d.unshift(t);
    await simpan(d);
    kosongkanLayarKeranjang();
    gambarLencana(d.length);
    return t;
  }

  /** Keranjang + kolom-kolom bar alat yang mengikutinya, dikosongkan bersama. */
  function kosongkanLayarKeranjang() {
    Keranjang.kosongkan();
    $('#selPelanggan').value = ''; $('#selLevel').value = 'eceran';
    gambarPilihanPetugas(); gambarKeranjang();
    gambarProduk($('#inpCari').value);
  }

  /**
   * Bangun ulang keranjang dari sebuah tahanan. Keranjang aktif yang masih
   * berisi ditahan lebih dulu (keputusan 3). Mengembalikan ringkasan yang
   * dilepas / berubah supaya pemanggil bisa memberi tahu kasir.
   */
  async function lanjutkan(id) {
    let d = await daftar();
    const t = d.find(x => x.id === id);
    if (!t) { Admin.toast('Nota tahanan itu sudah tidak ada.', 'galat'); gambarLencana(d.length); return null; }
    if (!Keranjang.kosong) {
      /* Ditulis ke daftar yang SAMA, sebelum yang dilanjutkan dicabut — kalau
         daftarnya penuh, yang dilanjutkan memberi tempatnya sendiri. */
      d = d.filter(x => x.id !== id);
      d.unshift(potret(''));
    } else {
      d = d.filter(x => x.id !== id);
    }
    await simpan(d);

    Keranjang.kosongkan();
    /* Pelanggan dulu (ia bisa membawa level harga), lalu level yang tersimpan
       — urutan ini yang membuat level pilihan kasir menang atas level bawaan
       pelanggan, persis seperti saat ia mengisinya. */
    /* Kode lama (ditahan sebelum migrasi bagian 287) dicari dengan kode barunya. */
    const pel = t.pelanggan?.kode
      ? (await DB.get('pelanggan', t.pelanggan.kode)) || (await DB.get('pelanggan', kodePelangganBaku(t.pelanggan.kode)))
      : null;
    /* PAKET 465.4: level yang dibawa pelanggannya tetap tercatat begitu, supaya melepas pelanggan sesudah nota
       dilanjutkan pun mengembalikan harga. Level pelanggan yang sudah berubah sejak ditahan: yang tersimpan menang. */
    if (t.level_pelanggan) Keranjang.setLevel(t.level_tangan || 'eceran');
    Keranjang.setPelanggan(pel || null);
    if (!t.level_pelanggan || Keranjang.level !== (t.level || 'eceran')) Keranjang.setLevel(t.level || 'eceran');
    const hilang = [], berubah = [];
    for (const b of t.baris || []) {
      const p = await DB.get('produk', b.sku);
      if (!p || !produkDijualDiSini(p)) { hilang.push(b.nama || b.sku); continue; }
      const varian = b.kode_varian ? (p.varian || []).find(v => v.kode === b.kode_varian) || null : null;
      try {
        const nb = Keranjang.tambah(p, { qty: b.qty, satuan: b.satuan, varian,
                                         daftarSatuan: p.satuan_lain || [], daftarTier: p.tier || [] });
        if (b.harga_manual && APP_STATE.flag.ubah_harga_saat_jual) Keranjang.ubahHarga(nb.id, b.harga_satuan);
        else if (nb.harga_satuan !== b.harga_satuan) berubah.push(b.nama || b.sku);
        if (b.diskon > 0) Keranjang.ubahDiskon(nb.id, b.diskon);
        if ((b.tim || []).length) Keranjang.setTimBaris(nb.id, b.tim);
      } catch (e) {
        hilang.push(b.nama || b.sku);
      }
    }
    Keranjang.setDiskonNota(t.diskon_nota || 0);
    Keranjang.setPetugasNota(t.petugas_nota || []);
    Keranjang.setPemasangNota(t.pemasang_nota || '');

    $('#selPelanggan').value = pel ? pel.kode : '';
    $('#selLevel').value = Keranjang.level;
    gambarPilihanPetugas(); gambarKeranjang();
    gambarProduk($('#inpCari').value);
    gambarLencana(d.length);
    return { tahanan: t, hilang, berubah };
  }

  async function buang(id) {
    const d = (await daftar()).filter(x => x.id !== id);
    await simpan(d);
    gambarLencana(d.length);
    return d;
  }

  async function buangSemua() {
    await simpan([]);
    gambarLencana(0);
  }

  /** Tutup shift: ecer membuang semuanya; grosir menyimpan draft hari ini (bagian 344). */
  async function bersihkanTutupShift() {
    if (!tokoGrosirIni()) { await buangSemua(); return 0; }
    const d = await daftar();
    gambarLencana(d.length);
    return d.length;
  }

  async function jumlah() { return (await daftar()).length; }

  /** Lencana "Tahanan · n" di bar alat kasir; disembunyikan bila nol. */
  function gambarLencana(n) {
    const l = $('#lncTahanan');
    if (!l) return;
    l.textContent = `Tahanan · ${n}`;
    l.classList.toggle('sembunyi', !(n > 0));
  }
  async function segarkanLencana() { gambarLencana(await jumlah()); }

  const judulTahanan = (t) => t.label || (t.pelanggan?.nama) || (t.baris?.[0]?.nama || '') + (t.baris?.length > 1 ? ` +${t.baris.length - 1}` : '');

  /** Daftar tahanan di modal umum: Lanjutkan / Buang per baris. */
  async function bukaDaftar() {
    const d = await daftar();
    const grosir = tokoGrosirIni();
    const hariIni = tanggalLokal(new Date());
    const isi = d.length ? `<div class="daftar-tahanan">${d.map(t => `
      <div class="tahanan ${t.tanggal !== hariIni ? 'lewat' : ''}" data-id="${esc(t.id)}">
        <div class="tahanan-info">
          <div class="judul">${esc(judulTahanan(t))}</div>
          <div class="rinci">${esc(t.jam)}${t.tanggal !== hariIni ? ' ·' + selaPil() + '<span class="lencana kuning">kemarin</span>' : ''}
            · ${t.jumlah_item} item · <strong>${rp(t.total)}</strong>
            ${t.pelanggan?.nama && t.label ? ' · ' + esc(t.pelanggan.nama) : ''}</div>
        </div>
        <div class="tahanan-aksi">
          ${grosir ? `<button class="tombol kecil" data-tahan-wa="${esc(t.id)}"><svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">${IKON.pesan}</svg><span>WhatsApp</span></button>` : ''}
          <button class="tombol kecil" data-tahan-buang="${esc(t.id)}">Buang</button>
          <button class="tombol kecil utama" data-tahan-lanjut="${esc(t.id)}">Lanjutkan</button>
        </div>
      </div>`).join('')}</div>`
      : '<p class="petunjuk" style="text-align:center;padding:20px 0">Tidak ada nota yang ditahan.</p>';
    Admin.modal('Nota ditahan',
      `<p class="petunjuk" style="margin-top:0">Tersimpan di perangkat ini saja dan ${grosir ? 'tetap ada lewat tutup shift sampai ganti hari' : 'dibuang saat shift ditutup'}.
         Harga dihitung ulang dari katalog saat dilanjutkan.</p>${isi}`);
  }

  return { daftar, tahan, lanjutkan, buang, buangSemua, bersihkanTutupShift, jumlah, gambarLencana, segarkanLencana, bukaDaftar, kosongkanLayarKeranjang };
})();

/* ==================== KERANJANG ==================== */

/**
 * Daftar petugas baris, kalau memang ada. TIDAK PERNAH merah.
 *
 * Diubah 24 Agu 2026: dulu baris produk bertanda `butuh_tim` diwarnai merah
 * "butuh 2 petugas — baru 0" sampai kasir mengisinya. Padahal tempered glass
 * tidak selalu dipasangkan — sering penjualnya mengerjakan sendiri. Merah di
 * layar berarti "ada yang salah", dan memerahkan keadaan yang justru normal
 * mengajari kasir mengabaikan warna merah.
 */
function gambarBarisTim(x) {
  /* Tim EFEKTIF: pemasang yang dipilih di layar bayar ikut terlihat di barisnya,
     bukan cuma di panel ringkasan. Kasir harus bisa melihat akibat pilihannya di
     tempat barangnya berada — kalau tidak, "sudah dipilih atau belum" jadi
     pertanyaan yang cuma bisa dijawab dengan membuka layar lain. */
  const tim = Keranjang.timEfektif(x);
  if (!tim.length) return '';
  /* Kata yang ditulis adalah PERANNYA (`pasang`, `jual+pasang`), bukan label
     `tim` yang tidak menyebut apa pun. Kasir mengisi peran di sini tanpa
     pernah memilihnya — perannya ditentukan URUTAN — dan satu nama di baris
     berarti orang itu mengambil seluruh poin, omzet, dan laba baris itu.
     Akibat sebesar itu tidak boleh baru terbaca dua layar kemudian.

     Bedanya tim yang diisi tangan dan tim turunan tidak hilang: itu terbaca
     dari tombolnya — `Tim` lawan `+ Pemasang`. */
  return `<br><span class="tanda-tier">${labelTimBaris(tim)}: ${
    esc(tim.map(t => namaPetugas(t.kode)).join(', '))}</span>`;
}

/**
 * Tombol pemasang — muncul di baris yang memang DIPASANG.
 *
 * Riwayat aturannya, dan kenapa berubah dua kali:
 *
 *   · sampai 24 Agu 2026 — ditentukan `butuh_tim` di master. Salah, karena
 *     `butuh_tim` berarti "wajib berdua" dan tempered glass sering dipasang
 *     sendiri: mencentangnya memaksa dua nama walau dikerjakan satu orang,
 *     tidak mencentangnya membuat pemasangnya tidak pernah bisa dicatat.
 *   · 24 Agu 2026 — ditentukan ada-tidaknya POIN. Benar untuk masalah saat itu,
 *     tapi kelewat lebar: casing berpoin ikut mendapat tombol "+ Pemasang",
 *     padahal casing tidak pernah dipasang.
 *   · 29 Agu 2026 — ditentukan `butuh_pasang`, penanda yang artinya memang
 *     persis itu. Dilaporkan pemilik: "barang yang tidak memerlukan penanganan
 *     pemasangan tetap ada pilihan pemasangan, kurang tepat." Tombol yang
 *     muncul di tempat yang tidak ada gunanya membuat kasir menebak apa
 *     maksudnya — dan tebakan itu berakhir jadi data karangan.
 *
 * Membagi baris berpoin BIASA tetap mungkin; pintunya pindah ke tombol ⋯, bukan
 * hilang. Baris yang SUDAH punya tim selalu menampilkan tombolnya apa pun
 * penandanya — kalau tidak, tim yang terlanjur terisi tidak bisa dikoreksi lagi.
 */
/**
 * Tombol tim SENGAJA berada paling belakang di deretnya.
 *
 * Ia satu-satunya tombol yang membawa kata, jadi lebarnya mengikuti isi dan
 * bisa mencapai 94px. Di lembar keranjang HP deretan itu cuma 266px, sehingga
 * satu tombol pasti turun ke baris kedua — dan yang turun harus tombol INI,
 * bukan `⋯` yang terdesak olehnya. Sampai v1.33 urutannya − qty + [tim] ⋯,
 * jadi yang terlempar justru `⋯`, meninggalkan satu tombol yatim di baris bawah
 * yang terbaca seperti salah taruh. Urutan ini dijaga uji `uji/uji-rapi.mjs`:
 * `⋯` wajib sebaris dengan kolom qty di semua ukuran layar.
 */
function tombolTimBaris(x) {
  const tim = x.tim || [];
  if (!tim.length && !x.butuh_pasang) return '';
  /* Satu kata, satu arti. Label "Tim" tersisa dari masa tombol ini bisa memuat
     beberapa nama dengan peran yang ditebak dari urutan; sejak 8 Sep 2026 yang
     ditanyakan cuma SATU hal — siapa yang memasang. Tombol yang menjanjikan
     "tim" lalu membuka satu dropdown pemasang adalah janji yang tidak ditepati. */
  return `<button data-aksi="tim" title="Petugas yang memasang baris ini">${
    tim.length ? 'Pemasang' : '+ Pemasang'}</button>`;
}

/* PAKET 13.10: id baris keranjang pada penggambaran sebelumnya — baris yang baru ditambahkan menyala sebentar.
   null = belum pernah digambar (keranjang yang dipulihkan saat halaman dimuat tidak menyala). */
let _idKeranjangLama = null;
function gambarKeranjang() {
  /* Tombol pelanggan ikut di sini (bagian 286): sesudah bayar, keranjang
     dikosongkan lewat gambarKeranjang() SAJA — tanpa gambarProduk() — dan
     tombolnya akan terus memajang nama pelanggan nota yang barusan selesai. */
  gambarTombolPelanggan();
  const b = Keranjang.baris;
  const t = Keranjang.total();
  /* PAKET 465.2a: keranjang kosong = nota ini selesai atau dibatalkan. Uuid, izin, dan pengajuan diskonnya dilepas di
     satu tempat ini — pembeli berikutnya dengan isi yang sama persis tidak boleh mewarisi uuid nota yang sudah ada. */
  if (!b.length) lepasNotaBayar();
  /* `?.`: service worker memperbarui berkas satu per satu — app.js ini bisa sempat bertemu pos.js v1.449 (ADR-0514). */
  { const d = Keranjang.ambilDiskonDisesuaikan?.();
    if (d) Admin.toast(`Diskon disesuaikan jadi ${rpTeks(d.nilai)} karena ${d.sebab}.`, 'info'); }
  const idLama = _idKeranjangLama;
  /* PAKET 13.11: pelanggan internal = kiriman internal — harga, total, dan tim tidak dipajang. */
  const internal = kasirInternal();
  $('#layarKasir')?.classList.toggle('kasir-internal', internal);
  ['#lncInternal', '#lncInternalPeg', '#infoInternal'].forEach((s) => $(s)?.classList.toggle('sembunyi', !internal));
  _idKeranjangLama = new Set(b.map((x) => String(x.id)));

  $('#isiKeranjang').innerHTML = b.length ? b.map(x => `
    <div class="baris-item" data-id="${x.id}">
      <div class="info">
        <div class="judul">${esc(x.nama)}</div>
        <div class="rinci">${internal ? x.qty + ' ' + esc(x.satuan) : `${x.qty} ${esc(x.satuan)} × ${rp(x.harga_satuan)}
          ${x.sumber_harga === 'tier' ? '<span class="tanda-tier">tier</span>' : ''}
          ${x.sumber_harga === 'satuan' ? '<span class="tanda-tier">' + esc(x.satuan) + '</span>' : ''}
          ${x.hargaManual ? '<span class="tanda-manual">manual</span>' : ''}
          ${x.diskon > 0 ? '<br>Diskon −' + rp(x.diskon) : ''}
          ${x.diskonDipotong ? '<br><span style="color:var(--peringatan)">diskon dipotong ke batas peran</span>' : ''}
          ${gambarBarisTim(x)}`}
        </div>
      </div>
      <div class="kanan">${internal ? '' : rp(x.qty * x.harga_satuan - x.diskon)}</div>
      <div class="aksi">
        <button data-aksi="kurang">−</button>
        <input type="number" value="${x.qty}" data-aksi="qty" min="0">
        <button data-aksi="tambah">+</button>
        <button data-aksi="detail">⋯</button>
        ${internal ? '' : tombolTimBaris(x)}
      </div>
    </div>`).join('')
    : `<div class="kosong-kasir"><svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">${IKON.kasir}</svg>
        <b>Keranjang kosong</b><span>Scan barcode atau ketuk produk</span></div>`;
  /* 13.10 (13.2 versi Kasir): baris yang baru ditambahkan menyala. Lebih dari tiga sekaligus = keranjang
     diganti (nota ditahan dipanggil), bukan barang yang ditambahkan — tidak menyala. */
  if (idLama) {
    const baru = b.filter((x) => !idLama.has(String(x.id)));
    if (baru.length && baru.length <= 3) baru.forEach((x) => $('#isiKeranjang .baris-item[data-id="' + x.id + '"]')?.classList.add('baris-baru'));
  }

  $('#tSubtotal').innerHTML = rp(t.bruto);
  $('#tDiskon').innerHTML = rp(t.diskon_item + t.diskon_nota);
  $('#tPpn').innerHTML = rp(t.ppn);
  $('#tTotal').innerHTML = rp(t.total);
  $('#pegHitung').textContent = t.jumlah_item + ' item';
  $('#pegTotal').innerHTML = rp(t.total);
  /* 13.10 G: Subtotal/Diskon/PPN hanya tampil bila ada bedanya dengan Total (diskon atau PPN bukan nol). */
  $('.keranjang-bawah')?.classList.toggle('tanpa-rincian', !((t.diskon_item + t.diskon_nota) > 0) && !(t.ppn > 0));
  /* 13.10: total berhitung versi cepat (0,25 dtk); textContent sudah nilai akhir. */
  if (typeof Gerak !== 'undefined') { Gerak.angka($('#tTotal'), 250); Gerak.angka($('#pegTotal'), 250); }
  $('#btnBayarPeg')?.classList.toggle('sembunyi', b.length === 0);
  $('#btnBayar').disabled = b.length === 0;
  $('#btnBayar').textContent = layarSentuh() ? (internal ? 'KIRIM' : 'BAYAR') : internal ? 'KIRIM (F12)' : 'BAYAR  (F12)';
  if ($('#btnBayarPeg')) $('#btnBayarPeg').textContent = internal ? 'Kirim ›' : 'Bayar ›';
  $('#btnKirimWa')?.classList.toggle('sembunyi', !tokoGrosirIni());
  tandaiKeranjang();
}

/**
 * Angka "sudah di keranjang" di pojok kartu produk (bagian 393, pemilik: "beri
 * lencana angka supaya tahu barang mana yang sudah masuk keranjang dan berikut
 * jumlahnya ketika layar keranjang dihide"). Tampil SELALU (keputusan pemilik),
 * bukan hanya saat keranjang terlipat.
 *
 * Hanya MENEMPEL/MENCABUT angka di kartu yang sudah tergambar — tidak menggambar
 * ulang daftar: menambah barang terjadi tiap scan, dan gambarProduk() membaca
 * IndexedDB. Jumlahnya dalam SATUAN DASAR (qty × faktor), semua baris SKU itu
 * dijumlah — varian, satuan besar, dan baris harga manual satu angka.
 */
function tandaiKeranjang() {
  const daftar = $('#daftarProduk');
  if (!daftar) return;
  const jml = {};
  Keranjang.baris.forEach(x => { jml[x.sku] = (jml[x.sku] || 0) + x.qty * (Number(x.faktor) || 1); });
  daftar.querySelectorAll('.kartu-produk[data-sku]').forEach(k => {
    const n = Math.round((jml[k.dataset.sku] || 0) * 100) / 100;
    let l = k.querySelector(':scope > .di-keranjang');
    k.classList.toggle('ada-di-keranjang', n > 0);
    if (n <= 0) { if (l) l.remove(); return; }
    if (!l) { l = document.createElement('span'); l.className = 'di-keranjang'; k.appendChild(l); }
    /* 13.10: lencananya membesar sekejap saat jumlahnya BERTAMBAH. */
    if (n > (Number(l.dataset.n) || 0) && typeof Gerak !== 'undefined') Gerak.denyut(l);
    l.dataset.n = String(n);
    l.textContent = n.toLocaleString('id-ID');
    l.title = n.toLocaleString('id-ID') + ' di keranjang';
    l.setAttribute('aria-label', l.title);
  });
}

/* ==================== KLAIM PETUGAS ====================
 * Kolom `id_user` pada nota mencatat siapa yang MENGETIK. Di toko ini itu hampir
 * tidak pernah orang yang sama dengan yang MENJUAL — satu kasir menutup nota untuk
 * pekerjaan tiga pramuniaga. Bagian inilah yang memisahkan keduanya.
 *
 * Penjagaan di sini semata demi kejelasan bagi kasir; yang benar-benar menahan ada
 * di server (_susunKlaim), sama seperti pada diskon. Tapi tanpa penjagaan di layar,
 * kasir baru tahu notanya ditolak beberapa menit kemudian — saat pelanggannya sudah
 * pergi dan struknya sudah tercetak.
 */
const PERAN_TIM = ['PENJUAL', 'PEMASANG'];


/**
 * Peran ditentukan URUTAN, bukan dipilih.
 *
 * Cerminan `_peranUrut()` di server, dan server tetap yang memutuskan — ini hanya
 * supaya label di layar menyebut peran yang sama dengan yang akan tercatat.
 *
 *   Klaim NOTA  — satu orang berarti dia yang MENJUAL.
 *   Klaim BARIS — satu orang berarti dia yang MEMASANG.
 *   Dua orang   — pertama PENJUAL, kedua PEMASANG.
 */
const peranUrut = (jumlah, jenis) =>
  jumlah <= 1 ? [jenis === 'BARIS' ? 'PEMASANG' : 'PENJUAL'] : ['PENJUAL', 'PEMASANG'];
const namaPetugas = (kode) =>
  (APP_STATE.daftarPetugas.find(p => p.kode === kode) || {}).nama || kode;

/**
 * Isi SATU dropdown pramuniaga.
 *
 * Ada dua di layar: `#selPetugas` di bar alat kasir (disetel di awal, terlihat
 * sekilas selagi barang di-scan) dan `#selPetugasBayar` di layar Bayar (tempat
 * memastikannya sebelum uang diterima). Keduanya tampilan dari SATU keadaan —
 * `Keranjang.petugasNota` — dan digambar fungsi ini, bukan disalin. Dua salinan
 * daftar yang sama adalah cara paling pasti membuat keduanya berbeda diam-diam.
 */
function isiSatuDropdownPetugas(sel) {
  if (!sel) return;
  /* Diurutkan A-Z DI PENGGAMBAR, bukan saat daftarnya dimuat.
     `APP_STATE.daftarPetugas` sengaja dibiarkan apa adanya: satu-satunya yang
     butuh urut abjad adalah yang DILIHAT orang. Mengurutkan di titik muat
     berarti ada jalur muat lain yang bisa terlewat — dan dropdown yang kembali
     acak di satu layar saja adalah jenis cacat yang tidak pernah dilaporkan,
     cuma dijalani. */
  /* Disaring menurut kemampuan MENJUAL, alasannya sama dengan kolom Pemasang:
     nama yang tidak pernah bisa menjual tidak perlu ditawarkan sebagai penjual.
     `petugasUntukPeran` menawarkan semua orang selama belum ada satu pun yang
     ditandai — jadi toko yang belum sempat mengisi kolomnya tidak kehilangan
     apa pun. */
  const daftar = urutkanOleh(petugasUntukPeran(APP_STATE.daftarPetugas || [], 'PENJUAL'),
                             p => p.nama);
  const dipilih = Keranjang.petugasNota;

  // Toko yang belum mengisi daftar petugas tidak perlu melihat kolom yang selalu kosong.
  sel.classList.toggle('sembunyi', daftar.length === 0);
  if (!daftar.length) return;

  /* Cabang "lebih dari satu nama" DICABUT 8 Sep 2026 bersama tombol Tim tingkat
     nota. Ia menggambar ringkasan `2 pramuniaga` yang hanya bisa disunting lewat
     tombol itu; tanpa tombolnya, ringkasan yang sama jadi kolom mati yang tidak
     punya jalan keluar. Keadaannya sendiri sudah tidak mungkin: `setPetugasNota`
     memangkas ke satu nama. */
  const terpilih = (dipilih[0] || {}).kode || '';
  sel.innerHTML =
    `<option value="">${APP_STATE.klaimWajib ? '— pilih pramuniaga —' : 'Tanpa pramuniaga'}</option>` +
    daftar.map(p => `<option value="${esc(p.kode)}" ${p.kode === terpilih ? 'selected' : ''}>${
      esc(p.nama)}${p.peran_utama && p.peran_utama !== 'PENJUAL'
        ? ' · ' + esc(String(p.peran_utama).toLowerCase()) : ''}</option>`).join('');
}

/**
 * Kolom PEMASANG di layar bayar — muncul hanya kalau memang ada yang dipasang.
 *
 * Diminta pemilik 29 Agu 2026. Sebelum ini satu-satunya jalan menyebut pemasang
 * adalah tombol "Tim" per baris: kasir harus tahu baris mana yang dipasang,
 * membukanya, lalu memilih dua nama — untuk pekerjaan yang terjadi di hampir
 * setiap nota tempered glass. Sekarang cukup satu pilihan di layar bayar, dan
 * ia menempel sendiri ke baris-baris yang butuh dipasang.
 *
 * Kolomnya SEMBUNYI selama tidak ada barang yang dipasang. Kolom yang selalu
 * ada tapi hampir selalu kosong mengajari orang mengabaikannya — dan yang
 * diabaikan sama saja dengan yang tidak ada.
 */
function gambarPilihanPemasang() {
  const baris = $('#barisPemasang');
  const sel = $('#selPemasangBayar');
  if (!baris || !sel) return;

  const perlu = Keranjang.adaButuhPasang();
  baris.classList.toggle('sembunyi', !perlu);
  if (!perlu) return;

  // Dropdown yang sedang dibuka tidak boleh disusun ulang di tengah orang memilih.
  if (document.activeElement === sel) return;

  const daftar = urutkanOleh(petugasUntukPeran(APP_STATE.daftarPetugas || [], 'PEMASANG'),
                             p => p.nama);
  const kini = Keranjang.pemasangNota;
  sel.innerHTML = '<option value="">— belum dipilih —</option>' +
    daftar.map(p => `<option value="${esc(p.kode)}" ${p.kode === kini ? 'selected' : ''}>${
      esc(p.nama)}</option>`).join('');
}

/** Gambar ulang KEDUA dropdown pramuniaga sekaligus, supaya tidak pernah beda. */
/**
 * Tarik ulang master DENGAN PAKSA, lalu gambar ulang yang bergantung padanya.
 *
 * `paksa` bukan hiasan. `tarikMaster()` biasa mengirim `versi_master` yang
 * tersimpan, dan server menjawab "tidak ada perubahan" kalau nomornya sama —
 * jadi perangkat yang menarik master SEBELUM sebuah kolom baru ada tidak akan
 * pernah menerimanya, berapa kali pun ia sinkron. Itulah yang membuat daftar
 * petugas bisa kosong selamanya di satu mesin sementara mesin sebelah baik-baik
 * saja.
 *
 * Satu fungsi, dua pemanggil (tombol di layar Perangkat dan cip di bar alat
 * kasir). Dua salinan urutan langkah ini akan berpisah jalan, dan yang berpisah
 * di sini berarti salah satunya menyegarkan separuh.
 */
async function tarikUlangMaster() {
  try {
    await Sync.tarikMaster(true);
    await Sync.tarikStok();
    await muatMaster();
    await gambarProduk($('#inpCari')?.value || '');
    Admin.toast('Data master diperbarui.');
  } catch (e) {
    Admin.toast('Gagal menarik master: ' + e.message, 'galat');
  }
}

function gambarPilihanPetugas() {
  isiSatuDropdownPetugas($('#selPetugas'));
  isiSatuDropdownPetugas($('#selPetugasBayar'));

  /* Kolomnya tetap disembunyikan saat daftarnya kosong — keputusan lama, dan
     alasannya masih berlaku: toko yang belum mengisi daftar petugas tidak perlu
     melihat kolom yang selalu kosong.

     Yang salah bukan itu, melainkan bahwa keadaan itu TIDAK MENINGGALKAN JEJAK
     APA PUN. Dilaporkan pemilik 8 Sep 2026: pramuniaga dan pemasangan "hilang".
     Keduanya memang tidak digambar, dan tidak ada satu kata pun di layar yang
     membedakan "toko ini memang belum punya petugas" dari "daftarnya gagal
     turun ke mesin ini". Cip ini yang membedakannya — dan ia membawa
     tindakannya sekaligus, bukan cuma keluhan. */
  const kosong = petugasUntukPeran(APP_STATE.daftarPetugas || [], 'PENJUAL').length === 0;
  $('#lncPetugasKosong')?.classList.toggle('sembunyi', !kosong);
}

/**
 * Klaim petugas di layar bayar — sekarang BISA DIUBAH DI TEMPAT.
 *
 * Sebelum 24 Agu 2026 bagian ini hanya mengabarkan bahwa klaimnya kurang lalu
 * menyuruh kasir keluar: "Pilih siapa yang melayani di kolom pramuniaga pada
 * layar kasir." Itu jalan buntu tepat di detik pembeli menyodorkan uang —
 * tombol Selesaikan mati, dan satu-satunya jalan keluar adalah menutup layar
 * bayar, memperbaiki, lalu mengulang seluruh pengisian pembayaran.
 *
 * Dropdown di bar alat kasir SENGAJA tidak dipindah ke sini, hanya digandakan
 * tampilannya: pramuniaga diketahui saat pembeli datang, bukan saat membayar,
 * dan menyetelnya di awal berarti layar bayar tinggal memastikan. Keduanya
 * membaca dan menulis satu keadaan yang sama.
 *
 * @return {boolean} boleh dilanjutkan
 */
/**
 * SIAPA MENDAPAT APA — satu daftar, terlihat sebelum notanya ditutup.
 *
 * Dilaporkan dari lapangan 28 Agu 2026: petugas bingung karena ada DUA tempat
 * mengisi nama (dropdown "Pramuniaga" untuk nota, tombol "Tim" untuk baris) tapi
 * cuma SATU yang pernah ditampilkan. Yang memasang tempered glass tidak muncul
 * di layar bayar maupun di struk — namanya baru bisa dicek berhari-hari kemudian
 * di Laporan poin, saat sudah tidak ada yang ingat notanya. Dari lantai toko itu
 * terbaca sebagai dua aturan yang saling bertentangan.
 *
 * Jalur pengisiannya sengaja TIDAK diubah — yang cepat tetap cepat. Yang
 * ditambahkan cuma satu: hasil akhirnya dipampang, dan dipampang dari sumber
 * yang SAMA dengan yang dipakai struk (`susunPeranNota` di print.js). Menyusun
 * daftar kedua di sini akan mengulang persis kesalahan yang sedang diperbaiki.
 *
 * Poin sengaja tidak diangkakan di layar ini. Angka pastinya diputuskan server
 * lewat bobot peran, dan menampilkan taksiran di sisi kasir hanya melahirkan
 * angka kedua yang bisa berbeda dari yang tercatat — persis pola yang sudah
 * dihindari `Keranjang.petugasNota` (lihat komentarnya di pos.js).
 */
function gambarRosterKlaim() {
  const hitungNama = {};
  Keranjang.baris.forEach(b => { hitungNama[b.nama] = (hitungNama[b.nama] || 0) + 1; });
  const semu = {
    klaim: Keranjang.petugasNota,
    /* Tim EFEKTIF, bukan `b.tim` mentah — pemasang yang baru dipilih di layar
       bayar harus ikut terlihat di panel ini. Sumbernya sama persis dengan yang
       dikirim ke server dan yang dicetak di struk (`timEfektifBaris` di pos.js),
       jadi ketiganya tidak mungkin berbeda. */
    /* Nama produk di katalog ini TIDAK unik — 98 dari 382 SKU memakai salah
       satu dari empat nama generik, yang terbesar dipakai 41 SKU (lihat
       `tokenProduk` di pos.js). Tiga baris "TG OG Multi_Fit" dengan tiga
       pemasang berbeda karena itu terbaca seperti satu barang yang dikerjakan
       bertiga. Pembedanya ditambahkan HANYA saat namanya memang kembar di
       keranjang ini — kalau selalu, panelnya jadi penuh kode yang tidak
       dibutuhkan. Pembedanya dikurung, BUKAN dipisah titik-tengah: daftar
       pekerjaan satu orang juga dipisah titik-tengah, dan dua pemisah yang sama
       membuat "A \u00b7 Samsung A20 \u00b7 B" tidak bisa dibaca sebagai dua pekerjaan
       atau tiga. Ketahuan saat dilihat dengan mata, bukan saat dipikirkan.
       Ini nama untuk DILIHAT saja; yang dikirim ke server dan
       dicetak di struk tetap nama aslinya. */
    item: Keranjang.baris.map(b => ({
      nama: b.nama + (hitungNama[b.nama] > 1
        ? ' (' + ((b._produk && b._produk.tipe_hp) || b.sku) + ')' : ''),
      poin_satuan: b.poin_satuan, tim: Keranjang.timEfektif(b)
    }))
  };
  const r = susunPeranNota(semu, APP_STATE.daftarPetugas);
  if (!r.rinci.length && !r.tanpaPetugas.length) return '';

  /* Digabung per ORANG + PERAN. Satu pemasang yang mengerjakan tiga baris cukup
     muncul sekali dengan ketiga pekerjaannya, bukan tiga baris berbeda yang
     terbaca seperti tiga orang. */
  const peta = [];
  r.rinci.forEach(x => {
    const ada = peta.find(y => y.kode === x.kode && y.peran === x.peran);
    if (ada) ada.kerja.push(x.pekerjaan);
    else peta.push({ kode: x.kode, nama: x.nama, peran: x.peran, kerja: [x.pekerjaan] });
  });
  /* Urutan lencana (ADR-0634): orang menurut kemunculan pertamanya, lalu melayani sebelum memasang
     (PERAN_TIM). susunPeranNota menaruh klaim BARIS sebelum klaim NOTA — tanpa ini satu orang bisa
     tampil "memasang" lalu "melayani". Hanya urutannya; tata letak Kasir tidak berubah. */
  const urutOrang = [];
  r.rinci.forEach(x => { if (!urutOrang.includes(x.kode)) urutOrang.push(x.kode); });
  const iPeran = (p) => { const i = PERAN_TIM.indexOf(p); return i < 0 ? 99 : i; };
  peta.sort((a, b) => urutOrang.indexOf(a.kode) - urutOrang.indexOf(b.kode) || iPeran(a.peran) - iPeran(b.peran));

  /* "baris tanpa tim sendiri" benar tapi memaksa kasir menebak yang mana.
     Barisnya disebut namanya, sama seperti baris lain di panel ini. Dipotong
     di tiga: daftar sepanjang keranjang membuat panel ini lebih tinggi
     daripada isi yang dijelaskannya. */
  const sisa = semu.item.filter(i => !i.tim.length).map(i => i.nama).filter(Boolean);
  const sisaTeks = !sisa.length ? 'seluruh nota'
    : sisa.slice(0, 3).join(', ') + (sisa.length > 3 ? ` +${sisa.length - 3} lagi` : '');
  const kerjaTeks = (k) => k.map(x => x === 'nota' ? sisaTeks : x).join(' · ');

  const baris = peta.map(p => `
    <div style="display:flex;gap:8px;align-items:baseline;padding:4px 0">
      <strong style="min-width:0">${esc(p.nama)}</strong>
      <span class="lencana ${p.peran === 'PEMASANG' ? 'kuning' : 'hijau'}">${
        p.peran === 'PEMASANG' ? 'memasang' : 'melayani'}</span>
      <span style="color:var(--teks-redup);font-size:var(--fs-12);flex:1;min-width:0">${esc(kerjaTeks(p.kerja))}</span>
    </div>`).join('');

  /* Baris berpoin yang tidak dimiliki siapa pun disebut NAMANYA, bukan cuma
     dihitung. "1 baris belum ada petugasnya" memaksa kasir menebak yang mana;
     menyebut namanya membuatnya bisa langsung ditekan tombol Tim-nya. */
  const yatim = r.tanpaPetugas.length && !Keranjang.petugasNota.length
    ? `<div class="pesan galat" style="margin-top:6px">Belum ada yang mengklaim: <strong>${
        esc(r.tanpaPetugas.join(', '))}</strong></div>`
    : '';

  /* Kalau pramuniaga nota sudah dipilih tapi SELURUH baris punya timnya sendiri,
     namanya memang tidak muncul di daftar — itu aturan servernya, bukan bug.
     Tanpa keterangan ini kasir melihat nama yang barusan ia pilih lenyap begitu
     saja dari panel, dan itu menambah kebingungan yang sedang diobati.
     Menjelaskan lebih baik daripada diam-diam menghilangkan. */
  const notaTakDipakai = !r.adaSisaNota && Keranjang.petugasNota.length
    ? `<div class="pesan" style="margin-top:6px">Seluruh baris sudah punya timnya sendiri, jadi
        <strong>${esc(Keranjang.petugasNota.map(x => namaPetugas(x.kode)).join(', '))}</strong>
        tidak mendapat poin di nota ini.</div>`
    : '';

  return `<div class="pesan info" style="text-align:left">
      <div style="font-size:var(--fs-12);color:var(--teks-redup);margin-bottom:4px">Poin nota ini masuk ke</div>
      ${baris || '<em>belum ada</em>'}
    </div>${yatim}${notaTakDipakai}`;
}

function gambarJagaKlaim() {
  const w = $('#byrJagaKlaim');
  if (!w) return true;

  /* Tidak ada lagi penahan "tim belum lengkap". Sejak 24 Agu 2026 pemasang
     bersifat opsional per baris — memaksa dua nama pada tempered glass yang
     sering dikerjakan sendiri hanya membuat kasir mengarang nama kedua supaya
     tombolnya hidup, dan data karangan lebih buruk daripada data kosong. */

  // Ada baris yang masih bergantung pada klaim nota?
  const adaSisa = Keranjang.baris.some(b => !(b.tim || []).length);
  const daftar = Keranjang.petugasNota;
  const kurang = APP_STATE.klaimWajib && adaSisa && !daftar.length;

  /* Peringatan, BUKAN penahan. Kadang penjualnya memasang sendiri, kadang
     pelanggan memasang di rumah — menahan nota berarti menahan uang masuk demi
     data yang belum tentu kurang. Warnanya kuning, bukan merah: merah berarti
     "ada yang salah", dan yang ini cuma "periksa dulu".
     Muncul hanya kalau memang ada barang yang dipasang dan pemasangnya belum
     dipilih; baris yang sudah punya timnya sendiri tidak dihitung kurang. */
  const pasangKosong = Keranjang.adaButuhPasang() && !Keranjang.pemasangNota;
  const ket = (kurang
    ? '<div class="pesan galat">Nota ini belum ada pramuniaganya — pilih di sini.</div>'
    : '') + (pasangKosong
    ? '<div class="pesan peringatan">Ada barang yang dipasang, tapi pemasangnya belum dipilih.</div>'
    : '') + gambarRosterKlaim();

  /* Digambar ulang setiap kali ringkasan bayar berubah — termasuk pada setiap
     ketikan jumlah uang. Menyusun ulang elemen yang sedang dipakai akan
     merampas fokus dan menutup daftar dropdown yang sedang dibuka, jadi
     rangkanya hanya dibuat SEKALI lalu isinya saja yang diperbarui. */
  if (!w.querySelector('#selPetugasBayar')) {
    w.innerHTML =
      `<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
         <label style="margin:0;white-space:nowrap">Pramuniaga</label>
         <select id="selPetugasBayar" style="flex:1;min-width:0"
                 title="Pramuniaga yang melayani nota ini"></select>
       </div>
       <div id="barisPemasang" class="sembunyi"
            style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
         <label style="margin:0;white-space:nowrap">Pemasang</label>
         <select id="selPemasangBayar" style="flex:1;min-width:0"
                 title="Petugas yang memasang barang di nota ini"></select>
       </div>
       <div id="byrKetKlaim"></div>`;
  }
  /* Isinya tetap disegarkan tiap kali — kecuali saat kolomnya SEDANG DIPAKAI.
     Menyusun ulang <option> pada dropdown yang sedang terbuka akan menutup
     daftarnya di tengah kasir memilih. */
  const sel = $('#selPetugasBayar');
  if (document.activeElement !== sel) isiSatuDropdownPetugas(sel);
  gambarPilihanPemasang();
  $('#byrKetKlaim').innerHTML = ket;
  return !kurang;
}

/* ---------- Modal tim ---------- */

/**
 * Dialog SATU pertanyaan: siapa yang memasang baris ini.
 *
 * Jalur '#NOTA' DICABUT 8 Sep 2026 bersama tombol Tim tingkat nota. Pramuniaga
 * nota sudah punya satu-satunya tempatnya — dropdown di bar alat kasir, yang
 * digandakan di layar bayar — dan satu nota hanya boleh punya satu penjual.
 * Dialog kedua untuk hal yang sama cuma menambah tempat orang bisa salah.
 *
 * @param idBaris id baris keranjang.
 */
function bukaTim(idBaris) {
  const b = Keranjang.baris.find(x => x.id === idBaris);
  if (!b) return;
  if (!APP_STATE.daftarPetugas.length) {
    return Admin.toast('Daftar petugas masih kosong. Isi lebih dulu lewat menu Petugas.', 'galat');
  }

  /* Satu nota = satu penjual, mutlak (keputusan pemilik, 8 Sep 2026). Karena itu
     penjual sebuah BARIS tidak pernah bisa berbeda dari pramuniaga notanya, dan
     pemasang selalu MENDAMPINGI penjualnya — tidak pernah menggantikannya.
     Tanpa pramuniaga nota, tidak ada penjual yang bisa dikunci ke barisnya.

     Inilah yang dulu bocor: tim baris berisi satu nama membuat orang itu
     PEMASANG yang mengambil 100% poin, omzet, dan laba baris tersebut, dan
     penjualnya lenyap dari baris itu tanpa satu pun tanda di layar. */
  const penjual = (Keranjang.petugasNota[0] || {}).kode || '';
  if (!penjual) {
    return Admin.toast('Pilih pramuniaga nota ini dulu di bar alat kasir — '
                     + 'pemasang mendampingi penjualnya, bukan menggantikannya.', 'galat');
  }

  APP_STATE.timBaris = idBaris;
  // Poin bawaan pekerjaan ini — dari `poin_satuan` produk dikali qty dasarnya.
  const poinDasar = Keranjang.poinBaris(idBaris);
  APP_STATE._timPoinDasar = poinDasar;

  $('#timJudul').textContent = 'Pemasang — ' + b.nama;
  $('#timRingkas').innerHTML = `<p class="petunjuk">Penjualnya sudah pasti pramuniaga
    nota ini. Yang dipilih di sini hanya <strong>siapa yang memasang</strong> baris ini
    — dan karena itu baris ini keluar dari klaim nota.
    Pekerjaan ini bernilai <strong>${poinDasar} poin</strong> menurut master produk,
    dan dibagi menurut bobot peran. Keduanya diatur back office — di sini tinggal
    memilih orangnya.</p>
    ${poinDasar > 0 ? '' : `<div class="pesan info">Produk ini belum diberi nilai poin,
      jadi penjualannya tidak berpoin. Omzetnya tetap tercatat atas nama petugas.</div>`}`;

  /* BENTUK DRAFT-nya TETAP: dua slot, selalu. Penjual TERKUNCI ke pramuniaga
     nota, pemasang yang boleh dipilih — dan boleh dikosongkan.

     Tim baris lama yang cuma berisi SATU nama dibaca sebagai pemasangnya, bukan
     penjualnya — itu memang artinya menurut `_peranUrutKlaim(1, 'BARIS')`. */
  const timLama = Keranjang.timBaris(idBaris);
  const pemasangLama = timLama.length > 1 ? (timLama[1] || {}).kode || ''
                     : (timLama[0] || {}).kode || '';
  APP_STATE._timDraft = [{ kode: penjual },
                         { kode: pemasangLama === penjual ? '' : pemasangLama }];

  pesan('#pesanTim', '');
  gambarAnggotaTim();
  $('#tiraiTim').classList.add('tampil');
  setTimeout(() => $$('#timDaftar select[data-f=kode]')[0]?.focus(), 60);
}

function gambarAnggotaTim() {
  const d = APP_STATE._timDraft || [];

  /* Tiap slot hanya menawarkan orang yang MAMPU mengerjakan perannya. Slot
     "Pemasang" yang berisi seluruh nama adalah cara paling mudah mencatat
     pemasangan atas nama orang yang tidak pernah bisa memasang — dan itu baru
     ketahuan saat bagi hasil, saat sudah tidak ada yang ingat notanya.
     Nama yang SUDAH terpilih tetap ikut ditampilkan meski tidak lolos saringan,
     supaya klaim lama tidak lenyap dari layar tanpa penjelasan. */
  /* Penjualnya sendiri TIDAK ditawarkan sebagai pemasang. Menuliskan satu nama
     dua kali di satu baris justru memotong poin orang itu sendiri, dan
     "dipasang sendiri" sudah punya jalannya: kosongkan saja pemasangnya. */
  const penjualKini = (d[0] || {}).kode || '';
  const opsi = (peran, terpilih) => {
    const boleh = petugasUntukPeran(APP_STATE.daftarPetugas || [], peran)
      .filter(p => peran !== 'PEMASANG' || p.kode !== penjualKini);
    const ada = boleh.some(p => p.kode === terpilih);
    const daftar = ada || !terpilih ? boleh
      : boleh.concat((APP_STATE.daftarPetugas || []).filter(p => p.kode === terpilih));
    return urutkanOleh(daftar, p => p.nama).map(p =>
      `<option value="${esc(p.kode)}" ${p.kode === terpilih ? 'selected' : ''}>${esc(p.nama)}</option>`).join('');
  };

  /* SATU bentuk TETAP, bukan daftar yang bisa tumbuh: penjual yang terkunci —
     ditampilkan supaya kasir melihat atas nama siapa barisnya, tapi tidak bisa
     diubah — lalu satu pilihan pemasang yang BOLEH dikosongkan. Kosong artinya
     baris ini dikerjakan sendiri oleh penjualnya, bukan artinya belum diisi. */
  $('#timDaftar').innerHTML =
      `<div class="baris-anak" style="margin-bottom:8px">
         <label>Penjual</label>
         <input type="text" data-f="penjual" readonly tabindex="-1"
                title="Satu nota, satu penjual — diubah di bar alat kasir"
                value="${esc(namaPetugas((d[0] || {}).kode))}"></div>
       <div class="baris-anak" style="margin-bottom:8px">
         <label>Pemasang</label>
         <select data-i="1" data-f="kode">
           <option value="">— tidak ada, dipasang sendiri —</option>${opsi('PEMASANG', (d[1] || {}).kode)}
         </select></div>`;

  gambarBagianTim();
}

/**
 * Pratinjau pembagian — hanya untuk DIBACA.
 *
 * Kasir tidak mengetik satu angka pun di sini: poin berasal dari master produk,
 * dan pembagiannya dari bobot peran yang diatur back office. Yang ditampilkan
 * adalah hasil aturan itu, dihitung dengan cara yang sama seperti di server,
 * supaya kasir bisa melihat akibat pilihannya sebelum menyimpan.
 */
/* `peranSlot`, `peranKodeSlot`, dan `rapikanDraft` DICABUT 8 Sep 2026.

   Ketiganya ada untuk satu hal: daftar slot yang panjangnya bisa berubah, yang
   karenanya bisa punya slot kosong di atas slot terisi — dan saat itu terjadi,
   satu orang di slot kedua tampil "Pemasang" padahal server mencatatnya
   "Penjual", karena yang dikirim sudah disaring `filter(a => a.kode)`.

   Bentuk draftnya sekarang TETAP — nota satu slot, baris penjual-terkunci +
   pemasang — jadi tidak ada lagi urutan yang bisa bergeser, dan peran tidak
   lagi ditebak dari posisi. Bahayanya hilang bersama mekanismenya, bukan
   dijaga oleh perapian. Penjaganya di uji.js ikut diganti. */

function gambarBagianTim() {
  const d = APP_STATE._timDraft || [];
  const total = Number(APP_STATE._timPoinDasar) || 0;
  // Dialog ini hanya pernah membicarakan satu BARIS sejak jalur '#NOTA' dicabut.
  const jenis = 'BARIS';

  $('#timTotalPoin').textContent = total + ' poin';
  $('#timTotalPoin').style.color = total > 0 ? 'var(--sukses)' : 'var(--teks-redup)';

  const elR = $('#timPorsi');
  const isi = d.filter(a => a.kode);
  if (!isi.length) { elR.textContent = 'pilih petugasnya dulu'; return; }

  /* Baris tanpa pemasang BUKAN tim beranggota satu: ia kembali ikut klaim
     nota, dan di sana penjualnya sendirian — seluruhnya miliknya. Menghitungnya
     sebagai tim satu orang akan menyebutnya PEMASANG, peran yang justru tidak
     terjadi di baris itu. */
  if (isi.length === 1) {
    elR.textContent = `${namaPetugas(isi[0].kode).split(' ')[0]} ${total} poin (100%)`;
    return;
  }

  /* Dihitung dari yang TERISI — persis daftar yang dikirim ke server. */
  const porsi = porsiDariBobot(peranUrut(isi.length, jenis));
  const bagi = bagiRata(total, porsi);
  elR.textContent = isi.map((a, i) =>
    `${namaPetugas(a.kode).split(' ')[0]} ${bagi[i]} poin (${porsi[i]}%)`).join(' · ');
}

/** Bobot peran -> porsi persen yang selalu berjumlah 100. Cerminan server. */
function porsiDariBobot(peran) {
  const w = peran.map(p => Math.max(Number((APP_STATE.bobotPeran || {})[p]) || 0, 0.0001));
  const jml = w.reduce((a, b) => a + b, 0);
  const out = []; let kumpul = 0;
  for (let i = 0; i < peran.length; i++) {
    if (i === peran.length - 1) { out.push(Math.round((100 - kumpul) * 100) / 100); break; }
    const v = Math.round(w[i] / jml * 10000) / 100;
    out.push(v); kumpul += v;
  }
  return out;
}

/** Bagi sebuah nilai menurut porsi; bagian terakhir mengambil sisanya. */
function bagiRata(total, porsi) {
  const out = []; let sisa = Math.round(total * 100) / 100;
  for (let i = 0; i < porsi.length; i++) {
    if (i === porsi.length - 1) { out.push(Math.round(sisa * 100) / 100); break; }
    const v = Math.round(total * porsi[i]) / 100;
    out.push(v); sisa = Math.round((sisa - v) * 100) / 100;
  }
  return out;
}

function simpanTim() {
  const d = APP_STATE._timDraft || [];
  const penjual = (d[0] || {}).kode || '';
  const b = Keranjang.baris.find(x => x.id === APP_STATE.timBaris);
  if (!b) { $('#tiraiTim').classList.remove('tampil'); return; }

  const pemasang = (d[1] || {}).kode || '';
  /* Pemasang kosong ATAU pemasang = penjualnya berarti dikerjakan sendiri:
     barisnya tidak punya tim, ia kembali ikut klaim nota, dan penjualnya
     mendapat seluruhnya. Menuliskan satu nama yang sama dua kali justru
     memotong poin orang itu sendiri (§19). */
  Keranjang.setTimBaris(APP_STATE.timBaris,
    (pemasang && pemasang !== penjual) ? [{ kode: penjual }, { kode: pemasang }] : []);

  $('#tiraiTim').classList.remove('tampil');
  APP_STATE.timBaris = null;
  gambarPilihanPetugas();
  gambarKeranjang();
  if ($('#tiraiBayar').classList.contains('tampil')) gambarRingkasBayar();
}

/* ==================== PEMBAYARAN ==================== */
/**
 * Buka sendiri lipatan "Opsional" begitu isinya tidak lagi kosong.
 *
 * Diskon nota dan Garansi dilipat sejak v1.166 karena jarang dipakai dan
 * menempati bagian paling atas layar. Tapi nilai yang SUDAH terisi lalu
 * tersembunyi adalah nilai yang terlupa - dan lupa memberi diskon lebih mahal
 * daripada satu baris ekstra di layar. Jadi lipatannya hanya menutup selama
 * benar-benar kosong.
 *
 * Hanya pernah MEMBUKA, tidak pernah menutup: kasir yang sengaja membuka
 * lipatan untuk melihat-lihat tidak boleh diatupkan lagi oleh gambar ulang
 * yang berjalan pada setiap ketikan jumlah uang.
 */
function segarkanLipatanOpsional() {
  const d = $('#byrOpsional');
  if (!d || d.open) return;
  if (angkaDari($('#byrDiskonNota').value || '0') > 0 ||
      Number($('#byrGaransi').value || 0) > 0) d.open = true;
}

function tanyaBukaShift() {
  Admin.tanya('Shift belum dibuka',
    '<p class="petunjuk">Transaksi belum bisa disimpan sebelum shift dibuka.</p>',
    { ya: 'Buka shift' }).then(ya => { if (ya) menujuBukaShift(); });
}

/** Sidik isi keranjang (PAKET 465.2a): barang, varian, satuan, jumlah, harga, diskon, pelanggan. */
function sidikKeranjang() {
  return JSON.stringify([Keranjang.baris.map((b) => [b.sku, b.kode_varian || '', b.satuan, b.qty, b.harga_satuan, b.diskon || 0]),
    Keranjang.diskonNota, Keranjang.pelanggan ? Keranjang.pelanggan.kode : '']);
}
/** Lepas nota yang sedang dibayar: uuid, izin, dan pengajuan diskonnya (yang masih menunggu ditarik dari Owner). */
function lepasNotaBayar() {
  APP_STATE.uuidNota = null; APP_STATE.sidikNota = null; APP_STATE.otorisasiDiskon = null;
  if (APP_STATE.pengajuanDiskon) tarikPengajuanDiskon(false);
}

function bukaBayar() {
  if (Keranjang.kosong) return;
  aturPilihanStruk().catch(() => {});
  if (modeLihat()) { Admin.toast(TEKS_MODE_LIHAT, 'info'); return; }
  if (!APP_STATE.idShift) {
    /* Dulu di sini hanya ada alert yang menunjuk nama menu lama. Menunya sudah
       berganti nama jadi "Perangkat", jadi pesannya mengarahkan ke tempat yang
       tidak ada — dan layar pengaturan sistem memang tersembunyi bagi kasir. Sekarang
       pengguna langsung diantar ke kartu shift-nya. */
    /* Sengaja TIDAK di-await, dan `bukaBayar` sengaja tidak dijadikan async:
       ia dipanggil dari penangan klik DAN dari pintasan F12, dan tidak ada satu
       baris pun sesudah ini yang bergantung pada jawabannya. */
    tanyaBukaShift();
    return;
  }
  /* PAKET 13.11: kiriman internal tidak punya pembayaran — "Kirim" langsung menyimpan. */
  if (kasirInternal()) { kirimInternal(); return; }
  /* Mulai dari 0, BUKAN dari total nota. Kolom ini artinya "uang yang diterima",
     jadi mengisinya lebih dulu sama saja menjawabkan pertanyaan yang seharusnya
     dijawab kasir — dan kalau tidak diperhatikan, kembaliannya jadi salah.
     Untuk pembayaran pas, tombol "Uang pas" hanya sekali tekan. */
  APP_STATE.metodeBayar = [{ metode: 'tunai', jumlah: 0, referensi: '' }];
  /* PAKET 465.2a: isi keranjang yang SAMA = nota yang sama — uuid, izin, dan pengajuan diskonnya dipertahankan saat
     dialog ditutup lalu dibuka lagi (ADR-0288: pengajuan tidak hangus sampai kasir menariknya). Isinya berubah = nota
     baru; pengajuan milik uuid lama ditarik oleh gambarJagaDiskon. */
  if (!APP_STATE.uuidNota || APP_STATE.sidikNota !== sidikKeranjang()) {
    APP_STATE.uuidNota = crypto.randomUUID ? crypto.randomUUID()
                       : 'X' + Date.now() + Math.random().toString(36).slice(2);
    APP_STATE.otorisasiDiskon = null;
  }
  APP_STATE.sidikNota = sidikKeranjang();
  $('#byrDiskonNota').value = ribuan(Keranjang.diskonNota);
  $('#byrJatuhTempo').value = '';
  $('#byrGaransi').value = '0';
  segarkanLipatanOpsional();
  pesan('#pesanBayar', '');
  pesan('#byrJagaKlaim', '');
  gambarBayar();
  $('#tiraiBayar').classList.add('tampil');
  /* Kolomnya dipilih SEKALIGUS digulirkan ke tengah kotak isi.

     Tanpa gulir, kasir di HP mendarat di puncak layar - TOTAL, lipatan
     Opsional, tiga kotak penjagaan - sementara kolom Jumlah dan baris pintasan
     uang (500 ... 100.000, Uang pas) ada di bawah lipatan. Itulah sebabnya
     pemilik mengira pintasannya belum ada dan memintanya dibuat: fiturnya ada
     sejak lama, orangnya tidak pernah melihatnya.

     Dipakai block:center, bukan block:nearest - yang perlu terlihat bukan
     hanya kolomnya, tapi juga deretan cip TEPAT DI BAWAHNYA. */
  setTimeout(() => {
    const inp = $$('#byrDaftarMetode input[data-f=jumlah]')[0];
    if (!inp) return;
    inp.select();
    (inp.closest('.baris2') || inp).scrollIntoView({ block: 'center' });
  }, 60);
}

/* Pecahan tambah-cepat pada pembayaran tunai: kasir menekan pecahan yang
   diterima, bukan mengetik. Tinggal EMPAT (pemilik, 4 Okt 2026, bagian 318:
   "uang 500 1k 2k 5k sama 75k hapus aja") — pecahan kecil dan uang
   peringatan 75 ribu nyaris tidak pernah dipakai membayar, dan sembilan tombol
   memakan dua baris di HP. Kembalian/uang kecil tetap bisa diketik. */
const PECAHAN = [10000, 20000, 50000, 100000];
/**
 * Label tombol pecahan: "10k", "20k", "50k", "100k" (di bawah seribu akan ditulis penuh).
 *
 * SEBELUM v1.173 ditulis penuh ("100.000") dengan alasan yang masuk akal saat
 * itu: angkanya sama persis dengan yang tercetak di uangnya, jadi tidak perlu
 * diterjemahkan di kepala saat buru-buru.
 *
 * Alasan itu gugur begitu tombolnya DIGAMBAR MENYERUPAI LEMBARAN UANG
 * (permintaan pemilik 11 Sep 2026). "50k" di atas persegi biru seukuran dan
 * sewarna uang lima puluh ribu bukan lagi angka yang harus diurai — ia label di
 * atas benda yang sudah dikenali sebelum dibaca. Yang dipertukarkan: dua
 * karakter lebih pendek, sehingga sembilan tombol muat satu baris di tablet
 * kasir tanpa membungkus.
 *
 * Di bawah seribu TIDAK disingkat: "500" sudah sependek mungkin, dan "0,5k"
 * justru menambah pekerjaan membaca.
 */
const labelPecahan = (n) => n >= 1000
  ? (n / 1000) + 'k'
  : new Intl.NumberFormat(CONFIG.LOCALE).format(n);

/* CATATAN PENTING — jangan gabungkan lagi dua fungsi di bawah ini.
   Sebelumnya seluruh daftar metode digambar ulang lewat innerHTML pada SETIAP
   ketukan tombol di kolom Jumlah. Itu menghancurkan elemen input yang sedang
   diketik, sehingga fokus dan posisi kursor hilang dan ketikan terasa macet.
   Sekarang: gambarMetode() hanya dipanggil saat susunan barisnya berubah,
   sedangkan setiap ketukan cukup memanggil gambarRingkasBayar(). */
/* Metode bayar kasir. Transfer umum DIBUANG (bagian 300, pemilik 1 Okt 2026):
   tiap transfer menyebut banknya, supaya jurnalnya jatuh ke 1-1201…1-1204,
   bukan ke 1-1200 yang tidak bisa dicocokkan dengan rekening mana pun.
   Kodenya = kunci AKUN_BAYAR di 00_Config.gs. */
/* Katalog metode kasir. Debit, kredit, dan piutang DIBUANG (pemilik, 4 Okt
   2026, bagian 317): "adanya metode secara tunai & qris saja tidak ada piutang"
   — piutang terbuka 0 di semua cabang saat diukur. Nota lama bermetode itu
   tetap terbaca; hanya tidak bisa dipilih lagi. */
const METODE_KASIR = ['tunai', 'transfer_bca', 'transfer_bni', 'transfer_bri', 'transfer_mandiri', 'qris'];
/* Yang DITAWARKAN per toko (bagian 312 → 317). Cabang ecer: tunai & QRIS saja
   ("cabang ecer sebetulnya hanya menerima metode cash dan qris"). Cabang
   grosir (setelan toko_grosir, bagian 286): tunai, transfer ke bank yang AKTIF
   (setelan bank_aktif — rekeningnya milik back office, kasir hanya mencatat
   uangnya masuk ke mana), QRIS. Setelan toko_grosir kosong = tidak ada toko
   grosir = semua tunai & QRIS. Server tidak menolak metode: perangkat yang
   belum memuat ulang tidak boleh gagal menjual. */
const METODE_ECER = ['tunai', 'qris'];
function metodeKasirTersedia() {
  const bank = metodeBankAktif(APP_STATE.setting);
  /* Bagian 351: cabang yang SUDAH diatur memakai pilihannya sendiri (bebas,
     tunai selalu ada); bank tetap harus aktif di Pengaturan Sistem — dua
     saklar. Yang belum diatur jatuh ke bawaan ecer/grosir di bawah. */
  const atur = metodeCabang(APP_STATE.setting, APP_STATE.cabang);
  if (atur) return METODE_KASIR.filter(m => atur.includes(m) && (!/^transfer_/.test(m) || bank.includes(m)));
  if (jenisToko(APP_STATE.cabang, APP_STATE.setting) !== 'grosir') return METODE_ECER;
  return METODE_KASIR.filter(m => !/^transfer_/.test(m) || bank.includes(m));
}
function gambarMetode() {
  const tersedia = metodeKasirTersedia();
  /* Metode di luar daftar (mis. "transfer" dari nota yang dipulihkan, atau
     transfer di cabang ecer) = belum dipilih. */
  APP_STATE.metodeBayar.forEach((m) => { if (tersedia.indexOf(m.metode) === -1) m.metode = ''; });
  /* Tombol split DIPINDAH, bukan dibuat ulang (bagian 411): keluarkan dulu dari
     daftar sebelum innerHTML menimpanya — kalau tidak, simpulnya ikut hancur
     bersama penangan kliknya. */
  const split = $('#btnTambahMetode'), daftar = $('#byrDaftarMetode');
  if (split && daftar.contains(split)) daftar.after(split);
  daftar.innerHTML = APP_STATE.metodeBayar.map((m, i) => `
    <div class="baris2" style="margin-bottom:8px;align-items:end">
      <div class="kepala-metode">
        <label>Metode ${i + 1}</label>
        <select data-i="${i}" data-f="metode"${m.metode ? '' : ' aria-invalid="true"'}>
          ${m.metode ? '' : '<option value="" selected disabled>— pilih —</option>'}
          ${tersedia.map(x =>
            `<option value="${x}" ${m.metode === x ? 'selected' : ''}>${labelMetode(x)}</option>`).join('')}
        </select>
      </div>
      <div style="display:flex;gap:6px;align-items:end">
        <div style="flex:1"><label>Nominal${m.metode === 'piutang' ? ' <span style="color:var(--teks-redup);font-weight:400">(sisa, dihitung)</span>' : ''}</label>
          <input type="text" inputmode="numeric" class="uang" data-i="${i}" data-f="jumlah"
                 value="${ribuan(m.jumlah)}"${m.metode === 'piutang' ? ' readonly' : ''}></div>
        ${i > 0 ? `<button class="tombol bahaya" data-i="${i}" data-f="hapus" style="padding:12px 12px">×</button>` : ''}
      </div>
    </div>
    ${m.metode === 'tunai' ? `
    <div class="pecahan" role="group" aria-label="Uang diterima (metode ${i + 1})">
      ${/* `uang u-N` dipakai CSS untuk mewarnai tiap pecahan sesuai lembaran
             aslinya. Kelasnya dari NILAI, bukan urutan — menyisipkan pecahan
             baru di tengah tidak akan menggeser warna tetangganya.
             (Tanpa petik-balik: blok ini di dalam template literal.) */''}
      ${/* SATU BARIS, DUA WADAH (PAKET 465.3 f): uang di kiri, perintah (Uang pas, C) di kanan. Wadahnya terpisah
             supaya nominal tidak pernah bercampur dengan perintah.
             (Tanpa petik-balik: blok ini di dalam template literal.) */''}
      <div class="pecahan-baris nominal">
        ${PECAHAN.map(n => `<button type="button" class="cip uang u-${n}" data-i="${i}" data-f="pecahan"
            data-nilai="${n}" title="Tambah ${rpTeks(n)}"><span>${labelPecahan(n)}</span></button>`).join('')}
      </div>
      <div class="pecahan-baris perintah">
        <button type="button" class="cip pas" data-i="${i}" data-f="pas">Uang pas</button>
        <button type="button" class="cip kosong" data-i="${i}" data-f="nol" title="Nolkan">C</button>
      </div>
    </div>` : ''}`).join('');
  /* PAKET 465.3 g: "+ Metode lain" di baris judul Metode 1, berapa pun jumlah dan jenis metodenya. */
  const kepala = daftar.querySelector('.kepala-metode');
  if (split && kepala) kepala.appendChild(split);
}

function gambarBayar() { gambarMetode(); gambarRingkasBayar(); }

function gambarRingkasBayar() {
  const t = Keranjang.total();
  /* Diskon nota diketik DI DALAM dialog ini. HANYA selagi dialognya terbuka: cek pengajuan tiap 5 detik memanggil
     fungsi ini juga sesudah Batal, dan sidik yang ikut diperbarui di sana membuat izin Owner untuk nota 100.000
     berlaku bagi keranjang yang sudah ditambah jadi 2.000.000. */
  if ($('#tiraiBayar').classList.contains('tampil')) APP_STATE.sidikNota = sidikKeranjang();
  $('#byrTotal').innerHTML = rp(t.total);

  /* Baris PIUTANG dihitung, tidak diketik: nilainya adalah sisa yang belum
     tertutup metode lain. Itu definisi utang, bukan pilihan — dan server
     menghitungnya dengan cara yang sama persis (lihat _susunPenjualan di
     07_Sales.gs). Kalau layar membiarkannya diketik, angka di struk yang
     tercetak di sini akan berbeda dari yang masuk pembukuan. */
  const iPiutang = APP_STATE.metodeBayar.findIndex(m => m.metode === 'piutang');
  if (iPiutang >= 0) {
    const lain = APP_STATE.metodeBayar.reduce((a, m, j) => j === iPiutang ? a : a + Number(m.jumlah || 0), 0);
    APP_STATE.metodeBayar[iPiutang].jumlah = Math.max(0, t.total - lain);
    const inp = $(`#byrDaftarMetode input[data-f=jumlah][data-i="${iPiutang}"]`);
    if (inp) inp.value = ribuan(APP_STATE.metodeBayar[iPiutang].jumlah);
  }

  const dibayar = APP_STATE.metodeBayar.reduce((a, m) => a + Number(m.jumlah || 0), 0);
  const selisih = dibayar - t.total;
  const adaPiutang = iPiutang >= 0;

  $('#byrDibayar').innerHTML = rp(dibayar);
  segarkanLipatanOpsional();
  $('#byrLabelSisa').textContent = selisih >= 0 ? 'Kembali' : 'Kurang';
  $('#byrSisa').innerHTML = rp(Math.abs(selisih));
  $('#byrSisa').style.color = selisih < 0 ? 'var(--bahaya)' : 'var(--sukses)';
  $('#grupJatuhTempo').classList.toggle('sembunyi', !adaPiutang);
  /* Tidak ada lagi pengecualian untuk nota bon. Dulu `!adaPiutang && selisih < 0`
     membiarkan kurang bayar lewat justru pada nota yang paling mudah salah —
     cermin dari lubang yang sama di server. Sekarang barisnya sudah dihitung,
     jadi selisihnya memang tidak akan pernah negatif; penjagaannya tetap ada
     supaya perubahan berikutnya tidak diam-diam membukanya lagi. */
  $('#btnSelesaikan').disabled = selisih < 0;
  /* Pesan dikosongkan dulu, lalu diisi lagi oleh pemeriksaan yang MASIH gagal
     (bagian 300). Sebelumnya pesan yang sudah dibetulkan tetap terpajang merah
     di samping tombol yang sudah aktif. */
  pesan('#pesanBayar', '');
  /* KELEBIHAN BAYAR HANYA MASUK AKAL UNTUK TUNAI.
     Uang kembalian diambil dari laci; ia tidak bisa diberikan dari transfer,
     QRIS, atau kartu. `selesaikanTransaksi()` memang hanya memotong kelebihan
     dari baris TUNAI — dan itu benar. Yang salah adalah layarnya: sampai audit
     5 Sep 2026 ia tetap menampilkan "Kembali" berwarna hijau dan membiarkan
     Selesaikan ditekan. Struk tercetak, uang diserahkan, lalu SERVER yang
     menolak notanya karena jumlah bayar tidak sama dengan total. Uang keluar,
     nota tidak pernah masuk pembukuan. Salah ketik satu nol pada kolom transfer
     sudah cukup. */
  const tunai = APP_STATE.metodeBayar
    .filter(m => m.metode === 'tunai')
    .reduce((a, m) => a + Number(m.jumlah || 0), 0);
  if (selisih > 0 && selisih > tunai + 0.5) {
    pesan('#pesanBayar',
      `Kelebihan ${rp(selisih - tunai)} ada di metode non-tunai — kembalian tidak bisa ` +
      'diberikan dari transfer/QRIS/kartu. Betulkan jumlahnya.', 'galat');
    $('#btnSelesaikan').disabled = true;
  }
  if (adaPiutang && APP_STATE.metodeBayar[iPiutang].jumlah <= 0) {
    pesan('#pesanBayar', 'Nota ini sudah lunas dari metode lain — hapus baris piutangnya.', 'galat');
    $('#btnSelesaikan').disabled = true;
  }
  if (APP_STATE.metodeBayar.filter(m => m.metode === 'piutang').length > 1) {
    pesan('#pesanBayar', 'Satu nota hanya boleh punya satu baris piutang.', 'galat');
    $('#btnSelesaikan').disabled = true;
  }
  /* Baris tambahan mulai "— pilih —" (bagian 300, pilihan A pemilik): bank
     yang terpilih diam-diam membuat transfer BRI tercatat sebagai BCA. */
  const iTanpaMetode = APP_STATE.metodeBayar.findIndex(m => !m.metode);
  if (iTanpaMetode >= 0) {
    pesan('#pesanBayar', `Pilih metode bayar baris ${iTanpaMetode + 1} — untuk transfer, pilih banknya.`, 'galat');
    $('#btnSelesaikan').disabled = true;
  }

  if (!gambarJagaDiskon()) $('#btnSelesaikan').disabled = true;
  if (!gambarJagaKlaim())  $('#btnSelesaikan').disabled = true;

  if (adaPiutang && !Keranjang.pelanggan) {
    pesan('#pesanBayar', 'Penjualan piutang wajib memilih pelanggan terlebih dahulu.', 'galat');
    $('#btnSelesaikan').disabled = true;
  }
}

/* ==================== PENJAGA DISKON ====================
 * Batas `diskon_maks_persen` milik peran diukur dari TOTAL diskon (baris + nota)
 * terhadap bruto. Di atas batas itu, nota hanya bisa lanjut setelah seorang
 * atasan menyetujuinya lewat server.
 *
 * Penjagaan di sini semata demi kejelasan bagi kasir. Yang benar-benar menahan
 * ada di server (_periksaDiskon): perangkat kasir tidak boleh jadi tempat
 * keputusan izin, karena isi perangkat bisa diubah pemakainya.
 *
 * @return {boolean} boleh dilanjutkan
 */
function gambarJagaDiskon() {
  const w = $('#byrJagaDiskon');
  const persen = Keranjang.persenDiskon();
  const maks = Number(APP_STATE.diskonMaks || 0);
  const bulat = Math.round(persen * 100) / 100;

  /* Persetujuan TIDAK berlaku bila diskonnya dinaikkan setelah disetujui — kalau tidak, izin untuk 10% bisa dipakai
     untuk 60%. Server memeriksa hal yang sama. Ia tidak DIBUANG (PAKET 465.2a): mengganti "10.000" jadi "12.000"
     melewati angka lain di tiap ketikan, dan izinnya dulu sudah hilang sebelum angkanya selesai diketik. */
  const ot = APP_STATE.otorisasiDiskon;
  const berlaku = ot && persen <= ot.persen + 0.001;

  if (persen <= maks + 0.001) {
    w.innerHTML = '';
    return true;
  }

  if (berlaku) {
    w.innerHTML = `<div class="pesan sukses">Diskon ${bulat}% disetujui oleh
      <strong>${esc(APP_STATE.otorisasiDiskon.penyetuju)}</strong>.</div>`;
    return true;
  }

  /* Pengajuan ke Owner (bagian 288). Pengajuan untuk nota LAIN ditarik. Yang diskonnya sedang lebih besar daripada
     yang diajukan hanya tidak dipakai (PAKET 465.2a); pengajuan baru menarik yang lama (ajukanDiskonKeOwner). */
  const aj = APP_STATE.pengajuanDiskon;
  if (aj && aj.uuid !== APP_STATE.uuidNota) {
    tarikPengajuanDiskon(false);
  } else if (aj && aj.status === 'MENUNGGU' && persen <= aj.persen + 0.001) {
    w.innerHTML = `<div class="pesan info" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <span style="flex:1;min-width:180px">Menunggu persetujuan Owner untuk diskon ${bulat}%…
          <span class="meta-kecil">Layar ini diperbarui sendiri.</span></span>
        <button class="tombol kecil" id="btnTarikPengajuanDiskon">Tarik pengajuan</button>
      </div>`;
    return false;
  }

  if (!API.online) {
    w.innerHTML = `<div class="pesan galat">Diskon ${bulat}% melebihi batas Anda (${maks}%),
      dan persetujuan atasan tidak bisa diminta selagi jaringan mati.
      Turunkan diskonnya, atau tunggu koneksi kembali.</div>`;
    return false;
  }

  const ditolak = APP_STATE.pengajuanDiskon && APP_STATE.pengajuanDiskon.status === 'DITOLAK'
    ? APP_STATE.pengajuanDiskon : null;
  w.innerHTML = (ditolak ? `<div class="pesan galat">Owner menolak diskon ${esc(String(ditolak.persen))}%:
      ${esc(ditolak.alasan_tolak || 'tanpa alasan')}</div>` : '') +
    /* Kalimat di atas, DUA jalan berdampingan di bawahnya (bagian 288): dalam
       kotak selebar modal bayar, kalimat + dua tombol sebaris tidak muat, dan
       tombol kedua jatuh sendirian ke baris berikutnya. */
    `<div class="pesan peringatan">
      <div>Diskon ${bulat}% melebihi batas Anda (${maks}%).</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        <button class="tombol kecil utama" id="btnMintaOtorisasi" title="Atasan di toko memasukkan username & PIN-nya">Minta persetujuan (PIN)</button>
        <button class="tombol kecil" id="btnAjukanDiskonOwner" title="Owner menyetujui dari HP-nya, di mana pun">Ajukan ke Owner</button>
      </div>
    </div>`;
  return false;
}

/**
 * PENGAJUAN DISKON KE OWNER (bagian 288) — sisi kasir.
 * Kasir menulis alasan, pengajuannya menempel pada uuid nota yang sedang
 * dibayar, lalu layar bayar menanyakan keputusannya tiap 5 detik. Disetujui
 * = APP_STATE.otorisasiDiskon terisi dengan bentuk yang SAMA seperti
 * persetujuan PIN, jadi selesaikanTransaksi() tidak tahu bedanya.
 */
let _timerPengajuanDiskon = null;
async function ajukanDiskonKeOwner() {
  const t = Keranjang.total();
  const persen = Keranjang.persenDiskon();
  const bulat = Math.round(persen * 100) / 100;
  const alasan = await Admin.tanya('Ajukan diskon ke Owner',
    `<div class="pesan info">Nota ${rp(t.bruto)} · diskon ${rp(t.diskon_item + t.diskon_nota)}
       (<strong>${bulat}%</strong>) · dibayar ${rp(t.total)}</div>
     <p class="petunjuk">Owner menyetujui dari HP-nya. Alasan ini yang ia baca.</p>`,
    { isian: 'Alasan diskon (mis. langganan lama, barang display)', minimal: 3, ya: 'Kirim ke Owner' });
  if (!alasan) return;
  if (APP_STATE.pengajuanDiskon) tarikPengajuanDiskon(false);   // Owner hanya melihat satu angka per nota
  try {
    const d = await API.ajukanDiskon({ uuid: APP_STATE.uuidNota, persen, nilai: t.diskon_item + t.diskon_nota, alasan });
    APP_STATE.pengajuanDiskon = { id: d.id, uuid: APP_STATE.uuidNota, persen, status: 'MENUNGGU' };
    gambarRingkasBayar();
    jadwalCekPengajuanDiskon();
  } catch (e) { Admin.toast(e.message, 'galat'); }
}
function jadwalCekPengajuanDiskon() {
  clearTimeout(_timerPengajuanDiskon);
  _timerPengajuanDiskon = setTimeout(cekPengajuanDiskon, 5000);
}
async function cekPengajuanDiskon() {
  const aj = APP_STATE.pengajuanDiskon;
  if (!aj || aj.status !== 'MENUNGGU') return;
  /* Notanya sudah selesai / dikosongkan: pengajuan yang tertinggal ditarik,
     supaya tidak menumpuk di antrean Owner untuk pembeli yang sudah pulang. */
  if (aj.uuid !== APP_STATE.uuidNota) { tarikPengajuanDiskon(false); return; }
  try {
    const d = await API.cekDiskon({ id: aj.id });
    if (APP_STATE.pengajuanDiskon !== aj) return;          // sudah diganti/ditarik di tengah jalan
    if (d.jenis === 'DISKON') {
      APP_STATE.otorisasiDiskon = { id: d.id, penyetuju: d.nama_penyetuju || 'Owner', persen: d.persen };
      APP_STATE.pengajuanDiskon = null;
      Admin.toast('Diskon disetujui ' + (d.nama_penyetuju || 'Owner') + '.');
      gambarRingkasBayar();
      return;
    }
    if (d.jenis === 'DISKON_DITOLAK') {
      aj.status = 'DITOLAK'; aj.alasan_tolak = d.alasan_tolak;
      gambarRingkasBayar();
      return;
    }
    if (d.jenis !== 'DISKON_MINTA') { APP_STATE.pengajuanDiskon = null; gambarRingkasBayar(); return; }
  } catch (e) { /* jaringan sesaat: dicoba lagi pada detak berikutnya */ }
  jadwalCekPengajuanDiskon();
}
/** @param gambar  false saat dipanggil DARI gambarJagaDiskon (hindari putaran). */
function tarikPengajuanDiskon(gambar) {
  const aj = APP_STATE.pengajuanDiskon;
  clearTimeout(_timerPengajuanDiskon);
  APP_STATE.pengajuanDiskon = null;
  if (aj && aj.status === 'MENUNGGU') API.batalDiskon({ id: aj.id }).catch(() => { /* hanya kebersihan antrean Owner */ });
  if (gambar !== false) gambarRingkasBayar();
}

function bukaOtorisasiDiskon() {
  const t = Keranjang.total();
  const persen = Math.round(Keranjang.persenDiskon() * 100) / 100;
  $('#otRingkas').innerHTML = `<div class="pesan info">
      Nota ${rp(t.bruto)} · diskon ${rp(t.diskon_item + t.diskon_nota)}
      (<strong>${persen}%</strong>) · dibayar ${rp(t.total)}</div>`;
  $('#otUser').value = '';
  $('#otPin').value = '';
  pesan('#pesanOtorisasi', '');
  $('#tiraiOtorisasi').classList.add('tampil');
  setTimeout(() => $('#otUser').focus(), 60);
}

async function kirimOtorisasiDiskon() {
  const btn = $('#btnKirimOtorisasi');
  const t = Keranjang.total();
  const persen = Keranjang.persenDiskon();
  btn.disabled = true;
  pesan('#pesanOtorisasi', '');
  try {
    const d = await API.otorisasiDiskon({
      username: $('#otUser').value.trim(),
      pin: $('#otPin').value,
      uuid: APP_STATE.uuidNota,
      persen: persen,
      nilai: t.diskon_item + t.diskon_nota,
      alasan: $('#otAlasan').value.trim()
    });
    APP_STATE.otorisasiDiskon = { id: d.id_otorisasi, penyetuju: d.penyetuju, persen: persen };
    $('#otPin').value = '';                    // jangan tinggalkan PIN di layar
    $('#tiraiOtorisasi').classList.remove('tampil');
    gambarRingkasBayar();
  } catch (e) {
    $('#otPin').value = '';
    pesan('#pesanOtorisasi', e.message, 'galat');
    $('#otPin').focus();
  }
  btn.disabled = false;
}

/* ==================== KIRIMAN INTERNAL (PAKET 13.11) ====================
   Pemilik 9 Des 2026: barang grosir yang diambil unit ecer (penjualannya di Accurate) BUKAN penjualan.
   Pelanggan di setelan pelanggan_internal mengubah nota jadi kiriman: tanpa layar bayar, tanpa harga,
   bernomor seri sendiri (KI-), dicetak "Surat kiriman internal". Server yang menilainya di harga modal
   FIFO dan menjurnal Dr R/K Unit Ecer / Cr Persediaan. */
function kasirInternal() {
  /* Pelanggan KERANJANG, bukan nilai dropdown: dokumen yang dikirim membawa Keranjang.pelanggan, dan layar
     yang menilai dari sumber lain bisa menjanjikan kiriman internal yang ditolak server. */
  return pelangganInternal(Keranjang.pelanggan?.kode || '', APP_STATE.setting);
}

let _kirimInternalJalan = false;
async function kirimInternal() {
  if (_kirimInternalJalan || Keranjang.kosong) return;
  _kirimInternalJalan = true;
  const btn = $('#btnBayar');
  btn.disabled = true;
  btn.classList.add('sibuk');
  try {
    const uid = crypto.randomUUID ? crypto.randomUUID()
              : 'X' + Date.now() + Math.random().toString(36).slice(2);
    const prefix = (await DB.kvGet('cabang_list', [])).find(c => c.kode === APP_STATE.cabang)?.prefix
                   || APP_STATE.cabang;
    const noDok = await nomorNotaBerikutnya('KI-' + prefix, APP_STATE.perangkat.kode, 'ki');
    const dok = Keranjang.dokumen({ uuid: uid, no_nota: noDok, id_shift: APP_STATE.idShift,
                                    bayar: [], jatuh_tempo: '', garansi_hari: 0, id_otorisasi: '' });
    /* Bukan penjualan: harga, diskon, klaim, dan total NOL di perangkat — angka di Nota Shift Ini dan
       ringkasan lokal tidak boleh ikut naik. Nilai modalnya dihitung server. */
    dok.internal = true;
    dok.item = dok.item.map((it) => ({ ...it, harga_satuan: 0, diskon: 0, klaim: [] }));
    dok.klaim = [];
    dok.diskon_nota = 0; dok.ppn = 0; dok.total = 0;
    const nol = { bruto: 0, diskon_item: 0, diskon_nota: 0, ppn: 0, total: 0, jumlah_item: Keranjang.total().jumlah_item };
    const arsip = { ...dok, status_sync: 'PENDING', _total: nol, _kembali: 0, _diterima: [],
                    _nama_kasir: APP_STATE.user?.nama || '', _nama_pelanggan: Keranjang.pelanggan?.nama || '' };
    await DB.put('penjualan', arsip);
    await Sync.antrikanPenjualan(dok);

    Keranjang.kosongkan();
    $('#selPelanggan').value = '';
    $('#selLevel').value = 'eceran';
    gambarPilihanPetugas();
    gambarKeranjang();
    $('#inpCari').value = '';
    $('#inpCari').focus();
    bukaLayarSukses(arsip);
    try { await kurangiStokLokal(dok); }
    catch (e) { console.warn('Stok lokal gagal dikurangi:', e.message); }
    await gambarProduk('');
    try { await Struk.cetak({ ...arsip, _offline: !API.online }); }
    catch (e) {
      pesan('#skPesan', 'Kiriman tersimpan, tapi surat gagal dicetak: ' + e.message, 'galat');
      Admin.toast('Kiriman tersimpan, tapi surat gagal dicetak: ' + e.message, 'galat');
    }
  } catch (e) {
    Admin.toast('Kiriman gagal disimpan: ' + e.message, 'galat');
  } finally {
    _kirimInternalJalan = false;
    btn.classList.remove('sibuk');
    btn.disabled = Keranjang.kosong;
  }
}

async function selesaikanTransaksi() {
  const btn = $('#btnSelesaikan');
  /* PAKET 465.1b: dialog Bayar yang keranjangnya sudah kosong (dulu lewat F9 › Tahan) menyimpan nota 0 barang dan
     menyuruh kasir mengembalikan seluruh uangnya. PAKET 465.1f: shift bisa tertutup dari perangkat lain selagi
     dialog ini terbuka — nota tanpa shift tidak pernah masuk hitungan laci mana pun. */
  if (Keranjang.kosong) { $('#tiraiBayar').classList.remove('tampil'); return; }
  if (!APP_STATE.idShift) { tanyaBukaShift(); return; }
  /* Dimatikan DAN diberi pemintal. Dimatikan saja tidak cukup: tombol padat
     berwarna yang tiba-tiba redup terbaca sebagai "tidak bisa ditekan", bukan
     "sedang dikerjakan" — dan penandanya harus sama persis dengan tombol lain,
     bukan gaya tersendiri. Penanda otomatis di pasangPenandaSibuk() tidak
     mengenai tombol ini: nomor nota dan arsip lokal ditunggu lebih dulu, jadi
     saat penanda memeriksa belum ada permintaan apa pun. */
  btn.disabled = true;
  btn.classList.add('sibuk');
  try {
    const t = Keranjang.total();
    /* Pilihan struk dan nomor pelanggan dibaca SEKARANG (bagian 344): sesudah
       nota tersimpan keranjangnya dikosongkan dan pelanggannya ikut hilang. */
    const kirimStruk = tokoGrosirIni() ? (APP_STATE.strukKirim || 'cetak') : 'cetak';
    const telWa = kirimStruk !== 'cetak' ? await KirimWa.teleponPelanggan(Keranjang.pelanggan) : '';
    const uid = APP_STATE.uuidNota || (crypto.randomUUID ? crypto.randomUUID()
              : 'X' + Date.now() + Math.random().toString(36).slice(2));
    // Cadangan bila daftar cabang belum tersinkron: pakai kode cabang apa adanya.
    const prefix = (await DB.kvGet('cabang_list', [])).find(c => c.kode === APP_STATE.cabang)?.prefix
                   || APP_STATE.cabang;
    const noNota = await nomorNotaBerikutnya(prefix, APP_STATE.perangkat.kode);

    // Uang tunai yang melebihi total adalah kembalian — yang dicatat hanya sebesar nota.
    const dibayar = APP_STATE.metodeBayar.reduce((a, m) => a + Number(m.jumlah || 0), 0);
    const kembali = Math.max(0, dibayar - t.total);
    const mdrQris = Number(APP_STATE.setting.mdr_qris || 0);

    let sisaKembali = kembali;
    const bayar = APP_STATE.metodeBayar.map(m => {
      let jml = Number(m.jumlah || 0);
      if (m.metode === 'tunai' && sisaKembali > 0) {
        const potong = Math.min(sisaKembali, jml);
        jml -= potong; sisaKembali -= potong;
      }
      return {
        metode: m.metode, jumlah: Math.round(jml), referensi: m.referensi || '',
        biaya_mdr: m.metode === 'qris' ? Math.round(jml * mdrQris / 100) : 0
      };
    }).filter(m => m.jumlah > 0);

    const dok = Keranjang.dokumen({
      uuid: uid, no_nota: noNota, id_shift: APP_STATE.idShift,
      bayar, jatuh_tempo: $('#byrJatuhTempo').value,
      garansi_hari: Number($('#byrGaransi').value) || 0,
      /* Hanya bila memang dipakai: diskon yang turun lagi ke dalam batas tidak menghabiskan izinnya. */
      id_otorisasi: Keranjang.persenDiskon() > Number(APP_STATE.diskonMaks || 0) + 0.001 ? APP_STATE.otorisasiDiskon?.id || '' : ''
    });

    // 1) Simpan lokal  2) antre kirim  3) cetak. Kasir tidak menunggu server.
    /* `_diterima` — uang yang BENAR-BENAR diserahkan pelanggan, sebelum
       kembalian dipotong. `bayar` di atas sengaja sudah dipotong: itu angka
       PEMBUKUAN (kas bersih), dan mengubahnya akan merusak jurnal kas. Yang
       dibutuhkan STRUK justru angka sebelum potong — tanpa ini struk mencetak
       "TUNAI 5.000 / KEMBALI 15.000" untuk uang 20.000, dan pelanggan memegang
       bukti yang menyebut kembalian lebih besar daripada uang yang ia serahkan
       (nota SK01-SLW/2609/00071, dilaporkan 4 Sep 2026).

       Hanya di ARSIP LOKAL, tidak ikut `dok` ke server: pembukuan tidak boleh
       melihat angka ini sama sekali. */
    const arsip = { ...dok, status_sync: 'PENDING', _total: t,
                    _kembali: kembali,
                    /* Nama kasir untuk struk CETAK ULANG (bagian 488) — perangkat
                       tidak menyimpan daftar pengguna, dan yang mencetak ulang bisa
                       kasir lain. Lokal saja, seperti _diterima. */
                    _nama_kasir: APP_STATE.user?.nama || '',
                    _diterima: APP_STATE.metodeBayar
                      .map(m => ({ metode: m.metode, jumlah: Math.round(Number(m.jumlah) || 0) }))
                      .filter(m => m.jumlah > 0),
                    _nama_pelanggan: Keranjang.pelanggan?.nama || '' };
    await DB.put('penjualan', arsip);
    await Sync.antrikanPenjualan(dok);

    $('#tiraiBayar').classList.remove('tampil');
    Keranjang.kosongkan();
    $('#selPelanggan').value = '';
    $('#selLevel').value = 'eceran';
    gambarPilihanPetugas();
    gambarKeranjang();
    $('#inpCari').value = '';
    $('#inpCari').focus();

    /* SESUDAH fokus dikembalikan ke kolom cari, bukan sebelum: baris di atas
       merebut fokus, dan tombol Selesai yang kehilangan fokus berarti Enter
       tidak menutup layarnya.

       Ditampilkan SEBELUM struk dicetak: kembaliannya dibutuhkan detik ini,
       sementara pencetakan bisa makan waktu dan bisa gagal. */
    bukaLayarSukses(arsip);

    /* WhatsApp dibuka SEGERA sesudah layar sukses, SEBELUM stok dan printer
       (bagian 344): peramban hanya mengizinkan membuka aplikasi lain beberapa
       detik sesudah ketukan, dan printer bisa makan waktu lebih lama. Kalau
       tetap tertolak, tombol "Kirim struk ke WhatsApp" di layar sukses ada. */
    /* Sejak bagian 393 struk dikirim sebagai GAMBAR lewat lembar Bagikan
       (KirimWa.struk). Tidak ditunggu: printer di bawah tidak boleh menanti
       kasir memilih kontak. */
    if (kirimStruk !== 'cetak') {
      KirimWa.struk(arsip, telWa).then((r) => {
        if (!r.terbuka) pesan('#skPesan', 'WhatsApp belum terbuka — tekan "Kirim struk ke WhatsApp".', 'peringatan');
      });
    }

    /* Urutannya penting: stok lokal dikurangi DULU, baru daftarnya digambar.
       Kalau dibalik, kartu produk masih memperlihatkan stok sebelum penjualan —
       barang terakhir tetap tertulis "stok 1" sampai ada yang memicu gambar ulang. */
    try { await kurangiStokLokal(dok); }
    catch (e) { console.warn('Stok lokal gagal dikurangi:', e.message); }
    await gambarProduk('');

    /* "WhatsApp" saja = tidak ada kertas yang keluar (bagian 344). */
    if (kirimStruk !== 'wa') try { await Struk.cetak({ ...arsip, _offline: !API.online }); }
    catch (e) {
      // Dulu hanya console.warn: kasir mengira struk tercetak padahal tidak.
      /* Masuk ke layar sukses yang SEDANG terbuka, bukan toast: toast hilang
         sendiri dan kasir mengira struknya tercetak. */
      pesan('#skPesan', 'Nota tersimpan, tapi gagal dicetak: ' + e.message, 'galat');
      Admin.toast('Nota tersimpan, tapi gagal dicetak: ' + e.message, 'galat');
    }
  } catch (e) {
    pesan('#pesanBayar', 'Gagal: ' + e.message, 'galat');
  } finally {
    btn.disabled = false;
    btn.classList.remove('sibuk');
  }
}

/* ==================== LAYAR SUKSES SESUDAH NOTA ====================
   Sampai v1.166 modal Bayar tertutup diam-diam sesudah "Selesaikan & Cetak",
   dan angka Kembalian lenyap PERSIS saat kasir membutuhkannya untuk menyerahkan
   uang. Kasir lalu menghitung ulang di kepala, atau menunggu struk tercetak. */

/** Berapa lama layar sukses bertahan sebelum menutup diri. Keputusan pemilik. */
const SUKSES_DETIK = 30;

let _timerSukses = null;
let _uuidSukses  = '';
let _arsipSukses = null;   // untuk "Kirim struk ke WhatsApp" (bagian 344)

function hentikanTimerSukses() {
  if (_timerSukses) { clearInterval(_timerSukses); _timerSukses = null; }
}

/**
 * Tahan hasil transaksi di layar sampai kasir siap.
 *
 * Menutup sendiri sesudah SUKSES_DETIK supaya antrean tidak pernah tersandera
 * layar yang lupa ditutup, dan hitungannya ditulis di tombol Selesai supaya
 * kasir tahu sisa waktunya alih-alih menebak.
 *
 * Dipanggil SEBELUM struk dicetak, bukan sesudah: angka kembalian dibutuhkan
 * saat itu juga, sementara pencetakan bisa makan beberapa detik dan bisa gagal.
 * Kalau gagal, pesannya muncul DI DALAM layar ini — bukan sebagai toast yang
 * keburu hilang sebelum dibaca.
 */
function bukaLayarSukses(arsip) {
  _uuidSukses = arsip.uuid || '';
  _arsipSukses = arsip;
  $('#btnKirimWaSukses')?.classList.toggle('sembunyi', !tokoGrosirIni());
  const kembali  = Number(arsip._kembali || 0);
  const adaTunai = (arsip._diterima || []).some(m => m.metode === 'tunai');

  /* Layar ini tetap muncul walau kembaliannya nol. Gunanya bukan cuma angka:
     ia juga satu-satunya kepastian bahwa notanya benar-benar masuk. */
  /* `rpTeks`, bukan `rp`: ini textContent. Sampai 20 Sep 2026 baris ini
     menampilkan `Kembali <span class="rp">Rp</span>25.000` apa adanya di
     setiap pembayaran tunai berkembalian — layar paling sering dilihat di
     seluruh aplikasi. */
  $('#skAngka').textContent = arsip.internal ? 'Kiriman internal'   // 13.11
                            : kembali > 0 ? 'Kembali ' + rpTeks(kembali)
                            : adaTunai    ? 'Uang pas'
                            :               'Lunas';
  $('#skNota').textContent = [arsip.no_nota || '', arsip._nama_pelanggan || 'Umum']
                             .filter(Boolean).join(' \u00b7 ');
  pesan('#skPesan', '');

  let sisa = SUKSES_DETIK;
  const btn = $('#btnSelesaiSukses');
  const tulis = () => { btn.textContent = 'Selesai (' + sisa + ')'; };
  tulis();

  hentikanTimerSukses();
  _timerSukses = setInterval(() => {
    /* Tirainya bisa tertutup lewat jalan lain — penangan Escape global menutup
       SELURUH .tirai sekaligus. Tanpa penjagaan ini timernya tetap berdetak,
       lalu merebut fokus ke kolom cari 30 detik kemudian di tengah pekerjaan
       lain. Timernya memeriksa sendiri apakah layarnya masih ada. */
    if (!$('#tiraiSukses').classList.contains('tampil')) { hentikanTimerSukses(); return; }
    sisa--;
    if (sisa <= 0) { tutupLayarSukses(); return; }
    tulis();
  }, 1000);

  $('#tiraiSukses').classList.add('tampil');
  btn.focus();
}

function tutupLayarSukses() {
  hentikanTimerSukses();
  $('#tiraiSukses').classList.remove('tampil');
  $('#inpCari').focus();
}
/** Kurangi perkiraan stok lokal agar tampilan tetap masuk akal selama offline. */
async function kurangiStokLokal(dok) {
  for (const it of dok.item) {
    const key = it.sku + '|' + (it.kode_varian || '');
    /* Baris yang belum ada DIBUAT, bukan dilewati.
       Barang yang belum pernah punya mutasi tidak punya baris stok; `if (s)`
       membuat penjualannya tidak berbekas sama sekali di perangkat, sehingga
       kartunya tetap menyebut nol padahal sudah keluar satu. Yang benar: mulai
       dari nol lalu dikurangi, persis seperti yang nanti dihitung server. */
    const s = (await DB.get('stok', key)) || { key, sku: it.sku, qty: 0 };
    s.qty -= it.qty * it.faktor;
    await DB.put('stok', s);
  }
}

/* ==================== SHIFT ==================== */

/* Antar pengguna ke satu kartu di layar Perangkat, lalu sorot sebentar supaya
   jelas yang mana. Lebih baik daripada menyebut nama menu di dalam pesan:
   namanya bisa berubah, dan sebagian peran tidak melihat menu yang disebut. */
function menujuKartu(idLayar, idKartu, selektorFokus) {
  bukaLayar(idLayar);
  const kartu = document.getElementById(idKartu);
  if (!kartu) return;
  sorotTujuan(kartu, { block: 'center' });   /* PAKET 444: gulir + cincin yang sama dengan lompatan lain (pos.js) */
  if (selektorFokus) setTimeout(() => $(selektorFokus)?.focus(), 350);
}

function menujuBukaShift() {
  $('#tiraiBayar')?.classList.remove('tampil');   // shift bisa tertutup selagi Bayar terbuka: kartunya ada di belakang dialog
  menujuKartu('shift', 'kartuShift', '#inpKasAwal');
}

/* ==================== LAPORAN SHIFT ====================
 *
 * Diminta admin toko 29 Agu 2026. Angkanya sudah dihitung sejak dulu saat tutup
 * shift; yang tidak pernah ada adalah pintunya. Layar ini pintunya.
 */

/** Isi kolom tanggal dengan hari ini, sekali, saat layar Shift pertama dibuka. */
function siapkanRentangShift() {
  const d = $('#shiftDari'), sp = $('#shiftSampai');
  if (!d || !sp) return;
  if (!d.value) d.value = tanggalLokal();
  if (!sp.value) sp.value = tanggalLokal();
}

/* Pilihan cabang Laporan shift (bagian 274). Pemilik 27 Sep 2026: "menu
   shift: sedia semua cabang" — untuk Owner, Head Admin, dan Manajer Area,
   yaitu tepat peran berizin Shift yang memegang akses_lintas_cabang (diukur
   dari data peran yang berlaku). Bawaannya Semua cabang. Servernya sudah
   menerima `cabang: '*'` dan menolak cabang lain untuk akun satu cabang. */
let cabangShift = '*';
function kodeCabangShift() {
  const s = APP_STATE.daftarCabangSemua.length ? APP_STATE.daftarCabangSemua : APP_STATE.daftarCabang;
  return (s || []).slice().sort(urutNama);
}
const bolehCabangShift = () => !!APP_STATE.flag?.akses_lintas_cabang && kodeCabangShift().length > 1;
function gambarPilihCabangShift() {
  const w = $('#wadahCabangShift');
  if (!w) return;
  if (!bolehCabangShift()) { w.innerHTML = ''; return; }
  w.innerHTML = `<select id="cabangShift" class="kendali-tetap" title="Cabang" aria-label="Cabang">
    <option value="*"${cabangShift === '*' ? ' selected' : ''}>Semua cabang</option>
    ${kodeCabangShift().map(k => `<option value="${esc(k)}"${k === cabangShift ? ' selected' : ''}>${esc(k)}</option>`).join('')}
  </select>`;
}

/* Baris daftar yang sedang tampil: jendela laporannya memajang angka kasnya
   seketika, selagi rinciannya (±6 dtk) dimuat (bagian 546). */
let barisShiftTampil = [];

/** Empat kotak di atas daftar (bagian 546) — angkanya dari angkaShiftLaporan, bukan hitungan kedua. */
function angkaShiftLayar(d) {
  const rows = d.shift || [], [shift, nota, jual, selisih] = angkaShiftLaporan(d);
  const jalan = rows.filter(r => !r.tutup).length, belum = rows.filter(r => r.tutup && r.setoran === 'BELUM');
  /* Paket 2 butir 2.6 (layar Shift): keempat angka = jumlah daftar shift di bawahnya — diketuk menggulir ke sana. */
  const ke = atributGulir('daftar shift', '#isiRiwayatShift');
  return [
    { ...shift, ekor: jalan ? jalan + ' berjalan' : 'semua sudah tutup', atribut: ke },
    { ...jual, ekor: nota.nilai + ' nota' + (jalan ? ' · ' + (rows.length - jalan) + ' tutup' : ''), atribut: ke },
    { ...selisih, atribut: ke },
    { label: 'Belum disetor', nilai: rp(belum.reduce((a, r) => a + (+r.kas_fisik || 0), 0)), ekor: belum.length ? belum.length + ' shift' : 'tidak ada', atribut: ke }
  ];
}


/* Papan hari ini per cabang (bagian 546): dari muatan daftar yang sama. Jam
   ambang "belum dibuka" keputusan pemilik; sebelum itu "–". `segar` = jawaban
   server barusan: simpanan lama tidak boleh menuduh toko belum dibuka. */
const AMBANG_SHIFT = [['Pagi', 'PAGI', 8 * 60 + 30, '08.00'], ['Malam', 'MALAM', 15 * 60 + 30, '15.00']];
const jamShift = (v) => String(v || '').substring(11, 16);
const jenisBarisShift = (r) => jenisShiftAkun({ nama: r.nama }) || (jamShift(r.buka) < '12:00' ? 'PAGI' : 'MALAM');
function htmlPapanShift(rows, segar, kini) {
  const t = kini || new Date(), menit = t.getHours() * 60 + t.getMinutes(), kode = kodeCabangShift();
  const n = kode.length, lajur = n <= 4 || n === 5 ? n : n % 4 === 0 ? 4 : n % 3 === 0 ? 3 : n % 2 === 0 ? 2 : 1;
  const baris = (c, [nama, jenis, ambang, biasa]) => {
    const milik = rows.filter(r => String(r.cabang) === String(c) && jenisBarisShift(r) === jenis);
    const buka = milik.filter(r => !r.tutup).pop(), tutup = milik.filter(r => r.tutup).sort((a, b) => a.buka < b.buka ? -1 : 1);
    const jml = (f) => tutup.reduce((a, r) => a + (+r[f] || 0), 0);
    const [kanan, ket] = buka ? ['<span class="lencana hijau">berjalan</span>', 'sejak ' + jamShift(buka.buka)]
      : tutup.length ? [rp(jml('total_penjualan')), jamShift(tutup[0].buka) + '–' + jamShift(tutup[tutup.length - 1].tutup) + ' · ' + jml('jumlah_nota') + ' nota']
      : [segar && menit >= ambang ? '<span class="lencana kuning">belum dibuka</span>' : '<span class="petunjuk">–</span>', 'biasanya buka ' + biasa];
    return `<div class="sh-brs"><div class="b1"><strong>${nama}</strong><span class="kanan">${kanan}</span></div><div class="jam">${esc(ket)}</div></div>`;
  };
  return `<div class="sh-papan" style="--lajur:${lajur};--lajur-sempit:${lajur % 2 === 0 ? 2 : 1}">${kode.map(c =>
    `<div class="kartu"><h3>${esc(c)}</h3>${AMBANG_SHIFT.map(a => baris(c, a)).join('')}</div>`).join('')}</div>`;
}

/** HP: satu shift = kartu tiga baris (bagian 546). Tabelnya tetap ada untuk layar lebar. */
function kartuShiftHp(r, kolCabang, sendiri) {
  const tgl = tglTampil(String(r.buka).substring(0, 10));
  const jam = r.tutup ? jamShift(r.buka) + '–' + jamShift(r.tutup) + ' · ' + r.jumlah_nota + ' nota' : 'sejak ' + jamShift(r.buka);
  return `<div class="sh-kartu" ${atributBukaShift(r)} role="button">
    <div class="b1">${kolCabang ? `<span class="lencana">${esc(r.cabang)}</span>` : ''}<b>${esc(sendiri ? tgl : (r.nama || r.id_user))}</b><span>${r.tutup ? rp(r.total_penjualan) : '—'}</span></div>
    <div class="b2"><span class="isi">${sendiri ? '' : esc(tgl) + ' · '}${esc(jam)}</span></div>
    <div class="b2"><span class="isi">${r.tutup ? 'Kas fisik ' + rp(r.kas_fisik) + ' · selisih ' + `<span class="${Math.abs(r.selisih) >= 1 ? 'bahaya' : ''}">${rp(r.selisih)}</span>` : 'Angkanya dihitung saat tutup'}</span>${
      r.tutup ? lencanaSetoran(r.setoran) : '<span class="lencana hijau">berjalan</span>'}</div></div>`;
}
const atributBukaShift = (r) => `tabindex="0" data-lapshift="${esc(r.id_shift)}" data-lapshift-cabang="${esc(r.cabang || '')}" title="Buka laporan shift ${esc(r.id_shift)}"`;

/* Cadangan pembukaan pertama kotak angka Shift (PAKET 450.5): empat kotak seperti aslinya. */
const RANGKA_KOTAK_SHIFT = '<div class="petak petak-4 petak-rapat" aria-busy="true" aria-label="Memuat">' +
  '<div class="kartu statistik"><span class="rangka" style="width:60%"></span><div style="margin-top:8px"><span class="rangka tinggi" style="width:80%"></span></div></div>'.repeat(4) + '</div>';

let _tiketDaftarShift = 0;
async function muatDaftarShift() {
  const wadah = $('#isiRiwayatShift');
  if (!wadah) return;
  siapkanRentangShift();
  gambarPilihCabangShift();
  const lintas = bolehCabangShift();
  /* Data terakhir dulu (bagian 500): simpanan per rentang + cabang. Nomor
     panggilan: jawaban yang sudah disusul (rentang/cabang diganti) tidak digambar. */
  const par = { dari: $('#shiftDari').value, sampai: $('#shiftSampai').value,
    cabang: lintas ? cabangShift : String(APP_STATE.cabang || '') };
  const tiket = ++_tiketDaftarShift;
  const sah = () => tiket === _tiketDaftarShift && document.contains(wadah);
  const hariIni = par.dari === par.sampai && par.sampai === tanggalLokal();
  const isiSamping = (papan, ringkas) => { $('#papanShift').innerHTML = papan; $('#ringkasShift').innerHTML = ringkas; };
  if (!bacaSimpanLap('daftar_shift', par)) {
    isiSamping('', '');
    Rangka.pasang(wadah, rangkaDaftar(6, ['88%', '70%', '82%', '64%']));   // bentuk asli diingat (bagian 262)
    /* PAKET 450.5: papan hari ini dan kotak angka ikut berangka — dulu keduanya dikosongkan selama memuat lalu
       mendorong daftar di bawahnya (636 → 936 px di PC, 756 → 1.374 px di HP). Syaratnya sama dengan daftarnya
       (tanpa simpanan rentang itu), jadi papan yang sudah berisi tidak tertutup saat layar menyegarkan diri.
       Hanya untuk pilihan yang memang menampilkannya: papan = lintas cabang, Semua cabang, Hari ini; kotak
       angka = lintas cabang. Selebihnya wadahnya tetap kosong. */
    if (lintas && par.cabang === '*' && hariIni) Rangka.pasang($('#papanShift'), rangkaDaftar(4));
    if (lintas) Rangka.pasang($('#ringkasShift'), RANGKA_KOTAK_SHIFT);
  }
  try {
    await denganSimpananLap(wadah, 'daftar_shift', par,
      () => API.daftarShift({ dari: par.dari, sampai: par.sampai, ...(lintas ? { cabang: par.cabang } : {}) }), (d, segar) => {
    /* Pengajuan koreksi shift milik pengaju (bagian 540) — di bawah kartu daftar, sebelum
       jalan keluar "tidak ada shift": pengajuannya tetap terbaca walau rentangnya kosong. */
    const ps = $('#pengajuanShiftSaya');
    if (ps) ps.innerHTML = Admin.kartuPengajuanSaya(d.pengajuan_saya, { id: 'kartuPengajuanShift', apa: 'Koreksi shift', kolom: 'Shift' });
    /* Kolom Cabang hanya bila yang tampil bisa lebih dari satu cabang. */
    const kolCabang = lintas && par.cabang === '*';
    const rows = d.shift || [];
    barisShiftTampil = rows;
    /* Keduanya di LUAR wadah yang ditandai basi, jadi tandanya dibawa sendiri (bagian 546). */
    const lama = segar ? '' : '<p class="petunjuk sh-lama">Angka tersimpan, belum diperbarui.</p>';
    isiSamping(kolCabang && hariIni && d.boleh_semua ? lama + htmlPapanShift(rows, segar) : '',
      lintas && rows.length ? lama + petakAngka(angkaShiftLayar(d), 'petak-4 petak-rapat') : '');
    if (!rows.length) {
      wadah.innerHTML = '<p style="color:var(--teks-redup)">Tidak ada shift pada rentang ini.</p>';
      return;
    }
    wadah.innerHTML = `<div class="sh-lebar"><div class="gulir-x"><table>
      <tr>${kolCabang ? '<th>Cabang</th>' : ''}<th>Shift</th><th>Kasir</th><th>Buka</th><th>Tutup</th>
          <th class="angka">Nota</th><th class="angka">Penjualan</th><th class="angka">Selisih kas</th></tr>
      ${rows.map(r => `<tr class="baris-klik" ${atributBukaShift(r)}>
        ${kolCabang ? `<td>${esc(r.cabang)}</td>` : ''}
        <td>${esc(r.id_shift)}</td>
        <td>${kasirTampil(r)}</td>
        <td>${esc(waktuTampil(r.buka).substring(0, 14))}</td>
        <td>${r.tutup ? esc(waktuTampil(r.tutup).substring(0, 14)) + (r.setoran ? selaPil() : '') + lencanaSetoran(r.setoran) : '<span class="lencana hijau">berjalan</span>'}</td>
        <td class="angka">${r.tutup ? r.jumlah_nota : '—'}</td>
        <td class="angka">${r.tutup ? rp(r.total_penjualan) : '—'}</td>
        <td class="angka">${r.tutup
          ? `<span class="${Math.abs(r.selisih) >= 1 ? 'bahaya' : ''}">${rp(r.selisih)}</span>` : '—'}</td>
      </tr>`).join('')}</table></div></div>
      <div class="sh-hp">${rows.map(r => kartuShiftHp(r, kolCabang, !d.boleh_semua)).join('')}</div>
      <p class="petunjuk" style="margin:12px 0 0">${d.boleh_semua ? '' : 'Anda hanya melihat shift Anda sendiri. '}Ketuk satu shift untuk membuka laporannya.</p>`;
    }, sah);
  } catch (e) { if (sah()) isiSamping('', ''); if (sah()) wadah.innerHTML = `<div class="pesan galat">${esc(e.message)}</div>`; }
}

const judulShift = (s) => s && s.buka ? (s.nama || s.id_user || 'Shift') + ' · ' + tglTampil(String(s.buka).substring(0, 10)) : 'Laporan shift';
/** Angka kas dari baris daftar (bagian 546), tampil seketika selagi rinciannya dimuat. */
function kasAwalShift(r) {
  if (!r || !r.tutup) return '';
  const b = (l, v, besar) => `<div class="total-baris${besar ? ' besar' : ''}"><span>${l}</span><span>${rp(v)}</span></div>`;
  return `<p class="petunjuk">Rincian sedang dimuat…</p><div class="kartu" style="background:var(--bg)">${
    b('Kas awal laci', r.kas_awal)}${b('Kas sistem saat tutup', r.kas_sistem, 1)}${b('Kas fisik dihitung', r.kas_fisik)}${b('Selisih saat tutup', r.selisih, 1)}</div>`;
}
let _tiketLapShift = 0;
/* `dariDaftar`: hanya ketukan baris yang memajang angka awal — sesudah koreksi, angka barisnya masih yang lama. */
async function bukaLaporanShift(idShift, cabang, dariDaftar) {
  const tiket = ++_tiketLapShift;
  const br = barisShiftTampil.find(r => r.id_shift === idShift && (!cabang || !r.cabang || r.cabang === cabang));
  $('#lapShiftJudul').textContent = judulShift(br);
  $('#lapShiftAwal').innerHTML = dariDaftar ? kasAwalShift(br) : '';
  Rangka.pasang($('#lapShiftIsi'), rangkaLapShift(), 'lapShiftIsi', { sekali: true, tanpaLayar: true });   // bagian 262, 470
  $('#tiraiLapShift').classList.add('tampil');
  try {
    /* Cabang barisnya ikut (bagian 274): shift cabang lain tidak ada di
       sheet cabang sesi. Kosong = cabang sesi, seperti dulu. */
    const d = await API.laporanShift({ id_shift: idShift, ...(cabang ? { cabang } : {}) });
    if (tiket !== _tiketLapShift) return;   // jendelanya sudah dipakai shift lain
    $('#lapShiftAwal').innerHTML = '';
    $('#lapShiftJudul').textContent = judulShift(d.shift);
    /* draf: koreksi yang dikumpulkan sebelum disimpan sekaligus (bagian 464). */
    lapShiftKini = { d, idShift, cabang, draf: { kas: null, nota: {}, alasan: '' } };
    const k = d.kas, p = d.penjualan;
    const baris = (label, nilai, tebal) => `<div class="total-baris${tebal ? ' besar' : ''}">
      <span>${esc(label)}</span><span>${nilai}</span></div>`;
    /* Angka yang belum ada ditulis "—", bukan Rp 0. Nol itu angka, dan angka
       yang salah lebih buruk daripada tanda hubung: "selisih kas Rp 0" pada
       shift yang belum ditutup terbaca sebagai "sudah cocok". */
    const rpAtau = (v) => (v === null || v === undefined) ? '—' : rp(v);
    /* Kas keluar ditulis minus, merah penuh (bagian 260). Komentar ini dulu
       tertulis DI DALAM template di bawah dan ikut tergambar sebagai teks
       (bagian 388). */

    $('#lapShiftIsi').innerHTML = `
      ${d.berjalan ? '<div class="pesan info">Shift ini masih berjalan — angkanya berjalan juga, ' +
        'dan dihitung dengan rumus yang sama persis dengan saat nanti ditutup.</div>' : ''}
      <p class="petunjuk">Kasir ${kasirTampil(d.shift)} · perangkat ${esc(d.shift.perangkat || '—')}<br>
        Buka ${esc(waktuTampil(d.shift.buka))}${d.shift.tutup ? ' · tutup ' + esc(waktuTampil(d.shift.tutup)) : ''}<br>
        Kode ${esc(idShift)}</p>

      <div class="kartu" style="background:var(--bg)">
        ${baris('Kas awal laci', rp(k.awal))}
        ${baris('Penerimaan tunai', rp(k.tunai_masuk))}
        ${baris('Kas keluar (di luar penjualan)', rp(-(+k.kas_keluar || 0)))}
        ${baris('Kas sistem', rp(k.sistem), true)}
        ${baris('Kas fisik dihitung', rpAtau(k.fisik))}
        ${baris('Selisih', rpAtau(k.selisih), true)}
        ${/* Paket 2 butir 2.6 B11: selisih kas → jurnal shift ini (sumber SHIFT, uuid_dokumen = id shift). */
          Number(k.selisih) ? '<p style="margin:10px 0 0">' + tombolJurnalDok(atributJurnalDokumen(idShift, 'selisih shift ' + idShift), 'Buka jurnal selisih') + '</p>' : ''}
      </div>
      ${d.koreksi_menunggu
        /* bagian 443/464: satu pengajuan per shift; selama menunggu, semua
           tombol koreksi diganti keterangan ini. */
        ? `<div class="pesan info" style="margin-top:12px">Koreksi shift ini sudah diajukan (${esc(d.koreksi_menunggu.ringkas)})
            dan menunggu pengesahan Owner. Koreksi berikutnya bisa dibuat sesudah diputuskan. Bila menyentuh tunai atau
            kas fisik, setoran shift ini ditahan sampai diputuskan.</div>`
        : d.boleh_koreksi ? formKoreksiKasShift(idShift, cabang, k) : ''}

      <h4 style="margin:16px 0 6px">Per metode bayar</h4>
      ${d.per_metode.length ? `<div class="gulir-x"><table>
        <tr><th>Metode</th><th class="angka">Diterima</th><th class="angka">MDR</th><th class="angka">Netto</th></tr>
        ${d.per_metode.map(m => `<tr><td>${esc(labelMetode(m.metode))}</td>
          <td class="angka">${rp(m.jumlah)}</td><td class="angka">${rp(m.mdr)}</td>
          <td class="angka">${rp(m.netto)}</td></tr>`).join('')}</table></div>`
        : '<p class="petunjuk">Belum ada pembayaran.</p>'}

      <h4 style="margin:16px 0 6px">Nota
        <span class="petunjuk" style="font-weight:400">· ${p.jumlah_nota} aktif${
          p.jumlah_void ? ', ' + p.jumlah_void + ' void' : ''} · ${rp(p.total)}</span></h4>
      ${d.internal && d.internal.jumlah ? `<p class="petunjuk" id="shiftInternal" style="margin:0 0 8px">Kiriman internal (bukan penjualan):
        ${d.internal.jumlah} dokumen · ${esc(qtyTeks(d.internal.qty))} barang${d.internal.nilai !== undefined ? ' · modal ' + rp(d.internal.nilai) : ''}</p>` : ''}
      ${d.nota.length ? `<div class="gulir-x"><table>
        <tr><th>No Nota</th><th>Jam</th><th>Metode</th><th class="angka">Total</th><th>Status</th>${d.boleh_koreksi_bayar ? '<th></th>' : ''}</tr>
        ${d.nota.map(n => `<tr ${atributBukaNota(cabang || APP_STATE.cabang, n.uuid)}><td>${esc(n.no_nota)}</td><td>${esc(n.jam)}</td>
          <td>${esc(labelMetodeGabung(n.metode))}</td><td class="angka">${n.status === 'INTERNAL' ? '—' : rp(n.total)}</td>
          <td>${n.status === 'AKTIF' ? '<span class="lencana hijau">aktif</span>'
            : n.status === 'INTERNAL' ? '<span class="lencana">kiriman internal</span>'
            : `<span class="lencana merah">void</span> <span class="petunjuk">${esc(n.alasan_batal)}</span>`}</td>
          ${d.boleh_koreksi_bayar ? `<td data-aksi-nota="${esc(n.uuid)}">${d.koreksi_menunggu ? '' : aksiKoreksiBayar(n, false)}</td>` : ''}
        </tr>`).join('')}</table></div>
        <div id="wadahKoreksiBayar"></div>` : '<p class="petunjuk">Belum ada nota.</p>'}
      <div id="wadahDrafKoreksi"></div>

      <h4 style="margin:16px 0 6px">Poin &amp; omzet petugas</h4>
      ${d.petugas.length ? `<div class="gulir-x"><table>
        <tr><th class="angka sempit">#</th><th>Petugas</th><th class="angka">Poin</th><th class="angka">Omzet</th></tr>
        ${Peringkat.nomori(d.petugas).map(x => `<tr><td class="angka sempit"><strong>${x._peringkat}</strong></td><td>${orangPetugas(x.kode, esc(x.nama))}</td>
          <td class="angka">${x.poin}</td><td class="angka">${rp(x.omzet)}</td></tr>`).join('')}</table></div>`
        : '<p class="petunjuk">Belum ada klaim petugas di shift ini.</p>'}`;
  } catch (e) {
    if (tiket !== _tiketLapShift) return;
    /* Angka kas dari daftar tetap ada; kalimat "sedang dimuat" diganti sebab gagalnya. */
    $('#lapShiftAwal .petunjuk')?.remove();
    $('#lapShiftIsi').innerHTML = `<div class="pesan galat">${esc(e.message)}</div>`;
  }
}

/* Koreksi kas fisik shift yang sudah ditutup (bagian 387). Tombolnya hanya
   dikirim server untuk Owner & Head Admin (shift·ubah) selama setorannya belum
   diterima; formnya terlipat sampai tombolnya ditekan, supaya laporan yang
   dibuka untuk dibaca tidak terlihat seperti formulir. Sejak bagian 464 form
   ini hanya MENAMBAH ke daftar koreksi; yang menyimpan kartu daftarnya. */
function formKoreksiKasShift(idShift, cabang, k) {
  return `<div style="margin-top:12px">
    <button class="tombol" type="button" data-koreksi-kas-buka="1">Koreksi kas fisik</button>
    <div class="kartu sembunyi" id="kartuKoreksiKas" style="background:var(--bg);margin-top:8px"
         data-shift="${esc(idShift)}" data-cabang="${esc(cabang || '')}"
         data-lama="${+k.fisik || 0}" data-sistem="${+(k.sistem_tutup ?? k.sistem) || 0}">
      <p class="petunjuk">Untuk salah ketik uang laci saat tutup shift. Kas sistem tidak berubah;
        selisih dan jurnalnya ikut dibetulkan. Hanya selama setorannya belum diterima.
        Selisih dihitung dari kas sistem saat tutup: ${rp(k.sistem_tutup ?? k.sistem)}.</p>
      <label>Kas fisik yang benar
        <input type="text" class="uang" id="koreksiKasFisik" autocomplete="off" placeholder="${esc(ribuan(+k.fisik || 0))}"></label>
      <div class="pesan galat rapat sembunyi" id="pesanKoreksiKas"></div>
      <div class="aksi-baris aksi-koreksi">
        <button class="tombol utama" type="button" id="btnKoreksiKas">${ikonTambahDaftar()}<span>Tambahkan ke daftar</span></button>
      </div>
    </div>
  </div>`;
}

function ikonTambahDaftar() {
  return `<svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">${IKON.tambah}</svg>`;
}

/* KOREKSI PEMBAYARAN NOTA (bagian 446). Kasir salah memilih cara bayar — BCA
   padahal BNI, transfer padahal tunai. Yang diganti hanya baris pembayarannya;
   totalnya tetap. Server yang memutuskan boleh tidaknya (shift·ubah, setoran,
   periode); layar hanya menawarkan. Formnya sebaris di laporan ini, bukan
   modal kedua di atas jendela laporan. */
let lapShiftKini = null;

function aksiKoreksiBayar(n, diDaftar) {
  if (n.status !== 'AKTIF') return '';
  if (diDaftar) return '<span class="lencana">di daftar</span>';
  if ((n.bayar || []).some((b) => b.metode === 'piutang') || !(n.bayar || []).length) return '';
  return `<button class="tombol kecil" type="button" data-koreksi-bayar="${esc(n.uuid)}" title="Koreksi pembayaran nota ${esc(n.no_nota)}">` +
    `<svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">${IKON.ubah}</svg><span>Koreksi</span></button>`;
}

/** Satu baris isian: pilihan cara bayar + jumlah. */
function barisKoreksiBayar(pilihan, metode, jumlah) {
  return `<div class="saring-baris" data-baris-bayar="1">
    <label class="kendali-tetap">Cara bayar
      <select data-bayar-metode="1">${metode ? '' : '<option value="" selected>— pilih —</option>'}${pilihan.map((m) =>
        `<option value="${esc(m)}"${m === metode ? ' selected' : ''}>${esc(labelMetode(m))}</option>`).join('')}</select></label>
    <label class="kendali-tetap">Jumlah
      <input type="text" class="uang" data-bayar-jumlah="1" autocomplete="off" value="${jumlah ? esc(ribuan(jumlah)) : ''}"></label>
  </div>`;
}

/* Batas bagian TUNAI disebut hanya bila berlaku, dengan sebabnya (bagian 467).
   boleh_koreksi = tunai boleh dikoreksi; form ini hanya tampil untuk yang
   berizin, jadi shift tutup + tidak boleh = setorannya sudah diterima. */
function kalimatBatasTunai(d) {
  if (d.boleh_koreksi) return '';
  return d.berjalan ? ' Shift masih berjalan — bagian tunai dikoreksi sesudah shift ditutup.'
    : ' Setoran sudah diterima — bagian tunai tidak bisa dikoreksi lagi.';
}

function formKoreksiBayar(uuid) {
  const L = lapShiftKini; if (!L) return;
  const n = L.d.nota.find((x) => x.uuid === uuid); if (!n) return;
  /* Metode lama yang kini tidak ditawarkan tetap bisa dipertahankan. */
  const pilihan = [...new Set([...(L.d.metode_tersedia || []), ...n.bayar.map((b) => b.metode)])];
  const total = n.bayar.reduce((a, b) => a + (+b.jumlah || 0), 0);
  const w = $('#wadahKoreksiBayar');
  w.innerHTML = `<div class="kartu" id="kartuKoreksiBayar" style="background:var(--bg);margin-top:8px"
      data-uuid="${esc(uuid)}" data-total="${total}">
    <h4 style="margin:0 0 6px">Koreksi pembayaran · ${esc(n.no_nota)}</h4>
    <p class="petunjuk">Sekarang: ${esc(n.bayar.map((b) => labelMetode(b.metode) + ' ' + ribuan(b.jumlah)).join(' + '))}.
      Ganti cara bayarnya; jumlahnya harus tetap ${rp(total)}. Barang, stok, dan poin tidak berubah.${esc(kalimatBatasTunai(L.d))}</p>
    <div id="barisKoreksiBayar">${n.bayar.map((b) => barisKoreksiBayar(pilihan, b.metode, b.jumlah)).join('')}</div>
    <button class="tombol kecil" type="button" data-koreksi-bayar-tambah="1">
      <svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">${IKON.tambah}</svg><span>Tambah baris</span></button>
    <div class="pesan galat rapat sembunyi" id="pesanKoreksiBayar"></div>
    <div class="aksi-baris aksi-koreksi">
      <button class="tombol" type="button" data-koreksi-bayar-batal="1"><svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">${IKON.batal}</svg><span>Batal</span></button>
      <button class="tombol utama" type="button" id="btnKoreksiBayar">${ikonTambahDaftar()}<span>Tambahkan ke daftar</span></button>
    </div>
  </div>`;
  w._pilihan = pilihan;
  w.scrollIntoView({ block: 'nearest' });
  w.querySelector('[data-bayar-metode]')?.focus();
}

/** Form nota → daftar koreksi (bagian 464). Belum ada yang dikirim. */
function tambahKoreksiBayar() {
  const kartu = $('#kartuKoreksiBayar'), L = lapShiftKini;
  const pesan = $('#pesanKoreksiBayar');
  const salah = (t) => { pesan.textContent = t; pesan.classList.remove('sembunyi'); };
  pesan.classList.add('sembunyi');
  const n = L.d.nota.find((x) => x.uuid === kartu.dataset.uuid);
  const total = Number(kartu.dataset.total) || 0;
  const semua = [...kartu.querySelectorAll('[data-baris-bayar]')].map((b) => ({
    metode: b.querySelector('[data-bayar-metode]').value,
    jumlah: angkaDari(b.querySelector('[data-bayar-jumlah]').value)
  }));
  /* Baris baru tidak berbawaan Tunai — orang wajib memilih (§207). */
  if (semua.some((b) => b.jumlah > 0 && !b.metode)) return salah('Pilih cara bayar di setiap baris.');
  const bayar = semua.filter((b) => b.jumlah > 0);
  if (!bayar.length) return salah('Isi minimal satu baris pembayaran.');
  const jml = bayar.reduce((a, b) => a + b.jumlah, 0);
  if (jml !== total) return salah('Jumlahnya harus ' + ribuan(total) + ' (sekarang ' + ribuan(jml) + ').');
  /* Sama dengan yang tercatat (digabung per cara bayar) = tidak ada yang dikoreksi. */
  const per = (rows) => rows.reduce((a, b) => (a[b.metode] = (a[b.metode] || 0) + (+b.jumlah || 0), a), {});
  const lama = per(n.bayar), baru = per(bayar);
  if (Object.keys(lama).length === Object.keys(baru).length && Object.keys(baru).every((m) => lama[m] === baru[m])) {
    return salah('Pembayarannya sama dengan yang tercatat.');
  }
  L.draf.nota[n.uuid] = bayar;
  $('#wadahKoreksiBayar').innerHTML = '';
  const td = $(`#lapShiftIsi [data-aksi-nota="${CSS.escape(n.uuid)}"]`);
  if (td) td.innerHTML = aksiKoreksiBayar(n, true);
  gambarDrafKoreksi();
}

/** Form kas fisik → daftar koreksi (bagian 464). Belum ada yang dikirim. */
function tambahKoreksiKas() {
  const kartu = $('#kartuKoreksiKas');
  const pesan = $('#pesanKoreksiKas');
  const salah = (t) => { pesan.textContent = t; pesan.classList.remove('sembunyi'); };
  pesan.classList.add('sembunyi');
  const teks = String($('#koreksiKasFisik').value || '').trim();
  const baru = angkaDari(teks);
  const lama = Number(kartu.dataset.lama) || 0;
  if (teks === '' || !(baru >= 0)) return salah('Isi kas fisik yang benar.');
  if (baru === lama) return salah('Angkanya sama dengan yang tercatat.');
  lapShiftKini.draf.kas = baru;
  $('#koreksiKasFisik').value = '';
  kartu.classList.add('sembunyi');
  $('#lapShiftIsi [data-koreksi-kas-buka]')?.classList.remove('sembunyi');
  gambarDrafKoreksi();
}

/* Rumus server (apiKoreksiShift): kas sistem saat tutup + perubahan tunai;
   kas fisik = yang dikoreksi atau yang tercatat. */
function hitungDrafKoreksi(L) {
  const { d, draf } = L, k = d.kas;
  const tunai = (rows) => rows.filter((b) => b.metode === 'tunai').reduce((a, b) => a + (+b.jumlah || 0), 0);
  const geser = Object.keys(draf.nota).reduce((a, u) => {
    const n = d.nota.find((x) => x.uuid === u);
    return a + tunai(draf.nota[u]) - tunai(n ? n.bayar : []);
  }, 0);
  const sistemLama = +(k.sistem_tutup ?? k.sistem) || 0, fisikLama = +k.fisik || 0;
  const sistemBaru = sistemLama + geser, fisikBaru = draf.kas ?? fisikLama;
  return { sistemLama, sistemBaru, selisihLama: fisikLama - sistemLama, selisihBaru: fisikBaru - sistemBaru };
}

/** Butir daftar: [label, sebelum, sesudah, atribut tombol Buang]. */
function butirDrafKoreksi(L) {
  const { d, draf } = L;
  const teks = (rows) => rows.map((b) => labelMetode(b.metode) + ' ' + ribuan(b.jumlah)).join(' + ');
  const butir = draf.kas !== null ? [['Kas fisik', rpTeks(+d.kas.fisik || 0), rpTeks(draf.kas), 'data-draf-buang-kas="1"']] : [];
  Object.keys(draf.nota).forEach((u) => {
    const n = d.nota.find((x) => x.uuid === u);
    butir.push(['Nota ' + n.no_nota, teks(n.bayar), teks(draf.nota[u]), `data-draf-buang-nota="${esc(u)}"`]);
  });
  return butir;
}

/* Kartu "Koreksi yang akan disimpan" (bagian 464): satu alasan, satu tombol —
   semua koreksi shift ini disimpan sekali dan disahkan Owner sekali. */
function gambarDrafKoreksi() {
  const L = lapShiftKini, w = $('#wadahDrafKoreksi');
  if (!L || !w) return;
  const a = $('#koreksiAlasan');
  if (a) L.draf.alasan = a.value;
  const butir = butirDrafKoreksi(L);
  if (!butir.length) { w.innerHTML = ''; return; }
  const h = hitungDrafKoreksi(L);
  const owner = String(APP_STATE.user?.peran || '') === 'OWNER';
  w.innerHTML = `<div class="kartu" id="kartuDrafKoreksi" style="background:var(--bg);margin-top:16px">
    <h4 style="margin:0 0 6px">Koreksi yang akan disimpan · ${butir.length}</h4>
    <p class="petunjuk">${owner ? 'Disimpan sekaligus.' : 'Disimpan sekaligus dan disahkan Owner sekali.'} Belum ada yang berubah sampai disimpan.</p>
    <div class="gulir-x"><table>
      <tr><th>Yang dikoreksi</th><th>Sebelum</th><th>Sesudah</th><th></th></tr>
      ${butir.map(([label, lama, baru, attr]) => `<tr><td>${esc(label)}</td><td>${esc(lama)}</td><td>${esc(baru)}</td>
        <td><button class="tombol kecil" type="button" title="Buang dari daftar" ${attr}><svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">${IKON.hapus}</svg><span>Buang</span></button></td></tr>`).join('')}
    </table></div>
    ${L.d.berjalan ? '' : `<p class="petunjuk">Kas sistem ${rp(h.sistemLama)} → <strong>${rp(h.sistemBaru)}</strong> ·
      selisih ${rp(h.selisihLama)} → <strong>${rp(h.selisihBaru)}</strong></p>`}
    <label>Alasan
      <input type="text" id="koreksiAlasan" autocomplete="off" placeholder="mis. kasir salah pilih bank" value="${esc(L.draf.alasan)}"></label>
    <div class="pesan galat rapat sembunyi" id="pesanDrafKoreksi"></div>
    <div class="aksi-baris aksi-koreksi"><button class="tombol utama" type="button" id="btnSimpanKoreksi"><svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">${IKON.setujui}</svg><span>${owner ? 'Simpan' : 'Ajukan ke Owner'} (${butir.length} koreksi)</span></button></div>
  </div>`;
}

function buangDrafKoreksi(uuid) {
  const L = lapShiftKini;
  if (uuid === null) L.draf.kas = null;
  else {
    delete L.draf.nota[uuid];
    const n = L.d.nota.find((x) => x.uuid === uuid);
    const td = $(`#lapShiftIsi [data-aksi-nota="${CSS.escape(uuid)}"]`);
    if (td && n) td.innerHTML = aksiKoreksiBayar(n, false);
  }
  gambarDrafKoreksi();
}

async function simpanDrafKoreksi(btn) {
  const L = lapShiftKini;
  const pesan = $('#pesanDrafKoreksi');
  const salah = (t) => { pesan.textContent = t; pesan.classList.remove('sembunyi'); };
  pesan.classList.add('sembunyi');
  const alasan = String($('#koreksiAlasan').value || '').trim();
  if (alasan.length < 5) return salah('Alasan minimal 5 huruf.');
  const butir = butirDrafKoreksi(L), h = hitungDrafKoreksi(L);
  const owner = String(APP_STATE.user?.peran || '') === 'OWNER';
  if (!(await Admin.tanya(owner ? `Simpan ${butir.length} koreksi shift ini?` : `Ajukan ${butir.length} koreksi ke Owner?`,
        `<p class="petunjuk">${esc(L.idShift)}</p>
         ${butir.map(([label, lama, baru]) => `<p class="petunjuk">${esc(label)}: ${esc(lama)} → <strong>${esc(baru)}</strong></p>`).join('')}
         ${L.d.berjalan ? '' : `<p class="petunjuk">Selisih ${rp(h.selisihLama)} → <strong>${rp(h.selisihBaru)}</strong></p>`}
         <p class="petunjuk">${owner ? 'Jurnal pembayaran dan selisih kasnya ikut dibetulkan sekaligus.'
           : 'Semua koreksi ini <strong>disahkan Owner</strong> sekaligus — belum ada yang berubah sampai Owner menyetujuinya. Bila menyentuh tunai atau kas fisik, setoran shift ini ditahan sampai diputuskan.'}</p>`,
        { ya: owner ? 'Simpan koreksi' : 'Ajukan ke Owner' }))) return;
  btn.disabled = true;   // terkunci selama memproses (bagian 261)
  try {
    const r = await API.koreksiShift({ id_shift: L.idShift, alasan, ...(L.cabang ? { cabang: L.cabang } : {}),
      ...(L.draf.kas !== null ? { kas_fisik: L.draf.kas } : {}),
      nota: Object.keys(L.draf.nota).map((u) => ({ uuid: u, bayar: L.draf.nota[u] })) });
    Admin.toast(r.menunggu ? 'Koreksi diajukan — menunggu pengesahan Owner.'
      : 'Koreksi shift disimpan' + (r.no_jurnal ? ' · ' + r.no_jurnal : '') + '.', 'sukses');
    /* Kas fisik ke/dari 0 mengubah daftar Setoran, jadi lencana dihitung ulang (bagian 401). */
    document.dispatchEvent(new CustomEvent('possk:segarkan-lencana', { detail: { segar: true } }));
    await bukaLaporanShift(L.idShift, L.cabang);
    muatDaftarShift();
  } catch (e) { salah(e.message); btn.disabled = false; }
}

/* PAKET 465.1e: shift tersimpan membawa PEMILIKNYA. Dulu hanya id: kasir kedua yang masuk offline di tablet yang sama
   berjualan ke shift kasir pertama. Bentuk lama (teks id saja, sebelum v1.450) masih diterima sekali — ia ditulis
   ulang begitu periksaShift tersambung. */
const simpanShift = (id) => DB.kvSet('id_shift', id
  ? { id, id_user: String(APP_STATE.user?.id_user || ''), cabang: String(APP_STATE.cabang || '') } : null);
async function bacaShiftTersimpan(idUser, cabang) {
  const s = await DB.kvGet('id_shift', null);
  if (!s || typeof s !== 'object') return s || null;
  return String(s.id_user) === String(idUser || '') && String(s.cabang) === String(cabang || '') ? s.id : null;
}

/** PAKET 465.1c: nota yang belum masuk pembukuan, sesudah dicoba kirim lebih dulu bila tersambung. */
async function notaBelumMasuk() {
  /* Paling lama 20 detik: jaringan yang tersendat tidak boleh menahan orang yang mau tutup shift atau keluar. */
  if (API.online) {
    try { await Promise.race([Sync.kirimTuntas(), new Promise((r) => setTimeout(r, 20000))]); }
    catch (e) { /* hitungannya tetap dibaca di bawah */ }
  }
  const nota = (d) => d.filter((o) => o.jenis === 'penjualan').length;
  return { menunggu: nota(await DB.outboxAntri('PENDING')), ditolak: (await DB.outboxDitolak()).length };
}
const teksNotaBelumMasuk = (n) => [n.menunggu ? `${n.menunggu} nota belum terkirim` : '', n.ditolak ? `${n.ditolak} nota ditolak server` : '']
  .filter(Boolean).join(' dan ');

async function periksaShift() {
  /* Daftar riwayat DULU, tanpa menunggu shift_aktif (bagian 500): ia tidak
     memakai jawabannya, dan di toko penantian itu ±3,6 dtk — simpanan daftar
     yang sudah ada baru tergambar sesudahnya. */
  muatDaftarShift();
  try {
    const d = await API.shiftAktif();
    APP_STATE.idShift = d.aktif ? d.id_shift : null;
    APP_STATE.infoShift = d.aktif ? { id: d.id_shift, buka: d.buka, kas_awal: d.kas_awal } : null;
    await simpanShift(APP_STATE.idShift);
  } catch (e) {
    /* offline: pakai shift terakhir — hanya milik kasir dan cabang ini (465.1e) */
    APP_STATE.idShift = await bacaShiftTersimpan(APP_STATE.user?.id_user, APP_STATE.cabang);
  }
  /* Ringkasan shift yang sudah ditutup dibuang begitu ada shift AKTIF lagi.
     Kalau tidak, shift yang ditutup dari perangkat lain akan membuat layar ini
     menayangkan kembali selisih kas KEMARIN dengan judul "Shift terakhir
     ditutup" — angka yang justru dipakai saat serah terima laci. */
  if (APP_STATE.idShift) APP_STATE.hasilTutupShift = null;
  gambarKeadaanShift();
}

/**
 * Gambar ulang layar Shift dari APP_STATE — TANPA bertanya ke server.
 *
 * Dipisah dari periksaShift() supaya bisa dipanggil pada saat keadaannya sudah
 * kita ketahui pasti, bukan hanya sesudah jawaban server tiba. Sebelum dipisah
 * ada jendela selebar satu permintaan penuh sesudah shift ditutup: modalnya
 * sudah tertutup, tapi layar di belakangnya masih menawarkan tombol "Tutup
 * shift" untuk shift yang barusan ditutup — dan tombol itu masih bisa dipencet.
 */
/** "Aktif · sejak 08:11 · sudah 3 jam 20 mnt · kas awal Rp0" (bagian 546). Tanpa
 *  keterangan dari server (offline), kode shiftnya yang ditulis seperti dulu. */
function statusShiftAktif(info) {
  const aktif = '<span class="lencana hijau">Aktif</span>', jam = info && jamShift(info.buka);
  if (!info || info.id !== APP_STATE.idShift || !jam) return `${aktif} <code>${esc(APP_STATE.idShift)}</code>`;
  const m = Math.floor((Date.now() - new Date(String(info.buka).substring(0, 19).replace(' ', 'T')).getTime()) / 60000);
  const lama = m >= 1 && m < 2880 ? 'sudah ' + [m >= 60 ? Math.floor(m / 60) + ' jam' : '', m % 60 ? m % 60 + ' mnt' : ''].filter(Boolean).join(' ') + ' · ' : '';
  return `<div class="sh-status">${aktif}<strong>sejak ${esc(String(info.buka).substring(0, 10) === tanggalLokal() ? jam : waktuTampil(info.buka).substring(0, 14))}</strong><span class="petunjuk">${lama}kas awal ${rp(+info.kas_awal || 0)}</span></div>`;
}

function gambarKeadaanShift() {
  const perluBuka = !APP_STATE.idShift;
  /* Mode lihat (bagian 257): kartunya tetap tergambar apa adanya, isiannya
     dan kedua tombolnya dikunci; peringatan "shift belum dibuka" di keranjang
     diganti pita — pengawas memang tidak pernah membuka shift. */
  const lihat = modeLihat();
  ['#pitaLihatKasir', '#pitaLihatShift'].forEach((q) => { const e = $(q); if (e) e.hidden = !lihat; });
  /* Tutup shift TIDAK dikunci: shift lama milik akun ini tetap harus bisa ditutup. */
  ['#inpKasAwal', '#btnBukaShift'].forEach((q) => { const e = $(q); if (e) e.disabled = lihat; });
  /* Lencana "Shift belum dibuka" di bilah atas DICABUT 10 Sep 2026 (pemilik):
     pagarnya sudah ada di layar bayar dan di logout, dan pergantian shift
     selalu lewat logout. Yang tersisa adalah pagar di panel keranjang — di
     ujung layar yang dibaca kasir saat pembeli sudah menyodorkan uang — dan
     kartu Shift itu sendiri. */
  $('#pesanShiftKasir')?.classList.toggle('sembunyi', !perluBuka || lihat);
  /* Tombol yang tidak relevan pada state saat ini disembunyikan, bukan cuma
     diblokir saat diklik — supaya kasir tidak perlu menebak tombol mana yang
     "beneran aktif" saat keduanya sama-sama terlihat bisa dipencet. */
  $('#grupKasAwal').classList.toggle('sembunyi', !perluBuka);
  $('#btnBukaShift').classList.toggle('sembunyi', !perluBuka);
  $('#btnTutupShift').classList.toggle('sembunyi', perluBuka);
  const h = APP_STATE.hasilTutupShift;
  $('#infoShift').innerHTML = (APP_STATE.idShift
    ? statusShiftAktif(APP_STATE.infoShift)
    : '<span class="lencana kuning">Belum dibuka</span>')
    /* Ringkasan shift yang baru ditutup bertahan di layar sampai shift berikutnya
       dibuka — ini angka yang dipakai saat serah terima laci, dan ia tidak boleh
       hilang hanya karena notifikasinya sudah lewat. */
    + (!APP_STATE.idShift && h ? `
      <div class="pesan ${Math.abs(h.selisih) < 1 ? 'sukses' : 'galat'}" style="margin-top:12px">
        <strong>Shift terakhir ditutup</strong><br>
        Kas sistem ${rp(h.kas_sistem)} · fisik ${rp(h.kas_fisik)}<br>
        <strong>Selisih ${rp(h.selisih)}</strong><br>
        ${h.jumlah_nota} nota · omzet ${rp(h.total_penjualan)}
      </div>` : '');
}

/* ==================== Kas masuk / keluar ====================
 *
 * Uang laci yang bergerak DI LUAR penjualan: bayar ongkos kirim, beli galon,
 * setor ke bank. `apiSimpanKas` sudah ada di server sejak lama tapi tidak punya
 * satu pun pemanggil — jadi selama ini `kas_sistem` di tutup shift hanya
 * menghitung kas awal + penjualan tunai. Setiap pengeluaran nyata muncul sebagai
 * "selisih kas", lalu dibukukan otomatis jadi Beban/Pendapatan Lain-lain yang
 * tidak pernah terjadi. Layar ini yang menutup lubang itu.
 *
 * TIDAK lewat outbox — sama seperti buka/tutup shift, dan atas alasan yang sama:
 * catatan kas ikut memposting jurnal, dan jurnal tidak boleh disusun dari
 * keadaan perangkat yang belum tentu benar. Kalau internet mati, kasir mencatat
 * di kertas dan memasukkannya begitu tersambung — masih di shift yang sama.
 */


/**
 * Antrikan satu kejadian keluar-tanpa-tutup-shift.
 *
 * ANTREAN, bukan satu slot. Perangkat bisa offline berhari-hari, dan dua
 * kejadian sebelum sempat dilaporkan berarti yang pertama lenyap tanpa jejak —
 * padahal justru jejak itulah gunanya.
 *
 * `kunci` dibuat di sini dan ikut terkirim: kalau jawaban server hilang di
 * tengah jalan, catatannya tertahan dan dikirim lagi di login berikutnya. Tanpa
 * kunci, satu kejadian bisa tercatat dua kali di log_audit — sheet yang justru
 * tidak boleh dipalsukan.
 */
async function antrikanKeluarPaksa(extra) {
  const antre = await DB.kvGet('keluar_paksa', []);
  const daftar = Array.isArray(antre) ? antre : (antre && antre.id_shift ? [antre] : []);
  daftar.push(Object.assign({
    kunci: 'KP-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    id_shift: APP_STATE.idShift,
    /* APP_STATE.user, BUKAN APP_STATE.sesi — yang kedua tidak pernah ada, jadi
       pelakunya selalu tercatat kosong dan kolom id_user audit terisi oleh orang
       yang login BERIKUTNYA. Catatannya justru menuduh orang lain. */
    /* `id_user`, bukan `id`. Yang dikirim server saat login bernama `id_user`;
       `APP_STATE.user.id` tidak pernah ada, jadi pelakunya tercatat kosong —
       persis kegagalan yang komentar di atas ini klaim sudah diperbaiki. */
    id_user: APP_STATE.user?.id_user || '',
    cabang: APP_STATE.cabang || '',
    waktu: new Date().toISOString()
  }, extra || {}));
  await DB.kvSet('keluar_paksa', daftar.slice(-20));
}

/**
 * Laporkan keluar-paksa yang tertunda, lalu hapus yang berhasil.
 *
 * Dipanggil setelah login BERHASIL — kesempatan pertama perangkat ini punya sesi
 * yang sah lagi. Kegagalan diabaikan dengan sengaja: yang gagal tetap mengantre
 * untuk login berikutnya, dan yang jelas tidak boleh terjadi adalah kasir gagal
 * masuk gara-gara laporan ini.
 */
async function laporkanKeluarPaksa() {
  const antre = await DB.kvGet('keluar_paksa', []);
  const daftar = Array.isArray(antre) ? antre : (antre && antre.id_shift ? [antre] : []);
  if (!daftar.length) return;
  const sisa = [];
  for (const c of daftar) {
    if (!c || !c.id_shift) continue;
    try { await API.catatKeluarPaksa(c); }
    catch (e) { sisa.push(c); console.warn('Laporan keluar paksa ditunda:', e.message); }
  }
  await DB.kvSet('keluar_paksa', sisa);
}

/* ==================== LAPORAN ====================
 *
 * Dilengkapi v1.49 atas laporan pemilik: "menu Laporan kurang informatif,
 * sedikit sekali yang disajikan". Sebagiannya memang begitu — tapi `per_kasir`
 * dan `per_hari` sudah dikirim server sejak lama dan dibuang tanpa pernah
 * digambar. Menghitung sesuatu lalu membuangnya adalah biaya yang dibayar
 * setiap kali layar dibuka, tanpa satu pun manfaat.
 *
 * Perannya sengaja DIBEDAKAN dari Dashboard: Dashboard menjawab "bagaimana
 * keadaannya sekarang", Laporan menjawab "apa saja yang terjadi di rentang
 * tanggal ini" — rinci, bisa diurut, bisa diekspor dan dicetak. Kalau keduanya
 * menampilkan hal yang sama, yang bertambah cuma tempat untuk salah baca.
 */

/** Isi kolom tanggal dari tombol rentang cepat. */
/* ==================== LAYAR LAPORAN: PERIODE ====================
 *
 * Dirombak 10 Sep 2026 atas permintaan pemilik: "tools bar diperingkas,
 * opsi hari ini dan lain-lain dibuat dropdown, tombol Tampilkan dievaluasi".
 *
 * Hasil evaluasinya: tombol Tampilkan DIHAPUS. Ia ada karena dulu orang harus
 * mengisi dua tanggal lalu menekan sesuatu; dengan dropdown periode, memilih
 * "Bulan lalu" sudah menyebut rentangnya lengkap, dan menuntut satu tekanan
 * lagi hanya menambah langkah tanpa menambah informasi. Dashboard sudah
 * memakai pola yang sama sejak lama. Tanggal kustom pun memuat sendiri begitu
 * keduanya terisi dan urutannya masuk akal.
 */

/**
 * Rentang tanggal untuk satu pilihan dropdown periode; null untuk 'kustom'
 * (tanggalnya diketik, bukan dihitung). `kini` hanya untuk uji.
 */
/* v1.182: perhitungannya pindah ke pos.js (rentangPeriode) — satu sumber untuk
   Laporan, Shift, Diskon, Poin, Dashboard. Yang tinggal di sini cuma SETELAN
   tiap layar; hitungannya dikerjakan komponen Periode.

   Pembungkus `rentangPeriodeLaporan()` dibuang v1.187.0: sejak v1.182 tidak ada
   satu pun yang memanggilnya, dan nama lama yang dipertahankan "untuk
   pemanggilnya" ternyata tidak punya pemanggil sama sekali. */
const PERIODE_LAPORAN = { id: 'lapPeriode', dari: 'lapDari', sampai: 'lapSampai', kustom: 'lapKustom', nilai: 'hari', judul: 'Periode laporan' };
const PERIODE_SHIFT   = { id: 'shiftPeriode', dari: 'shiftDari', sampai: 'shiftSampai', nilai: 'hari', judul: 'Periode shift' };
const PERIODE_KEU     = { id: 'keuPeriodePilih', dari: 'keuPeriode', bulanan: true, nilai: 'bulan', label: 'Periode' };
const PERIODE_JRN     = { id: 'jrnPeriodePilih', dari: 'jrnPeriode', bulanan: true, nilai: 'bulan', label: 'Periode' };

/**
 * Terapkan pilihan periode: isi kedua tanggal (atau buka kolom kustom), lalu
 * muat. Satu-satunya jalan masuk dari dropdown maupun dari pembukaan layar.
 */
/* Periode Laporan yang DIMUAT — kalender yang ditutup tanpa rentang mengembalikan dropdown ke sini (ADR-0637). */
let periodeLaporanDimuat = PERIODE_LAPORAN.nilai;
function terapkanPeriodeLaporan(jenis) {
  /* Kustom… membuka kalender; rentangnya yang memuat (Periode.saatKustom di penyiapan Laporan). */
  if (jenis === 'kustom') {
    const kembali = periodeLaporanDimuat;
    Periode.terapkan(PERIODE_LAPORAN, 'kustom');
    Periode.bukaKalender(PERIODE_LAPORAN, () => { if (kembali !== 'kustom') Periode.terapkan(PERIODE_LAPORAN, kembali); });
    return;
  }
  periodeLaporanDimuat = jenis;
  Periode.terapkan(PERIODE_LAPORAN, jenis);
  return tampilkanLaporan();
}

/** Lencana selisih terhadap periode pembanding. Aturannya sama dengan dashboard. */
function selisihLaporan(kini, lalu) {
  const a = Number(kini) || 0, b = Number(lalu) || 0;
  if (b === 0) return a > 0 ? '<span class="delta baru">baru</span>' : '';
  const persen = (a - b) / Math.abs(b) * 100;
  if (Math.abs(persen) < 0.5) return '<span class="delta datar">tetap</span>';
  const naik = persen > 0;
  return `<span class="delta ${naik ? 'naik' : 'turun'}">${naik ? '▲' : '▼'} ${
    desimalTampil(Math.abs(persen), Math.abs(persen) >= 10 ? 0 : 1)}%</span>`;
}

/* ==================== LAYAR LAPORAN, BERTAB ====================
 *
 * Diminta pemilik 2 Sep 2026: riwayat transaksi lengkap, per shift, per
 * petugas, dan rincian void — "cari solusi supaya tidak berat, misal dengan
 * tab ketika masuk ke tab baru proses menampilan data".
 *
 * Itulah aturannya di sini: SATU tab, SATU panggilan, dan hanya saat tabnya
 * benar-benar dibuka. Menarik kelimanya sekaligus berarti orang yang cuma ingin
 * melihat omzet hari ini ikut menunggu empat ratus baris riwayat dibaca dari
 * sheet terbesar di sistem.
 *
 * Yang sudah ditarik DISIMPAN selama rentangnya tidak berubah: bolak-balik
 * antar tab tidak boleh menembak server lagi. Mengganti rentang membuang
 * semuanya — data satu rentang yang dipakai untuk rentang lain adalah angka
 * yang terlihat masuk akal dan sepenuhnya keliru.
 *
 * Cetak (v1.156) adalah pengecualian yang disengaja: ia menarik tab yang belum
 * pernah dibuka, karena dokumen A4-nya memuat kelima bagian.
 */
const LAP = { dari: '', sampai: '', cabang: '*', tab: 'ringkas', data: {}, urutPelanggan: 'bersih',
              produkSaring: { kategori: '', rincian: 'cabang', cari: '' } };

/* Satu tab, satu cara menariknya.
 *
 * `cabang` dititipkan lewat `par`, bukan dipatok di sini. Sampai v1.129.0 tab
 * Shift memaksa `cabang: '*'`, dan itu memang benar SELAMA belum ada
 * penyaringnya — tanpa itu `apiDaftarShift` hanya menjawab cabang sesi, tidak
 * seperti keempat tab lain yang menggabungkan semuanya. Sekarang nilainya
 * datang dari satu tempat untuk kelima tab; memaksanya di sini akan membuat
 * satu tab mengabaikan penyaring yang keempat tab lain patuhi. */
const LAP_TARIK = {
  ringkas: (par) => API.laporanPenjualan(par),
  nota:    (par) => API.laporanNota({ ...par, status: 'AKTIF' }),
  shift:   (par) => API.daftarShift({ ...par }),
  petugas: (par) => API.laporanPoin({ ...par }),
  void:    (par) => API.laporanNota({ ...par, status: 'DIBATALKAN' }),
  /* Diskon pindah dari menu sendiri ke tab ini (bagian 305). */
  diskon:  (par) => API.laporanDiskon(par),
  /* Per pelanggan (bagian 396). */
  pelanggan: (par) => API.laporanPelanggan(par),
  /* Per produk (bagian 452). */
  produk: (par) => API.laporanProduk(par),
  /* Kunjungan (bagian 557): 53 minggu terakhir, semua cabang yang berhak — TIDAK memakai periode & cabang bar. */
  kunjungan: () => API.laporanKunjungan({})
};

/* Tab yang TIDAK memakai periode (bagian 557): tidak ikut dokumen cetak laporan penjualan — dokumen itu
   satu rentang tanggal. Bar Cetak/⋮ disembunyikan di tab ini; dijaga uji.js. */
const LAP_TANPA_CETAK = ['kunjungan'];
/* Urutan dan judul bagian — dipakai tab di layar DAN dokumen cetak. */
const LAP_BAGIAN = [
  { id: 'ringkas', judul: 'Ringkasan' },
  { id: 'nota',    judul: 'Riwayat transaksi' },
  { id: 'shift',   judul: 'Per shift' },
  { id: 'petugas', judul: 'Per petugas' },
  { id: 'void',    judul: 'Void' },
  /* `cetakOtomatis: false` — lihat CETAK_LAP_PILIH. Diskon (bagian 305)
     ikut: sebelum jadi tab ia tidak pernah ada di cetakan laporan, dan
     tercentang otomatis ia menambah satu panggilan + satu bagian ke SETIAP
     cetakan penjualan biasa. Tetap bisa dicentang di dialognya. */
  { id: 'diskon',  judul: 'Diskon', cetakOtomatis: false },
  /* Per pelanggan (bagian 396): tidak tercentang otomatis — cetakan penjualan
     biasa tidak bertambah satu panggilan + satu bagian. */
  { id: 'pelanggan', judul: 'Per pelanggan', cetakOtomatis: false },
  /* Per produk (bagian 452): sama — tidak tercentang otomatis. */
  { id: 'produk', judul: 'Per produk', cetakOtomatis: false }
  /* Kerugian persediaan pindah ke Laporan Keuangan (bagian 306): angkanya
     rupiah kerugian, pembacanya pembaca laporan keuangan. */
];

/**
 * Penyaring cabang layar Laporan.
 *
 * Diminta pemilik 7 Sep 2026. Sebelum ini akun berbendera `akses_lintas_cabang`
 * SELALU melihat gabungan seluruh cabang, tanpa cara menyempitkannya — padahal
 * servernya sudah menerima `p.cabang` sejak lama di kelima endpointnya, dan
 * memeriksa haknya sendiri lewat `wajibCabang()`.
 *
 * Tidak ada data baru yang ditulis ke Sheets, dan tidak ada endpoint baru.
 * Menyempitkan ke satu cabang justru membuat servernya memutari SATU cabang,
 * bukan tiga — jadi laporannya lebih cepat, bukan lebih lambat.
 *
 * Tersembunyi untuk yang cuma berhak atas satu cabang, dengan aturan yang sama
 * persis seperti pemilih cabang aktif di puncak layar: dropdown berisi satu
 * pilihan bukan pilihan, ia hiasan yang mengundang klik tanpa hasil.
 */
/**
 * Daftar cabang dari simpanan lokal ke APP_STATE.
 *
 * Dipanggil DUA kali: saat master dimuat, dan tiap kali master turun lagi.
 * Sebelum 17 Sep 2026 isinya hanya ditulis sekali saat sesi dimulai, jadi
 * cabang yang baru dibuat di back office tidak muncul di SATU PUN dropdown
 * sampai halaman dimuat ulang — dan tidak ada tanda apa pun bahwa ada yang
 * hilang. Dilaporkan pemilik hari itu: SKG01 sudah ada di server DAN di
 * simpanan perangkat, tapi formulir akun tetap menawarkan tiga cabang.
 *
 * Kesimpulan yang wajar diambil orang dari layar seperti itu: "pembuatan
 * cabangnya gagal" — lalu cabang kedua dibuat, dan sekarang ada dua.
 */
/**
 * Daftar LINI USAHA dari simpanan lokal ke APP_STATE.
 *
 * Dipisah dari bacaCabangKeState() walau dipanggil bersamaan: namanya
 * menyebut apa yang ia baca, dan fungsi bernama "cabang" yang diam-diam juga
 * mengisi lini adalah nama yang berbohong.
 */
async function bacaLiniKeState() {
  const daftar = await DB.kvGet('lini_list', []);
  APP_STATE.daftarLini = (daftar || []).slice()
    .sort((a, b) => (Number(a.urutan) || 0) - (Number(b.urutan) || 0) ||
                     String(a.kode).localeCompare(String(b.kode)));
}

async function bacaCabangKeState() {
  const daftar = await DB.kvGet('cabang_list', []);
  const cab = daftar.find(c => c.kode === APP_STATE.cabang);
  APP_STATE.namaCabang = cab ? cab.nama : APP_STATE.cabang;
  /* Seluruh cabang aktif — dipakai layar "intip stok", termasuk cabang yang
     user ini tidak berhak bertransaksi di sana. Yang ditampilkan hanya jumlah
     stok, bukan harga modal. */
  APP_STATE.daftarCabangSemua = daftar.map(c => c.kode).sort(urutNama);
}

/* Pendengar `change` pemilih cabang Laporan dipasang SEKALI seumur halaman —
   lihat ujung pasangPilihCabangLaporan(). */
let _pendengarCabangLaporan = false;

function pasangPilihCabangLaporan() {
  const el = $('#lapCabang'), grup = $('#grupLapCabang');
  if (!el || !grup) return;
  /* `daftarCabangSemua` datang dari store lokal `cabang_list`, dan store itu
     bisa saja belum pernah terisi — perangkat baru yang login sekali lalu
     kehilangan jaringan. Jatuh kembali ke daftar dari jawaban login, yang
     selalu ada. Tanpa penjagaan ini penyaringnya menghilang diam-diam persis
     pada perangkat yang paling jarang dipakai, dan tidak ada yang tahu kenapa. */
  const sumber = (APP_STATE.daftarCabangSemua && APP_STATE.daftarCabangSemua.length)
    ? APP_STATE.daftarCabangSemua : (APP_STATE.daftarCabang || []);
  const daftar = sumber.slice().sort(urutNama);
  if (!APP_STATE.flag.akses_lintas_cabang || daftar.length < 2) return;   // tetap tersembunyi

  /* Pilihannya DIPERTAHANKAN saat opsinya digambar ulang. Membangun ulang
     innerHTML mengembalikan pilihan ke "Semua cabang" sementara LAP.cabang
     masih memegang cabang yang lama — dropdown dan angka di bawahnya lalu
     bercerita dua hal berbeda, dan yang salah justru yang terlihat benar. */
  const dipilih = el.value;
  el.innerHTML = '<option value="*">Semua cabang</option>' +
    daftar.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  if (dipilih && Array.from(el.options).some(o => o.value === dipilih)) el.value = dipilih;
  grup.classList.remove('sembunyi');

  /* Digambar ulang SEKETIKA. Layar ini menyimpan hasil tiap tab selama
     rentangnya sama; mengganti cabang tanpa membuang simpanan itu membuat
     angka cabang lama tetap terpampang di bawah nama cabang yang baru — angka
     yang terlihat masuk akal dan sepenuhnya keliru. `tampilkanLaporan()`
     membuang seluruh simpanan itu. */
  /* SEKALI saja. Fungsi ini dipanggil lagi tiap master turun supaya cabang
     baru ikut masuk daftar; memasang pendengarnya berulang berarti satu kali
     ganti cabang memicu dua tarikan penuh ke server. */
  if (_pendengarCabangLaporan) return;
  _pendengarCabangLaporan = true;
  el.addEventListener('change', () => {
    if (!LAP.dari || !LAP.sampai) { LAP.cabang = el.value; return; }
    tampilkanLaporan();
  });
}

/** Teks cabang yang sedang dilaporkan, untuk kop dokumen. */
function labelCabangLaporan() {
  if (LAP.cabang && LAP.cabang !== '*') return LAP.cabang;
  return APP_STATE.flag.akses_lintas_cabang ? 'Semua cabang' : (APP_STATE.cabang || '—');
}

function gambarPetunjukLaporan(teks) {
  $('#hasilLaporan').innerHTML = `<div class="kartu"><p class="petunjuk">${esc(teks)}</p></div>`;
}

/**
 * Tombol Ekspor di bar alat ikut rentang yang sedang tampil. Digambar ulang
 * tiap kali rentangnya berganti — parameternya dibekukan ke dalam atribut
 * tombol, jadi tombol lama akan mengunduh rentang lama.
 */
function gambarEksporLaporan() {
  const w = $('#lapEkspor');
  if (!w) return;
  /* Menu "⋮", bukan tombol — v1.178, sama dengan enam layar back office lain.
     `Admin.tombolEkspor` masih hidup untuk kartu unduh Keuangan, dan sengaja. */
  w.innerHTML = (LAP.dari && LAP.sampai)
    ? Admin.menuEkspor('penjualan', { dari: LAP.dari, sampai: LAP.sampai }) : '';
}

/**
 * Muat ulang seluruh laporan dari kedua kolom tanggal. Tidak ada tombol yang
 * memanggilnya lagi — pemicunya dropdown periode, kolom tanggal kustom, dan
 * penyaring cabang. Tanggal yang belum lengkap atau terbalik tidak menembak
 * server; petunjuknya ditulis di tempat hasilnya.
 */
async function tampilkanLaporan() {
  const dari = $('#lapDari').value, sampai = $('#lapSampai').value;
  if (!dari || !sampai) return gambarPetunjukLaporan('Isi kedua tanggal untuk menampilkan laporan.');
  if (dari > sampai) return gambarPetunjukLaporan('Tanggal "dari" melewati tanggal "sampai" — periksa kembali.');
  LAP.dari = dari;
  LAP.sampai = sampai;
  /* Jatuh ke '*' bila penyaringnya tersembunyi. Aman untuk semua peran:
     server menerjemahkan '*' menjadi "seluruh cabang aktif" HANYA bagi yang
     berbendera lintas cabang, dan menjadi cabang sesi bagi yang tidak. */
  LAP.cabang = $('#lapCabang')?.value || '*';
  LAP.data = {};                 // rentang atau cabang baru: seluruh tab basi
  gambarEksporLaporan();
  return gambarTabLaporan(LAP.tab);
}

/** Rangka pemuatan: bentuknya kartu angka + tabel, sama seperti isi tab. */
/**
 * Rangka baris generik untuk layar app.js — sepadan dengan rangkaBaris() di
 * admin.js, tapi app.js tidak melihat lingkup itu. Dipakai riwayat shift dan
 * laporan shift, dua tempat terakhir yang sampai 15 Sep 2026 masih memakai
 * tulisan "Memuat…" polos. Kata itu tidak memberi tahu apa pun: tidak berapa
 * lama lagi, tidak apa yang akan muncul, dan layarnya melompat saat datanya
 * tiba (lihat catatan panjang di rangkaProduk, admin.js).
 */
const rangkaDaftar = (n, lebar) => `<div class="kartu" aria-busy="true" aria-label="Memuat">${rangkaBaris(n, lebar)}</div>`;

/* Cadangan pembukaan pertama Laporan shift (bagian 470): berbentuk dokumen —
   kepala, kartu kas, dua tabel — bukan daftar 7 garis (307 px vs asli ±700 di PC). */
const rangkaLapShift = () => {
  const baris = (w) => rangkaBaris(1, [w]);
  const teks = (w) => `<p class="petunjuk" style="margin:0 0 6px"><span class="rangka" style="width:${w}"></span></p>`;
  const tabel = (n) => `<div style="margin-bottom:16px">${baris('100%')}${Array.from({ length: n }, (_, i) =>
    baris(['88%', '74%', '82%', '68%'][i % 4])).join('')}</div>`;
  return `<div aria-busy="true" aria-label="Memuat laporan shift">${teks('46%')}${teks('38%')}
    <div class="kartu" style="margin:10px 0 16px">${['62%', '70%', '58%', '48%', '66%', '44%'].map(baris).join('')}</div>
    ${teks('120px')}${tabel(2)}${teks('140px')}${tabel(3)}</div>`;
};

const rangkaLaporan = () => `
  <div class="petak petak-4" aria-busy="true" aria-label="Memuat laporan">
    ${Array.from({ length: 4 }, () => `<div class="kartu statistik">
      <div class="label"><span class="rangka" style="width:70px"></span></div>
      <div class="nilai"><span class="rangka tinggi" style="width:110px"></span></div>
      <div class="mini-ekor"><span class="rangka" style="width:48px"></span></div></div>`).join('')}
  </div>
  <div class="kartu" aria-busy="true">
    <span class="rangka" style="width:120px"></span>
    ${rangkaBaris(8, ['92%', '78%', '86%', '70%'])}
  </div>`;

/* Penolong "data terakhir dulu" (bagian 365) pindah ke pos.js — bagian 369. */

/** Tarik data satu tab bila belum ada di simpanan; simpanannya per rentang. */
async function tarikTabLaporan(tab) {
  if (!LAP.data[tab]) {
    LAP.data[tab] = await LAP_TARIK[tab]({ dari: LAP.dari, sampai: LAP.sampai, cabang: LAP.cabang });
  }
  return LAP.data[tab];
}

/* Tab Kunjungan (bagian 557): kalender setahun, satu kotak satu hari, warna = jumlah nota AKTIF.
   Pemilik 26 Nov 2026: "monitoring dalam setahun percabang & semua cabang, berdasarkan frekwensi
   kunjungan"; keputusannya: 12 bulan terakhir, bertumpuk (Semua cabang lalu tiap cabang), tingkat
   warna diukur per cabang sendiri. Tanggal dihitung dari awal/sampai SERVER (zona waktu toko),
   bukan dari jam perangkat. */
const HARI_KK = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const BULAN_KK = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const rangkaKunjungan = () => Array.from({ length: 2 }, () => `<div class="kartu" aria-busy="true" aria-label="Memuat kunjungan">
  <span class="rangka" style="width:140px"></span>${rangkaBaris(1, ['100%'], 104)}</div>`).join('');

/** Deret hari awal..sampai (YYYY-MM-DD) — hitungan UTC, tidak terpengaruh zona waktu perangkat. */
function hariKunjungan(awal, sampai) {
  const out = [], d = new Date(awal + 'T00:00:00Z'), akhir = new Date(sampai + 'T00:00:00Z');
  const dua = (n) => String(n).padStart(2, '0');
  for (; d <= akhir; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.getUTCFullYear() + '-' + dua(d.getUTCMonth() + 1) + '-' + dua(d.getUTCDate()));
  return out;
}

/** Tingkat 0–4 per seri: 0 = tanpa nota; 1–4 = kuartil hari BERISI seri itu sendiri; -1 = belum mencatat. */
function tingkatKunjungan(nilai) {
  const isi = nilai.filter((x) => x > 0).sort((a, b) => a - b);
  const q = (f) => isi[Math.min(isi.length - 1, Math.floor(isi.length * f))];
  const amb = isi.length ? [q(.25), q(.5), q(.75)] : [0, 0, 0];
  return (x) => x === null ? -1 : x === 0 ? 0 : x <= amb[0] ? 1 : x <= amb[1] ? 2 : x <= amb[2] ? 3 : 4;
}

function kartuKunjungan(judul, hari, nilai, ket) {
  const tingkat = tingkatKunjungan(nilai), berisi = nilai.filter((x) => x !== null);
  const jumlah = berisi.reduce((a, b) => a + b, 0);
  const rata = berisi.length ? Math.round(jumlah / berisi.length) : 0;
  /* Server mengirim awal = Senin; kalau tidak, kolom pertama digeser supaya baris tetap Sen..Min. */
  const hari0 = new Date(hari[0] + 'T00:00:00Z').getUTCDay(), geser = (hari0 + 6) % 7;
  let sel = '', bulan = '';
  hari.forEach((t, i) => {
    const k = Math.floor((i + geser) / 7) + 2, b = ((i + geser) % 7) + 2, tg = tingkat(nilai[i]);
    const ket1 = nilai[i] === null ? 'belum mencatat' : ribuan(nilai[i]) + ' nota';
    sel += `<i class="kk-s t${tg}" style="grid-column:${k};grid-row:${b}" data-tgl="${t}" title="${HARI_KK[(hari0 + i) % 7]} ${tglTampil(t)} · ${ket1}"></i>`;
    if (b === 2 && Number(t.slice(8)) <= 7 && k > 2) bulan += `<span class="kk-b" style="grid-column:${k} / span 4">${BULAN_KK[Number(t.slice(5, 7)) - 1]}</span>`;
  });
  /* Baris 1 ikut ditutup: nama bulan yang digulir ke kiri tidak mengintip di bawah label hari. */
  /* Tujuh label hari dari HARI_KK, Senin di atas (ADR-0636); Minggu merah — hanya labelnya. */
  const label = ['', ...[1, 2, 3, 4, 5, 6, 0].map((i) => HARI_KK[i])].map((x, i) =>
    `<span class="kk-h${x === HARI_KK[0] ? ' kk-minggu' : ''}" style="grid-row:${i + 1}">${x}</span>`).join('');
  const kolom = Math.ceil((hari.length + geser) / 7);
  return `<div class="kartu kartu-kunjungan" data-kunjungan="${esc(judul)}">
    <div class="kk-kepala"><h3>${esc(judul)}</h3><span class="petunjuk">${ribuan(jumlah)} nota · rata-rata ${ribuan(rata)}/hari</span></div>
    ${ket || ''}
    <div class="kk-gulir"><div class="kk" style="--kk-kolom:${kolom}">${bulan}${label}${sel}</div></div>
    <div class="kk-kaki"><span>Sepi</span>${[0, 1, 2, 3, 4].map((x) => `<i class="kk-s t${x}"></i>`).join('')}<span>Ramai</span></div>
  </div>`;
}

function gambarLapKunjungan(w, d) {
  const hari = hariKunjungan(d.awal, d.sampai);
  /* Hari sebelum nota pertama cabang itu = belum mencatat (kotak paling pudar, ADR-0636), bukan nol. */
  const seri = (d.cabang || []).map((c) => {
    const nota = c.nota || {}, ada = Object.keys(nota).filter((t) => nota[t] > 0).sort()[0] || '9999';
    return { judul: c.nama || c.kode, nilai: hari.map((t) => t < ada ? null : Number(nota[t] || 0)) };
  });
  const gagal = d.gagal || [];
  /* Cabang gagal TIDAK digambar nol (setahun nol = cabang tanpa pembeli); Semua cabang menyebut kekurangannya. */
  const ketGagal = gagal.length
    ? `<div class="pesan galat">Tanpa ${esc(gagal.map((g) => g.nama || g.kode).join(', '))} — gagal dibaca. Buka tab ini lagi untuk mencoba ulang.</div>` : '';
  const kartu = [];
  if (seri.length > 1 || gagal.length) {
    const semua = hari.map((_, i) => {
      const a = seri.map((s) => s.nilai[i]).filter((x) => x !== null);
      return a.length ? a.reduce((p, q) => p + q, 0) : null;
    });
    kartu.push(kartuKunjungan('Semua cabang', hari, semua, ketGagal));
  }
  seri.forEach((s) => kartu.push(kartuKunjungan(s.judul, hari, s.nilai)));
  gagal.forEach((g) => kartu.push(`<div class="kartu kartu-kunjungan" data-kunjungan="${esc(g.nama || g.kode)}"><h3>${esc(g.nama || g.kode)}</h3><div class="pesan galat">Gagal dibaca: ${esc(g.pesan || '')}</div></div>`));
  w.innerHTML = kartu.join('') +
    `<p class="petunjuk">Satu kotak = satu hari; warna = jumlah nota (tanpa void), dibanding hari-hari cabang itu sendiri. Dihitung ${esc(d.dihitung || '')}.</p>`;
  /* HP: kalender lebih lebar dari layar — mulai dari ujung kanan (hari ini). */
  w.querySelectorAll('.kk-gulir').forEach((g) => { g.scrollLeft = g.scrollWidth; });
}

/* Tab Diskon (bagian 305): isinya digambar penggambar laporan diskon di admin.js. */
function gambarLapDiskonTab(w, d) { Admin.gambarLapDiskon(w, d, { dari: LAP.dari, sampai: LAP.sampai, cabang: LAP.cabang }); }

/* ---------- Tab: per pelanggan (bagian 396) ----------
 * Pemilik: "memantau laporan percustomer, baik itu total belanjanya atau
 * kunjungannya/struknya. bisa dibuka layaknya dokumen diklik semua terpaparkan
 * … dari tertinggi ke terendah". Server sudah mengurut Bersih tertinggi;
 * "Nota terbanyak" diurut DI SINI dari data yang sama, tanpa panggilan lagi.
 * Pembeli umum satu kartu terpisah, tidak ikut peringkat (keputusan pemilik). */
const URUT_PELANGGAN = {
  bersih: { label: 'Bersih tertinggi', banding: (a, b) => b.bersih - a.bersih || b.nota - a.nota },
  nota:   { label: 'Nota terbanyak',   banding: (a, b) => b.nota - a.nota || b.bersih - a.bersih }
};
function urutPelangganLaporan(d) {
  const u = URUT_PELANGGAN[LAP.urutPelanggan] || URUT_PELANGGAN.bersih;
  return (d.pelanggan || []).slice().sort(u.banding).map((x, i) => ({ ...x, _no: i + 1 }));
}
function angkaPelangganLaporan(d) {
  const rows = d.pelanggan || [], um = d.umum || { nota: 0, bersih: 0 };
  const jml = (f) => rows.reduce((a, b) => a + (Number(b[f]) || 0), 0);
  const ke = keBagian('Per pelanggan'), JUDUL_UMUM = 'Umum (tanpa pelanggan)';
  return [
    { label: 'Pelanggan berbelanja', nilai: rows.filter(x => x.nota > 0).length, ekor: '', atribut: ke },
    { label: 'Nota pelanggan', nilai: jml('nota'), ekor: '', atribut: ke },
    { label: 'Bersih pelanggan', nilai: rp(jml('bersih')), ekor: rp(jml('retur')) + ' retur', atribut: ke },
    /* Nota tanpa pelanggan terdaftar tidak punya daftar sendiri — asal angkanya saja, tidak pura-pura menunjuk tabel. */
    { label: 'Umum (tanpa pelanggan)', nilai: rp(um.bersih), ekor: um.nota + ' nota', atribut: atributAsalAngka({ judul: JUDUL_UMUM,
      ket: 'Nota tanpa pelanggan terdaftar pada rentang ini — tidak ikut daftar Per pelanggan. Nota-notanya ada di Riwayat transaksi.',
      baris: [{ label: 'Nota', nilai: String(um.nota || 0) }, { label: 'Belanja', nilai: um.belanja || 0 }, { label: '(−) Retur', nilai: -(um.retur || 0) }],
      total: { label: 'Bersih', nilai: um.bersih || 0 } }) }
  ];
}
function gambarLapPelanggan(w, d) {
  const baris = urutPelangganLaporan(d), um = d.umum || { nota: 0, belanja: 0, retur: 0, bersih: 0 };
  const urut = LAP.urutPelanggan in URUT_PELANGGAN ? LAP.urutPelanggan : 'bersih';
  w.innerHTML = `
    ${(d.gagal || []).length ? `<div class="pesan peringatan">Sebagian cabang gagal dibaca — peringkat di bawah TIDAK lengkap: ${esc(d.gagal.join(' · '))}</div>` : ''}
    ${petakAngka(angkaPelangganLaporan(d), 'petak-4 petak-rapat')}
    ${/* PAKET 429.1 (aturan 1 Paket 20): kartu "Urutkan" dilebur ke kartu tabelnya. Label SEBARIS di kiri dropdown —
         "Bersih tertinggi" tidak menyebut dirinya, jadi labelnya tetap (2 A); kalimat klik jadi baris keterangan. */
      lapTabel('Per pelanggan', KOLOM_LAP.pelanggan(), baris, 'Belum ada pelanggan terdaftar yang berbelanja pada rentang ini.',
      (x) => `class="baris-klik" tabindex="0" data-pelanggan="${esc(x.kode)}" title="Buka nota ${esc(x.nama)}"`,
      `<div class="bar-alat bar-urut"><label for="lapUrutPelanggan" style="margin:0">Urutkan</label>
        <select id="lapUrutPelanggan" class="kendali-tetap">${Object.keys(URUT_PELANGGAN).map(k =>
          `<option value="${k}"${k === urut ? ' selected' : ''}>${esc(URUT_PELANGGAN[k].label)}</option>`).join('')}</select></div>`)}
    <div class="kartu" data-bagian="Umum"><h3>Umum (tanpa pelanggan)</h3>
      <p style="margin:0">${um.nota} nota · Belanja ${rp(um.belanja)} · Retur ${rp(-um.retur)} · Bersih <strong>${rp(um.bersih)}</strong></p>
      <p class="petunjuk" style="margin:6px 0 0">Tidak ikut peringkat — pembeli yang tidak dipilih pelanggannya di kasir.</p></div>`;
}

/* ---------- Tab: per produk (bagian 452) ----------
 * Pemilik: "untuk mengecek penjualan perproduk perkategori bagaimana?", lalu
 * "harusnya bisa lebih spesifik dalam tools sapuan kategori / produk /
 * cabang", dan namanya "jangan per kategori". Kategori → produk, disaring di
 * perangkat (Kategori · Rincian per cabang/gabungan · Cari) tanpa panggilan
 * lagi. Urutan kategori & produk: QTY terbanyak (keputusan pemilik); kolom per
 * cabang memecah qty saja; retur tidak dipotong — sama dengan Produk terlaris.
 * Cabang mana yang dihitung tetap dari bar atas: dua pemilih cabang di satu
 * layar bisa saling bertentangan. */
const NAMA_TANPA_KATEGORI = '(tanpa kategori)';
const qtyTeks = (q) => (Number(q) || 0).toLocaleString('id-ID');
function jumlahProdukLap(rows) {
  const t = { qty: 0, omzet: 0, laba: 0, per_cabang: {} };
  rows.forEach((x) => {
    t.qty += Number(x.qty) || 0; t.omzet += Number(x.omzet) || 0; t.laba += Number(x.laba) || 0;
    Object.keys(x.per_cabang || {}).forEach((c) => { t.per_cabang[c] = (t.per_cabang[c] || 0) + (Number(x.per_cabang[c]) || 0); });
  });
  t.margin_persen = t.omzet ? Math.round(t.laba / t.omzet * 10000) / 100 : 0;
  return t;
}
function kelompokProdukLaporan(d) {
  const s = LAP.produkSaring, q = String(s.cari || '').toLowerCase().trim();
  /* Peringkat tiap produk DI KATEGORINYA (ADR-0647): dari seluruh produk, sebelum saringan kategori/cari —
     mencari "TSEL" menampilkan nomor aslinya, tidak dihitung ulang. Urutannya sama dengan `banding` di bawah. */
  const semua = {};
  (d.produk || []).forEach((x) => { const k = x.kategori || NAMA_TANPA_KATEGORI; (semua[k] = semua[k] || []).push(x); });
  Object.keys(semua).forEach((k) => Peringkat.nomori(semua[k].slice().sort((a, b) => b.qty - a.qty || b.omzet - a.omzet), true));
  const cocok = (d.produk || []).filter((x) =>
    (!s.kategori || (x.kategori || NAMA_TANPA_KATEGORI) === s.kategori) &&
    cocokKata(String(x.nama) + ' ' + String(x.sku), q));   /* PAKET 463.5: per kata */
  const peta = {};
  cocok.forEach((x) => { const k = x.kategori || NAMA_TANPA_KATEGORI; (peta[k] = peta[k] || []).push(x); });
  const banding = (a, b) => b.qty - a.qty || b.omzet - a.omzet;
  const kat = Object.keys(peta).map((k) => Object.assign({ nama: k, produk: peta[k].slice().sort(banding) }, jumlahProdukLap(peta[k])))
    .sort((a, b) => banding(a, b) || a.nama.localeCompare(b.nama));
  return { kat, total: jumlahProdukLap(cocok), nProduk: cocok.length };
}
/** Kolom per cabang hanya bila Rincian = Per cabang dan cabangnya lebih dari satu. */
const cabangKolomProduk = (d) =>
  LAP.produkSaring.rincian === 'cabang' && (d.cabang || []).length > 1 ? d.cabang.slice().sort() : [];
function angkaProdukLaporan(d, g) {
  const t = g.total;
  const ke = keBagian('Per produk');
  return [
    { label: 'Kategori terjual', nilai: g.kat.length, ekor: d.margin ? g.nProduk + ' produk' : '', atribut: ke },
    { label: 'Qty', nilai: qtyTeks(t.qty), ekor: '', atribut: ke },
    { label: 'Omzet barang', nilai: rp(t.omzet), ekor: 'sebelum diskon nota', atribut: ke },
    d.margin ? { label: 'Laba kotor', nilai: rp(t.laba), ekor: persenLR(t.margin_persen) + ' margin', atribut: ke }
             : { label: 'Produk terjual', nilai: g.nProduk, ekor: '', atribut: ke }
  ];
}
/** Baris total satu kategori, bentuknya sama dengan baris produk. */
const barisTotalProduk = (k) => ({ _total: true, nama: k.nama, sku: '', qty: k.qty, omzet: k.omzet,
  laba: k.laba, margin_persen: k.margin_persen, per_cabang: k.per_cabang });
function gambarLapProduk(w, d) {
  const s = LAP.produkSaring;
  const kategori = [...new Set((d.produk || []).map((x) => x.kategori || NAMA_TANPA_KATEGORI))].sort((a, b) => a.localeCompare(b));
  if (s.kategori && !kategori.includes(s.kategori)) s.kategori = '';
  const multi = (d.cabang || []).length > 1;
  w.innerHTML = `
    ${(d.gagal || []).length ? `<div class="pesan peringatan">Sebagian data gagal dibaca — angka di bawah TIDAK lengkap: ${esc(d.gagal.join(' · '))}</div>` : ''}
    <div id="lapProdukKotak"></div>
    <div class="kartu kartu-kerja"><div class="saring-baris tanpa-cetak">
      <div class="kendali-tetap"><label for="lapProdukKategori">Kategori</label>
        <select id="lapProdukKategori" class="kendali-tetap"><option value="">Semua kategori</option>${kategori.map((k) =>
          `<option value="${esc(k)}"${k === s.kategori ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select></div>
      ${multi ? `<div class="kendali-tetap"><label for="lapProdukRincian">Rincian</label>
        <select id="lapProdukRincian" class="kendali-tetap">
          <option value="cabang"${s.rincian === 'cabang' ? ' selected' : ''}>Per cabang</option>
          <option value="gabung"${s.rincian === 'gabung' ? ' selected' : ''}>Gabungan</option></select></div>` : ''}
      <div class="kendali-penuh"><label for="lapProdukCari">Cari produk</label>
        <input type="text" class="input-cari" id="lapProdukCari" placeholder="Cari produk" title="Nama atau SKU" value="${esc(s.cari)}" autocomplete="off"></div>
    </div>
    <p class="petunjuk petunjuk-tentang">Omzet barang = harga jual sebelum diskon nota dan sebelum retur, sama dengan Produk terlaris di Ringkasan. Kategori dan produk diurut dari qty terbanyak.</p>
    <div id="lapProdukHasil" class="hasil-kerja"></div></div>`;
  gambarHasilLapProduk(d);
}
/** Kotak angka + akordeon; digambar ulang sendiri supaya kotak Cari tidak kehilangan fokus. */
function gambarHasilLapProduk(d) {
  const w = $('#lapProdukHasil');
  if (!w) return;
  const g = kelompokProdukLaporan(d), kol = KOLOM_LAP.produkPer(d, cabangKolomProduk(d));
  $('#lapProdukKotak').innerHTML = petakAngka(angkaProdukLaporan(d, g), 'petak-4 petak-rapat');
  const buka = !!String(LAP.produkSaring.cari || '').trim();
  const sel = (k, x) => `<td class="${k.angka ? 'angka' : ''}" data-l="${esc(k.judul)}">${k.render(x)}</td>`;
  w.innerHTML = g.kat.length ? `<div class="kartu laporan-uang isi-kerja" data-bagian="Per produk"><h3 class="judul-tab">Per produk</h3>${barisKet([], '', 'Cara omzet barang dihitung')}
    ${g.kat.map((k, i) => `<details class="nota-pelanggan"${buka || i === 0 ? ' open' : ''}>
      <summary><span><strong>${esc(k.nama)}</strong> <small class="ket-pelanggan">${k.produk.length} produk · ${persenLR(g.total.omzet ? Math.round(k.omzet / g.total.omzet * 1000) / 10 : 0)} omzet</small></span>
        <span>${qtyTeks(k.qty)} pcs · ${rp(k.omzet)}</span></summary>
      <div class="gulir-x"><table>
        <thead><tr>${kol.map((c) => `<th class="${c.angka ? 'angka' : ''}">${esc(c.judul)}</th>`).join('')}</tr></thead>
        <tbody>${k.produk.map((x) => `<tr ${atributKartuStok(x.sku, LAP.cabang)}>${kol.map((c) => sel(c, x)).join('')}</tr>`).join('')}</tbody>
        <tfoot><tr>${kol.map((c) => sel(c, barisTotalProduk(k))).join('')}</tr></tfoot>
      </table></div></details>`).join('')}</div>`
    : `<div class="kartu"><p class="petunjuk">${(d.produk || []).length ? 'Tidak ada produk yang cocok dengan saringan.' : 'Belum ada penjualan pada rentang ini.'}</p></div>`;
}

/** Isi dokumen satu pelanggan — `cetak` = bentuk kertas (semua nota terbuka). */
function isiDokumenPelanggan(pel, d, cetak) {
  const nota = d.nota || [], retur = d.retur || [];
  const belanja = nota.reduce((a, x) => a + (Number(x.total) || 0), 0);
  const nRetur = retur.reduce((a, x) => a + (Number(x.nilai_retur) || 0), 0);
  const kotak = [
    { label: 'Nota', nilai: nota.length, ekor: '' },
    { label: 'Belanja', nilai: rp(belanja), ekor: '' },
    { label: 'Retur', nilai: rp(-nRetur), ekor: retur.length + ' dokumen' },
    { label: 'Bersih', nilai: rp(belanja - nRetur), ekor: '' }
  ];
  const kepala = `${esc(pel.kode)}${pel.level_harga ? ' · ' + esc(pel.level_harga) : ''}${pel.telepon ? ' · ' + esc(pel.telepon) : ''} · ` +
    `${esc(tglTampil(d.dari))} – ${esc(tglTampil(d.sampai))} · ${esc(LAP.cabang === '*' ? 'semua cabang' : LAP.cabang)}`;
  const tabelItem = (x) => tabelCetakLaporan('', KOLOM_LAP.pelangganItem(), x.item || [], 'Rincian barang tidak tersedia.').replace(/^<h3><\/h3>\s*/, '');
  const judulNota = (x) => `${esc(x.no_nota)} · ${esc(tglTampil(x.tanggal))} ${esc(x.jam || '')} · ${esc(x.cabang)} · ${esc(x.nama_kasir || '')}`;
  const terpotong = d.terpotong ? `<p class="petunjuk">Ditampilkan ${nota.length} nota terbaru dari ${d.jumlah_cocok}.</p>` : '';
  const daftarRetur = retur.length ? tabelCetakLaporan('Retur', KOLOM_LAP.pelangganRetur(), retur, '') : '';
  if (cetak) {
    return `<p class="sub">${kepala}</p>${kotakCetakLaporan(kotak)}${terpotong}` +
      nota.map(x => `<h3>${judulNota(x)} — ${rp(x.total)}</h3>${tabelItem(x)}`).join('') + daftarRetur;
  }
  /* PAKET 22.12 butir 3: di LAYAR tabelnya dibungkus .gulir-x — beriPeranHp dan pasangLipatKolom hanya bekerja di
     dalamnya. Dulu tabel Retur 436 px di pop-up HP 314 px: kolom Nominal hilang, Tutup di luar layar. Kertas tidak berubah. */
  const gulir = (h) => h.replace(/<table\b/g, '<div class="gulir-x"><table').replace(/<\/table>/g, '</table></div>');
  return `<p class="petunjuk" style="margin:0 0 10px">${kepala}</p>
    ${petakAngka(kotak, 'petak-4')}${terpotong}
    ${nota.length ? nota.map((x, i) => `<details class="nota-pelanggan"${i === 0 ? ' open' : ''}>
      <summary><span>${judulNota(x)}</span><strong>${rp(x.total)}</strong></summary>${gulir(tabelItem(x))}</details>`).join('')
      : '<p class="petunjuk">Tidak ada nota pada rentang ini.</p>'}
    ${gulir(daftarRetur)}`;
}

/** Dokumen pelanggan: modal berisi semua nota + retur, tombol Cetak A4. */
async function bukaDokumenPelanggan(kode) {
  const pel = ((LAP.data.pelanggan || {}).pelanggan || []).find(x => x.kode === kode);
  if (!pel) return;
  /* Rangka, bukan kata "Memuat…" (bagian 470). */
  /* Panel dokumen, bukan pop-up (PAKET 436.6, ADR-0584 "Dokumen + formulir besar"). */
  Admin.dokumen(pel.nama, '<div id="dokPelangganIsi">' + rangkaDaftar(6, ['88%', '70%', '82%', '64%']) + '</div>');
  let d;
  try {
    d = await API.laporanNota({ dari: LAP.dari, sampai: LAP.sampai, cabang: LAP.cabang,
                                status: 'AKTIF', kode_pelanggan: kode, batas: 500 });
  } catch (e) {
    const w = $('#dokPelangganIsi'); if (w) w.outerHTML = `<div class="pesan galat">${esc(e.message)}</div>`;
    return;
  }
  /* Modal sudah ditutup / diganti selama menunggu: jangan menimpa yang lain. */
  if (!$('#dokPelangganIsi')) return;
  Admin.dokumen(pel.nama, `<div class="dok-pelanggan">${isiDokumenPelanggan(pel, d, false)}</div>`,
    `<button class="tombol" data-tutup="1">${ikonAksi('batal')}<span>Tutup</span></button>` +
    `<button class="tombol" id="btnCetakPelanggan">${ikonAksi('cetak')}<span>Cetak A4</span></button>`);
  $('#btnCetakPelanggan')?.addEventListener('click', () => {
    try { Struk.cetakDokumen('Pelanggan ' + pel.nama, isiDokumenPelanggan(pel, d, true)); }
    catch (x) { Admin.toast('Gagal mencetak: ' + x.message, 'galat'); }
  });
}

async function gambarTabLaporan(tab) {
  if (!LAP_TARIK[tab]) return;
  LAP.tab = tab;
  $$('#tabLaporan button').forEach(b => b.classList.toggle('aktif', b.dataset.tabLap === tab));
  const w = $('#hasilLaporan');
  /* Kunjungan (bagian 557) tidak memakai periode, cabang, Cetak, dan ⋮: bar alatnya disembunyikan di tab itu. */
  $('#layarLaporan .bar-alat')?.closest('.kartu')?.classList.toggle('sembunyi', tab === 'kunjungan');
  const rentang = $('#lapRentang');
  if (rentang) rentang.textContent = tab === 'kunjungan' || !LAP.dari || !LAP.sampai ? ''
    : LAP.dari === LAP.sampai ? tglTampil(LAP.dari) : tglTampil(LAP.dari) + ' – ' + tglTampil(LAP.sampai);
  if (tab !== 'kunjungan' && (!LAP.dari || !LAP.sampai)) return gambarPetunjukLaporan('Pilih periode di atas untuk menampilkan laporan.');
  const gambar = { ringkas: gambarLapRingkas, nota: gambarLapNota, shift: gambarLapShift,
                   petugas: gambarLapPetugas, void: gambarLapVoid,
                   diskon: gambarLapDiskonTab, pelanggan: gambarLapPelanggan, produk: gambarLapProduk,
                   kunjungan: gambarLapKunjungan }[tab];
  if (!LAP.data[tab]) {
    /* Balapan tab: yang tiba belakangan untuk tab yang sudah ditinggalkan
       tidak boleh menimpa tab yang sedang dibuka. */
    const tiket = { tab, dari: LAP.dari, sampai: LAP.sampai, cabang: LAP.cabang };
    /* Kunjungan tidak memakai periode & cabang bar: kuncinya TETAP (ADR-0585). Dengan
       periode di kuncinya, simpanannya hampir tidak pernah cocok — layar kosong 6,7 dtk
       terukur di toko, padahal kalender kemarin sudah ada di perangkat. */
    const par = tab === 'kunjungan' ? {} : { dari: LAP.dari, sampai: LAP.sampai, cabang: LAP.cabang };
    /* Data terakhir dulu (bagian 365). Angka lama TIDAK masuk LAP.data — cetak
       & ekspor menarik yang baru sendiri lewat tarikTabLaporan. */
    if (!bacaSimpanLap('lap_' + tab, par)) Rangka.pasang(w, tab === 'kunjungan' ? rangkaKunjungan() : rangkaLaporan());   // bentuk asli diingat (bagian 262)
    try {
      await denganSimpananLap(w, 'lap_' + tab, par, () => tarikTabLaporan(tab),
        (d, segar, ulang) => { if (!segar || ulang) gambar(w, d); }, () => !tiketLaporanBasi(tiket));
    } catch (e) {
      if (tiketLaporanBasi(tiket)) return;
      LAP.saringNota = null;
      w.innerHTML = `<div class="pesan galat">${esc(e.message)}</div>`;
      return;
    }
    if (tiketLaporanBasi(tiket) || !LAP.data[tab]) return;
  }
  /* Angka SEGAR dari LAP.data: kunci angka lama tab lain dilepas (Workflow
     tinjau-rilis: kembali ke tab yang sudah termuat membuatnya terkunci). */
  lepasBasi(w);
  gambar(w, LAP.data[tab]);
  LAP.saringNota = null;   /* saringan dari baris ringkasan dipakai SEKALI (bagian 541) */
}

const tiketLaporanBasi = (t) =>
  t.tab !== LAP.tab || t.dari !== LAP.dari || t.sampai !== LAP.sampai || t.cabang !== LAP.cabang;

/* Kotak dan tabel dipakai kelima tab — satu bentuk, bukan lima yang mirip. */
/**
 * Satu kartu tabel laporan. Kolomnya `{ judul, angka?, render(baris) }` —
 * bentuk yang SAMA dipakai `tabelCetakLaporan`, jadi tabel di layar dan di
 * kertas tidak pernah punya dua daftar kolom yang harus dijaga sepakat.
 */
/* `attr(baris)` opsional (bagian 396): atribut <tr>, mis. baris yang bisa diklik. */
/* Kolom pertama `Peringkat.kolom()` (ADR-0647) = daftar peringkat: nomornya diberi di sini, satu tempat. */
const nomoriBilaPeringkat = (kolom, baris) => (kolom[0] && kolom[0].peringkat ? Peringkat.nomori(baris) : baris);
/* PAKET 22.5 (aturan 2 + 8): judul yang sama dengan nama tabnya ditandai `judul-tab` — tidak tampil, tetap ada untuk
   pembaca layar dan penanda bagian. */
const LAP_JUDUL_TAB = ['Riwayat transaksi', 'Per shift', 'Per petugas', 'Per pelanggan'];
const lapTabel = (judul, kolom, baris, kosong, attr, petunjuk, ekor = '') => `<div class="kartu" data-bagian="${esc(judul)}">
  <h3${LAP_JUDUL_TAB.includes(judul) ? ' class="judul-tab"' : ''}>${esc(judul)}</h3>${baris.length && petunjuk ? petunjuk : ''}
  ${nomoriBilaPeringkat(kolom, baris).length ? `<div class="gulir-x"><table>
    <thead><tr>${kolom.map(k => `<th class="${((k.angka ? 'angka ' : '') + (k.kelas || '')).trim()}">${esc(k.judul)}</th>`).join('')}</tr></thead>
    <tbody>${baris.map(b => `<tr${attr ? ' ' + attr(b) : ''}>${kolom.map(k => {
      /* `sel` (Paket 2 butir 2.6 blok 1): SEL yang membawa tujuannya sendiri, untuk baris yang
         angkanya berbeda arti (Per cabang: Nota/Omzet → nota, Retur/Laba kotor tidak). */
      const atrSel = k.sel ? k.sel(b) : '';
      const kelas = ((k.angka ? 'angka' : '') + (k.kelas ? ' ' + k.kelas : '') + (atrSel ? ' baris-klik' : '')).trim();
      return `<td class="${kelas}" data-l="${esc(k.judul)}"${atrSel ? ' ' + atrSel.replace(/^class="baris-klik"\s*/, '') : ''}>${k.render(b)}</td>`;
    }).join('')}</tr>`).join('')}</tbody>
  </table></div>` : `<p class="petunjuk">${esc(kosong)}</p>`}${ekor}</div>`;

/* ---------- Definisi kolom: SATU tempat untuk layar dan cetak ---------- */

const KOLOM_LAP = {
  /* Per pelanggan (bagian 396). */
  pelanggan: () => [
    { judul: '#', angka: true, render: x => x._no },
    { judul: 'Pelanggan', render: x => `<strong>${esc(x.nama)}</strong><br><small class="ket-pelanggan">${esc(x.kode)}${x.cabang ? ' · ' + esc(x.cabang) : ''}${x.jumlah_cabang > 1 ? ' +' + (x.jumlah_cabang - 1) : ''}</small>` },
    { judul: 'Nota', angka: true, render: x => x.nota },
    { judul: 'Belanja', angka: true, render: x => rp(x.belanja) },
    { judul: 'Retur', angka: true, render: x => x.retur ? `<span class="bahaya">${rp(-x.retur)}</span>` : '—' },
    { judul: 'Bersih', angka: true, render: x => `<strong>${rp(x.bersih)}</strong>` },
    { judul: 'Rata-rata/nota', angka: true, render: x => x.nota ? rp(x.rata) : '—' },
    { judul: 'Terakhir', render: x => x.terakhir ? esc(tglTampil(String(x.terakhir).slice(0, 10))) : '—' }
  ],
  /* Per produk (bagian 452): satu daftar kolom untuk layar dan kertas. */
  produkPer: (d, cab) => [
    Peringkat.kolom(),   // peringkat di dalam kategorinya (kelompokProdukLaporan), ADR-0647
    { judul: 'Produk', render: x => x._total ? `<strong>Total ${esc(x.nama)}</strong>`
        : `${esc(x.nama)}<br><small class="ket-pelanggan">${esc(x.sku)}</small>` },
    ...cab.map(c => ({ judul: c, angka: true, render: x => (x.per_cabang || {})[c] ? qtyTeks(x.per_cabang[c]) : '—' })),
    { judul: 'Qty', angka: true, render: x => x._total ? `<strong>${qtyTeks(x.qty)}</strong>` : qtyTeks(x.qty) },
    { judul: 'Omzet', angka: true, render: x => x._total ? `<strong>${rp(x.omzet)}</strong>` : rp(x.omzet) },
    ...(d.margin ? [{ judul: 'Laba', angka: true, render: x => rp(x.laba) },
                    { judul: 'Margin', angka: true, render: x => persenLR(x.margin_persen) }] : [])
  ],
  /* Dokumen satu pelanggan (bagian 396): isi tiap nota & returnya. */
  pelangganItem: () => [
    { judul: 'Barang', render: i => esc(i.nama || i.sku) },
    { judul: 'Qty', angka: true, render: i => qtySatuan(i.qty, i.satuan) },
    { judul: 'Harga', angka: true, render: i => rp(i.harga) },
    { judul: 'Nominal', angka: true, render: i => rp(i.subtotal) }
  ],
  pelangganRetur: () => [
    { judul: 'Dokumen', render: r => esc(r.no_dokumen) },
    { judul: 'Tanggal', render: r => esc(tglTampil(r.tanggal)) },
    { judul: 'Nota asal', render: r => esc(r.no_nota_asal || '—') },
    { judul: 'Nominal', angka: true, render: r => rp(-r.nilai_retur) }
  ],
  perHari: () => [
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Nota', angka: true, render: x => x.nota },
    { judul: 'Omzet', angka: true, render: x => rp(x.total) }
  ],
  /* Tab Diskon (bagian 305) — kertas; layarnya digambar admin.js gambarLapDiskon. */
  diskonKasir: () => [
    Peringkat.kolom(),
    { judul: 'Kasir', render: x => esc(x.nama) },
    { judul: 'Nota berdiskon', angka: true, render: x => esc(x.nota_diskon + ' / ' + x.nota) },
    { judul: 'Total diskon', angka: true, render: x => rp(x.diskon) },
    { judul: 'Rata-rata', angka: true, render: x => esc(persenLR(x.persen_rata)) },
    { judul: 'Disetujui atasan', angka: true, render: x => esc(x.disetujui || '—') }
  ],
  diskonNota: () => [
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Nota', render: x => esc(x.no_nota) },
    { judul: 'Kasir', render: x => esc(x.kasir) },
    { judul: 'Bruto', angka: true, render: x => rp(x.subtotal) },
    { judul: 'Diskon', angka: true, render: x => rp(x.diskon) },
    { judul: '%', angka: true, render: x => esc(persenLR(x.persen)) },
    { judul: 'Disetujui', render: x => esc(x.penyetuju || '—') }
  ],
  perKasir: () => [
    Peringkat.kolom(),
    { judul: 'Kasir', render: x => kasirTampil(x) },
    { judul: 'Nota', angka: true, render: x => x.nota },
    { judul: 'Omzet', angka: true, render: x => rp(x.total) }
  ],
  perMetode: () => [
    { judul: 'Metode', render: x => esc(labelMetode(x.metode)) },
    { judul: 'Nominal', angka: true, render: x => rp(x.jumlah) },
    { judul: 'Biaya MDR', angka: true, render: x => rp(x.mdr) },
    { judul: 'Netto', angka: true, render: x => rp(x.jumlah - x.mdr) }
  ],
  /* Paket 2 butir 2.6 tahap 1: klik per SEL — Nota dan Omzet membuka nota cabang itu; Retur dan
     Laba kotor tidak (dulu seluruh baris membuka daftar nota, termasuk dari sel Retur). */
  perCabang: (d) => [
    { judul: 'Cabang', render: x => esc(x.cabang) },
    { judul: 'Nota', angka: true, render: x => x.nota, sel: x => atributSaringNota({ cabang: x.cabang, judul: x.cabang }) },
    { judul: 'Omzet', angka: true, render: x => rp(x.total), sel: x => atributSaringNota({ cabang: x.cabang, judul: x.cabang }) },
    /* Paket 2 butir 2.6: Retur → tabel Retur di bawah; Laba kotor → asal angkanya (dari nota, bukan jurnal). */
    { judul: 'Retur', angka: true, render: x => rp(x.retur), sel: x => Number(x.retur) ? keBagian('Retur') : '' },
    ...((d.per_cabang || [])[0]?.laba_kotor !== undefined
      ? [{ judul: 'Laba kotor', angka: true, render: x => rp(x.laba_kotor), sel: x => atributAsalAngka({ ket: 'Dari nota cabang ini: harga modal saat barang dijual, bukan jurnal.',
          judul: 'Laba kotor · ' + x.cabang, baris: [{ label: 'Omzet', nilai: Number(x.total) || 0, atribut: atributSaringNota({ cabang: x.cabang, judul: x.cabang }) },
            { label: '(−) Retur', nilai: -(Number(x.retur) || 0), atribut: Number(x.retur) ? keBagian('Retur') : '' },
            { label: '(−) PPN dan modal barang terjual', nilai: -((Number(x.total) || 0) - (Number(x.retur) || 0) - (Number(x.laba_kotor) || 0)) }],
          total: { label: 'Laba kotor', nilai: Number(x.laba_kotor) || 0 } }) }] : [])
  ],
  produk: (d) => [
    Peringkat.kolom(),
    { judul: 'SKU', render: x => esc(x.sku) },
    { judul: 'Nama', render: x => esc(x.nama) },
    { judul: 'Qty', angka: true, render: x => x.qty },
    { judul: 'Omzet', angka: true, render: x => rp(x.omzet) },
    ...((d.produk_teratas || [])[0]?.margin_persen !== undefined
      ? [{ judul: 'Margin', angka: true, render: x => persenLR(x.margin_persen) }] : [])
  ],
  retur: () => [
    { judul: 'Dokumen', render: x => esc(x.no_dokumen) },
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Nota asal', render: x => esc(x.no_nota_asal) },
    { judul: 'Jenis', render: x => esc(labelJenisRetur(x.jenis)) },
    { judul: 'Nilai', angka: true, render: x => rp(x.nilai_retur) },
    { judul: 'Alasan', render: x => esc(x.alasan) }
  ],
  /* PAKET 13.11: kiriman internal ke unit ecer — satu baris; nilai modal hanya bila server mengirimnya
     (lihat_harga_modal). Bukan penjualan: tidak ada di omzet, nota, maupun produk terlaris. */
  internal: (d) => [
    { judul: 'Dokumen', angka: true, render: (b) => esc(String(b.jumlah)) },
    { judul: 'Jumlah barang', angka: true, render: (b) => esc(qtyTeks(b.qty)) },
    ...((d.internal || {}).nilai !== undefined ? [{ judul: 'Nilai modal', angka: true, render: (b) => rp(b.nilai) }] : [])
  ],
  batal: () => [
    { judul: 'No Nota', render: x => esc(x.no_nota) },
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Jam', render: x => esc(x.jam) },
    { judul: 'Kasir', render: x => kasirTampil(x) },
    { judul: 'Nilai', angka: true, render: x => rp(x.total) },
    { judul: 'Alasan', render: x => esc(x.alasan_batal) }
  ],
  /* Kerugian persediaan. `Bersih` dihitung KURANG dikurangi LEBIH — arah
     jurnal 5-1200 — bukan dari `nilai_selisih` yang tandanya kebalikan. */
  opnameRugi: () => [
    { judul: 'Dokumen', render: x => esc(x.no_dokumen) },
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Cabang', render: x => esc(x.cabang) },
    { judul: 'Item', angka: true, render: x => x.jumlah_item },
    { judul: 'Selisih', angka: true, render: x => x.jumlah_selisih },
    { judul: 'Kurang', angka: true, render: x => rp(x.nilai_kurang) },
    { judul: 'Lebih', angka: true, render: x => rp(x.nilai_lebih) },
    { judul: 'Bersih', angka: true, render: x => {
        const v = (Number(x.nilai_kurang) || 0) - (Number(x.nilai_lebih) || 0);
        return v > 0.5 ? `<span class="bahaya">${rp(v)}</span>` : rp(v);
      } }
  ],
  rusak: () => [
    { judul: 'Dokumen', render: x => esc(x.no_dokumen) },
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Cabang', render: x => esc(x.cabang) },
    { judul: 'SKU', render: x => esc(x.sku) },
    { judul: 'Nama', render: x => esc(x.nama_produk) },
    { judul: 'Qty', angka: true, render: x => x.qty },
    { judul: 'Harga modal', angka: true, render: x => rp(x.hpp_total) },
    { judul: 'Sumber', render: x => esc(x.sumber || '—') },
    { judul: 'Alasan', render: x => esc(x.alasan || '—') }
  ],
  /* PAKET 441.2: jurnal akun 5-1200/5-1300 yang bukan dari stok opname atau barang rusak. */
  jurnalLain: () => [
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Jurnal', render: x => esc(x.no_jurnal || '—') },
    { judul: 'Asal', render: x => esc(ASAL_JURNAL_KERUGIAN[x.sumber] || x.sumber || '—') },
    { judul: 'Keterangan', render: x => esc(x.keterangan || '') },
    { judul: 'Cabang', render: x => esc(x.cabang) },
    /* Minus = mengurangi kerugian (pemulihan klaim garansi): merah, seperti mock yang disetujui. */
    { judul: 'Nilai', angka: true, render: x => rp(x.nilai) }   /* minus merah: rp() sendiri membungkusnya .uang-minus */
  ],
  /* Lencananya mengikuti UFUK data, bukan lebar jendela yang diminta — lihat
     ufukKerugian(). Baris yang PERNAH terjual tidak lagi mengaku "dalam
     setahun": kalimat itu pun mengklaim riwayat yang mungkin belum ada. */
  diamStok: (d) => {
    const uf = ufukKerugian(d || {});
    const belum = uf ? 'belum pernah sejak ' + tglTampil(uf.mulai) : 'lebih dari setahun';
    return [
      Peringkat.kolom(),
      { judul: 'SKU', render: x => esc(x.sku) },
      { judul: 'Nama', render: x => esc(x.nama) },
      { judul: 'Cabang', render: x => esc(x.cabang) },
      { judul: 'Kategori', render: x => esc(x.kategori || '—') },
      { judul: 'Qty', angka: true, render: x => x.qty },
      { judul: 'Nilai modal', angka: true, render: x => rp(x.nilai) },
      { judul: 'Terakhir bergerak', render: x => x.setahun === true
          ? `<span class="lencana merah">${esc(belum)}</span>`
          : (x.setahun === false ? 'pernah terjual, bukan di periode ini' : '—') }
    ];
  },
  piutang: () => [
    { judul: 'Pelanggan', render: x => esc(x.kode_pelanggan) },
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Jatuh tempo', render: x => esc(x.jatuh_tempo ? tglTampil(x.jatuh_tempo) : '—') },
    { judul: 'Nominal', angka: true, render: x => rp(x.jumlah) },
    { judul: 'Sisa', angka: true, render: x => rp(x.sisa) },
    { judul: 'Status', render: x => esc(kodeRapi(x.status)) }
  ],
  nota: (d) => [
    { judul: 'No nota', render: x => esc(x.no_nota) },
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Jam', render: x => esc(x.jam) },
    { judul: 'Cabang', render: x => esc(x.cabang) },
    { judul: 'Kasir', render: x => esc(x.nama_kasir) },
    { judul: 'Shift', render: x => esc(x.id_shift || '—') },
    { judul: 'Pelanggan', render: x => selPelangganKode(x.kode_pelanggan) },
    { judul: 'Item', angka: true, render: x => x.baris_item + ' / ' + x.qty_item },
    { judul: 'Diskon', angka: true, render: x => rp(x.diskon) },
    { judul: 'Total', angka: true, render: x => rp(x.total) },
    ...((d.nota || []).some(n => n.laba_kotor !== undefined)
      ? [{ judul: 'Laba kotor', angka: true, render: x => rp(x.laba_kotor || 0) }] : []),
    { judul: 'Bayar', render: x => esc(labelMetodeGabung(x.metode || x.tipe_bayar) || '—') }
  ],
  shift: () => [
    { judul: 'Shift', render: x => esc(x.id_shift) },
    { judul: 'Cabang', render: x => esc(x.cabang || '—') },
    { judul: 'Petugas', render: x => esc(x.nama) },
    /* Lewat `waktuTampil`, bukan dipotong sendiri: `substring(0,16)` di sini
       menampilkan `2026-08-24 20:10` — ISO mentah, satu-satunya bentuk
       tanggal yang berbeda dari seluruh aplikasi. */
    { judul: 'Buka', render: x => esc(waktuTampil(x.buka)) },
    { judul: 'Tutup', render: x => x.tutup ? esc(waktuTampil(x.tutup)) + (x.setoran ? selaPil() : '') + lencanaSetoran(x.setoran) : '—' },
    { judul: 'Nota', angka: true, render: x => x.jumlah_nota },
    { judul: 'Penjualan', angka: true, render: x => rp(x.total_penjualan) },
    { judul: 'Kas awal', angka: true, render: x => rp(x.kas_awal) },
    { judul: 'Kas sistem', angka: true, render: x => rp(x.kas_sistem) },
    { judul: 'Kas fisik', angka: true, render: x => rp(x.kas_fisik) },
    /* Selisih diberi warna karena inilah satu-satunya kolom yang dicari orang
       saat membuka tabel ini. Nol tidak diwarnai — warna yang selalu menyala
       berhenti berarti apa-apa. */
    { judul: 'Selisih', angka: true, render: x => {
        const v = Number(x.selisih) || 0;
        if (Math.abs(v) < 0.5) return rp(0);
        return `<span class="${v < 0 ? 'bahaya' : 'peringatan'}">${rp(v)}</span>`;
      } },
    { judul: 'Status', render: x => x.status === 'BUKA'
        ? '<span class="lencana kuning">Buka</span>' : esc(kodeRapi(x.status)) }
  ],
  petugas: (d) => [
    Peringkat.kolom(),
    { judul: 'Kode', render: x => esc(x.kode) },
    { judul: 'Nama', render: x => esc(x.nama) },
    { judul: 'Peran', render: x => esc((x.per_peran || [])
        .map(p => kodeRapi(p.peran) + ' ' + p.poin).join(' · ') || '—') },
    { judul: 'Klaim', angka: true, render: x => x.klaim },
    { judul: 'Nota', angka: true, render: x => x.nota },
    { judul: 'Poin', angka: true, render: x => x.poin },
    { judul: 'Omzet', angka: true, render: x => rp(x.omzet) },
    ...((d.petugas || []).some(x => x.laba !== undefined)
      ? [{ judul: 'Laba', angka: true, render: x => rp(x.laba || 0) }] : [])
  ],
  petugasCabang: () => [
    Peringkat.kolom(),
    { judul: 'Cabang', render: x => esc(x.cabang) },
    { judul: 'Nota', angka: true, render: x => x.nota },
    { judul: 'Omzet', angka: true, render: x => rp(x.omzet) },
    { judul: 'Omzet diklaim', angka: true, render: x => rp(x.omzet_klaim) },
    { judul: 'Poin', angka: true, render: x => x.poin },
    { judul: 'Petugas', angka: true, render: x => x.petugas }
  ],
  void: () => [
    { judul: 'No nota', render: x => esc(x.no_nota) },
    { judul: 'Tanggal', render: x => esc(tglTampil(x.tanggal)) },
    { judul: 'Jam', render: x => esc(x.jam) },
    { judul: 'Cabang', render: x => esc(x.cabang) },
    { judul: 'Kasir', render: x => esc(x.nama_kasir) },
    { judul: 'Shift', render: x => esc(x.id_shift || '—') },
    { judul: 'Nilai', angka: true, render: x => rp(x.total) },
    { judul: 'Di-void oleh', render: x => esc(x.dibatalkan_oleh || '—') },
    /* Server mengirim `yyyy-MM-dd HH:mm:ss`; yang tampil harus DD/MM/YYYY
       seperti seluruh aplikasi. */
    { judul: 'Waktu void', render: x => esc(x.dibatalkan_pada ? waktuTampil(x.dibatalkan_pada) : '—') },
    { judul: 'Alasan', render: x => esc(x.alasan_batal || '—') }
  ],
  voidItem: () => [
    { judul: 'No nota', render: x => esc(x.no_nota) },
    { judul: 'SKU', render: x => esc(x.sku) },
    { judul: 'Nama', render: x => esc(x.nama) },
    { judul: 'Qty', angka: true, render: x => qtySatuan(x.qty, x.satuan) },
    { judul: 'Harga', angka: true, render: x => rp(x.harga) },
    { judul: 'Subtotal', angka: true, render: x => rp(x.subtotal) }
  ]
};

/* Barang pada nota void, satu baris per item, dengan nomor notanya. */
const barisItemVoid = (rows) => rows.flatMap(n => (n.item || []).map(i => ({ ...i, no_nota: n.no_nota, uuid_nota: n.uuid, cabang: n.cabang })));

/* ---------- Angka ringkas: satu daftar untuk kartu layar dan kotak cetak ---------- */

/** [{ label, nilai(html), ekor(html) }] untuk tab Ringkasan. */
function angkaRingkasLaporan(d) {
  const r = d.ringkas, l = d.lalu || {};
  const pi = d.piutang || { total: 0, sisa: 0, daftar: [] };
  /* Paket 2 butir 2.6 tahap 2: jumlah nota → Riwayat transaksi (rentang & cabang layar ini); retur,
     void, piutang lahir → tabelnya di bawah / tab Void; diskon → tab Diskon; hitungan → asal angka. */
  const keNota = atributSaringNota({ tab: 'nota', judul: 'periode ini' });
  const keRetur = keBagian('Retur');
  const bersih = { label: 'Penjualan bersih', nilai: r.penjualan_bersih };
  const daftar = [
    { label: 'Jumlah nota', nilai: r.jumlah_nota, ekor: selisihLaporan(r.jumlah_nota, l.jumlah_nota), atribut: keNota },
    { label: 'Omzet kotor', nilai: rp(r.total), ekor: selisihLaporan(r.total, l.total), atribut: keNota },
    { label: 'Retur', nilai: rp(-(+r.retur_nilai || 0)),   // minus merah penuh (bagian 256)
      ekor: r.jumlah_retur ? r.jumlah_retur + ' dokumen' : 'tidak ada', atribut: keRetur },
    { label: 'Penjualan bersih', nilai: rp(r.penjualan_bersih), ekor: '', atribut: atributAsalAngka({ ket: 'Dari nota periode ini: Omzet kotor dikurangi PPN dan retur.',
      judul: 'Penjualan bersih',
      baris: [{ label: 'Omzet kotor', nilai: r.total, atribut: keNota }, { label: '(−) PPN', nilai: -(+r.ppn || 0) },
              { label: '(−) Retur', nilai: -(+r.retur_nilai || 0), atribut: keRetur }], total: bersih }) }
  ];
  if (r.laba_kotor !== undefined) {
    daftar.push({ label: 'Laba kotor', nilai: rp(r.laba_kotor), ekor: selisihLaporan(r.laba_kotor, l.laba_kotor), atribut: atributAsalAngka({
      ket: 'Dari nota: harga modal saat barang DIJUAL, bukan jurnal — Laba Rugi di Laporan Keuangan bisa berbeda (lihat keterangan di bawah).', judul: 'Laba kotor',
      baris: [bersih, { label: '(−) Modal barang terjual', nilai: -((+r.penjualan_bersih || 0) - (+r.laba_kotor || 0)) }],
      total: { label: 'Laba kotor', nilai: r.laba_kotor } }) });
  }
  daftar.push(
    { label: 'Diskon', nilai: rp(r.diskon), ekor: '', atribut: atributSaringNota({ tab: 'diskon', judul: 'Diskon' }) },
    { label: 'Nota void', nilai: r.jumlah_batal, ekor: r.jumlah_batal ? rp(r.nilai_batal) : '', atribut: atributSaringNota({ tab: 'void', judul: 'Nota void' }) },
    { label: 'Piutang lahir', nilai: rp(pi.total),
      ekor: pi.sisa ? `<span class="delta turun">${rp(pi.sisa)} belum lunas</span>` : 'lunas semua', atribut: keBagian('Piutang yang lahir di periode ini') }
  );
  return daftar;
}

function angkaNotaLaporan(d) {
  const r = d.ringkas || {};
  const ke = keBagian('Riwayat transaksi');
  return [
    { label: 'Nota', nilai: r.nota || 0, ekor: d.terpotong ? 'daftar dipotong' : '', atribut: ke },
    { label: 'Barang keluar', nilai: r.item || 0, ekor: '', atribut: ke },
    { label: 'Omzet', nilai: rp(r.total || 0), ekor: r.diskon ? 'diskon ' + rp(r.diskon) : '', atribut: ke },
    { label: 'Nota void', nilai: r.batal || 0, ekor: r.batal ? rp(r.nilai_batal) : 'tidak ada', atribut: atributSaringNota({ tab: 'void', judul: 'Nota void' }) }
  ];
}

function angkaShiftLaporan(d) {
  const rows = d.shift || [];
  const jml = (f) => rows.reduce((a, b) => a + (Number(b[f]) || 0), 0);
  const selisihAda = rows.filter(x => Math.abs(Number(x.selisih) || 0) > 0.5);
  const ke = keBagian('Per shift');
  return [
    { label: 'Shift', nilai: rows.length, ekor: rows.filter(x => x.status === 'BUKA').length + ' masih buka', atribut: ke },
    { label: 'Nota', nilai: jml('jumlah_nota'), ekor: '', atribut: ke },
    { label: 'Penjualan', nilai: rp(jml('total_penjualan')), ekor: '', atribut: ke },
    { label: 'Selisih kas', nilai: rp(jml('selisih')),
      ekor: selisihAda.length ? selisihAda.length + ' shift tidak pas' : 'semua pas', atribut: ke }
  ];
}

function angkaPetugasLaporan(d) {
  const rk = d.ringkas || {}, petugas = d.petugas || [];
  const ke = keBagian('Per petugas');
  return [
    { label: 'Petugas', nilai: rk.petugas || petugas.length, ekor: '', atribut: ke },
    { label: 'Klaim', nilai: rk.klaim || 0, ekor: (rk.nota || 0) + ' nota diklaim', atribut: ke },
    { label: 'Poin', nilai: rk.poin || 0, ekor: '', atribut: ke },
    { label: 'Omzet diklaim', nilai: rp(rk.omzet || 0), ekor: rk.laba !== undefined ? 'laba ' + rp(rk.laba) : '', atribut: ke }
  ];
}

function gambarLapRingkas(w, d) {
  const tabel = lapTabel;
  const pi = d.piutang || { total: 0, sisa: 0, daftar: [] };
  const rentang = $('#lapRentang');
  if (rentang) rentang.textContent = tglTampil(d.dari) + ' – ' + tglTampil(d.sampai) + ' · dibanding '
    + tglTampil(d.rentang_lalu.dari) + ' – ' + tglTampil(d.rentang_lalu.sampai);
  w.innerHTML = `
      ${petakAngka(angkaRingkasLaporan(d), 'petak-uang petak-rapat')}

      ${d.ringkas.laba_kotor !== undefined ? `
      <div class="catatan-lipat">
        <p class="petunjuk">Laba kotor memakai harga modal saat barang dijual, belum dikurangi beban.</p>
        <p class="petunjuk"><strong>Laba kotor di sini memakai harga modal saat barang
           DIJUAL, bukan yang akhirnya dibayar.</strong> Barang yang terjual ketika stok
           sistem masih minus dicatat dengan modal perkiraan — harga beli terakhir — dan
           harga sebenarnya baru diketahui saat pembeliannya diinput. Selisihnya dibukukan
           di buku besar, tidak di notanya.
           Karena itu angka di layar ini <strong>lebih optimis</strong> daripada Laba Rugi
           di menu Laporan Keuangan selama stok minus masih dicicil — 19 Sep 2026 bedanya 4,29 juta
           dalam sebulan. Untuk keputusan uang, pakai yang di Keuangan.</p>
      </div>` : ''}

      <div class="kartu" data-bagian="Tren harian"><h3>Tren harian</h3><div id="wadahLapTren"></div></div>

      <!-- Empat tabel pendek (3–5 kolom) tidak direntang selebar layar (bagian 407):
           dua sebaris bila wadahnya cukup lebar, selebihnya satu kolom 720 px. -->
      <div class="lap-ringkas"><div class="lap-ringkas-isi">
      ${tabel('Per hari', KOLOM_LAP.perHari(), (d.per_hari || []).slice().reverse(), 'Tidak ada penjualan di rentang ini.', b => atributSaringNota({ tanggal: b.tanggal, judul: tglTampil(b.tanggal) }))}
      ${tabel('Per kasir', KOLOM_LAP.perKasir(), d.per_kasir || [], 'Tidak ada penjualan di rentang ini.', b => atributSaringNota({ id_user: b.id_user, judul: b.nama }))}
      ${tabel('Per metode bayar', KOLOM_LAP.perMetode(), d.per_metode || [], 'Belum ada pembayaran.',
        /* Angka berisiko (pemilik 3 Des 2026, "Kotak asal angka"): nota bayar campur — Riwayat tidak memilah porsi
           per metode, jadi baris ini membuka asal angkanya, bukan daftar nota yang jumlahnya akan beda. */
        b => atributAsalAngka({ ket: 'Jumlah pembayaran dengan metode ini pada nota periode ini. Nota yang dibayar campur dihitung porsinya saja — Riwayat transaksi tidak memilah per metode.',
          judul: labelMetode(b.metode), baris: [{ label: 'Nominal', nilai: Number(b.jumlah) || 0 }, { label: '(−) Biaya MDR', nilai: -(Number(b.mdr) || 0) }],
          total: { label: 'Netto', nilai: (Number(b.jumlah) || 0) - (Number(b.mdr) || 0) } }))}
      ${tabel('Per cabang', KOLOM_LAP.perCabang(d), d.per_cabang || [], 'Tidak ada data.', null, PETUNJUK_KLIK_BARIS('Klik angka Nota atau Omzet untuk membuka nota-notanya.'))}
      </div></div>
      ${d.internal && d.internal.jumlah ? tabel('Kiriman internal', KOLOM_LAP.internal(d), [d.internal], '', null,
        '<p class="petunjuk" style="margin-top:-4px">Barang ke unit ecer — bukan penjualan, tidak termasuk omzet di atas.</p>',
        /* PAKET 18.1 (ADR-0682, pemilik "2 A"): rincian & Cetak A4 PINDAH ke layar Antar Unit (dulu Kiriman Internal, PAKET 21.1). */
        bolehLayar('kiriman') ? '<p class="petunjuk" id="tautanKiriman" style="margin:8px 0 0"><a href="#/kiriman" data-layar="kiriman">Buka Antar Unit ›</a></p>' : '') : ''}
      ${tabel('Produk terlaris', KOLOM_LAP.produk(d), (d.produk_teratas || []).slice(0, 25), 'Belum ada penjualan.', b => atributKartuStok(b.sku, LAP.cabang))}
      ${tabel('Retur', KOLOM_LAP.retur(), d.retur || [], 'Tidak ada retur di rentang ini.', b => atributBukaNota(b.cabang, b.uuid_penjualan, b.uuid))}
      ${tabel('Nota void', KOLOM_LAP.batal(), d.batal || [], 'Tidak ada nota yang di-void.', b => atributBukaNota(b.cabang, b.uuid))}
      ${tabel('Piutang yang lahir di periode ini', KOLOM_LAP.piutang(), pi.daftar || [], 'Tidak ada penjualan kredit di rentang ini.')}`;

  /* Grafik digambar SESUDAH innerHTML, bukan disisipkan sebagai teks: wadahnya
     baru ada setelah rangkanya terpasang. */
  const hari = d.per_hari || [];
  if (hari.length) {
    Grafik.garis($('#wadahLapTren'), {
      tanggal: hari.map(x => x.tanggal),
      seri: [{ nama: 'Omzet', data: hari.map(x => x.total) }]
    });
  } else {
    $('#wadahLapTren').innerHTML = '<p class="grafik-kosong">Belum ada penjualan pada rentang ini</p>';
  }
}

/* ---------- Tab: riwayat transaksi ---------- */

/**
 * Satu baris per nota, terbaru di atas.
 *
 * Kolom shift dan cabang ikut supaya tabel ini menjawab tiga pertanyaan yang
 * selama ini butuh tiga layar berbeda: apa yang terjual, siapa yang melayani,
 * dan di shift mana. Penyaring di atasnya bekerja DI PERANGKAT — datanya sudah
 * di tangan, dan menembak server lagi hanya untuk menyempitkan daftar yang
 * sudah ada adalah menunggu yang tidak perlu ada.
 */
function gambarLapNota(w, d) {
  w.innerHTML = `
    ${petakAngka(angkaNotaLaporan(d), 'petak-4 petak-rapat')}
    ${d.terpotong ? `<div class="pesan peringatan">Daftarnya dipotong pada
       ${d.batas} baris dari ${d.jumlah_cocok} nota yang cocok. Persempit
       rentang tanggalnya untuk melihat sisanya.</div>` : ''}
    <div class="kartu tanpa-cetak">
      <div class="bar-alat">
        <input type="text" class="input-cari" id="lapNotaCari" placeholder="Cari no nota / kasir / pelanggan…"
               style="max-width:280px">
        <select id="lapNotaShift" class="kendali-panjang"></select>
        <select id="lapNotaKasir" style="max-width:200px"></select>
        <span class="jumlah-baris" id="lapNotaHitung"></span>
      </div>
    </div>
    <div id="lapNotaTabel"></div>`;

  /* Pilihan penyaring dibangun DARI DATA yang ada, bukan dari daftar master:
     shift dan kasir yang tidak punya nota di rentang ini tidak perlu muncul,
     dan memilihnya hanya menghasilkan tabel kosong yang membingungkan. */
  const unik = (ambil, label) => {
    const peta = {};
    (d.nota || []).forEach(n => { const k = ambil(n); if (k) peta[k] = label(n); });
    return Object.keys(peta).sort().map(k => ({ id: k, label: peta[k] }));
  };
  const isi = (sel, daftar, semua) => {
    $(sel).innerHTML = `<option value="">${semua}</option>` +
      daftar.map(x => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('');
  };
  isi('#lapNotaShift', unik(n => n.id_shift, n => n.id_shift), 'Semua shift');
  isi('#lapNotaKasir', unik(n => n.id_user, n => n.nama_kasir), 'Semua kasir');
  /* Dibuka dari baris ringkasan (bagian 541). Dilepas gambarTabLaporan SESUDAH angka
     segar tergambar: layar ini digambar dua kali (simpanan, lalu segar), dan melepasnya
     di gambar pertama membuat daftar segarnya tidak tersaring. Shift/kasir tanpa nota di
     data tetap dipasang (opsinya disisipkan) — tabelnya kosong, bukan diam-diam semua nota. */
  if (LAP.saringNota) {
    const s = LAP.saringNota;
    const pasang = (sel, v, label) => { const el = $(sel); if (!v || !el) return;
      if (![...el.options].some(o => o.value === v)) el.add(new Option(label || v, v));
      el.value = v; };
    pasang('#lapNotaShift', s.id_shift, s.id_shift); pasang('#lapNotaKasir', s.id_user, s.judul);
  }

  gambarLapNotaTabel(d);
}

function gambarLapNotaTabel(d) {
  const q = ($('#lapNotaCari')?.value || '').toLowerCase().trim();
  const sh = $('#lapNotaShift')?.value || '';
  const ks = $('#lapNotaKasir')?.value || '';
  const baris = (d.nota || []).filter(n =>
    (!sh || n.id_shift === sh) && (!ks || n.id_user === ks) &&
    /* PAKET 463.9b dan 9f: NAMA pelanggan ikut dicari (placeholder-nya memang menjanjikan "pelanggan"), per kata. */
    cocokKata(n.no_nota + ' ' + n.nama_kasir + ' ' + n.kode_pelanggan + ' ' + namaPelangganKode(n.kode_pelanggan), q));

  /* PAKET 463.9c: notanya ada tetapi tersaring habis bukan "tidak ada nota pada rentang ini". */
  const kosong = (d.nota || []).length
    ? 'Tidak ada nota yang cocok dengan saringan.' + (d.terpotong ? ' Yang dicari hanya ' + d.batas + ' nota terbaru.' : '')
    : 'Tidak ada nota pada rentang ini.';
  $('#lapNotaTabel').innerHTML = lapTabel('Riwayat transaksi', KOLOM_LAP.nota(d), baris,
                                          kosong, b => atributBukaNota(b.cabang, b.uuid));

  const h = $('#lapNotaHitung');
  if (h) {
    h.textContent = baris.length === (d.nota || []).length
      ? `${baris.length} nota`
      : `${baris.length} dari ${(d.nota || []).length} nota`;
  }
}

/* ---------- Tab: per shift ---------- */

function gambarLapShift(w, d) {
  w.innerHTML = `
    ${petakAngka(angkaShiftLaporan(d), 'petak-4 petak-rapat')}
    ${lapTabel('Per shift', KOLOM_LAP.shift(), d.shift || [], 'Tidak ada shift pada rentang ini.', b => atributSaringNota({ cabang: b.cabang, id_shift: b.id_shift, judul: b.id_shift }))}`;
}

/* ---------- Tab: per petugas ---------- */

/** Kalimat bobot peran, mis. "Penjual 60% · Pemasang 40%" (PAKET 445.1: kodenya lewat kodeRapi). */
const kalimatBobot = (bobot) => Object.keys(bobot || {}).length
  ? Object.keys(bobot).map(k => esc(kodeRapi(k)) + ' ' + persenLR(bobot[k])).join(' · ') : 'Belum diatur.';

function gambarLapPetugas(w, d) {
  w.innerHTML = `
    ${petakAngka(angkaPetugasLaporan(d), 'petak-4 petak-rapat')}
    <div class="kartu" data-bagian="Bobot peran">
      <h3>Bobot peran</h3>
      <p class="petunjuk">${kalimatBobot(d.bobot)}</p>
    </div>
    ${/* Paket 2 butir 2.6 tahap 3: angka klaim → menu Poin (Rincian klaim per petugas/cabang). */
      lapTabel('Per petugas', KOLOM_LAP.petugas(d), d.petugas || [], 'Belum ada klaim petugas pada rentang ini.',
        () => atributSumber('poin', 'Buka rincian klaim di menu Poin', 'layar', { ke: 'poin' }))}
    ${lapTabel('Per cabang', KOLOM_LAP.petugasCabang(), d.per_cabang || [], 'Tidak ada data.',
        () => atributSumber('poin', 'Buka rincian klaim di menu Poin', 'layar', { ke: 'poin' }))}`;
}

/* ---------- Tab: void ---------- */

/**
 * Nota yang dibatalkan, BESERTA barangnya.
 *
 * Yang dicari orang saat membuka daftar void bukan berapa nilainya melainkan
 * siapa yang membatalkan dan barang apa yang keluar-masuk lagi. Dua hal itu
 * yang dulu tidak ada di layar mana pun.
 */
function gambarLapVoid(w, d) {
  const rows = d.nota || [];
  w.innerHTML = `
    ${petakAngka(angkaVoidLaporan(d), 'petak-4 petak-rapat')}
    ${lapTabel('Riwayat void', KOLOM_LAP.void(), rows, 'Tidak ada nota yang di-void pada rentang ini.', b => atributBukaNota(b.cabang, b.uuid))}
    ${lapTabel('Barang pada nota yang di-void', KOLOM_LAP.voidItem(), barisItemVoid(rows),
               'Tidak ada rincian barang.', b => atributBukaNota(b.cabang, b.uuid_nota))}`;
}

/* ==================== TAB KERUGIAN PERSEDIAAN ====================
 *
 * Satu-satunya tab Laporan yang menyusun jawabannya dari EMPAT endpoint, bukan
 * satu. Tidak ada endpoint baru dan tidak ada sheet baru: seluruh angkanya sudah
 * tercatat sejak lama, hanya belum pernah dikumpulkan di satu layar.
 *
 * DUA BAGIAN, DAN PEMISAHANNYA YANG PENTING.
 *
 *   1. KERUGIAN TERBUKTI — susut opname (akun 5-1200) dan barang rusak dari
 *      retur (akun 5-1300). Keduanya sudah masuk jurnal, punya nomor dokumen,
 *      dan angkanya DIBACA dari dokumen yang dijurnal itu — bukan dihitung
 *      ulang dengan cara lain. Hitungan kedua atas hal yang sama akan menyimpang
 *      cepat atau lambat, dan yang menyimpang di laporan kerugian adalah angka
 *      yang dibawa orang ke meja konsultan.
 *
 *   2. RISIKO — stok yang tidak bergerak. Ini BUKAN kerugian: barangnya masih
 *      di rak dan masih tercatat penuh di persediaan. Mencampurnya dengan
 *      bagian 1 menghasilkan satu angka besar yang tidak bisa dipertahankan di
 *      hadapan siapa pun, dan justru membuat bagian 1 yang sah ikut diragukan.
 *
 * TANDA BACA ANGKANYA. `nilai_selisih` opname bertanda LEBIH DIKURANGI KURANG
 * (14_Opname.gs) — positif artinya barang ketemu, negatif artinya barang hilang.
 * Jurnalnya mendebet 5-1200 sebesar `kurang` dan mengkreditnya sebesar `lebih`,
 * jadi kerugiannya `kurang - lebih`, kebalikan tanda `nilai_selisih`. Dihitung
 * dari kedua kolom itu langsung, bukan dari `nilai_selisih` yang dibalik — satu
 * tanda minus yang salah di sini membalik seluruh laporan tanpa terlihat salah.
 *
 * STOK MINUS DIKECUALIKAN, dan itu keputusan yang disengaja. Lihat catatan di
 * `catatanRisikoKerugian()`.
 */

/* Dokumen yang ditarik per cabang. Keduanya disaring lagi di sisi klien —
   `daftar_opname` tidak menerima rentang tanggal sama sekali, jadi batasnya
   harus cukup lebar untuk memuat seluruh rentang yang mungkin dipilih. Kalau
   jawabannya menyentuh batas, laporannya MENGAKU dipotong; diam-diam memotong
   dokumen lama berarti melaporkan kerugian yang lebih kecil dari yang
   sebenarnya, dan laporan yang salah ke arah "aman" adalah yang paling lama
   tidak ketahuan. */
const KR_BATAS_OPNAME = 500;

/* Asal baris tabel "Jurnal lain" (PAKET 441.2): sumber jurnal → kata yang dibaca admin. Yang tidak
   tercantum tampil sebagai kode sumbernya. */
const ASAL_JURNAL_KERUGIAN = { TRANSFER: 'Hilang di kiriman', KLAIM_GARANSI: 'Klaim garansi',
  RETUR_BELI: 'Selisih harga retur beli', PENYESUAIAN: 'Jurnal manual', KAS: 'Kas & Bank' };
const SUMBER_BARANG_RUSAK = ['Pengajuan', 'Retur jual', 'Kembali dari unit ecer', 'Gagal inject'];

/* Baris tabel stok diam yang digambar. Diurut dari nilai terbesar, jadi yang
   dipotong selalu ekor yang paling kecil nilainya. Tanpa batas ini satu toko
   dengan 3.800 produk kali tiga cabang bisa menggambar belasan ribu baris untuk
   satu tab. */
const KR_BATAS_DIAM = 300;

/** Tab ini hanya berarti bagi yang boleh melihat harga modal. */
const bolehTabKerugian = () => !!APP_STATE.flag.lihat_harga_modal;

/**
 * Sembunyikan tabnya bagi yang tidak berhak melihat harga modal. Seluruh isi
 * tab ini adalah nilai persediaan; tanpa hak itu servernya memang tidak
 * mengirim satu pun angkanya, dan yang tersisa hanya kolom kosong yang
 * mengundang orang bertanya kenapa laporannya rusak.
 */
function pasangTabKerugian() {
  const b = $('#tabKeu button[data-tab-keu="kerugian"]');
  if (b) b.classList.toggle('sembunyi', !bolehTabKerugian());
}

/**
 * Tarik keempat sumber sekaligus.
 *
 * `Promise.allSettled`, BUKAN `Promise.all`. Tab ini menyentuh empat modul yang
 * izinnya berbeda-beda (`opname`, `retur`, `stok`, `produk`); satu penolakan
 * IZIN pada satu cabang tidak boleh mengosongkan seluruh laporan. Yang gagal
 * dicatat di `masalah` dan ditulis apa adanya di layar.
 *
 * Dijalankan BERSAMAAN, bukan berurutan. Ongkos tetap tiap panggilan ke Apps
 * Script kira-kira dua detik (lihat CLAUDE.md, "Detiknya ada di SERVER"); sebelas
 * panggilan berurutan berarti menunggu setengah menit untuk satu tab.
 */
async function tarikKerugian(par) {
  const lintas = !!APP_STATE.flag.akses_lintas_cabang;
  const semua = (APP_STATE.daftarCabangSemua && APP_STATE.daftarCabangSemua.length)
    ? APP_STATE.daftarCabangSemua : (APP_STATE.daftarCabang || []);
  const daftar = (par.cabang && par.cabang !== '*')
    ? [par.cabang]
    : (lintas && semua.length ? semua.slice() : [APP_STATE.cabang].filter(Boolean));

  /* EMPAT panggilan, bukan tiga per cabang + dua (ADR-0606, Paket 3 butir 3.9 — diukur 2 Des 2026:
     16 panggilan, 20,6 dtk). Opname, retur, dan stok masing-masing SATU panggilan untuk semua cabang;
     server menjawab per cabang, dan jawabannya dipecah lagi ke bentuk lama di sini — hitungan di
     bawah tidak berubah satu huruf pun. Cabang yang gagal tetap gagal SENDIRI (masuk `masalah`),
     tidak terbaca sebagai daftar kosong. */
  const banyak = { cabang_banyak: daftar };
  const jOpname = API.daftarOpname({ ...banyak, batas: KR_BATAS_OPNAME });
  /* PAKET 441.2: SATU panggilan menggantikan daftar retur + daftar Barang Rusak. Angka kotak dari jurnal
     5-1200/5-1300 (pembaca yang sama dengan kotak Kerugian persediaan di Dashboard); baris tabel Barang
     rusak dari penolong yang sama dengan tab Riwayat menu Barang Rusak. */
  const jKerugian = API.kerugianPersediaan({ ...banyak, dari: par.dari, sampai: par.sampai });
  const jStok = API.stokTerkini({ ...banyak, dengan_produk: true }, { timeout: 120000 });
  const pecah = (janji, c) => janji.then((j) => {
    const x = ((j && j.per_cabang) || {})[c];
    if (!x) throw new Error('Cabang ' + c + ' tidak ada di jawaban server.');
    if (x.galat) throw new Error(x.galat);
    return x.data;
  });
  const kerja = [];
  daftar.forEach(c => {
    kerja.push({ sumber: 'opname', cabang: c, janji: pecah(jOpname, c) });
    kerja.push({ sumber: 'stok', cabang: c, janji: pecah(jStok, c) });
  });
  /* "Apa yang terjual" — periode yang dilihat DAN setahun terakhir — dalam SATU panggilan:
     `produk_terjual` sendiri yang memutari cabangnya. Yang setahun dipakai memisahkan barang
     yang benar-benar mati dari yang sekadar sepi di periode yang sedang dilihat. */
  const jJual = API.produkTerjual({ cabang: par.cabang, dari: par.dari, sampai: par.sampai, juga_hari: 366 });
  const bagian = (k) => jJual.then((j) => {
    const x = (j || {})[k];
    if (!x) throw new Error('Jawaban produk terjual tidak lengkap.');
    if (x.galat) throw new Error(x.galat);
    return x.data;
  });
  kerja.push({ sumber: 'jual_periode', cabang: '*', janji: bagian('periode') });
  kerja.push({ sumber: 'jual_setahun', cabang: '*', janji: bagian('setahun') });
  kerja.push({ sumber: 'kerugian', cabang: '*', janji: jKerugian });

  const jawab = await Promise.allSettled(kerja.map(k => k.janji));
  const masalah = [];
  kerja.forEach((k, i) => {
    if (jawab[i].status === 'fulfilled') { k.nilai = jawab[i].value; return; }
    k.nilai = null;
    masalah.push({ sumber: k.sumber, cabang: k.cabang,
                   pesan: (jawab[i].reason && jawab[i].reason.message) || String(jawab[i].reason) });
  });
  const punya = (s) => kerja.filter(k => k.sumber === s && k.nilai);

  /* ---- 1a. Susut opname: hanya POSTED, hanya yang dalam rentang ---- */
  const opname = [];
  let opnameTerpotong = false;
  punya('opname').forEach(k => {
    const rows = k.nilai || [];
    if (rows.length >= KR_BATAS_OPNAME) opnameTerpotong = true;
    rows.forEach(o => {
      /* DRAFT dan REVIEW sengaja dibuang: hitungannya belum diposting, jadi
         belum menyentuh buku besar sama sekali. Memasukkannya berarti
         melaporkan kerugian yang secara akuntansi belum terjadi. */
      if (String(o.status) !== 'POSTED') return;
      const t = String(o.tanggal || '');
      if (t < par.dari || t > par.sampai) return;
      opname.push(Object.assign({}, o, { cabang: k.cabang }));
    });
  });
  opname.sort((a, b) => String(a.tanggal) < String(b.tanggal) ? 1 : -1);

  /* ---- 1b. Barang rusak (empat sumber) dan jurnal lain, dari SATU jawaban server ----
     Gagal ditarik = kotak "—" dan tabelnya kosong, dengan sebabnya di catatan — bukan nol. */
  const kp = punya('kerugian')[0];
  let hppDisembunyikan = false;
  const rusak = ((kp && kp.nilai.rusak) || []).map(x => {
    if (x.nilai === null || x.nilai === undefined) hppDisembunyikan = true;
    return { cabang: String(x.cabang), tipe: x.tipe, dokumen: x.dokumen, no_dokumen: x.no, tanggal: x.tanggal, sku: x.sku,
             nama_produk: x.nama, qty: Number(x.qty) || 0, hpp_total: Number(x.nilai) || 0, sumber: x.sumber, alasan: x.ket };
  });
  const jurnalLain = (kp && kp.nilai.jurnal) || [];
  const jumlah = (kp && kp.nilai.jumlah) || null;

  /* ---- 2. Stok yang tidak bergerak ---- */
  const jp = punya('jual_periode')[0], js = punya('jual_setahun')[0];
  /* TANPA daftar "apa yang terjual", bagian ini TIDAK digambar sama sekali.
     Himpunan kosong akan menandai SELURUH katalog sebagai tidak bergerak —
     laporan yang salah total sambil terlihat sangat meyakinkan. */
  const bisaDiam = !!jp && punya('stok').length > 0;
  const diam = [];
  let belumBergerak = 0, minusJumlah = 0, minusQty = 0;

  if (bisaDiam) {
    const terjual = new Set((jp.nilai.terjual || []).map(x => String(x.sku)));
    const setahun = js ? new Set((js.nilai.terjual || []).map(x => String(x.sku))) : null;
    punya('stok').forEach(k => {
      /* Dikumpulkan per SKU, bukan per varian: kalau satu varian saja terjual,
         SKU-nya bergerak. Daftar terjual dari server memang hanya per SKU. */
      const per = {};
      (k.nilai.stok || []).forEach(r => {
        if (r.diam === true) { belumBergerak++; return; }
        const q = Number(r.qty) || 0;
        if (q < 0) { minusJumlah++; minusQty += q; return; }
        if (q === 0) return;
        const s = String(r.sku);
        const a = per[s] || (per[s] = { sku: s, nama: r.nama || r.sku,
                                        kategori: r.kategori || '', qty: 0, nilai: 0 });
        a.qty += q;
        a.nilai += Number(r.nilai) || 0;
      });
      Object.keys(per).forEach(s => {
        if (terjual.has(s)) return;
        diam.push(Object.assign({}, per[s], { cabang: k.cabang,
                                              setahun: setahun ? !setahun.has(s) : null }));
      });
    });
    diam.sort((a, b) => b.nilai - a.nilai);
  }

  return {
    dari: par.dari, sampai: par.sampai, cabang: daftar,
    opname, rusak, jurnal_lain: jurnalLain, jumlah, diam,
    bisa_diam: bisaDiam, punya_setahun: !!js,
    /* Sejak kapan penjualan BENAR-BENAR tercatat di jendela setahun itu, dan
       dari mana jendelanya mulai. Selisih keduanya yang menentukan apakah
       kalimat "lebih dari setahun" boleh diucapkan sama sekali. */
    mulai_data: js ? String(js.nilai.mulai_data || '') : '',
    jendela_dari: js ? String(js.nilai.dari || '') : '',
    belum_bergerak: belumBergerak,
    minus: { jumlah: minusJumlah, qty: minusQty },
    hpp_disembunyikan: hppDisembunyikan,
    terpotong: { opname: opnameTerpotong },
    masalah
  };
}

/**
 * UFUK DATA — null kalau riwayatnya memang sepanjang jendela yang diuji,
 * selain itu { mulai, hari } sepanjang riwayat yang sungguhan ada.
 *
 * Ini lahir dari cacat yang tayang v1.193.0 dan ketahuan satu jam kemudian:
 * layarnya menuliskan "diam lebih dari setahun" atas Rp 35 juta, padahal POS
 * ini go-live 28 Agustus 2026 dan yang benar-benar terukur 20 hari. Jawaban
 * servernya benar; yang salah kalimat di atasnya. Kalimat yang mengklaim lebih
 * daripada yang sanggup ditopang datanya adalah kalimat yang dibantah pertama
 * kali di meja pemeriksa — dan begitu satu angka dibantah, seluruh laporan
 * ikut diragukan.
 *
 * Ia MEMUDAR SENDIRI: begitu toko punya riwayat lebih panjang dari jendelanya,
 * fungsi ini menjawab null dan kalimatnya kembali seperti semula tanpa ada
 * yang perlu diubah.
 */
const KR_SETAHUN = 365;

function ufukKerugian(d) {
  const mulai = String((d && d.mulai_data) || '');
  if (!mulai || !d || !d.sampai) return null;
  const hari = Math.round((new Date(d.sampai + 'T00:00:00') - new Date(mulai + 'T00:00:00')) / 86400000) + 1;
  /* Yang dibandingkan PANJANG RIWAYAT dengan klaimnya, bukan selisih tanggal
     mulai dari awal jendela. Percobaan pertama memakai `mulai > jendela_dari`
     dan ujinya sendiri yang menolaknya: toko yang kebetulan tidak menjual apa
     pun di hari pertama jendela akan ikut dibubuhi pembatas, dan pembatas yang
     muncul terus-menerus berhenti dibaca. Ambangnya persis sekeras kalimat
     yang hendak dijaga — "lebih dari setahun" hanya boleh diucapkan kalau
     riwayatnya memang setahun. */
  return hari >= KR_SETAHUN ? null : { mulai, hari };
}

/* ---------- Angka: satu hitungan untuk layar DAN kertas ---------- */

/* PAKET 441.2: angka KOTAK dari jurnal (d.jumlah, server) — sama dengan kotak Dashboard karena satu
   pembaca. Tabel di bawahnya rincian dari dokumen; bila jumlahnya berbeda, catatanMasalahKerugian
   menyebut kedua angkanya. Jurnal gagal dibaca = "—", bukan nol. */
function angkaKerugianLaporan(d) {
  const op = d.opname || [], rs = d.rusak || [], j = d.jumlah;
  const v = (x) => j ? rp(x) : '—';
  const keOp = keBagian('Susut stok opname', true), keRusak = keBagian('Barang rusak', true), keLain = keBagian('Jurnal lain', true);
  const perSumber = (s) => rs.reduce((a, r) => a + (r.sumber === s ? Number(r.hpp_total) || 0 : 0), 0);
  return [
    { label: 'Susut opname', nilai: v(j && j.susut),
      ekor: '5-1200 · ' + op.length + ' dokumen diposting', atribut: keOp },
    { label: 'Barang lebih', nilai: v(j && j.lebih), ekor: 'mengurangi susut', atribut: keOp },
    { label: 'Barang rusak', nilai: v(j && j.rusak),
      ekor: '5-1300 · ' + rs.length + ' baris barang rusak', atribut: !j ? '' : atributAsalAngka({ ket: 'Akun 5-1300, pada harga modal, dari tabel Barang rusak di bawah — sumbernya sama dengan tab Riwayat di menu Barang Rusak.',
        judul: 'Barang rusak',
        baris: SUMBER_BARANG_RUSAK.map(s => ({ label: s, nilai: perSumber(s), atribut: keRusak })),
        total: { label: 'Barang rusak', nilai: j.rusak } }) },
    { label: 'Kerugian bersih', nilai: v(j && j.bersih),
      ekor: j && j.lain ? 'termasuk jurnal lain ' + rpKalimat(j.lain) : 'pada harga modal', atribut: !j ? '' : atributAsalAngka({ ket: 'Jurnal akun 5-1200 dan 5-1300 pada rentang ini — angka yang sama dengan kotak Kerugian persediaan di Dashboard.', judul: 'Kerugian bersih',
        baris: [{ label: 'Susut opname', nilai: j.susut, atribut: keOp }, { label: '(−) Barang lebih', nilai: -j.lebih, atribut: keOp },
                { label: 'Barang rusak', nilai: j.rusak, atribut: keRusak },
                { label: 'Jurnal lain', nilai: j.lain, atribut: keLain }], total: { label: 'Kerugian bersih', nilai: j.bersih } }) }
  ];
}

function angkaRisikoLaporan(d) {
  const uf = ufukKerugian(d);
  const dm = d.diam || [];
  const nilai = dm.reduce((a, x) => a + (Number(x.nilai) || 0), 0);
  const tua = dm.filter(x => x.setahun === true);
  const nilaiTua = tua.reduce((a, x) => a + (Number(x.nilai) || 0), 0);
  const keDiam = d.bisa_diam ? keBagian('Stok yang tidak terjual', true) : '';
  return [
    { label: 'Stok tidak bergerak', nilai: d.bisa_diam ? rp(nilai) : '—',
      ekor: d.bisa_diam ? dm.length + ' SKU pada periode ini' : 'tidak bisa dihitung', atribut: keDiam },
    { label: uf ? 'Belum terjual sejak ' + tglTampil(uf.mulai) : 'Diam lebih dari setahun',
      nilai: d.punya_setahun ? rp(nilaiTua) : '—', atribut: d.punya_setahun ? keDiam : '',
      ekor: !d.punya_setahun ? 'daftar setahun tidak terbaca'
            : tua.length + ' SKU' + (uf ? ' · datanya baru ' + uf.hari + ' hari' : '') },
    /* Paket 2 butir 2.6: daftar keduanya di layar Stok (kotak "Belum pernah bergerak", status stok). */
    { label: 'Belum pernah bergerak', nilai: d.belum_bergerak,
      ekor: 'SKU, stoknya nol — tidak ada uang tertahan', atribut: atributSumber('stok', 'Buka layar Stok', 'layar', { ke: 'stok' }) },
    { label: 'Stok minus', nilai: d.minus.jumlah,
      ekor: d.minus.jumlah ? 'baris, dikecualikan — lihat catatan' : 'tidak ada', atribut: atributSumber('stok', 'Buka layar Stok', 'layar', { ke: 'stok' }) }
  ];
}

/* ---------- Catatan yang wajib ikut terbaca ---------- */

/** Yang gagal ditarik dan yang terpotong — ditulis, bukan didiamkan. */
function catatanMasalahKerugian(d) {
  const b = [];
  (d.masalah || []).forEach(m => b.push('Gagal menarik <strong>' + esc(m.sumber === 'kerugian' ? 'jurnal kerugian dan barang rusak' : m.sumber) + '</strong>' +
    (m.cabang && m.cabang !== '*' ? ' cabang ' + esc(m.cabang) : '') + ' — ' + esc(m.pesan) +
    '. Angka di bawah belum memuat bagian itu.'));
  if (d.terpotong && d.terpotong.opname) {
    b.push('Daftar stok opname menyentuh batas ' + KR_BATAS_OPNAME +
           ' dokumen per cabang — dokumen yang lebih lama mungkin belum ikut terhitung.');
  }
  /* Kotak (jurnal) ≠ jumlah tabel (dokumen): kedua angka DISEBUT, tidak disamakan diam-diam. */
  if (d.jumlah) {
    const beda = (a, c) => Math.abs((Number(a) || 0) - (Number(c) || 0)) > 0.5;
    const kurang = (d.opname || []).reduce((a, o) => a + (Number(o.nilai_kurang) || 0), 0);
    const lebih = (d.opname || []).reduce((a, o) => a + (Number(o.nilai_lebih) || 0), 0);
    const tRusak = (d.rusak || []).reduce((a, r) => a + (Number(r.hpp_total) || 0), 0);
    if (beda(kurang, d.jumlah.susut) || beda(lebih, d.jumlah.lebih)) {
      b.push('Tabel stok opname berjumlah susut ' + rpKalimat(kurang) + ' dan barang lebih ' + rpKalimat(lebih) +
             ', sedangkan jurnal akun 5-1200 mencatat susut ' + rpKalimat(d.jumlah.susut) + ' dan barang lebih ' + rpKalimat(d.jumlah.lebih) +
             '. Kotak di atas memakai angka jurnal; selisihnya perlu diperiksa.');
    }
    if (beda(tRusak, d.jumlah.rusak)) {
      b.push('Tabel barang rusak berjumlah ' + rpKalimat(tRusak) + ', sedangkan jurnal barang rusak mencatat ' + rpKalimat(d.jumlah.rusak) +
             '. Kotak di atas memakai angka jurnal; selisihnya perlu diperiksa.');
    }
  }
  if (d.hpp_disembunyikan) {
    b.push('Harga modal baris barang rusak tidak dikirim server untuk peran Anda, jadi ' +
           'nilai barang rusak terbaca nol. Itu batas hak akses, bukan angka sebenarnya.');
  }
  if (!b.length) return '';
  return '<div class="pesan peringatan"><ul style="margin:0;padding-left:18px">' +
         b.map(x => '<li>' + x + '</li>').join('') + '</ul></div>';
}

/** Kenapa bagian 2 bukan kerugian, dan kenapa stok minus tidak ikut. */
function catatanRisikoKerugian(d) {
  const minus = d.minus && d.minus.jumlah
    ? '<p><strong>Stok minus tidak dihitung sebagai kerugian.</strong> ' + d.minus.jumlah +
      ' baris stok bernilai minus (' + d.minus.qty + ' pcs) dikecualikan dengan sengaja. ' +
      'Minus di toko ini bukan barang hilang: persediaan awal masih diinput bertahap, dan ' +
      'angka minusnya justru yang dipakai menghitung jumlah pembelian yang harus dimasukkan ' +
      '(qty input = stok fisik + nilai minusnya). Menghitungnya sebagai susut berarti ' +
      'melaporkan barang yang ada di rak sebagai barang yang hilang.</p>'
    : '';
  /* Ditaruh PALING DEPAN kalau ada: ia membatasi seluruh kalimat di bawahnya,
     dan catatan pembatas yang menyusul di ekor akan dibaca sesudah orang
     terlanjur memakai angkanya. */
  const uf = ufukKerugian(d);
  const ufuk = uf
    ? '<p><strong>Data penjualannya baru ' + uf.hari + ' hari.</strong> ' +
      (d.jendela_dari
        ? 'Jendela yang diuji ' + esc(tglTampil(d.jendela_dari)) + ' – ' +
          esc(tglTampil(d.sampai)) + ', tapi penjualan paling awal yang tercatat di ' +
          'dalamnya ' + esc(tglTampil(uf.mulai)) + '. '
        : 'Penjualan paling awal yang tercatat ' + esc(tglTampil(uf.mulai)) + '. ') + 'Jadi ' +
      '"belum pernah terjual" di sini berarti belum terjual selama ' + uf.hari + ' hari — ' +
      '<strong>bukan</strong> selama setahun. Jangan membawa angka ini sebagai stok mati ' +
      'setahun; ia akan menguat sendiri seiring riwayatnya memanjang.</p>'
    : '';
  /* Kelas `catatan` DIPAKAI dokumen A4 (print.js); `kartu` dipakai layar.
     Kalimat di bawah ini wajib terbaca di KEDUANYA. */
  return '<div class="kartu catatan">' + ufuk + '<p><strong>Bagian ini belum menjadi kerugian.</strong> ' +
    'Barangnya masih ada dan masih tercatat penuh di persediaan pada harga modal. ' +
    'Ia baru menjadi kerugian kalau benar-benar dihapusbukukan — lewat stok opname atau ' +
    'penghapusan barang — dan itu keputusan yang diambil orang, bukan hitungan yang ' +
    'boleh dijalankan sendiri oleh laporan.</p>' + minus + '</div>';
}

/* ---------- Layar ---------- */

function gambarLapKerugian(w, d) {
  /* Seluruh isi tab ini nilai persediaan, dan server memang tidak mengirim
     satu pun angkanya kepada yang tidak berhak. Tanpa penjagaan ini layarnya
     akan memperlihatkan Rp 0 di mana-mana — dan nol yang datang dari batas
     hak akses terbaca persis seperti kabar baik. Tombol tabnya sudah
     disembunyikan `pasangTabKerugian()`; ini pintu keduanya. */
  if (!bolehTabKerugian()) {
    w.innerHTML = `<div class="kartu"><p class="petunjuk">Laporan ini seluruhnya
      berisi nilai persediaan pada harga modal, dan peran Anda tidak berhak
      melihatnya. Angkanya sengaja tidak ditampilkan — bukan karena nol.</p></div>`;
    return;
  }
  const dm = d.diam || [];
  const dipotong = dm.length > KR_BATAS_DIAM;
  /* Penjelasan layar Keuangan kini di balik "Tentang …" (PAKET 20a): tab ini juga membawa tautannya. */
  w.innerHTML = `
    ${barisKet([], 'laporan keuangan')}
    ${catatanMasalahKerugian(d)}
    ${petakAngka(angkaKerugianLaporan(d), 'petak-4 petak-rapat')}
    ${lapTabel('Susut stok opname · akun 5-1200 Selisih Persediaan', KOLOM_LAP.opnameRugi(),
               d.opname || [], 'Tidak ada stok opname yang diposting pada rentang ini.',
               b => b.uuid ? atributSumber('opname', 'Buka stok opname ' + b.no_dokumen, 'opname', { uuid: b.uuid, cabang: b.cabang }) : '')}
    ${lapTabel('Barang rusak · akun 5-1300 Barang Rusak / Hilang', KOLOM_LAP.rusak(),
               d.rusak || [], 'Tidak ada barang rusak pada rentang ini.',
               b => atributMutasi(b, b.cabang))}
    ${lapTabel('Jurnal lain di akun 5-1200 dan 5-1300', KOLOM_LAP.jurnalLain(),
               d.jurnal_lain || [], 'Tidak ada jurnal lain di akun kerugian pada rentang ini.',
               b => atributJurnal(b.uuid_jurnal, b.akun), '',
               '<p class="petunjuk">Jurnal di akun kerugian persediaan yang tidak berasal dari stok opname atau barang rusak: barang hilang di kiriman, pemulihan dari klaim garansi, selisih harga retur beli, dan jurnal manual. Ikut dihitung di Kerugian bersih, jadi angkanya sama dengan kotak Kerugian persediaan di Dashboard. Nilai minus mengurangi kerugian.</p>')}
    ${catatanRisikoKerugian(d)}
    ${petakAngka(angkaRisikoLaporan(d), 'petak-4 petak-rapat')}
    ${d.bisa_diam
      ? lapTabel('Stok yang tidak terjual pada periode ini' +
                 (dipotong ? ' · ' + KR_BATAS_DIAM + ' teratas dari ' + dm.length : ''),
                 KOLOM_LAP.diamStok(d), dm.slice(0, KR_BATAS_DIAM),
                 'Seluruh stok bergerak pada periode ini.', b => atributKartuStok(b.sku, b.cabang))
      : `<div class="kartu"><p class="petunjuk">Stok tidak bergerak tidak bisa dihitung —
           daftar penjualan atau daftar stok gagal ditarik. Angkanya sengaja tidak
           ditebak: tanpa daftar penjualan, seluruh katalog akan terbaca sebagai
           barang mati.</p></div>`}`;
}

/* ==================== CETAK LAPORAN: DOKUMEN A4 ====================
 *
 * Sampai v1.155 tombol Cetak memanggil pencetakan peramban atas halaman aplikasi
 * itu sendiri, dengan `@media print` yang menyembunyikan sidebar dan bar alat.
 * Pemilik melaporkannya (10 Sep 2026): "hasil cetak makin tidak jelas, tidak
 * lengkap". Sebabnya bukan satu: yang tercetak hanya tab yang sedang terbuka;
 * tabel lebar dipotong oleh wadah gulir; kartu angka mewarisi tata letak
 * layar yang tidak pernah dirancang untuk kertas; dan setiap perubahan CSS
 * layar diam-diam mengubah hasil cetaknya.
 *
 * Sekarang cetak MENYUSUN DOKUMENNYA SENDIRI — jendela A4 lewat jalur yang
 * sama dengan dokumen Transfer (`Struk.cetakDokumen`): kop usaha, periode,
 * cabang, siapa yang mencetak dan kapan, lalu kelima bagian laporan berurutan
 * dalam tabel bergaris. Tab yang belum pernah dibuka ditarik dulu, sekali,
 * lalu masuk simpanan yang sama dengan tab di layar. Kolomnya `KOLOM_LAP`,
 * satu daftar dengan yang di layar; angkanya `angka*Laporan`, juga satu.
 *
 * Bagian mana yang ikut dipilih di dialog sebelum mencetak — pengganti bar
 * centang "Yang ikut dicetak" yang dulu. Pilihannya diingat selama layar hidup.
 */
/* Bawaannya SELURUH bagian tercentang — kecuali yang menolak lewat
   `cetakOtomatis: false`. Kerugian persediaan menolak karena ia sendiri
   menembak sebelas panggilan; tercentang otomatis, ia akan menempel pada
   SETIAP cetakan laporan penjualan biasa dan menambah puluhan detik ke
   pekerjaan yang tidak meminta angkanya. Tetap bisa dicentang orangnya. */
const CETAK_LAP_PILIH = new Set(
  LAP_BAGIAN.filter(b => b.cetakOtomatis !== false).map(b => b.id));

/** Bagian yang boleh muncul di dialog cetak untuk peran yang sedang masuk. */
/* Sejak bagian 306 tidak ada lagi bagian bergerbang harga modal di sini —
   Kerugian persediaan pindah ke Laporan Keuangan. Fungsinya dipertahankan
   supaya gerbang berikutnya punya tempat. */
const bagianLaporanBoleh = () => LAP_BAGIAN.slice();

/** Tabel dokumen cetak: kolom yang sama dengan `lapTabel`, gaya `table.isi`. */
function tabelCetakLaporan(judul, kolom, baris, kosong) {
  nomoriBilaPeringkat(kolom, baris);   // cetak daftar peringkat ikut bernomor (ADR-0647)
  const kepala = kolom.map(k => `<th class="${k.angka ? 'n' : ''}">${esc(k.judul)}</th>`).join('');
  const badan = baris.length
    ? baris.map(b => `<tr>${kolom.map(k => `<td class="${k.angka ? 'n' : ''}">${k.render(b)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${kolom.length}" class="kosong">${esc(kosong)}</td></tr>`;
  return `<h3>${esc(judul)}</h3>
    <table class="isi ${kolom.length > 7 ? 'rapat' : ''}"><thead><tr>${kepala}</tr></thead><tbody>${badan}</tbody></table>`;
}

/** Deret kotak angka di kertas. */
const kotakCetakLaporan = (daftar) => `<div class="kpi">${daftar.map(a =>
  `<div><span class="k">${esc(a.label)}</span><b>${a.nilai}</b>${a.ekor ? `<span class="e">${a.ekor}</span>` : ''}</div>`).join('')}</div>`;

/* Penyusun tiap bagian: (data) -> html. */
const CETAK_LAP_BAGIAN = {
  diskon: (d) => tabelCetakLaporan('Diskon per kasir', KOLOM_LAP.diskonKasir(), (d && d.kasir) || [], 'Tidak ada diskon pada rentang ini.') +
    tabelCetakLaporan('Nota berdiskon', KOLOM_LAP.diskonNota(), (d && d.nota) || [], 'Tidak ada nota berdiskon pada rentang ini.'),
  ringkas: (d) => {
    const pi = d.piutang || { total: 0, sisa: 0, daftar: [] };
    return kotakCetakLaporan(angkaRingkasLaporan(d)) +
      `<p class="sub">Dibanding periode sebelumnya ${esc(tglTampil(d.rentang_lalu.dari))} – ${esc(tglTampil(d.rentang_lalu.sampai))}</p>` +
      tabelCetakLaporan('Per hari', KOLOM_LAP.perHari(), (d.per_hari || []).slice().reverse(), 'Tidak ada penjualan di rentang ini.') +   /* terbaru di atas, sama dengan layar (ADR-0724) */
      tabelCetakLaporan('Per kasir', KOLOM_LAP.perKasir(), d.per_kasir || [], 'Tidak ada penjualan di rentang ini.') +
      tabelCetakLaporan('Per metode bayar', KOLOM_LAP.perMetode(), d.per_metode || [], 'Belum ada pembayaran.') +
      tabelCetakLaporan('Per cabang', KOLOM_LAP.perCabang(d), d.per_cabang || [], 'Tidak ada data.') +
      (d.internal && d.internal.jumlah ? tabelCetakLaporan('Kiriman internal', KOLOM_LAP.internal(d), [d.internal], '') : '') +
      tabelCetakLaporan('Produk terlaris', KOLOM_LAP.produk(d), (d.produk_teratas || []).slice(0, 50), 'Belum ada penjualan.') +
      tabelCetakLaporan('Retur', KOLOM_LAP.retur(), d.retur || [], 'Tidak ada retur di rentang ini.') +
      tabelCetakLaporan('Nota void', KOLOM_LAP.batal(), d.batal || [], 'Tidak ada nota yang di-void.') +
      tabelCetakLaporan('Piutang yang lahir di periode ini', KOLOM_LAP.piutang(), pi.daftar || [], 'Tidak ada penjualan kredit di rentang ini.');
  },
  nota: (d) => kotakCetakLaporan(angkaNotaLaporan(d)) +
    (d.terpotong ? `<p class="sub">Daftar dipotong pada ${d.batas} baris dari ${d.jumlah_cocok} nota yang cocok.</p>` : '') +
    tabelCetakLaporan('Riwayat transaksi', KOLOM_LAP.nota(d), d.nota || [], 'Tidak ada nota pada rentang ini.'),
  shift: (d) => kotakCetakLaporan(angkaShiftLaporan(d)) +
    tabelCetakLaporan('Per shift', KOLOM_LAP.shift(), d.shift || [], 'Tidak ada shift pada rentang ini.'),
  petugas: (d) => kotakCetakLaporan(angkaPetugasLaporan(d)) +
    `<p class="sub">Bobot peran: ${kalimatBobot(d.bobot)}</p>` +
    tabelCetakLaporan('Per petugas', KOLOM_LAP.petugas(d), d.petugas || [], 'Belum ada klaim petugas pada rentang ini.') +
    tabelCetakLaporan('Per cabang', KOLOM_LAP.petugasCabang(), d.per_cabang || [], 'Tidak ada data.'),
  void: (d) => kotakCetakLaporan(angkaVoidLaporan(d)) +
    tabelCetakLaporan('Riwayat void', KOLOM_LAP.void(), d.nota || [], 'Tidak ada nota yang di-void pada rentang ini.') +
    tabelCetakLaporan('Barang pada nota yang di-void', KOLOM_LAP.voidItem(), barisItemVoid(d.nota || []), 'Tidak ada rincian barang.'),
  pelanggan: (d) => kotakCetakLaporan(angkaPelangganLaporan(d)) +
    tabelCetakLaporan('Per pelanggan', KOLOM_LAP.pelanggan(), urutPelangganLaporan(d), 'Belum ada pelanggan terdaftar yang berbelanja pada rentang ini.') +
    `<p class="sub">Umum (tanpa pelanggan, tidak ikut peringkat): ${(d.umum || {}).nota || 0} nota · bersih ${rp((d.umum || {}).bersih || 0)}</p>`,
  /* Per produk (bagian 452): saringan yang sedang dipasang di layar ikut ke kertas. */
  produk: (d) => {
    const g = kelompokProdukLaporan(d), kol = KOLOM_LAP.produkPer(d, cabangKolomProduk(d)), s = LAP.produkSaring;
    const saring = [s.kategori ? 'kategori ' + s.kategori : '', s.cari ? 'cari "' + s.cari + '"' : ''].filter(Boolean).join(' · ');
    return kotakCetakLaporan(angkaProdukLaporan(d, g)) +
      (saring ? `<p class="sub">Disaring: ${esc(saring)}</p>` : '') +
      (g.kat.length ? g.kat.map(k => tabelCetakLaporan(k.nama + ' — ' + qtyTeks(k.qty) + ' pcs · ' + rpTeks(k.omzet), kol,
        k.produk.concat([barisTotalProduk(k)]), '')).join('') : '<p class="sub">Belum ada penjualan pada rentang ini.</p>');
  },
};

/* Isi cetak Kerugian persediaan (bagian 306: dicetak dari tab Laporan
   Keuangan). Catatan risiko IKUT ke kertas. Halaman yang memuat daftar stok
   mati tanpa kalimat "ini belum kerugian" adalah halaman yang bisa dibaca
   sebagai tagihan kerugian oleh siapa pun yang menerimanya. */
const isiCetakKerugian = (d) => kotakCetakLaporan(angkaKerugianLaporan(d)) +
    tabelCetakLaporan('Susut stok opname · akun 5-1200 Selisih Persediaan', KOLOM_LAP.opnameRugi(),
                      d.opname || [], 'Tidak ada stok opname yang diposting pada rentang ini.') +
    tabelCetakLaporan('Barang rusak · akun 5-1300 Barang Rusak / Hilang', KOLOM_LAP.rusak(),
                      d.rusak || [], 'Tidak ada barang rusak pada rentang ini.') +
    tabelCetakLaporan('Jurnal lain di akun 5-1200 dan 5-1300', KOLOM_LAP.jurnalLain(),
                      d.jurnal_lain || [], 'Tidak ada jurnal lain di akun kerugian pada rentang ini.') +
    catatanRisikoKerugian(d) + kotakCetakLaporan(angkaRisikoLaporan(d)) +
    (d.bisa_diam
      ? tabelCetakLaporan('Stok yang tidak terjual pada periode ini', KOLOM_LAP.diamStok(d),
                          (d.diam || []).slice(0, KR_BATAS_DIAM),
                          'Seluruh stok bergerak pada periode ini.')
      : '');

/**
 * Dokumen lengkap. `bagian` = daftar id yang ikut, urutannya mengikuti
 * LAP_BAGIAN, bukan urutan centang. Setiap nilai sudah diloloskan `esc()` di
 * penyusun kolomnya; yang menerima (`Struk.cetakDokumen`) memasangnya apa
 * adanya.
 */
/* Kop + kaki dokumen A4 laporan penjualan — satu pembuat, dipakai dokumen lengkap dan
   Rincian kiriman internal (Paket 17.2), supaya kertas yang terpisah tetap berkop usaha. */
/* `ctx` { dari, sampai, cabang } (PAKET 18.1): layar selain Laporan Penjualan menulis periode & cabangnya sendiri. */
const ctxLaporan = (ctx) => ctx || { dari: LAP.dari, sampai: LAP.sampai, cabang: labelCabangLaporan() };
function kopLaporan(judul, kini, ctx) {
  const s = APP_STATE.setting || {};
  const t = kini ? new Date(kini) : new Date();
  const c = ctxLaporan(ctx);
  const info = (k, v) => `<tr><td class="k">${esc(k)}</td><td>${v}</td></tr>`;
  return `<h1>${esc(String(s.nama_usaha || 'SINDIKAT KARTU').toUpperCase())}</h1>` +
    (s.alamat_usaha ? `<p class="sub">${esc(s.alamat_usaha)}</p>` : '') +
    `<h2 class="judul-dok">${esc(judul)}</h2>
    <table class="info">
      ${info('Periode', esc(tglTampil(c.dari)) + ' – ' + esc(tglTampil(c.sampai)))}
      ${info('Cabang', esc(c.cabang))}
      ${info('Dicetak', esc(tglTampil(tanggalLokal(t))) + ' ' + esc(String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0')) +
              ' oleh ' + esc(APP_STATE.user?.nama || '—'))}
    </table>`;
}
function kakiLaporan(ctx) {
  const s = APP_STATE.setting || {};
  const c = ctxLaporan(ctx);
  return `<div class="kaki">${esc(String(s.nama_usaha || 'Sindikat Kartu'))} · v${esc(CONFIG.VERSI)} · ${esc(tglTampil(c.dari))} – ${esc(tglTampil(c.sampai))}</div>`;
}
function dokumenLaporan(bagian, kini) {
  const kop = kopLaporan('Laporan Penjualan', kini);
  const isi = LAP_BAGIAN.filter(b => bagian.includes(b.id)).map(b =>
    `<section class="bagian"><h2>${esc(b.judul)}</h2>${CETAK_LAP_BAGIAN[b.id](LAP.data[b.id])}</section>`).join('');
  return kop + isi + kakiLaporan();
}

/** Dialog pilih bagian, lalu cetak. Dipanggil tombol Cetak di bar alat. */
function bukaDialogCetakLaporan() {
  if (!LAP.dari || !LAP.sampai) return Admin.toast('Pilih periode dulu sebelum mencetak.', 'galat');
  Admin.panel('Cetak laporan', `
    <p class="petunjuk">Dokumen A4 berisi bagian yang dicentang, untuk periode
      <strong>${esc(tglTampil(LAP.dari))} – ${esc(tglTampil(LAP.sampai))}</strong>
      (${esc(labelCabangLaporan())}). Bagian yang belum pernah dibuka ditarik dulu dari server.</p>
    <div class="pilih-bagian-cetak">
      ${bagianLaporanBoleh().map(b => `<label class="cek"><input type="checkbox" data-cetak-bagian="${b.id}"
        ${CETAK_LAP_PILIH.has(b.id) ? 'checked' : ''}> ${esc(b.judul)}</label>`).join('')}
    </div>`,
    `<button class="tombol" data-tutup="1">${ikonAksi('batal')}<span>Batal</span></button>
     <button class="tombol utama" id="btnCetakLaporanJalan">${ikonAksi('cetak')}<span>Cetak</span></button>`);
}

/**
 * Jalankan cetak. Jendelanya dibuka SEBELUM await pertama — izin pop-up
 * peramban terikat pada klik, dan klik itu sudah kedaluwarsa begitu kita
 * menunggu server. Isinya diisi belakangan; kalau tarikan gagal, jendelanya
 * ditutup lagi supaya tidak ada tab kosong yang tertinggal.
 */
async function jalankanCetakLaporan() {
  const pilih = $$('[data-cetak-bagian]').filter(c => c.checked).map(c => c.dataset.cetakBagian);
  if (!pilih.length) return Admin.toast('Centang minimal satu bagian.', 'galat');
  CETAK_LAP_PILIH.clear();
  pilih.forEach(id => CETAK_LAP_PILIH.add(id));
  let jendela;
  try {
    jendela = Struk.bukaJendelaDokumen('Laporan Penjualan');
  } catch (e) {
    return Admin.toast(e.message, 'galat');
  }
  Admin.tutupModal();
  try {
    await API.tugas(async () => {
      for (const id of pilih) await tarikTabLaporan(id);
    });
  } catch (e) {
    try { jendela.close(); } catch (_) { /* jendela sudah ditutup orangnya */ }
    return Admin.toast('Gagal menarik data laporan — ' + e.message, 'galat');
  }
  Struk.isiJendelaDokumen(jendela, 'Laporan Penjualan ' + LAP.dari + ' – ' + LAP.sampai, dokumenLaporan(pilih));
}

/**
 * Unduh laporan keuangan — dikerjakan server agar angkanya pasti sama dengan di layar. Sejak PAKET 11.3
 * (ADR-0649) bukan kartu "Download laporan ini" lagi: hanya PENANDA tak tampak yang membawa jenis dan
 * parameternya. Tombolnya (Admin.tombolEkspor, di baris Periode/Cabang) dan butir ⋮ (Admin.butirEkspor)
 * dibangun segarkanUnduhHp dari penanda ini — satu sumber, dua bentuk.
 */
const tombolUnduh = (jenis, par) =>
  `<i class="sumber-unduh" hidden data-unduh="${esc(jenis)}" data-params="${esc(JSON.stringify(par || {}))}"></i>`;

/**
 * Tampilan Keuangan yang sedang dibuka. Dipakai dua arah: penanda tab mana
 * yang disorot, dan apa yang dihitung ulang saat periode/cabang berganti.
 *
 * Di scope modul, bukan di dalam pasangEvent(), karena bukaLayar() perlu
 * membacanya untuk tahu layar ini sudah pernah dimuat atau belum.
 */
let keuTerakhir = null;
/* Nomor panggilan pemuat Keuangan (bagian 365): jawaban yang tiba untuk
   panggilan yang sudah disusul tidak menggambar apa pun. */
let _keuTiket = 0;
/** Layar Jurnal & Tutup Buku sudah pernah dimuat (bagian 306). */
let jrnDimuat = false;

/**
 * Pindah tab Keuangan. `tab` null berarti yang tampil BUKAN salah satu tab
 * (mis. hasil Uji kebenaran) — sorotannya dilepas semua, supaya deret tab
 * tidak mengaku sedang menampilkan sesuatu yang tidak sedang ditampilkan.
 */
/**
 * Baris "Dihitung pukul HH:MM" + Hitung ulang (Paket 5 butir 5.10). Server mengirim `dihitung` hanya untuk
 * bulan BERJALAN (angka dari saldo_bulanan yang boleh tertinggal ≤ 5 menit); bulan lewat dan tab Kerugian
 * tanpa baris ini. d kosong = sembunyikan (ganti tab/periode/cabang, sebelum jawaban datang).
 */
function tandaDihitung(d) {
  const el = $('#keuDihitung');
  if (!el) return;
  const jam = d && d.dihitung ? jamTampil(d.dihitung).slice(0, 5) : '';
  el.hidden = !jam;
  if (jam) $('#keuDihitungJam').textContent = 'Dihitung pukul ' + jam;
  /* > 620 px (PAKET 11.3, ADR-0649): teks + tautan di baris Periode/Cabang. CSS memilih mana yang tampil. */
  const b = $('#keuSegarJam');
  if (b) { b.hidden = !jam; if (jam) $('#keuSegarTeks').textContent = 'Dihitung pukul ' + jam; }
}

/** "Rinci per cabang" hanya milik tab Laba Rugi; di tab lain pilihannya hilang dan kembali ke Semua cabang. */
function aturRinciCabang(tab) {
  const sel = $('#keuCabang'), opsi = sel && [...sel.options].find((o) => o.value === RINCI_CABANG);
  if (!opsi) return;
  const boleh = (tab || ($('#tabKeu button.aktif') || { dataset: {} }).dataset.tabKeu) === 'labarugi';
  if (!boleh && sel.value === RINCI_CABANG) sel.value = '*';
  opsi.hidden = opsi.disabled = !boleh;
}
function pilihTabKeu(tab) {
  const peta = { labarugi: tampilkanLabaRugi, neraca: tampilkanNeraca,
                 neracasaldo: tampilkanNeracaSaldo,   /* bagian 518 */
                 bukubesar: tampilkanBukuBesar, kerugian: tampilkanKerugianKeu,
                 tahunan: tampilkanTahunan };   /* PAKET 461 */
  tandaDihitung(null);
  modeTahunan(tab === 'tahunan');
  aturRinciCabang(tab);
  $$('#tabKeu button').forEach(b => b.classList.toggle('aktif', b.dataset.tabKeu === tab));
  if (!tab) return;
  keuTerakhir = peta[tab] || tampilkanLabaRugi;
  return keuTerakhir();
}

/* ==================== JURNAL PENYESUAIAN (bagian 220) ====================
 *
 * Tab ketiga di layar Keuangan. Borangnya SATU jurnal: tanggal, keterangan,
 * dan baris-baris akun dengan debit ATAU kredit. Tombol Simpan mati selama
 * debit dan kredit belum seimbang — penunjuk selisihnya hidup, supaya orang
 * tahu berapa yang kurang sebelum menekan apa pun.
 *
 * Daftar akunnya DARI SERVER (apiDaftarJurnalManual), bukan disaring di sini
 * dari salinan AKUN_KAS: dua daftar yang dipatok tangan menyimpang diam-diam.
 * Akun kas memang tidak ditawarkan — uang tunai lewat Kas & Bank.
 */
let _jurnalAkun = [];
let _jurnalUuid = '';
let _jurnalBorang = '';   /* isi panel Jurnal baru, disusun bersama daftarnya (PAKET 12.7) */

/** Panel Jurnal baru (PAKET 12.7). uuid baru tiap pembukaan: satu panel = satu dokumen. */
function bukaJurnalBaru() {
  if (!_jurnalBorang) return;
  _jurnalUuid = crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2);
  Admin.panel('Jurnal baru', _jurnalBorang,
    `<button class="tombol" data-tutup="1">${ikonAksi('batal')}<span>Batal</span></button>
     <button type="button" class="tombol utama" id="btnSimpanJurnal" disabled>${ikonAksi('simpan')}<span>Simpan jurnal</span></button>`);
  hitungSelisihJurnal();
  Admin.jagaIsianPanel();
}

function barisJurnalHtml(i) {
  const opsi = _jurnalAkun.map(a =>
    `<option value="${esc(a.kode)}">${esc(a.kode)} — ${esc(a.nama)}</option>`).join('');
  /* `data-l` di tiap sel: di HP tabelnya bertumpuk jadi kartu, dan nama
     kolomnya digambar dari atribut ini. Tanpa itu label "Akun" menimpa kotak
     pilihannya (terlihat di potret 22 Sep 2026). Sel tombol diberi "" supaya
     ia memakai seluruh lebar tanpa label. */
  return `<tr class="baris-jurnal" data-baris="${i}">
    <td data-l="Akun"><div class="sel-bernomor"><span class="no-baris"></span><select class="jmAkun" aria-label="Akun baris ${i + 1}"><option value="">— pilih akun —</option>${opsi}</select></div></td>
    <td data-l="Debit"><input type="text" inputmode="numeric" class="uang jmDebit" placeholder="0" aria-label="Debit baris ${i + 1}"></td>
    <td data-l="Kredit"><input type="text" inputmode="numeric" class="uang jmKredit" placeholder="0" aria-label="Kredit baris ${i + 1}"></td>
    <td data-l=""><button type="button" class="tombol kecil ikon-saja jmHapus" title="Buang baris" aria-label="Buang baris ${i + 1}">${ikonAksi('batal')}</button></td>
  </tr>`;
}

function bacaBarisJurnal() {
  return $$('#tabelJurnal tbody tr.baris-jurnal').map(tr => ({
    kode_akun: tr.querySelector('.jmAkun').value,
    debit: angkaDari(tr.querySelector('.jmDebit').value),
    kredit: angkaDari(tr.querySelector('.jmKredit').value)
  }));
}

function hitungSelisihJurnal() {
  const b = bacaBarisJurnal().filter(x => x.kode_akun || x.debit || x.kredit);
  const td = b.reduce((a, x) => a + x.debit, 0);
  const tk = b.reduce((a, x) => a + x.kredit, 0);
  const selisih = Math.round((td - tk) * 100) / 100;
  const el = $('#jmSelisih');
  const btn = $('#btnSimpanJurnal');
  if (!el || !btn) return;
  const lengkap = b.length >= 2 && b.every(x => x.kode_akun && (x.debit || x.kredit) && !(x.debit && x.kredit));
  el.innerHTML = `Debit ${rp(td)} · Kredit ${rp(tk)} · ` + (selisih === 0
    ? '<span class="lencana hijau">seimbang</span>'
    : `<span class="lencana merah">selisih ${rp(Math.abs(selisih))}</span>`);
  btn.disabled = !(selisih === 0 && lengkap && ($('#jmKet').value || '').trim());
}

async function tampilkanJurnalManual() {
  const w = $('#hasilJurnal');
  /* Data terakhir dulu + nomor panggilan (bagian 369): jawaban periode/cabang
     lama yang tiba belakangan tidak menimpa yang baru dipilih. */
  const tiket = ++_jrnTiket;
  const par = { periode: $('#jrnPeriode').value, cabang: $('#jrnCabang').value };
  /* Kerangka, bukan kata "Memuat…" — ia menempati ruang yang persis akan
     diisi, jadi layarnya tidak melompat saat datanya tiba (ada penjaganya). */
  if (!bacaSimpanLap('jurnal', par)) Rangka.pasang(w, rangkaLaporan());   // bagian 262
  const gambarJurnal = (d) => {
    _jurnalAkun = d.akun || [];
    /* uuid TIDAK dibuat ulang di sini (peninjau-rilis PAKET 12.7): panel bisa tetap terbuka saat daftarnya
       tergambar ulang, dan Simpan sesudah timeout harus membawa uuid yang sama supaya server mengenalinya
       sebagai duplikat. uuid baru hanya di bukaJurnalBaru. */
    const bolehUbah = bolehIzin('laporan_keuangan', 'ubah');
    const cabangBorang = $('#jrnCabang').value && $('#jrnCabang').value !== '*'
      ? $('#jrnCabang').value : APP_STATE.cabang;

    /* Formulir Jurnal baru di PANEL GESER (PAKET 12.7): layarnya tinggal daftar, tombol "+ Jurnal baru" di bar
       daftarnya. Isian, aturan seimbang, dan tombol simpannya tidak berubah. */
    _jurnalBorang = bolehUbah ? `
      <div id="borangJurnal">
        <p class="petunjuk">Untuk membetulkan catatan yang bukan uang tunai: salah akun beban, biaya
           dibayar di muka, gaji yang terutang. Uang tunai dicatat lewat menu Kas &amp; Bank.
           Yang tersimpan tidak bisa dihapus — kalau keliru, balikkan.</p>
        <div class="baris2">
          <div class="grup"><label>Tanggal</label><input type="date" id="jmTanggal" value="${tanggalLokal()}"></div>
          <div class="grup"><label>Cabang</label><input type="text" id="jmCabang" value="${esc(cabangBorang)}" disabled></div>
        </div>
        <div class="grup"><label>Keterangan</label>
          <input type="text" id="jmKet" placeholder="mis. Koreksi beban listrik Agustus yang tercatat ke beban gaji"></div>
        <div class="gulir-x" id="tabelJurnal"><table>
          <thead><tr><th>Akun</th><th class="kanan">Debit</th><th class="kanan">Kredit</th><th></th></tr></thead>
          <tbody class="bernomor-tabel">${barisJurnalHtml(0)}${barisJurnalHtml(1)}</tbody>
        </table></div>
        <div class="bar-alat" style="margin-top:10px">
          <button type="button" class="tombol" id="btnBarisJurnal">${ikonAksi('tambah')}<span>Baris</span></button>
          <div style="flex:1"></div>
          <span id="jmSelisih" class="petunjuk" style="margin:0"></span>
        </div>
      </div>` : '';

    const daftar = (d.jurnal || []);
    const baris = (j) => `<tr ${atributJurnal(j.uuid)}>
      <td data-l="Tanggal">${esc(tglTampil(j.tanggal))}<span class="petunjuk" style="display:block">${esc(j.no_jurnal)} · ${esc(j.cabang)}</span></td>
      <td data-l="Keterangan">${j.pembalik ? '<span class="lencana">pembalik</span>' + selaPil() : ''}${j.dibalik_oleh ? '<span class="lencana">sudah dibalik</span>' + selaPil() : ''}${esc(j.keterangan)}
        <span class="petunjuk" style="display:block">${j.baris.map(b =>
          `${esc(b.kode_akun)} ${esc(b.nama_akun)}: ${b.debit ? 'D ' + rpTeks(b.debit) : 'K ' + rpTeks(b.kredit)}`).join(' · ')}</span></td>
      <td class="kanan" data-l="Nominal">${rp(j.total)}</td>
      <td>${bolehUbah && !j.pembalik && !j.dibalik_oleh
        ? `<button type="button" class="tombol kecil ikon-saja" title="Balikkan jurnal ini" aria-label="Balikkan jurnal ini" data-balik-jurnal="${esc(j.uuid)}" data-no="${esc(j.no_jurnal)}">${ikonAksi('retur')}</button>` : ''}</td>
    </tr>`;

    w.innerHTML = tombolUnduh('jurnal', par) + `<div class="kartu laporan-uang isi-kerja">
      <div class="bar-alat"><h3 class="judul-tab">Jurnal penyesuaian ${esc(teksBulan(par.periode))}</h3><div style="flex:1"></div><span class="ekspor-baris sekunder-hp">${Admin.tombolEkspor('jurnal', par)}</span>
        ${bolehUbah ? `<button type="button" class="tombol utama" id="btnJurnalBaru">${ikonAksi('tambah')}<span>Jurnal baru</span></button>` : ''}</div>
      ${barisKet([esc(teksBulan(par.periode))], 'jurnal penyesuaian')}
      ${daftar.length ? `<div class="gulir-x"><table>
        <thead><tr><th>Tanggal</th><th>Keterangan</th><th class="kanan">Nominal</th><th></th></tr></thead>
        <tbody>${daftar.map(baris).join('')}</tbody></table></div>`
        : '<p class="petunjuk">Belum ada jurnal penyesuaian di periode ini.</p>'}
    </div>`;
  };
  try {
    await denganSimpananLap(w, 'jurnal', par, () => API.daftarJurnalManual(par), gambarJurnal, () => tiket === _jrnTiket);
  } catch (e) {
    if (tiket === _jrnTiket) w.innerHTML = `<div class="kartu"><div class="pesan galat">${esc(e.message)}</div></div>`;
  }
}
let _jrnTiket = 0;

/* ==================== DAFTAR KOREKSI BULANAN (bagian 572) ====================
 * Tab kedua di Jurnal & Tutup Buku. Keputusan pemilik bagian 569: semua
 * koreksi atas buku sebulan dibaca pemilik atau Head Admin SEBELUM bulan
 * dikunci. Kriteria dan nilainya disusun server (apiDaftarKoreksi) — layar
 * tidak menyaring sendiri. Periode & Cabang milik kedua tab: berpindah tab
 * memuat tab itu dengan saringan yang sedang dipilih.
 */
let jrnTab = 'penyesuaian';
let _korTiket = 0;

function muatTabJrn() {
  return jrnTab === 'koreksi' ? tampilkanKoreksi() : jrnTab === 'periode' ? tampilkanStatusPeriode() : tampilkanJurnalManual();
}

function pilihTabJrn(tab) {
  jrnTab = tab === 'koreksi' || tab === 'periode' ? tab : 'penyesuaian';
  $$('#tabJrn button').forEach(b => b.classList.toggle('aktif', b.dataset.tabJrn === jrnTab));
  $('#hasilJurnal').classList.toggle('sembunyi', jrnTab !== 'penyesuaian');
  $('#hasilKoreksi').classList.toggle('sembunyi', jrnTab !== 'koreksi');
  $('#hasilPeriode').classList.toggle('sembunyi', jrnTab !== 'periode');
  /* PAKET 16.1: bar tab di HP bisa digeser (isinya lebih lebar dari layar) — tab yang dipilih
     digulir sampai tampak penuh, cara yang sama dengan bar tab Keuangan (admin.js). */
  const bar = $('#tabJrn'), akt = bar.querySelector('button.aktif');
  if (akt) bar.scrollLeft = Math.max(0, akt.offsetLeft - bar.offsetLeft - (bar.clientWidth - akt.offsetWidth) / 2);
  return muatTabJrn();
}

/**
 * PAKET 16.1 (ADR-0675): tab "Status periode" — semua bulan dari bulan pertama buku sampai bulan
 * berjalan, dikunci atau belum. Hanya membaca; tidak disaring Periode/Cabang (bar di atas milik
 * tombol Tutup buku). Panggilan yang GAGAL menulis galatnya dan tidak menggambar tabel: daftar
 * kosong akan terbaca "semua terbuka" — kebalikan dari kenyataan.
 */
let _perTiket = 0;
async function tampilkanStatusPeriode() {
  const w = $('#hasilPeriode');
  const tiket = ++_perTiket;
  Rangka.pasang(w, rangkaLaporan());
  try {
    const d = await API.statusPeriode();
    if (tiket !== _perTiket) return;
    const daftar = d.periode || [];
    const kunci = daftar.filter(p => p.status === 'DIKUNCI').length;
    /* "Dikunci pada" = DD/MM/YY HH:MM tanpa detik (koreksi sesi diskusi, ADR-0675) — dari tglTampil + jamTampil. */
    const baris = (p) => {
      const dikunci = p.status === 'DIKUNCI';
      const lencana = dikunci ? '<span class="lencana hijau">Dikunci</span>'
        : '<span class="lencana' + (p.berjalan ? '' : ' kuning') + '">Terbuka</span>';
      return `<tr data-periode="${esc(p.periode)}"><td data-l="Periode">${esc(teksBulan(p.periode))}${p.berjalan ? '<br><span class="petunjuk">bulan berjalan</span>' : ''}</td>
        <td data-l="Status">${lencana}</td>${dikunci
          ? `<td data-l="Dikunci pada">${esc(tglTampil(p.tanggal_kunci) + (/^\d{2}:\d{2}/.test(jamTampil(p.tanggal_kunci)) ? ' ' + jamTampil(p.tanggal_kunci).slice(0, 5) : ''))}</td><td data-l="Oleh">${esc(p.oleh)}</td>`
          : '<td></td><td></td>'}</tr>`;
    };
    w.innerHTML = `<div class="kartu isi-kerja">
      <div class="bar-alat"><h3 class="judul-tab">Status periode</h3></div>
      ${barisKet([`${kunci} bulan dikunci`, `${daftar.length - kunci} bulan terbuka`], 'status periode')}
      <p class="petunjuk petunjuk-tentang">Bulan yang sudah Tutup buku tidak menerima transaksi baru.</p>
      <div class="gulir-x"><table>
        <thead><tr><th>Periode</th><th>Status</th><th>Dikunci pada</th><th>Oleh</th></tr></thead>
        <tbody>${daftar.map(baris).join('')}</tbody></table></div>
    </div>`;
  } catch (e) {
    if (tiket === _perTiket) w.innerHTML = `<div class="kartu"><div class="pesan galat">${esc(e.message)}</div></div>`;
  }
}

async function tampilkanKoreksi() {
  const w = $('#hasilKoreksi');
  /* Nomor panggilan (bagian 369): jawaban periode/cabang lama yang tiba
     belakangan tidak menimpa yang baru dipilih. */
  const tiket = ++_korTiket;
  const par = { periode: $('#jrnPeriode').value, cabang: $('#jrnCabang').value };
  Rangka.pasang(w, rangkaLaporan());
  try {
    const d = await API.daftarKoreksi(par);
    if (tiket !== _korTiket) return;
    const daftar = d.jurnal || [];
    const ringkas = (d.ringkas || []).map(r => esc(r.jenis) + ' ' + r.jumlah).join(' · ');
    const baris = (j) => `<tr ${atributJurnal(j.uuid)}>
      <td data-l="Tanggal">${esc(tglTampil(j.tanggal))}<span class="petunjuk" style="display:block">${esc(j.no_jurnal)} · ${esc(j.cabang)}</span></td>
      <td data-l="Jenis"><span class="lencana">${esc(j.jenis)}</span></td>
      <td data-l="Keterangan">${esc(j.keterangan)}
        <span class="petunjuk" style="display:block">${(j.baris || []).map(b =>
          `${esc(b.kode_akun)} ${esc(b.nama_akun)}: ${b.debit ? 'D ' + rpTeks(b.debit) : 'K ' + rpTeks(b.kredit)}`).join(' · ')}</span></td>
      <td class="kanan" data-l="Nilai">${rp(j.nilai)}</td>
    </tr>`;
    w.innerHTML = `<div class="kartu laporan-uang isi-kerja">
      <div class="bar-alat"><h3 class="judul-tab">Daftar koreksi ${esc(teksBulan(d.periode))}</h3></div>
      ${barisKet([esc(teksBulan(d.periode)), daftar.length ? `${daftar.length} jurnal — ${ringkas}` : ''], 'daftar koreksi')}
      <p class="petunjuk petunjuk-tentang">Semua koreksi atas buku di bulan ini: jurnal koreksi, pembalik, jurnal susulan,
         dan koreksi oleh Claude. Dibaca sebelum Tutup buku. Nilai dihitung tanpa baris antar cabang.</p>
      ${daftar.length ? `<div class="gulir-x"><table>
        <thead><tr><th>Tanggal</th><th>Jenis</th><th>Keterangan</th><th class="kanan">Nilai</th></tr></thead>
        <tbody>${daftar.map(baris).join('')}</tbody></table></div>`
        : '<p class="petunjuk">Tidak ada koreksi di periode ini.</p>'}
      ${d.terpotong ? '<p class="petunjuk">Hanya 500 jurnal terbaru yang ditampilkan.</p>' : ''}
    </div>`;
  } catch (e) {
    if (tiket === _korTiket) w.innerHTML = `<div class="kartu"><div class="pesan galat">${esc(e.message)}</div></div>`;
  }
}

async function simpanJurnalManual() {
  const h = await API.jurnalManual({
    uuid: _jurnalUuid,
    tanggal: $('#jmTanggal').value,
    cabang: $('#jmCabang').value,
    keterangan: $('#jmKet').value.trim(),
    baris: bacaBarisJurnal()
  });
  Admin.toast(h.duplikat ? 'Jurnal ini sudah tersimpan sebelumnya.' : 'Jurnal ' + h.no_jurnal + ' tersimpan.');
  Admin.tutupModal();   /* berhasil: panel tertutup; gagal: pemanggilnya menampilkan galat dan panel tetap terbuka */
  return tampilkanJurnalManual();
}

async function balikJurnalManual(uuid, no) {
  const ya = await Admin.tanya('Balikkan ' + no + '?',
    '<p class="petunjuk">Jurnal baru dibuat dengan angka yang persis kebalikannya, bertanggal hari ini. ' +
    'Keduanya tetap tercatat. Tidak bisa diurungkan.</p>', { ya: 'Balikkan', jenis: 'bahaya' });
  if (!ya) return;
  const h = await API.balikJurnalManual({ uuid });
  Admin.toast(h.membalik + ' dibalik oleh ' + h.no_jurnal + '.');
  return tampilkanJurnalManual();
}

/* ==================== BUKU BESAR PER AKUN (bagian 221) ====================
 *
 * Tab keempat Keuangan. Satu akun, satu periode: saldo awal, tiap mutasi
 * dengan SALDO BERJALAN yang dihitung server, saldo akhir. Alat telusur, bukan
 * alat catat — tidak ada satu pun tombol simpan di sini.
 *
 * Daftar akunnya HANYA yang bergerak atau bersaldo di periode itu, dari
 * server: dropdown berisi 40 akun yang 30 di antaranya kosong membuat orang
 * mengira laporannya rusak.
 */
let _bbAkun = '';
/* Akun Buku besar terakhir DIINGAT per pengguna di perangkat (ADR-0585): dengan akun
   yang sudah diketahui, daftar akun dan isi buku besarnya diminta BERSAMAAN — dulu
   berurutan, dua kali ±5 dtk server = 16 dtk terukur. Penyimpanan peramban bisa
   ditolak (mode pribadi); gagalnya cuma kembali ke urutan lama. */
const _kunciBbAkun = () => 'bb_akun|' + ((APP_STATE.user || {}).id_user || '');
function bacaBbAkun() { try { return localStorage.getItem(_kunciBbAkun()) || ''; } catch (e) { return ''; } }
function ingatBbAkun(kode) { try { if (kode) localStorage.setItem(_kunciBbAkun(), String(kode)); } catch (e) { /* abaikan */ } }

/* ==================== KLIK BARIS → SUMBER (bagian 538) ====================
 * Pemilik 23 Nov 2026: "setiap baris tabel bisa diklik dan lari ke sumber".
 * Baris yang membawa SATU akun (COA, Neraca, Neraca saldo, beban Laba Rugi,
 * Arus kas per akun, Konsolidasi) membuka Buku besar akun itu; baris Buku besar
 * membuka rincian jurnalnya. Satu penolong untuk semua pemanggil — layar tidak
 * merakit perpindahan sendiri-sendiri. Baris yang angkanya HITUNGAN (Laba Tahun
 * Berjalan, total, saldo awal/akhir) tidak bisa diklik: tidak ada satu akun pun
 * di belakangnya.
 */
/* PETUNJUK_KLIK_BARIS dan atributBukaAkun tinggal di pos.js: admin.js ikut memakainya. */

/** Buka Buku besar satu akun di layar Keuangan, pada bulan & cabang yang diminta. */
function bukaBukuBesar(kode, periode, cabang) {
  if (!kode || !bolehIzin('laporan_keuangan', 'lihat')) return;
  _bbAkun = String(kode);
  if (periode && /^\d{4}-\d{2}$/.test(periode)) {
    const cocok = Periode.BULANAN.find(([v]) => v !== 'kustom' && Periode.bulan(v) === periode);
    if (cocok) Periode.terapkan(PERIODE_KEU, cocok[0]);
    else { Periode.terapkan(PERIODE_KEU, 'kustom'); $('#keuPeriode').value = periode; }
  }
  const sel = $('#keuCabang');
  if (cabang && sel && [...sel.options].some(o => o.value === cabang)) sel.value = cabang;
  /* keuTerakhir diisi DULU: bukaLayar memuat Laba Rugi bila Keuangan belum pernah
     dibuka — satu panggilan server yang langsung dibuang. */
  keuTerakhir = tampilkanBukuBesar;
  bukaLayar('keuangan');
  return pilihTabKeu('bukubesar');
}

/* Dokumen sumber jurnal & mutasi stok (bagian 549): izin menunya, label tombol, ikonnya. */
const DOKUMEN_SUMBER = { NOTA: ['penjualan', 'Buka nota', 'nota'], PEMBELIAN: ['pembelian', 'Buka pembelian', 'pembelian'],
  TRANSFER: ['transfer', 'Buka transfer', 'transfer'], OPNAME: ['opname', 'Buka stok opname', 'opname'],
  RETUR_BELI: ['pembelian', 'Buka retur beli', 'retur'], PRODUKSI: ['produksi', 'Buka produksi', 'tampil'],
  KAS: ['kas', 'Buka dokumen kas', 'tampil'], SHIFT: ['shift', 'Buka laporan shift', 'tampil'],
  BARANG_RUSAK: ['rusak', 'Buka pengajuan barang rusak', 'tampil'],   // PAKET 430.2
  KLAIM_GARANSI: ['pembelian', 'Buka klaim garansi', 'retur'] };   // PAKET 435.1
/** d: { jenis, uuid, cabang, retur?, tanggal? } */
function bukaDokumenSumber(d) {
  const j = DOKUMEN_SUMBER[d.jenis];
  if (!j || !bolehIzin(j[0], 'lihat')) return;
  if (d.jenis === 'NOTA') return bukaRincianNota(d.cabang, d.uuid, d.retur);
  if (d.jenis === 'PEMBELIAN') return Admin.bukaPembelian(d.uuid, d.cabang);
  if (d.jenis === 'OPNAME') return Admin.bukaOpname(d.uuid, d.cabang);
  /* Laporan shift punya tirai sendiri DI BAWAH tirai umum: yang di atasnya ditutup dulu. */
  if (d.jenis === 'SHIFT') { Admin.tutupModal(); return bukaLaporanShift(d.uuid, d.cabang, false); }
  return Admin.bukaDokumenLuar(d);
}
/** Satu pintu klik baris → sumber (bagian 548). Barisnya dibuat atributSumber (pos.js). */
function bukaSumber(tr, jenis, isi) {
  if (jenis === 'tombol') { const b = tr.querySelector(isi.sel); return b && !b.disabled ? b.click() : undefined; }
  if (jenis === 'gulir') return gulirKeSumber(isi.sel);
  if (jenis === 'jurnal_dok') return bukaJurnalDokumen(isi);
  /* Pindah ke layar lain (Paket 2 butir 2.6): angka yang sumbernya satu LAYAR utuh (Piutang, Accurate,
     Neraca POS). `tab` = tab Laporan Keuangan yang dibuka. */
  if (jenis === 'layar') {
    bukaLayar(isi.ke);
    if (isi.ke === 'keuangan' && isi.tab) setTimeout(() => pilihTabKeu(isi.tab), 0);
    Lompat.keLayar(isi.ke, { sel: isi.sorot });   /* PAKET 444.2: tanda di kartu utama tujuan, sesudah isinya tampil */
    return;
  }
  if (jenis === 'jurnal') return bukaRincianJurnal(isi.uuid, isi.akun);
  if (jenis === 'pembelian') return Admin.bukaPembelian(isi.uuid, isi.cabang);
  if (jenis === 'dokumen') return bukaDokumenSumber(isi);
  if (jenis === 'stok') return Admin.bukaKartuStok(isi.sku, isi.cabang);
  if (jenis === 'shift') return bukaLaporanShift(isi.id, isi.cabang, false);
  if (jenis === 'opname') return Admin.bukaOpname(isi.uuid, isi.cabang);
  return Admin.bukaRincianBaris(jenis, isi);
}

const SUMBER_JURNAL = { PENJUALAN: 'Nota', POS: 'Nota', VOID: 'Void nota', PEMBELIAN: 'Pembelian', KAS: 'Kas & Bank', RETUR: 'Retur',
  RETUR_BELI: 'Retur beli', OPNAME: 'Stok opname', TRANSFER: 'Transfer',
  PENYESUAIAN: 'Penyesuaian', PENYUSUTAN: 'Penyusutan', PEROLEHAN_ASET: 'Aset masuk',
  LEPAS_ASET: 'Aset keluar', TUTUP_TAHUN: 'Tutup tahun', PULSA: 'Pulsa',
  PRODUKSI: 'Produksi', PRODUKSI_BATAL: 'Batal produksi', INJECT: 'Isi saldo inject', INJECT_COCOK: 'Cocokkan saldo inject', INJECT_BONUS: 'Redeem bonus inject',
  PRODUKSI_TERIMA: 'Terima produksi', BARANG_RUSAK: 'Barang rusak', KLAIM_GARANSI: 'Klaim garansi',
  /* PAKET 442.2: delapan sumber yang diposting server tetapi tampil sebagai kode mentah. Dijaga uji.js. */
  UTANG: 'Utang', PIUTANG: 'Piutang', GAJI: 'Gaji', SHIFT: 'Shift', SALDO_AWAL: 'Saldo awal', KOREKSI_HPP: 'Koreksi HPP',
  PEMBELIAN_BATAL: 'Batal pembelian', KOREKSI_ISI: 'Koreksi isi' };

/**
 * Jurnal sebuah dokumen (Paket 2 butir 2.6 B11): satu jurnal → langsung rinciannya; beberapa (jurnal +
 * koreksi/pembalik/biaya) → daftar yang tiap barisnya membuka rinciannya; nol → dikatakan, tidak dikarang.
 */
async function bukaJurnalDokumen(isi) {
  const masih = Admin.bukaMemuat('Jurnal ' + (isi.judul || 'dokumen'), 'jurnal');
  let d;
  try { d = await API.jurnalDokumen({ uuid: isi.uuid, awalan: isi.awalan, penanda: isi.penanda }); }
  catch (e) { return masih() && Admin.dokumen('Jurnal', `<div class="pesan galat">${esc(e.message)}</div>`); }
  if (!masih()) return;
  const j = d.jurnal || [];
  if (j.length === 1) return bukaRincianJurnal(j[0].uuid);
  Admin.dokumen('Jurnal ' + (isi.judul || 'dokumen'), j.length ? `
    <p class="petunjuk" style="margin:0 0 10px">${j.length} jurnal menunjuk dokumen ini — jurnal asal dan koreksi/pembaliknya. Ketuk untuk rinciannya.</p>
    <div class="gulir-x"><table><thead><tr><th>Tanggal</th><th>No jurnal</th><th>Keterangan</th><th class="kanan">Nilai</th></tr></thead><tbody>${
      j.map((x) => `<tr ${atributJurnal(x.uuid)}><td>${esc(tglTampil(x.tanggal))}</td><td>${esc(x.no_jurnal)}</td><td>${esc(x.keterangan || SUMBER_JURNAL[x.sumber] || x.sumber)}</td><td class="kanan">${rp(x.total)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="petunjuk">Belum ada jurnal yang menunjuk dokumen ini.</p>',
    '<button class="tombol" data-tutup="1">' + ikonAksi('batal') + '<span>Tutup</span></button>');
}

/** Rincian satu jurnal (baca-saja), dibuka dari baris Buku besar. `akun` disorot. */
async function bukaRincianJurnal(uuid, akun) {
  /* Pop-up kertas sejak memuat, rangka berbentuk dokumen, jawaban basi dibuang (ADR-0606 butir 3.3) —
     dulu rangkaLaporan (empat kotak + tabel) untuk SATU dokumen, lalu berganti gaya saat isi datang. */
  const masih = Admin.bukaMemuat('Rincian jurnal', 'jurnal');
  let d;
  try { d = await API.rincianJurnal({ uuid }); }
  catch (e) { return masih() && Admin.dokumen('Rincian jurnal', `<div class="pesan galat">${esc(e.message)}</div>`); }
  if (!masih()) return;
  const lintas = new Set(d.baris.map(b => b.cabang)).size > 1;
  const baris = d.baris.map(b => `<tr${b.kode_akun === akun ? ' class="sorot-akun"' : ''}>
      <td data-l="Akun">${esc(b.kode_akun)} ${esc(b.nama_akun)}${b.kode_akun === akun ? selaPil() + '<span class="lencana kuning">akun ini</span>' : ''}
        ${lintas || (b.keterangan && b.keterangan !== d.keterangan) ? `<span class="petunjuk" style="display:block;margin:0">${[lintas ? namaCabangBuku(b.cabang) : '', b.keterangan !== d.keterangan ? b.keterangan : ''].filter(Boolean).map(esc).join(' · ')}</span>` : ''}</td>
      <td class="kanan" data-l="Debit">${b.debit ? rp(b.debit) : ''}</td>
      <td class="kanan" data-l="Kredit">${b.kredit ? rp(b.kredit) : ''}</td></tr>`).join('');
  const jd = d.dokumen && DOKUMEN_SUMBER[d.dokumen.jenis];
  const bisaDok = !!jd && bolehIzin(jd[0], 'lihat');
  Admin.dokumen('Rincian jurnal', `
    <p class="petunjuk" style="margin:0 0 10px">${esc(d.no_jurnal)} · ${esc(tglTampil(d.tanggal))} · ${esc(SUMBER_JURNAL[d.sumber] || d.sumber || '—')} · ${esc(namaCabangBuku(d.cabang))}${d.pembalik ? selaPil() + '<span class="lencana abu">pembalik</span>' : ''}<br>${esc(d.keterangan)}</p>
    <div class="gulir-x"><table id="tabelRincianJurnal">
      <thead><tr><th>Akun</th><th class="kanan">Debit</th><th class="kanan">Kredit</th></tr></thead>
      <tbody>${baris}
        <tr class="tebal pisah"><td data-l="">Jumlah</td><td class="kanan" data-l="Debit">${rp(d.total_debit)}</td>
          <td class="kanan" data-l="Kredit">${rp(d.total_kredit)}</td></tr></tbody></table></div>`,
    '<button class="tombol" data-tutup="1">' + ikonAksi('batal') + '<span>Tutup</span></button>' +
    (bisaDok ? `<button class="tombol" id="btnJurnalDokumen" data-jenis="${esc(d.dokumen.jenis)}" data-uuid="${esc(d.dokumen.uuid)}" data-cabang="${esc(d.dokumen.cabang)}" data-retur="${esc(d.dokumen.retur || '')}" data-tanggal="${esc(d.dokumen.tanggal || '')}">${ikonAksi(jd[2])}<span>${jd[1]}</span></button>` : ''));
}

/** Penampil NOTA back office (bagian 541) — baca-saja; `retur` disorot "retur ini". */
async function bukaRincianNota(cabang, uuid, retur) {
  const masih = Admin.bukaMemuat('Nota', 'nota');   // ADR-0606 butir 3.3, lihat bukaRincianJurnal
  let d;
  try { d = await API.rincianNota({ cabang, uuid }); }
  catch (e) { return masih() && Admin.dokumen('Nota', `<div class="pesan galat">${esc(e.message)}</div>`); }
  if (!masih()) return;
  retur = retur || d.retur_asal || '';
  if (d.kiriman) return gambarRincianKiriman(d);
  const jam = String(d.jam || '').substring(0, 5);
  const v = d.void;
  const kepala = [d.no_nota, tglTampil(d.tanggal) + ' ' + jam, namaCabangBuku(d.cabang), 'Kasir ' + (d.nama_kasir || '—')].map(esc).join(' · ') + '<br>' +
    ['Shift ' + (d.id_shift || '—'), 'Pelanggan ' + (d.nama_pelanggan || d.kode_pelanggan || 'umum'), d.level_harga ? 'Harga ' + kodeRapi(d.level_harga) : ''].filter(Boolean).map(esc).join(' · ');
  const statusVoid = d.status === 'DIBATALKAN' ? `<div class="pesan galat" style="margin:0 0 12px">Di-void${
      v && v.pada ? ' ' + esc(waktuTampil(v.pada)) : ''}${v && v.oleh ? ' oleh ' + esc(v.oleh) : ''}${d.alasan_batal ? ' — ' + esc(d.alasan_batal) : ''}${
      v && v.peminta && v.peminta !== v.oleh ? ' (diajukan ' + esc(v.peminta) + ')' : ''}</div>` : '';
  const barang = d.item.map(i => `<tr><td data-l="Barang">${namaDulu(i.nama, i.nama_saat)}</td><td class="kanan" data-l="Qty">${qtySatuan(i.qty, i.satuan)}</td>
      <td class="kanan" data-l="Harga">${rp(i.harga)}</td><td class="kanan" data-l="Diskon">${i.diskon ? rp(i.diskon) : ''}</td><td class="kanan" data-l="Subtotal">${rp(i.subtotal)}</td></tr>`).join('');
  const brsR = (l, n, kelas) => `<tr${kelas ? ' class="' + kelas + '"' : ''}><td class="lbl" data-l="">${l}</td><td class="kanan" data-l="${esc(String(l).replace(/<[^>]*>/g, ''))}">${n}</td></tr>`;
  const ringkas = brsR('Subtotal', rp(d.subtotal)) +
    (d.diskon_nota ? brsR('Diskon nota' + (d.penyetuju_diskon ? ' <span class="petunjuk">disetujui ' + esc(d.penyetuju_diskon) + '</span>' : ''), '−' + rp(d.diskon_nota)) : '') +
    (d.ppn ? brsR(d.ppn_termasuk ? 'Termasuk PPN' : 'PPN', rp(d.ppn)) : '') + brsR('Total', rp(d.total), 'tebal pisah');
  const bayar = d.bayar.length ? d.bayar.map(b => `<tr><td data-l="Metode">${esc(labelMetode(b.metode))}${b.referensi ? ' <span class="petunjuk">' + esc(b.referensi) + '</span>' : ''}</td>
      <td class="kanan" data-l="Nominal">${rp(b.jumlah)}</td></tr>`).join('') : '<tr><td colspan="2">Belum ada pembayaran tercatat.</td></tr>';
  /* PAKET 14.4 (ADR-0671): tiap retur menjelaskan kronologinya — kepala (nomor, waktu, jenis, petugas, alasan),
     barang kembali + kondisi, barang pengganti + harga, ringkasan selisih + cara bayar. Kolom lama yang kosong
     tidak ditulis. */
  const lencanaKondisi = (k) => k === 'RUSAK' ? '<span class="lencana merah">Rusak</span>'
    : k === 'LAYAK_JUAL' ? '<span class="lencana abu">Layak jual</span>' : (k ? esc(kodeRapi(k)) : '');
  const jenisRetur = (j) => j === 'TUKAR' ? 'Tukar barang' : j === 'TUNAI' ? 'Retur tunai'
    : j === 'KEMBALI_KI' ? 'Kembali dari unit ecer' : kodeRapi(j);   /* PAKET 19.1 (ADR-0683) */
  const satuRetur = (r) => {
    const kembali = (r.item || []).filter(i => i.peran === 'RETUR'), ganti = (r.item || []).filter(i => i.peran !== 'RETUR');
    const qty = (i) => qtySatuan(i.qty, i.satuan);
    const baris2 = [tglTampil(r.tanggal) + (r.jam ? ' ' + String(r.jam).substring(0, 5) : ''), r.jenis ? jenisRetur(r.jenis) : '',
      r.petugas ? 'oleh ' + r.petugas : ''].filter(Boolean).map(esc).join(' · ');
    const arah = r.selisih > 0 ? 'dibayar pelanggan' : r.selisih < 0 ? 'dikembalikan ke pelanggan' : 'tanpa selisih';
    const cara = r.selisih && r.metode_selisih ? ' · ' + labelMetode(r.metode_selisih) : '';
    return `<p class="petunjuk retur-kepala" data-retur="${esc(r.uuid)}" style="margin:0 0 8px"><strong>${esc(r.no_dokumen)}</strong>${
        r.uuid === retur ? selaPil() + '<span class="lencana kuning">retur ini</span>' : ''}<br>${baris2}${r.alasan ? '<br>Alasan: ' + esc(r.alasan) : ''}</p>${
      kembali.length ? `<div class="gulir-x"><table class="tabel-retur-kembali"><thead><tr><th>Barang kembali</th><th class="kanan">Qty</th><th>Kondisi</th><th class="kanan">Nilai</th></tr></thead><tbody>${
        kembali.map(i => `<tr><td data-l="Barang kembali">${namaDulu(i.nama, i.nama_saat)}</td><td class="kanan" data-l="Qty">${qty(i)}</td>
          <td data-l="Kondisi">${lencanaKondisi(i.kondisi)}</td><td class="kanan" data-l="Nilai">${i.subtotal ? rp(i.subtotal) : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}${
      ganti.length ? `<div class="gulir-x" style="margin-top:8px"><table class="tabel-retur-ganti"><thead><tr><th>Barang pengganti</th><th class="kanan">Qty</th><th class="kanan">Harga</th><th class="kanan">Subtotal</th></tr></thead><tbody>${
        ganti.map(i => `<tr><td data-l="Barang pengganti">${namaDulu(i.nama, i.nama_saat)}</td><td class="kanan" data-l="Qty">${qty(i)}</td>
          <td class="kanan" data-l="Harga">${i.harga ? rp(i.harga) : ''}</td><td class="kanan" data-l="Subtotal">${i.subtotal ? rp(i.subtotal) : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="gulir-x" style="margin:8px 0 14px"><table class="ringkas-nota ringkas-retur"><tbody>${
        brsR('Nilai barang kembali', rp(r.nilai_retur)) + (ganti.length ? brsR('Nilai barang pengganti', rp(r.nilai_pengganti)) : '') +
        brsR('Selisih <span class="petunjuk">' + esc(arah + cara) + '</span>', rp(Math.abs(r.selisih || 0)), 'tebal pisah')}</tbody></table></div>`;
  };
  const returHtml = d.retur.length ? '<h4 style="margin:14px 0 6px">Retur atas nota ini</h4><div id="returNota">' + d.retur.map(satuRetur).join('') + '</div>' : '';
  const bolehJurnal = bolehIzin('laporan_keuangan', 'lihat');
  /* PAKET 14.4: satu "Buka jurnal retur" per retur; bila returnya lebih dari satu, labelnya memuat nomornya. */
  const labelJurnal = (j) => {
    if (j.sumber === 'VOID') return 'Buka jurnal void';
    if (j.sumber !== 'RETUR') return 'Buka jurnal';
    const r = d.retur.find(x => x.uuid === j.uuid_dokumen);
    return 'Buka jurnal retur' + (d.retur.length > 1 && r ? ' ' + r.no_dokumen : '');
  };
  const tombolJurnal = bolehJurnal ? d.jurnal.map(j => `<button class="tombol" data-nota-jurnal="${esc(j.uuid)}">${
    ikonAksi('jurnal')}<span>${esc(labelJurnal(j))}</span></button>`).join('') : '';
  Admin.dokumen('Nota ' + d.no_nota, `
    <p class="petunjuk" style="margin:0 0 10px">${kepala}</p>${statusVoid}
    <div class="gulir-x"><table id="tabelBarangNota"><thead><tr><th>Barang</th><th class="kanan">Qty</th><th class="kanan">Harga</th><th class="kanan">Diskon</th><th class="kanan">Subtotal</th></tr></thead>
      <tbody>${barang}</tbody></table></div>
    <div class="gulir-x" style="margin-top:8px"><table class="ringkas-nota"><tbody>${ringkas}</tbody></table></div>
    <h4 style="margin:14px 0 6px">Pembayaran</h4>
    <div class="gulir-x"><table id="tabelBayarNota"><tbody>${bayar}</tbody></table></div>${returHtml}
    ${d.catatan ? '<p class="petunjuk" style="margin:10px 0 0">Catatan: ' + esc(d.catatan) + '</p>' : ''}`,
    '<button class="tombol" data-tutup="1">' + ikonAksi('batal') + '<span>Tutup</span></button>' + tombolJurnal);
}

/**
 * PAKET 432.2 (ADR-0697): rincian SATU kiriman internal. Kiriman bukan penjualan — tanpa harga jual dan
 * tanpa pembayaran. Nilai modal = hpp_total (sumber jurnal 1-1910), hanya bila server mengirimnya
 * (lihat_harga_modal). "Salin untuk Accurate" menyalin rinciannya sebagai acuan mencatat di Accurate unit
 * ecer; tidak untuk kiriman yang di-void.
 */
function teksSalinKiriman(d) {
  const jumlah = d.item.reduce((a, i) => a + (Number(i.hpp_total) || 0), 0);
  const nilai = (v) => angkaModal(Math.round((Number(v) || 0) * 100) / 100);
  return ['Kiriman internal ' + d.no_nota,
    'Tanggal ' + tglCetak(d.tanggal) + ' · dari ' + d.cabang + ' · ke ' + (d.nama_pelanggan || d.kode_pelanggan || '—')]
    .concat(d.item.flatMap((i, n) => {
      const ms = modalSatuan(i.hpp_total, i.qty);
      return [(n + 1) + '. ' + (i.nama || i.nama_saat) + ' [' + i.sku + ']',
        '   ' + angkaModal(Number(i.qty) || 0) + (i.satuan ? ' ' + i.satuan : '') + ' × ' + (ms === null ? '—' : angkaModal(ms)) + ' = ' + nilai(i.hpp_total)];
    }))
    .concat(['Total ' + nilai(jumlah) + ' · lawan akun R/K Grosir']).join('\n');
}
function gambarRincianKiriman(d) {
  const jam = String(d.jam || '').substring(0, 5);
  const v = d.void;
  const modal = !!d.modal_kiriman;
  const kepala = [d.no_nota, tglTampil(d.tanggal) + ' ' + jam, namaCabangBuku(d.cabang), 'Kasir ' + (d.nama_kasir || '—')].map(esc).join(' · ') + '<br>' +
    ['Shift ' + (d.id_shift || '—'), 'Tujuan ' + (d.nama_pelanggan || d.kode_pelanggan || '—')].map(esc).join(' · ');
  const statusVoid = d.status === 'DIBATALKAN' ? `<div class="pesan galat" style="margin:0 0 12px">Di-void${
      v && v.pada ? ' ' + esc(waktuTampil(v.pada)) : ''}${v && v.oleh ? ' oleh ' + esc(v.oleh) : ''}${d.alasan_batal ? ' — ' + esc(d.alasan_batal) : ''}</div>` : '';
  const barang = d.item.map(i => {
    const ms = modalSatuan(i.hpp_total, i.qty);
    return `<tr><td data-l="Barang">${namaDulu(i.nama, i.nama_saat)}<div class="meta-kecil">${esc(i.sku)}</div></td><td class="kanan" data-l="Qty">${qtySatuan(i.qty, i.satuan)}</td>${
      modal ? `<td class="kanan" data-l="Modal rata-rata">${ms === null ? '' : rpModal(ms)}</td><td class="kanan" data-l="Nilai modal">${rp(i.hpp_total)}</td>` : ''}</tr>`;
  }).join('');
  const total = d.item.reduce((a, i) => a + (Number(i.hpp_total) || 0), 0);
  const ringkas = modal ? `<div class="gulir-x" style="margin-top:8px"><table class="ringkas-nota"><tbody><tr class="tebal pisah"><td class="lbl" data-l="">Total</td><td class="kanan" data-l="Total" id="totalKiriman">${rp(total)}</td></tr></tbody></table></div>` : '';
  const tombolJurnal = bolehIzin('laporan_keuangan', 'lihat') ? d.jurnal.map(j => `<button class="tombol" data-nota-jurnal="${esc(j.uuid)}">${
    ikonAksi('jurnal')}<span>${j.sumber === 'VOID' ? 'Buka jurnal void' : 'Buka jurnal'}</span></button>`).join('') : '';
  const bolehSalin = modal && d.status !== 'DIBATALKAN';
  Admin.dokumen('Kiriman ' + d.no_nota, `
    <p class="petunjuk" style="margin:0 0 10px">${kepala}</p>${statusVoid}
    <div class="gulir-x"><table id="tabelBarangNota"><thead><tr><th>Barang</th><th class="kanan">Qty</th>${
      modal ? '<th class="kanan">Modal rata-rata</th><th class="kanan">Nilai modal</th>' : ''}</tr></thead>
      <tbody>${barang}</tbody></table></div>${ringkas}
    ${d.catatan ? '<p class="petunjuk" style="margin:10px 0 0">Catatan: ' + esc(d.catatan) + '</p>' : ''}`,
    '<button class="tombol" data-tutup="1">' + ikonAksi('batal') + '<span>Tutup</span></button>' +
    (bolehSalin ? '<button class="tombol utama" id="btnSalinKiriman">' + ikonAksi('salin') + '<span>Salin untuk Accurate</span></button>' : '') +
    tombolJurnal);
  if (bolehSalin) {
    const teks = teksSalinKiriman(d);
    $('#btnSalinKiriman').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(teks);
        Admin.toast('Rincian kiriman disalin. Tempel sebagai acuan saat mencatat di Accurate.');
      } catch (x) { Admin.toast('Gagal menyalin: ' + (x && x.message || x), 'galat'); }
    });
  }
}

/**
 * Baris ringkasan (Per hari/kasir/cabang/shift) → Riwayat transaksi tersaring
 * (bagian 541). Tanggal = rentang satu hari; cabang lewat penyaring cabang bila
 * ada; shift & kasir dipasang di penyaring tab sesudah datanya tergambar.
 */
/**
 * Riwayat transaksi yang sudah tersaring. o: { tanggal? | dari?+sampai?, cabang?, id_user?,
 * id_shift?, judul }. Rentang dan pindah layar (Paket 2 butir 2.6 blok 3): kotak Dashboard
 * membawa rentang periodenya, dan dipanggil dari layar mana pun — Laporan Penjualan dibuka dulu.
 */
function bukaRiwayatSaring(o) {
  const pindah = !$('#layarLaporan')?.classList.contains('aktif');
  if (pindah) {
    /* LAP.dari diisi dulu supaya bukaLayar tidak memuat periode bawaannya (Hari ini) lebih dulu —
       satu panggilan server, dengan rentang yang diminta. */
    LAP.dari = LAP.dari || o.dari || o.tanggal || 'pindah';
    bukaLayar('laporan');
  }
  /* `o.tab` (Paket 2 butir 2.6, perluasan blok 3): angka void/diskon mendarat di tab Void/Diskon
     dengan rentang & cabang yang sama, bukan di Riwayat transaksi. */
  LAP.saringNota = { id_shift: o.id_shift || '', id_user: o.id_user || '', judul: o.judul || '' };
  LAP.tab = ['void', 'diskon', 'petugas', 'pelanggan', 'produk', 'shift'].includes(o.tab) ? o.tab : 'nota';
  let ganti = pindah;
  const dari = o.dari || o.tanggal, sampai = o.sampai || o.tanggal;
  if (dari && sampai && !($('#lapDari').value === dari && $('#lapSampai').value === sampai)) {
    Periode.isi(PERIODE_LAPORAN, dari, sampai); periodeLaporanDimuat = 'kustom'; ganti = true;
  }
  const sel = $('#lapCabang');
  if (o.cabang && sel && sel.value !== o.cabang && [...sel.options].some(x => x.value === o.cabang)) { sel.value = o.cabang; ganti = true; }
  const hasil = ganti ? tampilkanLaporan() : gambarTabLaporan(LAP.tab);
  /* PAKET 444.2: cincin di kartu daftar pada tab yang dibuka, digulir ke sana (di HP daftarnya di bawah layar). */
  Promise.resolve(hasil).then(() => Lompat.keLayar('laporan', { sel: '#layarLaporan .kartu:not(.statistik)', memuat: 'table' }), () => {});
  return hasil;
}

/** Tipe akun NERACA (sama dengan TIPE_NERACA, 08_Accounting.gs). Akun Laba Rugi dimulai dari nol
 *  tiap tahun, jadi "saldo awal = bulan lalu" hanya untuk tipe ini (Paket 2 butir 2.6). */
const TIPE_AKUN_NERACA = ['Aset', 'Liabilitas', 'Ekuitas'];
/**
 * Saldo awal Buku besar → Buku besar BULAN SEBELUMNYA, akun neraca saja (Paket 2 butir 2.6 tahap 1):
 * saldo akhir bulan lalu itulah saldo awal bulan ini. '' untuk akun Laba Rugi.
 */
function atributSaldoAwalBB(d, cabang) {
  if (!d || !d.akun || !TIPE_AKUN_NERACA.includes(String(d.akun.tipe)) || !/^\d{4}-\d{2}$/.test(String(d.periode))) return '';
  const [th, bl] = String(d.periode).split('-').map(Number);
  const lalu = bl === 1 ? (th - 1) + '-12' : th + '-' + String(bl - 1).padStart(2, '0');
  const atr = atributBukaAkun(d.akun.kode, lalu, cabang);
  return atr ? atr.replace(/^class="baris-klik"/, 'class="baris-klik tebal"').replace(/title="[^"]*"/, 'title="Saldo awal = saldo akhir ' + teksBulan(lalu) + ' — buka Buku besar bulan itu"') : '';
}

async function tampilkanBukuBesar() {
  const w = $('#hasilKeuangan');
  const tiket = ++_keuTiket;
  const par = { periode: $('#keuPeriode').value, cabang: $('#keuCabang').value, jam_hitung: true };   /* 5.10: boleh ≤ 5 menit, bertanda */
  if (!_bbAkun) _bbAkun = bacaBbAkun();
  const diminta = _bbAkun;
  /* Daftar akun + buku besarnya SATU simpanan (bagian 365): akun yang
     ditawarkan menentukan akun yang ditarik. */
  const ambil = async () => {
    /* Akun sudah diketahui → kedua panggilan BERSAMAAN (ADR-0585). Galat buku besar
       ditahan dulu: keputusannya baru bisa diambil sesudah daftar akunnya datang. */
    const [daftar, bbDiminta] = await Promise.all([
      API.daftarAkunBergerak(par),
      diminta ? API.bukuBesar({ ...par, kode_akun: diminta }).then((d) => ({ d }), (galat) => ({ galat })) : null
    ]);
    let akun = daftar.akun || [];
    if (diminta && akun.some(a => a.kode === diminta)) {
      if (bbDiminta.galat) throw bbDiminta.galat;
      return { akun, kode: diminta, d: bbDiminta.d };
    }
    /* Akun yang DIMINTA dibuka walau tidak bergerak di periode ini (bagian 538):
       klik dari COA/Neraca harus mendarat di akun yang diklik, bukan diam-diam
       di akun pertama daftar. Ia ditambahkan ke pilihan; kalau akunnya memang
       tidak ada lagi, baru jatuh ke akun pertama. */
    if (diminta) {
      if (!bbDiminta.galat) {
        const d = bbDiminta.d;
        akun = [{ kode: d.akun.kode, nama: d.akun.nama, tipe: d.akun.tipe, normal: d.akun.normal, diam: true }].concat(akun);
        return { akun, kode: diminta, d };
      }
      /* Hanya "akun tidak dikenal" yang jatuh ke akun pertama; galat jaringan dilempar —
         layar menulis galatnya, bukan diam-diam membuka akun lain (peninjau-rilis bagian 538). */
      if (bbDiminta.galat && bbDiminta.galat.kode !== 'NOTFOUND') throw bbDiminta.galat;
    }
    const kode = akun.length ? akun[0].kode : '';
    return { akun, kode, d: kode ? await API.bukuBesar({ ...par, kode_akun: kode }) : null };
  };
  const gambarBB = (h, segar) => {
    tandaDihitung(h.d);
    const akun = h.akun || [];
    _bbAkun = h.kode;
    if (segar) ingatBbAkun(h.kode);
    /* Akun yang DIMINTA bisa kosong/hilang (pembukaan pertama: belum ada
       pilihan) — simpan juga di bawah akun yang TERPILIH, karena itulah yang
       diminta pada pembukaan berikutnya. */
    if (segar && h.kode !== diminta) tulisSimpanLap('buku_besar', { ...par, kode_akun: h.kode }, h);

    const pilih = `<div class="kartu isi-kerja">
      <div class="saring-baris">
        <div class="kendali-penuh"><label>Akun</label>
          <select id="bbAkun" title="Akun" aria-label="Akun">
            ${akun.map(a => `<option value="${esc(a.kode)}" ${a.kode === _bbAkun ? 'selected' : ''}>${esc(a.kode)} — ${esc(a.nama)}${a.diam ? ' (tidak bergerak)' : ''}</option>`).join('')}
          </select></div>
      </div>
      <p class="petunjuk petunjuk-tentang">Riwayat satu akun: saldo awal bulan, setiap catatan yang menambah atau
         mengurangi, dan saldo sesudahnya. Hanya akun yang bergerak di periode ini yang
         ditawarkan. Nomor jurnal menunjukkan asal catatannya.</p>
    </div>`;

    if (!_bbAkun) {
      w.innerHTML = pilih.replace('</select></div>', '</select></div>') +
        '<div class="kartu"><p class="petunjuk">Tidak ada akun yang bergerak di periode ini.</p></div>';
      return;
    }

    const d = h.d;
    /* Nama sumber: SUMBER_JURNAL (satu daftar, dipakai juga rincian jurnal — bagian 538). */
    const SUMBER = SUMBER_JURNAL;
    const baris = (b) => `<tr class="baris-klik" tabindex="0" title="Buka rincian jurnal ${esc(b.no_jurnal)}" data-jurnal="${esc(b.uuid_jurnal)}">
      <td data-l="Tanggal">${esc(tglTampil(b.tanggal))}<span class="petunjuk" style="display:block">${esc(b.no_jurnal)}</span></td>
      <td data-l="Sumber">${esc(SUMBER[b.sumber] || b.sumber)}</td>
      <td data-l="Keterangan">${esc(b.keterangan)}</td>
      <td class="kanan" data-l="Debit">${b.debit ? rp(b.debit) : ''}</td>
      <td class="kanan" data-l="Kredit">${b.kredit ? rp(b.kredit) : ''}</td>
      <td class="kanan" data-l="Saldo"><strong>${rp(b.saldo)}</strong></td>
    </tr>`;

    w.innerHTML = pilih + tombolUnduh('buku_besar', { ...par, kode_akun: _bbAkun }) + `
      <div class="kartu laporan-uang isi-kerja">
        <div class="bar-alat"><h3 class="judul-tab">${esc(d.akun.kode)} ${esc(d.akun.nama)} — ${esc(teksBulan(d.periode))} · ${esc(namaCabangBuku(d.cabang))}</h3>
          </div>
        ${barisKet([esc(teksBulan(d.periode)), esc(namaCabangBuku(d.cabang))], 'buku besar')}
        <div class="gulir-x gulir-buku"><table>
          <thead><tr><th>Tanggal</th><th>Sumber</th><th>Keterangan</th>
            <th class="kanan">Debit</th><th class="kanan">Kredit</th><th class="kanan">Saldo</th></tr></thead>
          <tbody>
            ${/* STANDAR URUTAN TABEL (ADR-0724): terbaru di atas — Saldo akhir teratas, Saldo awal di bawah,
                 jumlah debit/kredit di baris terakhir. Server mengirim urut waktu naik (saldo berjalan). */''}
            <tr class="tebal"><td data-l="Tanggal">${esc(tglTampil(d.sampai))}</td><td data-l=""></td>
              <td data-l="Keterangan">Saldo akhir</td><td data-l=""></td><td data-l=""></td>
              <td class="kanan" data-l="Saldo"><strong>${rp(d.saldo_akhir)}</strong></td></tr>
            ${d.baris.slice().reverse().map(baris).join('')}
            <tr ${atributSaldoAwalBB(d, par.cabang) || 'class="tebal"'}><td data-l="Tanggal">${esc(tglTampil(d.dari))}</td><td data-l=""></td>
              <td data-l="Keterangan">Saldo awal</td><td data-l=""></td><td data-l=""></td>
              <td class="kanan" data-l="Saldo"><strong>${rp(d.saldo_awal)}</strong></td></tr>
            <tr class="tebal pisah"><td data-l="Tanggal"></td><td data-l=""></td>
              <td data-l="Keterangan">Jumlah · ${d.baris.length} catatan</td>
              <td class="kanan" data-l="Debit">${rp(d.total_debit)}</td>
              <td class="kanan" data-l="Kredit">${rp(d.total_kredit)}</td>
              <td class="kanan" data-l="Saldo"></td></tr>
          </tbody></table></div>
        ${d.baris.length ? '' : '<p class="petunjuk">Tidak ada catatan di periode ini — saldonya tidak berubah.</p>'}
      </div>`;
  };
  if (!bacaSimpanLap('buku_besar', { ...par, kode_akun: diminta })) Rangka.pasang(w, rangkaLaporan());   // bagian 262
  try {
    await denganSimpananLap(w, 'buku_besar', { ...par, kode_akun: diminta }, ambil, gambarBB,
      () => tiket === _keuTiket && keuTerakhir === tampilkanBukuBesar);
  } catch (e) {
    if (tiket === _keuTiket) w.innerHTML = `<div class="kartu"><div class="pesan galat">${esc(e.message)}</div></div>`;
  }
}

/* Keterangan koreksi HPP stok minus (bagian 554): dibaca di latar, sekali per bulan|cabang selama
   10 menit. Yang di bawah 1 % HPP cabangnya tidak ditulis. Gagal dibaca = tanpa kalimat. */
const _koreksiHpp = new Map();
async function isiKetKoreksiHpp(w, d, par, pc, tiket) {
  const kunci = d.periode + '|' + par.cabang + '|' + ((APP_STATE.user || {}).id_user || '');
  let x = _koreksiHpp.get(kunci);
  if (!x || Date.now() - x.waktu > 600000) {
    x = { waktu: Date.now(), janji: API.koreksiHppBulan({ periode: d.periode, cabang: par.cabang }) };
    _koreksiHpp.set(kunci, x);
    x.janji.catch(() => _koreksiHpp.delete(kunci));
  }
  let h;
  try { h = await x.janji; } catch (e) { return; }
  if (tiket !== _keuTiket) return;
  const el = w.querySelector('[data-ket-hpp]');
  if (!el) return;
  const hppDari = {};
  (pc || [{ cabang: d.cabang, penjualan_bersih: d.penjualan_bersih, laba_kotor: d.laba_kotor }]).forEach((c) => { hppDari[c.cabang] = Math.abs((Number(c.penjualan_bersih) || 0) - (Number(c.laba_kotor) || 0)); });
  const isi = ((h && h.per_cabang) || []).filter((c) => Math.abs(c.koreksi) >= 0.01 * (hppDari[c.cabang] || 0));
  el.hidden = !isi.length;
  el.innerHTML = isi.length ? 'HPP bulan ini memuat koreksi stok minus: ' + isi.map((c) => esc(c.cabang === kodeCabangPusat() ? TEKS_KANTOR : c.cabang) + ' ' + (c.koreksi > 0 ? '+' : '−') + rp(Math.abs(c.koreksi))).join(' · ') + '. Sebagian bisa berasal dari penjualan bulan sebelumnya.' : '';
}

/**
 * Buka sumber yang ditunjuk atribut sebuah elemen (baris, sel, kotak, atau baris di kotak "asal
 * angka"). Dipisah dari pendengar klik (Paket 2 butir 2.6) supaya kotak "asal angka" — yang hidup di
 * dalam .menu-lain dan karena itu diabaikan pendengar umum — memakai jalan yang SAMA.
 */
function jalankanSumber(tr) {
  if (tr.dataset.bukaSumber) return bukaSumber(tr, tr.dataset.bukaSumber, JSON.parse(tr.dataset.bukaIsi || '{}'));
  if (tr.dataset.lapshift) return bukaLaporanShift(tr.dataset.lapshift, tr.dataset.lapshiftCabang, true);
  if (tr.dataset.nota) return bukaRincianNota(tr.dataset.notaCabang, tr.dataset.nota, tr.dataset.notaRetur);
  if (tr.dataset.lapSaring) return bukaRiwayatSaring(JSON.parse(tr.dataset.lapSaring));
  if (tr.dataset.jurnal) return bukaRincianJurnal(tr.dataset.jurnal, _bbAkun);
  if (tr.dataset.lrCabang) {
    const sel = $('#keuCabang');
    if (sel && [...sel.options].some(o => o.value === tr.dataset.lrCabang)) { sel.value = tr.dataset.lrCabang; return tampilkanLabaRugi(); }
    return;
  }
  if (tr.dataset.bbAkun) return bukaBukuBesar(tr.dataset.bbAkun, tr.dataset.bbPeriode, tr.dataset.bbCabang);
}

/* PAKET 476 butir 9: pilihan "Rinci per cabang" di dropdown Cabang — hanya tab Laba Rugi. */
const RINCI_CABANG = '__rinci';

/**
 * Susunan Laba Rugi untuk tabelLaporan(): xs = satu laporan, atau satu per kolom (Rinci per cabang) — susunannya
 * satu, jadi kedua tampilan tidak bisa berbeda. klikAkun(kode, nama, nilai, i) dan klikTotal(kunci, nilai)
 * memulangkan atribut kliknya. Harga pokok dan beban POSITIF; minus hanya yang mengurangi grupnya.
 */
function susunLabaRugi(xs, d, klikAkun, klikTotal) {
  const satu = xs.length === 1, N = (f) => { const a = xs.map((x) => Number(f(x)) || 0); return satu ? a[0] : a; };
  const akun = (kunci, tanda) => {
    const peta = new Map();
    xs.forEach((x) => (x[kunci] || []).forEach((a) => peta.set(String(a.kode), a.nama)));
    return [...peta].sort((a, b) => a[0].localeCompare(b[0])).map(([kode, nama]) =>
      baris(kode, nama, (x) => ((x[kunci] || []).find((a) => String(a.kode) === kode) || {}).jumlah * (tanda || 1)));
  };
  const baris = (kode, nama, f) => { const nilai = N(f);
    return { kode, nama, nilai, atr: satu ? klikAkun(kode, nama, nilai, 0) : nilai.map((n, i) => n ? klikAkun(kode, nama, n, i) : '') }; };
  const potong = (kode, nama, kunci) => xs.some((x) => Number(x[kunci])) ? [baris(kode, nama, (x) => -x[kunci])] : [];
  const total = (nama, f, kunci) => ({ nama, nilai: N(f), atr: satu ? klikTotal(kunci) : undefined });
  const hasil = (nama, f, kunci, persen) => ({ hasil: nama, nilai: N(f), ket: satu && persen !== undefined ? persenLR(persen) : '', atr: satu ? klikTotal(kunci) : undefined });
  return [
    { grup: 'Pendapatan', baris: akun('rincian_pendapatan').concat(potong(d.akun_diskon, 'Diskon Penjualan', 'diskon_penjualan'), potong(d.akun_retur, 'Retur Penjualan', 'retur_penjualan')),
      total: total('Penjualan Bersih', (x) => x.penjualan_bersih, 'bersih') },
    { grup: 'Harga pokok', baris: akun('rincian_hpp'), total: total('Total Harga Pokok', (x) => x.hpp, 'hpp') },
    hasil('Laba Kotor', (x) => x.laba_kotor, 'kotor', d.margin_kotor_persen),
    { grup: 'Beban operasional', baris: akun('rincian_beban'), total: total('Total Beban Operasional', (x) => x.beban_operasional, 'beban') },
    hasil('Laba Usaha', (x) => x.laba_usaha, 'usaha'),
    { grup: 'Pendapatan & beban lain', baris: akun('rincian_pendapatan_lain').concat(akun('rincian_beban_lain', -1)),
      total: total('Total Pendapatan & Beban Lain', (x) => x.lain_lain === undefined ? x.pendapatan_lain - x.beban_lain : x.lain_lain, 'lain') },
    hasil('Laba Bersih', (x) => x.laba_bersih, 'laba', d.margin_bersih_persen)
  ];
}

async function tampilkanLabaRugi() {
  const w = $('#hasilKeuangan');
  const tiket = ++_keuTiket;
  const rinci = $('#keuCabang').value === RINCI_CABANG;
  const par = { periode: $('#keuPeriode').value, cabang: rinci ? '*' : $('#keuCabang').value, jam_hitung: true };   /* 5.10: boleh ≤ 5 menit, bertanda */
  if (rinci) par.rinci_cabang = true;
  /* Skeleton berbentuk laporannya, bukan kata 'Menghitung…' (ADR-0606 butir 3.3); bentuknya diingat per tab. */
  if (!bacaSimpanLap('laba_rugi', par)) Rangka.pasang(w, rangkaLaporan());
  const gambarLR = (d) => {
    tandaDihitung(d);
    /* Paket 2 butir 2.6 tahap 1–2: tiap angka Laba Rugi menunjuk sumbernya. Satu akun → Buku besar;
       beberapa akun → kotak "asal angka" berisi daftar akunnya (tiap akun → Buku besar); total →
       kotak "asal angka" berisi rumusnya. */
    const bb = (kode, cabang) => atributBukaAkun(kode, d.periode, cabang || par.cabang);
    /* Januari: jurnal tutup tahun bertanggal 1 Januari TAMPIL di Buku besar akun Laba Rugi tetapi
       TIDAK ikut angka Laba Rugi (agregatnya memisahkannya) — tautannya memberi keterangan. */
    const ketJan = String(d.periode).slice(5) === '01'
      ? ' Buku besar Januari juga memuat jurnal tutup tahun (1 Januari) yang tidak termasuk angka ini.' : '';
    const daftarAkun = (judul, rincian, total, cabang) => (rincian || []).length ? atributAsalAngka({ judul,
      ket: 'Jumlah ' + rincian.length + ' akun, ' + teksBulan(d.periode) + '. Ketuk akun untuk membuka Buku besarnya.' + ketJan,
      baris: rincian.map((x) => ({ label: x.kode + ' ' + x.nama, nilai: x.jumlah, atribut: bb(x.kode, cabang) })),
      total: { label: judul, nilai: total } }) : '';
    const rumus = (judul, baris, total) => atributAsalAngka({ judul, ket: 'Dihitung dari baris Laba Rugi di atas.', baris, total: { label: judul, nilai: total } });
    const klikAkun = (cabang) => (kode, nama, nilai, i) => !kode ? '' : ketJan
      ? daftarAkun(nama, [{ kode, nama, jumlah: nilai }], nilai, cabang && cabang[i]) : bb(kode, cabang && cabang[i]);
    const lain = (Number(d.pendapatan_lain) || 0) - (Number(d.beban_lain) || 0);
    const klikTotal = (k) => k === 'bersih' ? rumus('Penjualan Bersih', [
        { label: 'Penjualan Bruto', nilai: d.penjualan_bruto }, { label: '(−) Diskon Penjualan', nilai: -d.diskon_penjualan },
        { label: '(−) Retur Penjualan', nilai: -d.retur_penjualan }], d.penjualan_bersih)
      : k === 'hpp' ? daftarAkun('Total Harga Pokok', d.rincian_hpp, d.hpp)
      : k === 'kotor' ? rumus('Laba Kotor', [{ label: 'Penjualan Bersih', nilai: d.penjualan_bersih }, { label: '(−) Total Harga Pokok', nilai: -d.hpp }], d.laba_kotor)
      : k === 'beban' ? daftarAkun('Total Beban Operasional', d.rincian_beban, d.beban_operasional)
      : k === 'usaha' ? rumus('Laba Usaha', [{ label: 'Laba Kotor', nilai: d.laba_kotor }, { label: '(−) Total Beban Operasional', nilai: -d.beban_operasional }], d.laba_usaha)
      : k === 'lain' ? daftarAkun('Total Pendapatan & Beban Lain', (d.rincian_pendapatan_lain || []).concat((d.rincian_beban_lain || []).map((x) => ({ ...x, jumlah: -x.jumlah }))), lain)
      : rumus('Laba Bersih', [{ label: 'Laba Usaha', nilai: d.laba_usaha }, { label: '(+) Pendapatan Lain', nilai: d.pendapatan_lain },
        { label: '(−) Beban Lain', nilai: -d.beban_lain }], d.laba_bersih);
    const pc = Array.isArray(d.per_cabang) && d.per_cabang.length > 1 ? d.per_cabang : null;
    const namaCab = (c) => c === kodeCabangPusat() ? TEKS_KANTOR : c;
    const ketHpp = '<p class="ket-lr-cabang" data-ket-hpp hidden></p>';
    if (rinci) {
      /* Server lama (klien terbit beberapa menit lebih dulu) tidak mengirim rincian per cabang: jangan digambar nol. */
      const cab = Array.isArray(d.per_cabang) ? d.per_cabang : [];
      if (!cab.length || cab.some((x) => !x.rincian_beban)) throw new Error('Rincian per cabang belum tersedia dari server. Coba lagi beberapa menit lagi.');
      w.innerHTML = tombolUnduh('laba_rugi', { periode: par.periode, cabang: '*', jam_hitung: true }) +
        `<div class="kartu laporan-uang isi-kerja" id="kartuLRRinci">${barisKet([esc(teksBulan(d.periode)), 'hanya data POS, tanpa Accurate'], 'laporan keuangan')}<div class="judul-isi"><h3>Laba Rugi per cabang</h3></div>${
          tabelLaporan(susunLabaRugi(cab.concat(d), d, klikAkun(cab.map((x) => x.cabang).concat('*')), () => ''),
            { kolom: cab.map((x) => namaCab(x.cabang)).concat('Semua cabang') })}${ketHpp}</div>`;
      isiKetKoreksiHpp(w, d, par, pc, tiket);
      return;
    }
    /* Ringkasan per cabang (pemilik 22 Nov 2026): hanya bila server mengirim
       per_cabang (pilihan "Semua cabang"). Baris penutupnya angka gabungan d
       sendiri, bukan jumlah ulang di sini. Beban ditulis minus supaya tiap baris
       terjumlah ke kanan. Di HP hanya Cabang · Laba bersih · Margin (kelas
       rinci-lr disembunyikan). (Tanpa petik-balik di komentar ini.) */
    const selLR = (n, kelas = '', tebal = false) => `<td class="angka${kelas}${n < 0 ? ' uang-minus' : ''}">${tebal ? '<b>' + rp(n) + '</b>' : rp(n)}</td>`;
    const brsCab = (nama, x, kelas = '', atr = '') => `<tr${kelas ? ' class="' + kelas + '"' : ''} ${atr}><td>${esc(nama)}</td>${selLR(x.penjualan_bersih, ' rinci-lr')}${selLR(x.laba_kotor, ' rinci-lr')}${selLR(-x.beban_operasional, ' rinci-lr')}${selLR(x.lain_lain, ' rinci-lr')}${selLR(x.laba_bersih, '', true)}<td class="angka${x.margin_bersih_persen < 0 ? ' uang-minus' : ''}">${x.penjualan_bersih ? persenLR(x.margin_bersih_persen) : '—'}</td></tr>`;
    const ringkasCab = pc ? `<div class="kartu laporan-uang" id="kartuLRCabang"><div class="bar-alat"><h3>Ringkasan per cabang</h3></div><div class="gulir-x"><table class="lr-cabang">
      <thead><tr><th>Cabang</th><th class="angka rinci-lr">Penjualan bersih</th><th class="angka rinci-lr">Laba kotor</th><th class="angka rinci-lr">Beban</th><th class="angka rinci-lr">Lain-lain</th><th class="angka">Laba bersih</th><th class="angka">Margin</th></tr></thead>
      <tbody>${pc.map((x) => brsCab(namaCab(x.cabang), x, '',
        `class="baris-klik" tabindex="0" title="Buka Laba Rugi ${esc(x.cabang)}" data-lr-cabang="${esc(x.cabang)}"`)).join('')}
      ${brsCab('Semua cabang', { penjualan_bersih: d.penjualan_bersih, laba_kotor: d.laba_kotor, beban_operasional: d.beban_operasional, lain_lain: lain, laba_bersih: d.laba_bersih, margin_bersih_persen: d.margin_bersih_persen }, 'tebal pisah')}</tbody>
      </table></div><p class="ket-lr-cabang">Beban kantor hanya masuk baris ${TEKS_KANTOR} bila dicatat dengan Ditanggung oleh: ${TEKS_KANTOR}; selebihnya ikut toko pencatatnya.</p>${ketHpp}</div>` : '';
    w.innerHTML = tombolUnduh('laba_rugi', par) + ringkasCab + `<div class="kartu laporan-uang isi-kerja"><div class="bar-alat"><h3 class="judul-tab">Laba Rugi — ${esc(teksBulan(d.periode))} · ${esc(namaCabangBuku(d.cabang))}</h3></div>${
      barisKet([esc(teksBulan(d.periode)), esc(namaCabangBuku(d.cabang))], 'laporan keuangan')}${pc ? '<div class="judul-isi"><h3>Rincian per akun</h3></div>' : ''}${
      tabelLaporan(susunLabaRugi([d], d, klikAkun(), klikTotal))}${pc ? '' : ketHpp}</div>`;
    isiKetKoreksiHpp(w, d, par, pc, tiket);
  };
  try {
    await denganSimpananLap(w, 'laba_rugi', par, () => API.labaRugi(par), gambarLR,
      () => tiket === _keuTiket && keuTerakhir === tampilkanLabaRugi);
  } catch (e) { if (tiket === _keuTiket) w.innerHTML = `<div class="pesan galat">${esc(e.message)}</div>`; }
}

async function tampilkanNeraca() {
  const w = $('#hasilKeuangan');
  const tiket = ++_keuTiket;
  const par = { periode: $('#keuPeriode').value, cabang: $('#keuCabang').value, jam_hitung: true };   /* 5.10: boleh ≤ 5 menit, bertanda */
  /* Skeleton berbentuk laporannya, bukan kata 'Menghitung…' (ADR-0606 butir 3.3); bentuknya diingat per tab. */
  if (!bacaSimpanLap('neraca', par)) Rangka.pasang(w, rangkaLaporan());
  const gambarNeraca = (d) => {
    tandaDihitung(d);
    /* Paket 2 butir 2.6: 3-9100 = Laba Rugi Januari s.d. bulan ini (bukan satu akun) → asal angkanya. */
    const baris = (arr) => arr.filter((a) => !(String(a.kode) === '1-1200' && Math.abs(Number(a.jumlah) || 0) < 0.5))   /* 1-1200 ditutup — hanya tampil bila tak nol (bagian 430) */
      .map((a) => ({ kode: a.kode, nama: a.nama, nilai: a.jumlah, atr: String(a.kode) === '3-9100'
        ? atributAsalAngka({ ket: 'Dihitung dari Laba Rugi Januari s.d. ' + teksBulan(d.periode) + ' — bukan satu akun. Laba Rugi per bulan ada di tab Laba Rugi.', judul: a.kode + ' ' + a.nama,
          baris: [{ label: 'Laba Rugi Januari s.d. ' + teksBulan(d.periode), nilai: Number(a.jumlah) || 0, atribut: atributSumber('laporan_keuangan', 'Buka tab Laba Rugi', 'layar', { ke: 'keuangan', tab: 'labarugi' }) }] })
        : atributBukaAkun(a.kode, d.periode, par.cabang) }));
    /* Total = kotak "asal angka" berisi baris-baris pembentuknya. */
    const total = (nama, bagian, nilai) => ({ nama, nilai, atr: bagian.length ? atributAsalAngka({ judul: nama, ket: 'Saldo akhir ' + teksBulan(d.periode || par.periode) + '.',
      baris: bagian.map((b) => ({ label: b.nama, nilai: b.nilai, atribut: b.atr })), total: { label: nama, nilai } }) : '' });
    const jumlah = (arr) => arr.reduce((t, a) => t + (Number(a.jumlah) || 0), 0);
    const grup = (judul, arr, nama, nilai) => { const b = baris(arr); return { grup: judul, baris: b, total: total(nama, b, nilai) }; };
    /* kel tiap akun dari server (_grupAsetPos). Server lama belum mengirimnya: satu grup Aset, angkanya tetap benar. */
    const berkel = d.aset.every((a) => a.kel);
    const aset = berkel ? GRUP_ASET.map(([kel, judul, nama]) => { const isi = d.aset.filter((a) => a.kel === kel); return grup(judul, isi, nama, jumlah(isi)); })
      : [{ grup: 'Aset', baris: baris(d.aset), total: { nama: 'Jumlah Aset', nilai: d.total_aset } }];
    const utang = grup('Liabilitas', d.liabilitas, 'Total Liabilitas', d.total_liabilitas), modal = grup('Ekuitas', d.ekuitas, 'Total Ekuitas', d.total_ekuitas);
    const hasil = (nama, bagian, nilai) => { const t = total(nama, bagian, nilai); return { hasil: nama, nilai, atr: t.atr }; };
    const kanan = d.total_liabilitas + d.total_ekuitas;
    w.innerHTML = tombolUnduh('neraca', par) + (d.seimbang ? '' : `<div class="pesan galat">✗ Neraca TIDAK seimbang — selisih ${rp(d.selisih)}</div>`) + `
      <div class="kartu laporan-uang isi-kerja">${barisKet([esc(teksBulan(d.periode || par.periode)), esc(namaCabangBuku(d.cabang || par.cabang))], 'laporan keuangan')
        }<div class="judul-isi"><h3>Neraca</h3><span class="lencana ${d.seimbang ? 'hijau">Seimbang' : 'merah">Tidak seimbang'}</span></div>${
        tabelLaporan([...aset, hasil('Total Aset', aset.map((g) => g.total).filter((t) => t.nilai), d.total_aset), utang, modal,
          hasil('Total Liabilitas & Ekuitas', [utang.total, modal.total], kanan)])}</div>`;
  };
  try {
    await denganSimpananLap(w, 'neraca', par, () => API.neraca(par), gambarNeraca,
      () => tiket === _keuTiket && keuTerakhir === tampilkanNeraca);
  } catch (e) { if (tiket === _keuTiket) w.innerHTML = `<div class="pesan galat">${esc(e.message)}</div>`; }
}

/* ==================== LAPORAN TAHUNAN (PAKET 461 butir 1, 7, 9, 15, 16) ====================
 * Tab sesudah Neraca. Dua pilihan di atas: tahun dan bagian. Selalu seluruh usaha (semua cabang, pulsa,
 * dan unit ecer dari Accurate), jadi Periode dan Cabang disembunyikan selama tab ini terbuka.
 *
 * SATU jawaban server (API.laporanTahunan) untuk layar, dokumen A4, dan angka awal Simulasi pajak;
 * barisnya disusun barisTahunan() — dipakai layar DAN kertas, supaya keduanya tidak pernah berbeda.
 * Mengganti bagian tidak memanggil server lagi.
 */
let _ltData = null;      /* jawaban yang sedang tampil */
let _simPajak = null;    /* isian Simulasi pajak selama tabnya terbuka; tidak pernah disimpan */
const LT_BAGIAN = [['labarugi', 'Laba Rugi'], ['posisi', 'Posisi Keuangan'], ['modal', 'Modal'],
                   ['catatan', 'Catatan'], ['pajak', 'Pajak'], ['simulasi', 'Simulasi pajak']];
/* PAKET 462.7 — Cakupan: hanya cara MELIHAT Laba Rugi dan Posisi Keuangan. NPWP-nya satu, jadi pajak, simulasi, batas
   omzet, dan cetakan A4 selalu seluruh usaha. Tidak disimpan: tiap tab dibuka kembali ke Seluruh usaha. */
const LT_CAKUPAN = [['seluruh', 'Seluruh usaha'], ['pos', 'POS saja'], ['ecer', 'Ecer saja']];
const LT_KET_CAKUPAN = { seluruh: 'Seluruh usaha, termasuk ecer', pos: 'POS saja, tanpa ecer', ecer: 'Ecer saja, dari Accurate' };
let _ltCakupan = 'seluruh';
/** Data satu unit dalam bentuk yang dibaca barisTahunan; null bila jawabannya tidak memuat unit itu. */
const ltUnit = (d, c) => { const u = d && d.unit && d.unit[c]; return u ? { lr: u.lr, posisi: u.posisi, _unit: c } : null; };
const LT_RINCI = [['kas', 'Kas dan bank'], ['piutang', 'Piutang'], ['persediaan', 'Persediaan'],
                  ['tetap', 'Aset tetap'], ['utang_usaha', 'Utang usaha'], ['beban', 'Beban usaha']];
const LT_KATA_BENTUK = { OP: 'orang pribadi ', PT_PERORANGAN: 'PT perorangan ', CV: 'CV ', PT: 'PT ' };
const LT_KET_BENTUK = { OP: 'Tarif 5% sampai 35%, sesudah PTKP', PT_PERORANGAN: '22%, separuhnya untuk bagian omzet sampai Rp4,8 miliar',
                        CV: 'Sama dengan PT perorangan', PT: 'Sama dengan PT perorangan' };

/** Tab ini terbuka? Periode dan Cabang diganti Tahun dan Bagian. */
function modeTahunan(nyala) {
  const kartu = $('#layarKeuangan .kartu-kerja');
  if (kartu) kartu.classList.toggle('mode-tahunan', !!nyala);
  if (!nyala) _ltCakupan = 'seluruh';
}

/** Hanya untuk yang boleh melihat semua cabang: laporannya seluruh usaha. */
const bolehTabTahunan = () => !!APP_STATE.flag?.akses_lintas_cabang;
function pasangTabTahunan() {
  const b = $('#tabKeu button[data-tab-keu="tahunan"]');
  if (b) b.classList.toggle('sembunyi', !bolehTabTahunan());
}

/**
 * Baris satu bagian: [nama, nilai tahun ini, nilai tahun lalu, jenis]. jenis 1 = tebal, 2 = kepala
 * kelompok. Tahun lalu null bila tidak ada pembandingnya. Dipakai layar dan A4.
 */
function barisTahunan(bagian, k, l) {
  const B = (nama, f, jenis) => [nama, f(k), l ? f(l) : null, jenis || 0];
  const ada = (f) => !!(f(k) || (l && f(l)));
  /* PAKET 462.7: k._unit = 'pos' | 'ecer' bila yang digambar satu unit (ltUnit). Laba Rugi per unit berhenti di
     Laba sebelum pajak: pajaknya dihitung atas seluruh usaha. */
  const unit = k._unit || '';
  if (bagian === 'labarugi') return [
    B('Penjualan', (d) => d.lr.penjualan), B('Diskon dan retur', (d) => -d.lr.diskon_retur),
    B('Penjualan bersih', (d) => d.lr.penjualan_bersih, 1),
    B('Harga pokok penjualan', (d) => -d.lr.hpp), B('Laba kotor', (d) => d.lr.laba_kotor, 1),
    B('Beban usaha', (d) => -d.lr.beban), B('Laba usaha', (d) => d.lr.laba_usaha, 1),
    B('Pendapatan dan beban lain', (d) => d.lr.lain), B('Laba sebelum pajak', (d) => d.lr.laba_sebelum_pajak, 1)]
    .concat(unit ? [] : [B('Pajak penghasilan', (d) => -d.lr.pajak), B('Laba bersih', (d) => d.lr.laba_bersih, 1)]);
  if (bagian === 'modal') return [
    B('Modal awal tahun', (d) => d.modal.awal), B('Laba bersih', (d) => d.modal.laba),
    B('Prive', (d) => -d.modal.prive), B('Modal akhir tahun', (d) => d.modal.akhir, 1)];
  if (bagian === 'posisi') {
    const P = (nama, kunci, jenis) => B(nama, (d) => d.posisi[kunci], jenis);
    /* Baris yang di ecer selalu nol (Accurate tidak memuatnya) tidak ditampilkan di "Ecer saja". */
    const tampil = (kunci) => unit !== 'ecer' || ada((d) => d.posisi[kunci]);
    const r = [['Aset', null, null, 2], P('Kas dan bank', 'kas'), P('Piutang', 'piutang'), P('Persediaan', 'persediaan')];
    if (tampil('dimuka')) r.push(P('Biaya dibayar di muka', 'dimuka'));
    if (ada((d) => d.posisi.ppn)) r.push(P('PPN yang bisa dikurangkan', 'ppn'));
    r.push(P('Aset tetap', 'tetap'), P('Akumulasi penyusutan', 'akum'));
    if (ada((d) => d.posisi.aset_lain)) r.push(P('Aset lain', 'aset_lain'));
    if (unit === 'pos') r.push(P('R/K Unit Ecer', 'rk'));
    r.push(P('Jumlah aset', 'jumlah_aset', 1), ['Liabilitas dan modal', null, null, 2], P('Utang usaha', 'utang_usaha'));
    if (tampil('akrual')) r.push(P('Beban yang masih harus dibayar', 'akrual'));
    if (tampil('utang_pajak')) r.push(P('Utang pajak', 'utang_pajak'));
    if (ada((d) => d.posisi.liab_lain)) r.push(P('Liabilitas lain', 'liab_lain'));
    if (unit === 'ecer') r.push(P('R/K Grosir', 'rk'));
    r.push(P('Jumlah liabilitas', 'jumlah_liab', 1), P('Modal pemilik', 'modal'), P('Jumlah liabilitas dan modal', 'jumlah_lm', 1));
    return r;
  }
  if (bagian === 'catatan') {
    const r = [];
    LT_RINCI.forEach(([kunci, judul]) => {
      const a = (k.rinci && k.rinci[kunci]) || [], b = (l && l.rinci && l.rinci[kunci]) || [];
      const nama = [...new Set(a.concat(b).map((x) => x[0]))];
      if (!nama.length) return;
      const nilai = (arr, n) => { const x = arr.find((y) => y[0] === n); return x ? x[1] : 0; };
      const jumlah = (arr) => arr.reduce((s, x) => s + x[1], 0);
      r.push([judul, null, null, 2]);
      nama.forEach((n) => r.push([n, nilai(a, n), l ? nilai(b, n) : null, 0]));
      r.push(['Jumlah', jumlah(a), l ? jumlah(b) : null, 1]);
    });
    return r;
  }
  return [];
}

/**
 * Baris Perhitungan PPh satu tahun: [nama, jumlah, jenis]. rinci = true (A4) memuat tiap lapis tarif
 * dan baris Penyesuaian fiskal; di layar lapisnya diringkas ke "PPh setahun".
 */
function barisPajakTahunan(k, rinci) {
  const p = k.pajak, r = [];
  (p.langkah || []).forEach((x, i) => {
    if (/^Lapis /.test(x[0])) { if (rinci) r.push([x[1], x[2], 0]); return; }
    r.push([x[0], x[2], x[3] ? 1 : 0]);
    if (rinci && i === 0 && p.cara !== 'FINAL') r.push(['Penyesuaian fiskal', 0, 0]);
  });
  /* Banding butir A: PPh tahun lalu yang belum dibayar ikut ditagih tahun ini; yang disetor = isian 2026 +
     pembayaran lewat akun Utang PPh. */
  if (p.sisa_lalu) r.push(['Sisa tahun sebelumnya', p.sisa_lalu, 0]);
  if (p.disetor) r.push(['PPh yang sudah disetor', -p.disetor, 0]);
  r.push([p.kurang < 0 ? 'Lebih bayar' : 'Kurang bayar', Math.abs(p.kurang), 1]);
  return r;
}
/** Baris PPN setahun (butir 14), atau [] bila tidak ada PPN di tahun itu. */
function barisPpnTahunan(k) {
  const n = k.ppn || {};
  if (!n.keluaran && !n.masukan) return [];
  return [['PPN keluaran', n.keluaran, 0], ['PPN masukan berfaktur pajak', -n.dikurangkan, 0],
          [n.setor < 0 ? 'PPN lebih bayar' : 'PPN yang disetor', Math.abs(n.setor), 1]];
}

const ltDaftarBulan = (a) => { const n = a.map((p) => KAL_BULAN[Number(String(p).slice(5, 7)) - 1]);
  return (n.length > 2 ? n.slice(0, -1).join(', ') + ', dan ' + n[n.length - 1] : n.join(' dan ')) + ' ' + String(a[0]).slice(0, 4); };
/** Tanggal posisi: akhir bulan terakhir yang dihitung, atau hari ini bila bulannya masih berjalan. */
const ltTanggalPosisi = (k) => { if (k.berjalan) return tanggalLokal(); const [y, m] = String(k.sampai).split('-').map(Number);
  return k.sampai + '-' + String(new Date(y, m, 0).getDate()).padStart(2, '0'); };
const ltBulanSebelum = (p) => { const [y, m] = String(p).split('-').map(Number); return m > 1 ? y + '-' + String(m - 1).padStart(2, '0') : (y - 1) + '-12'; };

/** Kalimat di atas tabel: yang belum masuk dan yang tidak sama DITULIS, tidak ditutup baris penyeimbang. */
function pesanTahunan(bagian, d, cakupan) {
  const k = d.kini, T = d.tahun, p = [];
  /* PAKET 462.7: per unit. Isian Januari–Juli 2026 hanya ada untuk seluruh usaha; pesan tentang ecer tidak tampil
     di "POS saja"; yang tidak seimbang ditulis untuk unit yang sedang dilihat. */
  if (cakupan && cakupan !== 'seluruh') {
    const u = k.unit && k.unit[cakupan];
    if (bagian === 'labarugi' && T === '2026' && k.isi_2026) p.push('Angka Januari sampai Juli 2026 hanya ada untuk seluruh usaha, jadi tidak ikut di sini.');
    if (cakupan === 'ecer') {
      if (bagian === 'posisi') {
        const harap = k.berjalan ? ltBulanSebelum(k.sampai) : k.sampai;
        if (!k.neraca_ecer) p.push('Angka ecer dari Accurate belum masuk untuk ' + esc(teksBulan(harap)) + '.');
        else if (k.neraca_ecer < harap) p.push('Angka ecer dari Accurate baru sampai ' + esc(teksBulan(k.neraca_ecer)) + '.');
        if (Math.abs(k.rk.selisih) >= 1) p.push('R/K Unit Ecer di POS ' + rp(k.rk.pos) + ', R/K Grosir di Accurate ' + rp(k.rk.ecer) + ': selisih ' + rp(Math.abs(k.rk.selisih)) + '.');
      } else if (k.ecer_belum && k.ecer_belum.length) p.push('Angka ecer dari Accurate belum masuk untuk ' + esc(ltDaftarBulan(k.ecer_belum)) + '.');
      else if (!u) p.push('Angka ecer dari Accurate belum masuk untuk tahun ' + esc(T) + '.');
    }
    if (bagian === 'posisi' && u && u.posisi && Math.abs(u.posisi.selisih) >= 1) p.push('Jumlah aset belum sama dengan jumlah liabilitas dan modal: selisih ' + rp(Math.abs(u.posisi.selisih)) + '.');
    return p.map((x) => '<p class="pesan peringatan lt-pesan">' + x + '</p>').join('');
  }
  if (k.perlu_isi) p.push('Angka Januari sampai Juli 2026 belum diisi, jadi laporan ini baru memuat Agustus sampai Desember.' +
    (bolehIzin('setting', 'ubah') ? ' <button type="button" class="tautan-tentang" data-lt="isi">Isi sekarang</button>' : ''));
  if (bagian === 'posisi') {
    const harap = k.berjalan ? ltBulanSebelum(k.sampai) : k.sampai;
    if (!k.neraca_ecer) p.push('Angka ecer dari Accurate belum masuk untuk ' + esc(teksBulan(harap)) + '.');
    else if (k.neraca_ecer < harap) p.push('Angka ecer dari Accurate baru sampai ' + esc(teksBulan(k.neraca_ecer)) + '.');
    if (Math.abs(k.rk.selisih) >= 1) p.push('R/K Unit Ecer di POS ' + rp(k.rk.pos) + ', R/K Grosir di Accurate ' + rp(k.rk.ecer) + ': selisih ' + rp(Math.abs(k.rk.selisih)) + '.');
    if (Math.abs(k.posisi.selisih) >= 1) p.push('Jumlah aset belum sama dengan jumlah liabilitas dan modal: selisih ' + rp(Math.abs(k.posisi.selisih)) + '.');
  } else if (k.ecer_belum && k.ecer_belum.length) p.push('Angka ecer dari Accurate belum masuk untuk ' + esc(ltDaftarBulan(k.ecer_belum)) + '.');
  if (bagian === 'modal' && Math.abs(k.modal.selisih) >= 1) p.push('Modal akhir tahun berbeda ' + rp(Math.abs(k.modal.selisih)) + ' dari Modal pemilik di Posisi Keuangan.');
  if (bagian === 'pajak' && k.pajak.pph === null) p.push('Bentuk usaha belum dipilih, jadi pajak belum masuk laporan. <button type="button" class="tautan-tentang" data-lt="atur">Buka Pengaturan pajak</button>');
  if (bagian === 'pajak' && k.ppn && k.ppn.belum_faktur) p.push('PPN masukan ' + rp(k.ppn.belum_faktur) + ' belum bernomor faktur pajak, jadi belum dikurangkan.');
  return p.map((x) => '<p class="pesan peringatan lt-pesan">' + x + '</p>').join('');
}

const ltKepala = (a) => '<thead><tr>' + a.map((x, i) => '<th' + (i ? ' class="angka"' : '') + '>' + esc(x) + '</th>').join('') + '</tr></thead>';
const ltSel = (n) => '<td class="angka">' + (n == null ? '' : rp(n)) + '</td>';
/** Tabel tiga kolom (atau dua bila tanpa pembanding); di HP tegak tetap tabel (kelas lt). */
function tabelTahunan(baris, kepala) {
  const dua = kepala.length === 2;
  return '<div class="gulir-x"><table class="lt lt-susun" data-hp="tetap">' + ltKepala(kepala) + '<tbody>' + baris.map((r) => r[3] === 2
    ? '<tr class="kepala-lt"><td colspan="' + kepala.length + '">' + esc(r[0]) + '</td></tr>'
    : '<tr' + (r[3] ? ' class="tebal"' : '') + '><td>' + esc(r[0]) + '</td>' + ltSel(r[1]) + (dua ? '' : ltSel(r[2])) + '</tr>').join('') + '</tbody></table></div>';
}

/** Tiga alinea tetap Catatan atas Laporan Keuangan (butir 15): [judul, isi]. */
function alineaCatatan(bentuk) {
  return [['Umum', 'Usaha ' + (LT_KATA_BENTUK[bentuk] || '') + 'yang menjual pulsa, kartu perdana, dan aksesori ponsel. Laporan mencakup seluruh cabang, termasuk unit ecer.'],
          ['Dasar penyusunan', 'Laporan disusun menurut SAK EMKM, dengan dasar akrual, biaya historis, dan kelangsungan usaha.'],
          ['Kebijakan akuntansi', 'Persediaan dinilai dengan metode FIFO. Aset tetap disusutkan dengan metode garis lurus. Pendapatan diakui saat barang diserahkan.']];
}

function isiPilihanTahunan(d) {
  const sel = $('#ltTahun');
  if (!sel) return;
  const daftar = (d && d.daftar_tahun && d.daftar_tahun.length) ? d.daftar_tahun : [String(new Date().getFullYear())];
  const kini = (d && d.tahun) || sel.value || daftar[0];
  const html = daftar.map((t) => '<option value="' + esc(t) + '">Tahun ' + esc(t) + '</option>').join('');
  if (sel.dataset.isi !== html) { sel.innerHTML = html; sel.dataset.isi = html; }
  sel.value = daftar.indexOf(kini) >= 0 ? kini : daftar[0];
}

async function tampilkanTahunan() {
  const w = $('#hasilKeuangan');
  const tiket = ++_keuTiket;
  if (!$('#ltTahun').value) isiPilihanTahunan(null);
  const par = { tahun: $('#ltTahun').value };
  if (!bacaSimpanLap('laporan_tahunan', par)) Rangka.pasang(w, rangkaLaporan());
  const sah = () => tiket === _keuTiket && keuTerakhir === tampilkanTahunan && $('#ltTahun').value === par.tahun;
  try {
    await denganSimpananLap(w, 'laporan_tahunan', par, () => API.laporanTahunan(par), (d) => {
      _ltData = d;
      if (_simPajak && _simPajak.tahun !== d.tahun) _simPajak = null;
      isiPilihanTahunan(d);
      gambarTahunan();
    }, sah);
  } catch (e) { if (sah()) w.innerHTML = `<div class="kartu"><div class="pesan galat">${esc(e.message)}</div></div>`; }
}

/** Gambar bagian yang dipilih dari jawaban yang sudah ada — tanpa panggilan server. */
function gambarTahunan() {
  const w = $('#hasilKeuangan'), d = _ltData;
  if (!d || !d.kini) return;
  const bagian = $('#ltBagian').value || 'labarugi';
  /* PAKET 462.7: Cakupan hanya bisa dipilih di Laba Rugi dan Posisi Keuangan, dan hanya bila jawabannya memuat
     rincian per unit (simpanan laporan lama di perangkat belum memuatnya: beku sampai jawaban baru datang). Di
     bagian lain kotaknya beku bertulisan Seluruh usaha; pilihannya (_ltCakupan) pulih saat kembali. */
  const selCak = $('#ltCakupan'), bolehCak = (bagian === 'labarugi' || bagian === 'posisi') && !!d.kini.unit;
  const cakupan = bolehCak ? _ltCakupan : 'seluruh';
  if (selCak) { selCak.disabled = !bolehCak; selCak.value = cakupan; }
  if (bagian === 'simulasi') return gambarSimulasiPajak(w, d);
  const k = d.kini, l = d.lalu, T = d.tahun, luas = LT_KET_CAKUPAN[cakupan];
  const kepala = l ? ['Keterangan', T, l.tahun] : ['Keterangan', T];
  let ket = ['Tahun ' + esc(T), luas], isi = '', kaki = '';
  if (bagian === 'posisi') ket = ['Per ' + esc(tglTampil(ltTanggalPosisi(k))), luas];
  else if (bagian === 'modal') ket = ['Perubahan modal tahun ' + esc(T), luas];
  if (bagian === 'pajak') {
    if (k.pajak.pph === null) {
      ket = ['Tahun ' + esc(T), 'Perkiraan dari laba Rp' + esc(ribuan(k.pajak.laba)) + ' dan omzet Rp' + esc(ribuan(k.pajak.omzet))];
      isi = '<div class="gulir-x"><table class="lt" data-hp="tetap">' + ltKepala(['Bentuk usaha', 'Perkiraan PPh setahun']) + '<tbody>' +
        k.pajak.perkiraan.map((x) => '<tr><td>' + esc(PAJAK.NAMA_BENTUK[x.bentuk]) + '<small class="ket-total">' + esc(LT_KET_BENTUK[x.bentuk] || '') + '</small></td>' + ltSel(x.pph) + '</tr>').join('') + '</tbody></table></div>';
      kaki = '<p class="petunjuk lt-kaki">Hanya PPh usaha. Gaji pemilik dan pembagian laba belum dihitung.</p>';
    } else {
      ket = ['Tahun ' + esc(T), esc(PAJAK.NAMA_BENTUK[k.pajak.bentuk]) + ', ' + (k.pajak.cara === 'FINAL' ? 'final 0,5%' : 'tarif umum')];
      isi = tabelTahunan(barisPajakTahunan(k, false).map((r) => [r[0], r[1], null, r[2]]), ['Keterangan', 'Jumlah']);
      kaki = '<p class="petunjuk lt-kaki">Perkiraan dari pembukuan. Periksa bersama konsultan pajak sebelum menyetor dan melapor.</p>';
    }
    const ppn = barisPpnTahunan(k);
    if (ppn.length) isi += '<h4 class="lt-judul">PPN</h4>' + tabelTahunan(ppn.map((r) => [r[0], r[1], null, r[2]]), ['Keterangan', 'Jumlah']);
  } else if (cakupan !== 'seluruh') {
    /* Satu unit: dari jawaban yang SAMA, tanpa panggilan server. Ecer tanpa data: tabelnya tidak digambar (bukan
       nol) — yang tampil pesan bulan yang belum masuk. Pembanding tahun lalu memakai unit tahun lalu. */
    const ku = ltUnit(k, cakupan), lu = l ? ltUnit(l, cakupan) : null;
    const adaIsi = ku && (bagian === 'labarugi' || ku.posisi);
    if (adaIsi) {
      const lPakai = lu && (bagian === 'labarugi' || lu.posisi) ? lu : null;
      isi = tabelTahunan(barisTahunan(bagian, ku, lPakai), lPakai ? kepala : ['Keterangan', T]);
      kaki = '<p class="petunjuk lt-kaki">Hanya untuk melihat rinciannya. Pajak dan cetakan A4 tetap memakai seluruh usaha.</p>';
    }
  } else {
    isi = tabelTahunan(barisTahunan(bagian, k, l), kepala);
    if (bagian === 'catatan') isi = '<div class="lt-alinea">' + alineaCatatan(k.pajak.bentuk).map((x) => '<h4>' + esc(x[0]) + '</h4><p>' + esc(x[1]) + '</p>').join('') +
      '<h4 class="lt-judul">Rincian akun</h4></div>' + isi;
  }
  const bisaUbahIsi = T === '2026' && k.isi_2026 && bolehIzin('setting', 'ubah');
  w.innerHTML = '<i class="sumber-unduh" hidden data-unduh-cetak="tahunan"' + (bisaUbahIsi ? ' data-ubah-isi="1"' : '') + '></i>' +
    '<div class="kartu laporan-uang laporan-sempit isi-kerja" id="kartuTahunan" data-lt-bagian="' + esc(bagian) + '">' +
    '<div class="bar-alat"><h3 class="judul-tab">Laporan Tahunan ' + esc(T) + '</h3></div>' +
    barisKet(ket) + pesanTahunan(bagian, d, cakupan) + isi + kaki + '</div>';
}

/* ---------- Simulasi pajak (butir 9): untuk belajar. Tidak menyimpan, tidak menjurnal, tanpa Ekspor. ---------- */
const SIM_JENIS = { pph: ['PPh usaha', 'Pajak atas laba usaha, dibayar pemilik atau badan usahanya.'],
                    ppn: ['PPN', 'Pajak titipan pembeli. Yang disetor selisihnya, hanya bila sudah PKP. Pulsa dan perdana tidak ikut.'],
                    pph21: ['PPh 21 karyawan', 'Pajak gaji karyawan. Toko memotong dari gaji lalu menyetorkannya.'] };

/** Langkah hitung satu simulasi: [nama, cara hitung, jumlah, tebal]. Penghitungnya PAJAK — sama dengan laporan dan slip gaji. */
function langkahSimulasi(s) {
  const rb = PAJAK.ribuan;
  if (s.jenis === 'ppn') {
    const t = s.tarif, kel = PAJAK.ppn(s.ppn.jual, t, true), mas = PAJAK.ppn(s.ppn.beli, t, false), sel = kel - mas;
    return [['PPN keluaran', PAJAK.persen(t) + '/' + PAJAK.persen(100 + t) + ' × ' + rb(s.ppn.jual) + ', PPN di dalam harga jual', kel, 0],
            ['PPN masukan', PAJAK.persen(t) + '% × ' + rb(s.ppn.beli) + ', sudah dibayar ke supplier', -mas, 0],
            sel < 0 ? ['PPN lebih bayar', 'Masukan lebih besar, bisa dipakai bulan berikutnya', -sel, 1]
                    : ['PPN yang disetor', 'Keluaran dikurangi masukan', sel, 1]];
  }
  if (s.jenis === 'pph21') {
    const g = Math.max(0, s.pph21.gaji), st = s.pph21.status, b = PAJAK.pph21Bulan(g, st);
    const a = PAJAK.pph21Akhir({ brutoSetahun: g * 12, bulan: 12, status: st, sudahDipotong: b.pph * 11 });
    const lapis = (a.lapis || []).map((x) => x.tarif + '% × ' + rb(x.dasar)).join(' + ') || 'Gaji setahun tidak melebihi PTKP';
    return [['Potongan Januari sampai November', b.ket + ', tiap bulan', b.pph, 0],
            ['Gaji setahun', '12 × ' + rb(g), g * 12, 0],
            ['Biaya jabatan', '5% dari gaji, paling banyak 6.000.000', -a.biayaJabatan, 0],
            ['PTKP', st, -a.ptkp, 0],
            ['Penghasilan kena pajak', 'Gaji setahun dikurangi keduanya', a.pkp, 1],
            ['PPh 21 setahun', lapis, a.setahun, 0],
            ['Potongan Desember', 'Setahun dikurangi yang sudah dipotong 11 bulan', a.pph, 1]];
  }
  return PAJAK.pphUsaha({ bentuk: s.pph.bentuk, cara: 'UMUM', ptkp: s.pph.ptkp, laba: s.pph.laba, omzet: s.pph.omzet }).langkah;
}

/** Angka awal simulasi dari pembukuan tahun yang dibuka (bila ada); sesudah itu bebas diganti. */
function simulasiAwal(d) {
  const k = d.kini, t = Number(d.tarif_ppn) > 0 ? Number(d.tarif_ppn) : 11, n = k.ppn || {};
  return { tahun: d.tahun, jenis: 'pph', tarif: t,
    pph: { laba: k.pajak.laba, omzet: k.pajak.omzet, bentuk: k.pajak.bentuk || 'OP', ptkp: k.pajak.ptkp },
    ppn: { jual: n.keluaran > 0 ? Math.round(n.keluaran * (100 + t) / t) : 0, beli: n.dikurangkan > 0 ? Math.round(n.dikurangkan * 100 / t) : 0 },
    pph21: { gaji: 0, status: 'TK/0' } };
}

function gambarSimulasiPajak(w, d) {
  if (!_simPajak || _simPajak.tahun !== d.tahun) _simPajak = simulasiAwal(d);
  const s = _simPajak, J = SIM_JENIS[s.jenis];
  const grup = (label, isi) => '<div class="grup"><label>' + esc(label) + '</label>' + isi + '</div>';
  const uang = (label, bagian, kunci) => grup(label, '<input type="text" inputmode="numeric" class="uang" data-sim="' + bagian + '.' + kunci +
    '" aria-label="' + esc(label) + '" value="' + esc(ribuan(s[bagian][kunci])) + '">');
  const pilih = (label, bagian, kunci, daftar, nama, beku) => grup(label, '<select data-sim="' + bagian + '.' + kunci + '" aria-label="' + esc(label) + '"' + (beku ? ' disabled' : '') + '>' +
    daftar.map((v) => '<option value="' + esc(v) + '"' + (v === s[bagian][kunci] ? ' selected' : '') + '>' + esc(nama(v)) + '</option>').join('') + '</select>');
  const isian = s.jenis === 'ppn' ? uang('Penjualan termasuk PPN', 'ppn', 'jual') + uang('Pembelian berfaktur pajak', 'ppn', 'beli')
    : s.jenis === 'pph21' ? uang('Gaji sebulan', 'pph21', 'gaji') + pilih('Status PTKP', 'pph21', 'status', PAJAK.STATUS_PTKP, (v) => v)
    : uang('Laba sebelum pajak', 'pph', 'laba') + uang('Omzet setahun', 'pph', 'omzet') +
      pilih('Bentuk usaha', 'pph', 'bentuk', PAJAK.BENTUK.filter(Boolean), (v) => PAJAK.NAMA_BENTUK[v]) +
      pilih('Status PTKP', 'pph', 'ptkp', PAJAK.STATUS_PTKP, (v) => v, s.pph.bentuk !== 'OP');
  w.innerHTML = '<div class="kartu laporan-uang laporan-sempit isi-kerja" id="kartuTahunan" data-lt-bagian="simulasi">' +
    '<div class="bar-alat"><h3 class="judul-tab">' + esc(J[0]) + '</h3></div>' +
    barisKet([esc(J[1]) + ' Angka di sini hanya untuk mencoba dan tidak masuk pembukuan.']) +
    '<div class="sim" id="simIsian">' + grup('Pajak yang dicoba', '<select data-sim="jenis" aria-label="Pajak yang dicoba">' +
      Object.keys(SIM_JENIS).map((j) => '<option value="' + j + '"' + (j === s.jenis ? ' selected' : '') + '>' + esc(SIM_JENIS[j][0]) + '</option>').join('') + '</select>') + isian + '</div>' +
    '<div class="gulir-x"><table class="lt" data-hp="tetap">' + ltKepala(['Langkah', 'Jumlah']) + '<tbody id="simHasil"></tbody></table></div></div>';
  gambarHasilSimulasi();
}
function gambarHasilSimulasi() {
  const t = $('#simHasil');
  if (!t || !_simPajak) return;
  t.innerHTML = langkahSimulasi(_simPajak).map((x) => '<tr' + (x[3] ? ' class="tebal"' : '') + '><td>' + esc(x[0]) +
    '<small class="ket-total">' + esc(x[1]) + '</small></td>' + ltSel(x[2]) + '</tr>').join('');
}
/** Isian simulasi berubah: jenis atau bentuk usaha menggambar ulang isiannya; angka hanya menghitung ulang. */
function ubahSimulasi(el) {
  const s = _simPajak, kunci = el && el.dataset.sim;
  if (!s || !kunci || !_ltData) return;
  if (kunci === 'jenis') { s.jenis = SIM_JENIS[el.value] ? el.value : 'pph'; return gambarSimulasiPajak($('#hasilKeuangan'), _ltData); }
  const [bagian, k] = kunci.split('.');
  if (!s[bagian]) return;
  s[bagian][k] = el.tagName === 'SELECT' ? el.value : angkaDari(el.value);
  if (kunci === 'pph.bentuk') return gambarSimulasiPajak($('#hasilKeuangan'), _ltData);
  gambarHasilSimulasi();
}

/* ---------- Angka Januari sampai Juli 2026 (butir 16): setelan, bukan jurnal ---------- */
const ISI_2026 = [['penjualan', 'Penjualan sebelum diskon *', 'Ini yang menentukan batas omzet Rp4,8 miliar.'], ['diskon_retur', 'Diskon dan retur'],
                  ['hpp', 'Harga pokok penjualan'], ['beban', 'Beban usaha'], ['lain', 'Pendapatan dan beban lain'], ['prive', 'Prive'],
                  ['pph_disetor', 'PPh yang sudah disetor']];
function bukaIsi2026() {
  if (!bolehIzin('setting', 'ubah')) return;
  const lama = (_ltData && _ltData.tahun === '2026' && _ltData.kini.isi_2026) || {};
  const kotak = ([k, label, bantu]) => '<div class="grup"><label for="i26_' + k + '">' + esc(label) + '</label>' +
    '<input type="text" inputmode="numeric" class="uang" id="i26_' + k + '" autocomplete="off" value="' + (lama[k] ? esc(ribuan(lama[k])) : '') + '">' +
    (bantu ? '<p class="petunjuk" style="margin:4px 0 0">' + esc(bantu) + '</p>' : '') + '</div>';
  const dua = (a, b) => '<div class="baris2">' + kotak(a) + kotak(b) + '</div>';
  Admin.panel('Angka Januari–Juli 2026',
    '<div id="borangIsi2026"><p class="petunjuk" style="margin-top:0">Pembukuan di aplikasi mulai Agustus 2026. Isi jumlah tujuh bulan sebelumnya untuk seluruh usaha: semua cabang, pulsa, dan ecer.</p>' +
    kotak(ISI_2026[0]) + dua(ISI_2026[1], ISI_2026[2]) + dua(ISI_2026[3], ISI_2026[4]) + dua(ISI_2026[5], ISI_2026[6]) +
    '<p class="petunjuk">Hanya untuk Laporan Tahunan 2026. Tidak membuat jurnal dan tidak mengubah stok, kas, atau laporan bulanan.</p></div>',
    `<button class="tombol" data-tutup="1">${ikonAksi('batal')}<span>Batal</span></button>
     <button type="button" class="tombol utama" id="btnSimpanIsi2026">${ikonAksi('simpan')}<span>Simpan</span></button>`);
  Admin.jagaIsianPanel();
}
async function simpanIsi2026() {
  const d = {};
  ISI_2026.forEach(([k]) => { d[k] = angkaDari(($('#i26_' + k) || {}).value); });
  if (!(d.penjualan > 0)) return Admin.toast('Penjualan sebelum diskon wajib diisi.', 'galat');
  if (ISI_2026.some(([k]) => k !== 'lain' && d[k] < 0)) return Admin.toast('Hanya "Pendapatan dan beban lain" yang boleh minus.', 'galat');
  try {
    await API.tugas(() => API.simpanIsi2026(d));
    buangSimpanLap('laporan_tahunan', { tahun: '2026' });
    buangSimpanLap('laporan_tahunan', { tahun: '2027' });   /* pembanding 2027 memakai angka 2026 */
    $('#modalUmum')._isianAwal = null;
    Admin.tutupModal();
    Admin.toast('Angka Januari sampai Juli 2026 tersimpan.', 'sukses');
    if (keuTerakhir === tampilkanTahunan) tampilkanTahunan();
  } catch (e) { Admin.toast(e.message, 'galat'); }
}

/* ---------- Dokumen A4 (butir 1): empat bagian, tiap bagian mulai di halaman baru ---------- */
function cetakTahunan() {
  const d = _ltData;
  if (!d || !d.kini || $('#hasilKeuangan').dataset.basi) return Admin.toast('Tunggu laporannya selesai dimuat.', 'galat');
  const k = d.kini, l = d.lalu, T = d.tahun, s = APP_STATE.setting || {};
  const f = (x) => x == null ? '' : (x < 0 ? '(' + ribuan(Math.abs(Math.round(x))) + ')' : ribuan(Math.round(x)));
  const tabel = (baris, kepala) => '<table class="isi"><thead><tr>' + kepala.map((x, i) => '<th' + (i ? ' class="n"' : '') + '>' + esc(x) + '</th>').join('') + '</tr></thead><tbody>' +
    baris.map((r) => r[3] === 2 ? '<tr><td colspan="' + kepala.length + '"><b>' + esc(r[0]) + '</b></td></tr>'
      : '<tr><td>' + (r[3] ? '<b>' : '') + esc(r[0]) + (r[3] ? '</b>' : '') + '</td>' + [r[1], r[2]].slice(0, kepala.length - 1).map((v) => '<td class="n">' + (r[3] ? '<b>' : '') + f(v) + (r[3] ? '</b>' : '') + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  const kol = (awal) => l ? [awal, T, l.tahun] : [awal, T];
  const usaha = '<h1>' + esc(String(s.nama_usaha || 'SINDIKAT KARTU').toUpperCase()) + '</h1>' + (s.alamat_usaha ? '<p class="sub">' + esc(s.alamat_usaha) + '</p>' : '');
  const akhir = tglTampil(ltTanggalPosisi(k));
  const judul = (j, sub) => '<h2 class="judul-dok">' + esc(j) + '</h2><p class="sub">' + esc(sub) + ', dalam rupiah</p>';
  const catatan = (teks) => teks.length ? '<div class="catatan">' + teks.map((x) => '<p>' + x + '</p>').join('') + '</div>' : '';
  const teksPesan = (bagian) => [...new DOMParser().parseFromString(pesanTahunan(bagian, d), 'text/html').querySelectorAll('p')]
    .map((p) => { p.querySelectorAll('button').forEach((b) => b.remove()); return esc(p.textContent.trim()); });
  const posisi = barisTahunan('posisi', k, l), batas = posisi.findIndex((r) => r[0] === 'Liabilitas dan modal');
  const pajak = k.pajak.pph === null
    ? tabel(k.pajak.perkiraan.map((x) => [PAJAK.NAMA_BENTUK[x.bentuk], x.pph, null, 0]), ['Bentuk usaha', 'Perkiraan PPh setahun']) +
      catatan(['Bentuk usaha belum dipilih, jadi pajak belum masuk laporan. Angka di atas perkiraan PPh usaha untuk tiap bentuk usaha.'])
    : tabel(barisPajakTahunan(k, true).map((r) => [r[0], r[1], null, r[2]]), ['Keterangan', 'Jumlah']);
  const ppn = barisPpnTahunan(k);
  const hal = [
    usaha + judul('Laporan Laba Rugi', 'Tahun yang berakhir ' + akhir) + catatan(teksPesan('labarugi')) + tabel(barisTahunan('labarugi', k, l), kol('Keterangan')) +
      judul('Laporan Perubahan Modal', 'Tahun yang berakhir ' + akhir) + catatan(teksPesan('modal').filter((x) => /Modal akhir/.test(x))) + tabel(barisTahunan('modal', k, l), kol('Keterangan')),
    usaha + judul('Laporan Posisi Keuangan', 'Per ' + akhir) + catatan(teksPesan('posisi')) +
      tabel(posisi.slice(1, batas), kol('Aset')) + tabel(posisi.slice(batas + 1), kol('Liabilitas dan modal')),
    usaha + judul('Catatan atas Laporan Keuangan', 'Tahun yang berakhir ' + akhir) +
      alineaCatatan(k.pajak.bentuk).map((x, i) => '<h3>' + (i + 1) + '. ' + esc(x[0]) + '</h3><p>' + esc(x[1]) + '</p>').join('') +
      '<h3>4. Rincian akun</h3>' + tabel(barisTahunan('catatan', k, l), kol('Keterangan')),
    usaha + judul('Perhitungan Pajak Penghasilan', 'Tahun pajak ' + T) + pajak +
      (ppn.length ? '<h3>PPN</h3>' + tabel(ppn.map((r) => [r[0], r[1], null, r[2]]), ['Keterangan', 'Jumlah']) + catatan(teksPesan('pajak').filter((x) => /faktur pajak/.test(x))) : '') +
      catatan(['Perkiraan dari pembukuan. Periksa bersama konsultan pajak sebelum menyetor dan melapor.'])];
  let jendela;
  try { jendela = Struk.bukaJendelaDokumen('Laporan Tahunan ' + T); }
  catch (e) { return Admin.toast(e.message, 'galat'); }
  Struk.isiJendelaDokumen(jendela, 'Laporan Tahunan ' + T,
    hal.map((x, i) => '<section class="bagian"' + (i ? ' style="break-before:page;page-break-before:always;margin-top:0"' : '') + '>' + x + '</section>').join('') +
    '<div class="kaki">' + esc(String(s.nama_usaha || 'Sindikat Kartu')) + ' · v' + esc(CONFIG.VERSI) + ' · Laporan Tahunan ' + esc(T) + '</div>');
}

/* NERACA SALDO (bagian 518): per akun saldo awal, mutasi debit/kredit, saldo
   akhir satu bulan — dari apiNeracaSaldo, yang membaca jalur Neraca. Saldo
   menurut saldo normal akunnya, seperti Neraca. Kakinya: saldo akhir sisi
   debit = sisi kredit; yang timpang DITAMPILKAN sebagai galat, tidak disembunyikan. */
async function tampilkanNeracaSaldo() {
  const w = $('#hasilKeuangan');
  const tiket = ++_keuTiket;
  const par = { periode: $('#keuPeriode').value, cabang: $('#keuCabang').value, jam_hitung: true };   /* 5.10: boleh ≤ 5 menit, bertanda */
  /* Skeleton berbentuk laporannya, bukan kata 'Menghitung…' (ADR-0606 butir 3.3); bentuknya diingat per tab. */
  if (!bacaSimpanLap('neraca_saldo', par)) Rangka.pasang(w, rangkaLaporan());
  const gambarNS = (d) => {
    tandaDihitung(d);
    const baris = (a) => `<tr${a.hitungan ? ' style="color:var(--teks-redup)" title="Dihitung, bukan akun di buku: laba Januari s.d. bulan lalu"' : ' ' + atributBukaAkun(a.kode, d.periode, par.cabang)}>
      <td data-l="Kode">${esc(a.kode)}</td><td data-l="Akun">${esc(a.nama)}</td>
      <td class="angka" data-l="Saldo awal">${rp(a.saldo_awal)}</td>
      <td class="angka" data-l="Debit">${a.debit ? rp(a.debit) : ''}</td>
      <td class="angka" data-l="Kredit">${a.kredit ? rp(a.kredit) : ''}</td>
      <td class="angka" data-l="Saldo akhir"><strong>${rp(a.saldo_akhir)}</strong></td></tr>`;
    w.innerHTML = tombolUnduh('neraca_saldo', par) + `
      <div class="pesan ${d.seimbang ? 'sukses' : 'galat'}">
        ${d.seimbang ? '✓ Neraca saldo seimbang — saldo akhir sisi debit sama dengan sisi kredit'
                     : '✗ Neraca saldo TIDAK seimbang — selisih ' + rp(d.selisih)}
      </div>
      <div class="kartu laporan-uang isi-kerja"><div class="bar-alat"><h3 class="judul-tab">Neraca saldo — ${esc(teksBulan(d.periode))} · ${esc(namaCabangBuku(d.cabang))}</h3></div>
      ${barisKet([esc(teksBulan(d.periode)), esc(namaCabangBuku(d.cabang))], 'laporan keuangan')}
      <div class="gulir-x"><table>
        <thead><tr><th>Kode</th><th>Akun</th><th class="kanan">Saldo awal</th>
          <th class="kanan">Debit</th><th class="kanan">Kredit</th><th class="kanan">Saldo akhir</th></tr></thead>
        <tbody>${d.akun.map(baris).join('')}
          <tr class="tebal pisah"><td data-l=""></td><td data-l="">Jumlah mutasi${d.akun.length > 1 ? '<small class="ket-total">jumlah ' + d.akun.length + ' baris di atas</small>' : ''}</td><td data-l=""></td>
            <td class="angka" data-l="Debit">${rp(d.total_debit)}</td>
            <td class="angka" data-l="Kredit">${rp(d.total_kredit)}</td><td data-l=""></td></tr>
          <tr class="tebal"><td data-l=""></td><td data-l="">Saldo akhir sisi debit / kredit${d.akun.length > 1 ? '<small class="ket-total">jumlah ' + d.akun.length + ' baris di atas</small>' : ''}</td><td data-l=""></td>
            <td class="angka" data-l="Sisi debit">${rp(d.saldo_debit)}</td>
            <td class="angka" data-l="Sisi kredit">${rp(d.saldo_kredit)}</td><td data-l=""></td></tr>
        </tbody></table></div>
      ${d.akun.length ? '' : '<p class="petunjuk">Belum ada saldo maupun mutasi di periode ini.</p>'}</div>`;
  };
  try {
    await denganSimpananLap(w, 'neraca_saldo', par, () => API.neracaSaldo(par), gambarNS,
      () => tiket === _keuTiket && keuTerakhir === tampilkanNeracaSaldo);
  } catch (e) { if (tiket === _keuTiket) w.innerHTML = `<div class="pesan galat">${esc(e.message)}</div>`; }
}

/**
 * Kolom Nilai Uji kebenaran yang bisa diketuk (Paket 2 butir 2.6 B10): "Buku besar Rp X" → Buku besar akunnya
 * pada periode uji; sisi daftar (kartu stok, piutang, utang, saldo pulsa) → layarnya, HANYA untuk bulan berjalan
 * (pemilik 3 Des 2026, "Bulan berjalan saja" — layar daftar menunjukkan keadaan SEKARANG, bukan akhir bulan lalu).
 * Aset vs L+E → Neraca periode itu. Pemeriksaan tanpa `tujuan` tetap teks.
 */
function selNilaiUji(h, periode) {
  const t = h.tujuan;
  if (!t) return `<td>${esc(h.nilai)}</td>`;
  let atr = '';
  if (t.layar === 'neraca') atr = atributSumber('laporan_keuangan', 'Buka Neraca', 'layar', { ke: 'keuangan', tab: 'neraca' });
  else if (t.akun) {
    const kini = String(periode) === tanggalLokal().slice(0, 7);
    const izinLayar = { stok: 'stok', piutang: 'piutang', utang: 'utang', pulsa: 'pulsa' }[t.layar];
    atr = atributAsalAngka({ ket: kini ? 'Buku besar akhir ' + teksBulan(periode) + ' dibanding ' + t.banding + ' sekarang.'
        : 'Buku besar akhir ' + teksBulan(periode) + '. ' + t.banding + ' hanya bisa dibuka untuk bulan berjalan — layarnya menunjukkan keadaan sekarang, bukan akhir ' + teksBulan(periode) + '.',
      judul: h.uji, baris: [{ label: 'Buku besar ' + t.akun, nilai: Number(t.nilai_gl) || 0, atribut: atributBukaAkun(t.akun, periode, '*') },
        { label: t.banding + (kini ? '' : ' (sekarang)'), nilai: Number(t.nilai_banding) || 0,
          atribut: kini ? atributSumber(izinLayar, 'Buka ' + t.banding, 'layar', { ke: t.layar }) : '' }],
      total: { label: 'Selisih', nilai: (Number(t.nilai_gl) || 0) - (Number(t.nilai_banding) || 0) } });
  }
  return atr ? `<td class="baris-klik" ${atr.replace(/^class="baris-klik"\s*/, '')}>${esc(h.nilai)}</td>` : `<td>${esc(h.nilai)}</td>`;
}

async function tampilkanUji() {
  /* Bagian 306: di layar Jurnal & Tutup Buku, di wadahnya sendiri di atas
     daftar jurnal — pemeriksaan sebelum mengunci, bukan pengganti isinya. */
  const w = $('#hasilUji');
  Rangka.pasang(w, rangkaLaporan());
  /* Tiket (ADR-0606 butir 3.3): uji periode lama yang selesai belakangan tidak menimpa yang baru. */
  const tiket = w._tiketUji = (w._tiketUji || 0) + 1;
  const masih = () => w.isConnected && w._tiketUji === tiket;
  try {
    const d = await API.ujiKebenaran({ periode: $('#jrnPeriode').value });
    if (!masih()) return;
    w.innerHTML = `<div class="kartu"><h3>Uji kebenaran pembukuan — ${esc(teksBulan(d.periode))}</h3>
      <div class="gulir-x"><table><tr><th>Pemeriksaan</th><th>Nilai</th><th>Hasil</th></tr>
      ${/* TIGA keadaan. `lulus === null` berarti pemeriksaannya TIDAK BISA
           dijalankan — biasanya karena datanya gagal dibaca — dan itu bukan
           lulus maupun gagal. Menggambarnya sebagai salah satunya membuat
           pemeriksaan yang mati terlihat persis sama dengan yang hidup. */''}
      ${d.hasil.map(h => `<tr><td>${esc(h.uji)}</td>${selNilaiUji(h, d.periode)}
        <td class="${h.lulus === null ? 'uji-tak' : h.lulus ? 'uji-lulus' : 'uji-gagal'}">${
          h.lulus === null ? 'Tidak bisa diperiksa' : h.lulus ? 'Lulus' : 'Gagal'}</td></tr>`).join('')}
      </table></div></div>`;
  } catch (e) { if (masih()) w.innerHTML = `<div class="pesan galat">${esc(e.message)}</div>`; }
}

/* ==================== KERUGIAN PERSEDIAAN DI LAPORAN KEUANGAN (bagian 306) ====================
 * Dulu tab Laporan Penjualan. Rentangnya kini SATU BULAN dari periode
 * Keuangan (tanggal 1 s.d. akhir bulan), cabangnya dari #keuCabang. Penarik
 * dan penggambarnya tetap yang lama (tarikKerugian, gambarLapKerugian):
 * memindahkan tempat tidak boleh mengubah hitungannya.
 *
 * Unduhannya CETAK DOKUMEN, bukan ekspor server: laporan ini disusun klien
 * dari empat sumber, dan menghitungnya ulang di server berarti dua kode untuk
 * angka yang sama — yang menyimpang di laporan kerugian adalah angka yang
 * dibawa orang ke luar (CLAUDE.md, "Hitungan kedua atas hal yang sama").
 */
let _keuKerugian = null;

function rentangBulanKeu(periode) {
  const [y, m] = String(periode || '').split('-').map(Number);
  if (!y || !m) return null;
  const akhir = new Date(y, m, 0).getDate();
  return { dari: periode + '-01', sampai: periode + '-' + String(akhir).padStart(2, '0') };
}

async function tampilkanKerugianKeu() {
  const w = $('#hasilKeuangan');
  /* Nomornya diambil SEBELUM jalan keluar di bawah (peninjau-rilis): pindah ke
     Back Office selagi Kerugian SK01 dimuat dulu tidak menyusul panggilan
     lama, dan kerugian SK01 tergambar di bawah pilihan Back Office. */
  const tiket = ++_keuTiket;
  _keuKerugian = null;
  const r = rentangBulanKeu($('#keuPeriode').value);
  if (!r) { w.innerHTML = '<div class="kartu"><p class="petunjuk">Pilih bulan dulu.</p></div>'; return; }
  const par = { dari: r.dari, sampai: r.sampai, cabang: $('#keuCabang').value };
  /* Back Office tidak punya stok, kasir, atau sheet cabang — tidak ada yang ditarik. */
  if (par.cabang && par.cabang === kodeCabangPusat()) {
    w.innerHTML = '<div class="kartu"><p class="petunjuk">Back Office tidak punya persediaan. Pilih salah satu toko atau Semua cabang.</p></div>';
    return;
  }
  /* Cetak hanya dari angka SEGAR (bagian 365): selama angka lama tampil,
     yang tercetak tidak boleh angka bulan/cabang sebelumnya — _keuKerugian
     dikosongkan di awal fungsi. */
  if (!bacaSimpanLap('kerugian', par)) Rangka.pasang(w, rangkaLaporan());
  /* Balapan: tab atau periode sudah berganti selama menunggu. */
  const sah = () => tiket === _keuTiket && keuTerakhir === tampilkanKerugianKeu && $('#keuPeriode').value === par.dari.slice(0, 7);
  try {
    await denganSimpananLap(w, 'kerugian', par, () => tarikKerugian(par), (d, segar) => {
      if (segar) _keuKerugian = { d, par };
      gambarLapKerugian(w, d);
      /* Cetak A4 tampil di baris Periode/Cabang (> 620) dan di ⋮ (HP) — dibangun dari penanda ini (ADR-0649). */
      if (bolehTabKerugian()) w.insertAdjacentHTML('afterbegin', '<i class="sumber-unduh" hidden data-unduh-cetak="kerugian"></i>');
    }, sah);
  } catch (e) {
    if (sah()) w.innerHTML = `<div class="kartu"><div class="pesan galat">${esc(e.message)}</div></div>`;
  }
}

/** Dokumen A4 Kerugian persediaan — isinya penyusun cetak yang sama dengan dulu. */
function cetakKerugianKeu() {
  if (!_keuKerugian) return;
  const { d, par } = _keuKerugian;
  const s = APP_STATE.setting || {};
  const t = new Date();
  const info = (k, v) => `<tr><td class="k">${esc(k)}</td><td>${v}</td></tr>`;
  const cab = par.cabang && par.cabang !== '*' ? par.cabang : 'Semua cabang';
  let jendela;
  try { jendela = Struk.bukaJendelaDokumen('Kerugian persediaan'); }
  catch (e) { return Admin.toast(e.message, 'galat'); }
  const html = `<h1>${esc(String(s.nama_usaha || 'SINDIKAT KARTU').toUpperCase())}</h1>` +
    (s.alamat_usaha ? `<p class="sub">${esc(s.alamat_usaha)}</p>` : '') +
    `<h2 class="judul-dok">Kerugian Persediaan</h2>
    <table class="info">
      ${info('Periode', esc(tglTampil(par.dari)) + ' – ' + esc(tglTampil(par.sampai)))}
      ${info('Cabang', esc(cab))}
      ${info('Dicetak', esc(tglTampil(tanggalLokal(t))) + ' ' + esc(String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0')) +
              ' oleh ' + esc(APP_STATE.user?.nama || '—'))}
    </table>
    <section class="bagian">${isiCetakKerugian(d)}</section>
    <div class="kaki">${esc(String(s.nama_usaha || 'Sindikat Kartu'))} · v${esc(CONFIG.VERSI)} · ${esc(tglTampil(par.dari))} – ${esc(tglTampil(par.sampai))}</div>`;
  Struk.isiJendelaDokumen(jendela, 'Kerugian persediaan ' + par.dari + ' – ' + par.sampai, html);
}

/**
 * Riwayat nota — HANYA shift yang sedang berjalan.
 *
 * Diminta admin toko 29 Agu 2026: kasir berikutnya tidak boleh menelusuri nota
 * kasir sebelumnya di perangkat yang sama. Sebelum ini layar ini menampilkan
 * SELURUH nota hari itu di perangkat tersebut — kasir sore membuka Riwayat dan
 * melihat, serta bisa mencetak ulang, seluruh penjualan pagi.
 *
 * Yang menyaring adalah `id_shift` pada notanya, bukan jam: shift bisa melewati
 * tengah malam, dan menyaring dengan tanggal akan memotong shift malam persis
 * di tengahnya.
 *
 * Perlu dikatakan jujur: ini MENYEMBUNYIKAN, bukan mengamankan. Notanya tetap
 * ada di IndexedDB perangkat ini dan di server, dan siapa pun yang tahu caranya
 * tetap bisa membacanya lewat konsol peramban. Yang benar-benar mengikat adalah
 * izin void dan log audit; layar ini hanya menutup jalur yang MUDAH.
 */
async function gambarRiwayat() {
  const semua = await DB.all('penjualan');
  const shift = APP_STATE.idShift;
  /* Tanpa shift aktif, tidak ada yang ditampilkan sama sekali — bukan jatuh
     kembali ke "hari ini". Jatuh ke hari ini justru mengembalikan persis
     keadaan yang sedang diperbaiki, dan tepat pada keadaan yang paling sering
     terjadi: kasir baru datang, shiftnya belum dibuka. */
  const rows = (shift ? semua.filter(n => String(n.id_shift) === String(shift)) : [])
    .sort((a, b) => b.jam.localeCompare(a.jam));
  if (!shift) {
    $('#isiRiwayat').innerHTML = '<p style="color:var(--teks-redup)">Shift belum dibuka. ' +
      'Riwayat menampilkan nota shift yang sedang berjalan.</p>';
    return;
  }
  $('#isiRiwayat').innerHTML = rows.length ? `<div class="gulir-x"><table>
    <tr><th>No Nota</th><th>Jam</th><th class="angka">Total</th><th>Sinkron</th><th></th></tr>
    ${rows.map(n => `<tr><td>${esc(n.no_nota)}</td><td>${esc(n.jam)}</td>
      <td class="angka">${rp(n.total)}</td>
      <td><span class="lencana ${n.status_sync === 'SYNCED' ? 'hijau' : 'kuning'}">${n.status_sync === 'SYNCED' ? 'terkirim' : 'menunggu'}</span></td>
      <td><button class="tombol" data-cetak="${esc(n.uuid)}" style="padding:6px 10px;font-size:var(--fs-13)">Cetak ulang</button></td>
    </tr>`).join('')}</table></div>` : '<p style="color:var(--teks-redup)">Belum ada nota di shift ini.</p>';
}

/**
 * Cari SATU nota lama menurut nomornya — pencocokan PERSIS.
 *
 * Persis, bukan "mengandung", dan itu inti kesepakatannya: pencocokan sebagian
 * mengembalikan daftar, dan daftar itulah yang sedang ditutup. Dengan pencocokan
 * persis, yang bisa menemukan nota lama hanyalah orang yang sudah memegang
 * nomornya — yaitu pelanggan yang membawa struknya.
 *
 * Dicari di perangkat ini saja (IndexedDB). Nota dari perangkat lain memang
 * tidak akan ketemu; itu batas yang jujur, dan layarnya mengatakannya.
 */
async function cariNotaLama() {
  const kueri = ($('#cariNotaRiwayat').value || '').trim().toUpperCase();
  const wadah = $('#hasilNotaLama');
  if (!kueri) { wadah.innerHTML = ''; return; }

  const semua = await DB.all('penjualan');
  const n = semua.find(x => String(x.no_nota || '').toUpperCase() === kueri);
  if (!n) {
    wadah.innerHTML = `<div class="pesan info">Tidak ada nota bernomor <strong>${esc(kueri)}</strong>
      di perangkat ini. Nomornya harus lengkap, dan notanya harus dibuat di perangkat ini.</div>`;
    return;
  }
  const lainShift = String(n.id_shift || '') !== String(APP_STATE.idShift || '');
  wadah.innerHTML = `<div class="gulir-x"><table>
    <tr><th>No Nota</th><th>Tanggal</th><th>Jam</th><th class="angka">Total</th><th></th></tr>
    <tr><td>${esc(n.no_nota)}</td><td>${esc(tglTampil(n.tanggal))}</td><td>${esc(n.jam)}</td>
      <td class="angka">${rp(n.total)}</td>
      <td><button class="tombol" data-cetak="${esc(n.uuid)}" data-luar-shift="${lainShift ? '1' : ''}"
        style="padding:6px 10px;font-size:var(--fs-13)">Cetak ulang</button></td></tr></table></div>
    ${lainShift ? '<p class="petunjuk">Nota ini dari shift lain — cetak ulangnya akan tercatat.</p>' : ''}`;
}

/**
 * Cetak ulang satu nota, dan CATAT bila notanya di luar shift berjalan.
 *
 * Jejaknya lewat outbox, bukan panggilan langsung: cetak ulang paling mungkin
 * terjadi saat kasir sedang melayani orang di depan meja, bukan saat jaringan
 * sedang bagus. Jejak yang menguap ketika internet mati bukan jejak.
 */
/**
 * Nama produk pada nota lokal disegarkan dari katalog sebelum dicetak ulang.
 *
 * Nota yang tersimpan di IndexedDB membawa nama yang berlaku saat nota dibuat.
 * Sejak v1.69 seluruh layar menampilkan nama katalog yang berlaku sekarang; tanpa
 * penyegaran di sini, satu nota yang sama tampil beda — nama baru di back office,
 * nama lama di struk cetak ulang kasir — dan yang memegang keduanya adalah orang
 * yang sedang melayani pelanggan.
 *
 * SKU yang sudah tidak ada di katalog lokal mempertahankan nama bekunya: itu
 * supaya barisnya punya nama sama sekali, bukan supaya nama lamanya terlihat.
 * Yang tersimpan di IndexedDB TIDAK diubah — hanya salinan untuk dicetak.
 */
async function segarkanNamaProduk(nota) {
  if (!nota || !Array.isArray(nota.item)) return nota;
  const item = [];
  for (const it of nota.item) {
    let nama = it.nama;
    try {
      const p = it.sku ? await DB.get('produk', it.sku) : null;
      if (p && p.nama) nama = p.nama;
    } catch (e) { /* katalog lokal belum ada: pakai nama beku */ }
    item.push({ ...it, nama });
  }
  return { ...nota, item };
}

async function cetakUlangNota(uuid, luarShift) {
  const n = await segarkanNamaProduk(await DB.get('penjualan', uuid));
  if (!n) return;
  if (luarShift) {
    try {
      await Sync.antrikanCetakUlang({
        uuid: n.uuid, no_nota: n.no_nota,
        id_shift_nota: n.id_shift || '', id_shift_aktif: APP_STATE.idShift || '',
        waktu: new Date().toISOString()
      });
    } catch (e) { console.warn('Jejak cetak ulang gagal diantrikan:', e.message); }
  }
  await Struk.cetak({ ...n, _offline: n.status_sync !== 'SYNCED' });
}

async function perbaruiInfoData() {
  const umur = await Sync.umurDataJam();
  const tertahan = await DB.outboxJumlah();
  const stokWaktu = await DB.kvGet('stok_diperbarui', null);
  /* PAKET 430.10: umur data master dalam KATA ("5 menit lalu"), bukan "0,0 jam lalu". */
  const isi = (sel, t) => { const e = $(sel); if (e) e.textContent = t; };
  isi('#infoDataMaster', umur === Infinity || !isFinite(umur) ? 'belum pernah'
    : (umurKata(new Date(Date.now() - umur * 3600000).toISOString()) || 'barusan'));
  isi('#infoDataStok', waktuTampil(stokWaktu).replace(/ (\d\d:\d\d):\d\d$/, ' $1'));
  const antre = $('#infoDataAntre');
  if (antre) {
    antre.textContent = tertahan ? tertahan + ' dokumen' : 'Kosong';
    antre.className = 'lencana ' + (tertahan ? 'kuning' : 'hijau');
  }
  const pk = APP_STATE.perangkat || {};
  isi('#infoPerangkat', (pk.kode || '—') + (pk.nama ? ' · ' + pk.nama : ''));
  const pr = await DB.kvGet('printer_nama', null);
  isi('#infoPrinter', pr || 'Belum terhubung');
  /* Setelan ekor struk dibaca lewat Struk.bacaEkor(), BUKAN dibaca ulang dari
     IndexedDB di sini. Dua pembaca dengan dua nilai bawaan berbeda berarti layar
     bisa menampilkan "berpisau" untuk printer yang sedang dicetaki tanpa potong,
     dan orang mematikan sakelar yang memang sudah mati. */
  /* Dijaga terhadap print.js versi LAMA yang masih dilayani Service Worker.
     Cache di sini cache-first dan pergantiannya butuh dua kali muat ulang, jadi
     "app.js baru bertemu print.js lama" adalah keadaan yang PASTI terjadi sekali
     di tiap perangkat setiap kali terbit. Tanpa penjagaan ini seluruh
     perbaruiInfoData() melempar, dan layar Perangkat — satu-satunya tempat
     memperbaiki printer — justru yang ikut mati. */
  const ekor = Struk.bacaEkor ? await Struk.bacaEkor() : { potong: true, umpan: 3 };
  if ($('#setPrinterPotong')) $('#setPrinterPotong').checked = ekor.potong;
  if ($('#setPrinterUmpan')) $('#setPrinterUmpan').value = ekor.umpan;
  await perbaruiInfoLabel();
}

/**
 * Kartu "Kertas label" di layar Perangkat.
 *
 * Dijaga terhadap label.js versi LAMA yang masih dilayani Service Worker —
 * alasannya sama dengan penjagaan `Struk.bacaEkor` di atas: cache di sini
 * cache-first dan pergantiannya butuh dua kali muat ulang, jadi "app.js baru
 * bertemu label.js lama" adalah keadaan yang PASTI terjadi sekali di tiap
 * perangkat setiap kali terbit. `Label.svg` khusus diperiksa: ia baru ada sejak
 * v1.81.0, dan tanpa penjagaan itu seluruh layar Perangkat melempar pada muat
 * pertama setelah terbit.
 */
/**
 * Dropdown profil isi stiker di kartu Kertas label (bagian 332).
 * Dijaga terhadap label.js lama yang belum punya profil — alasannya sama
 * dengan penjagaan di perbaruiInfoLabel.
 */
async function gambarProfilLabel() {
  const sel = $('#setLabelProfil');
  if (!sel || typeof Label === 'undefined' || typeof Label.profil !== 'function') return;
  const p = await Label.profil();
  sel.innerHTML = p.daftar.map(x =>
    `<option value="${esc(x.id)}" ${x.id === p.aktif ? 'selected' : ''}>${esc(x.nama)}${x.id === p.bawaan ? ' · bawaan' : ''}</option>`).join('');
  /* Daftar profil milik server dan hanya Owner yang mengubahnya (bagian 340).
     Yang lain tetap MEMILIH profil dan boleh mencoba setelan di perangkatnya;
     dropdown tindakannya disembunyikan, bukan dimatikan diam-diam. */
  const boleh = typeof Label.bolehUbahProfil !== 'function' || Label.bolehUbahProfil();
  $('#setLabelProfilAksi')?.classList.toggle('sembunyi', !boleh);
  /* Bagian 349: selama daftar profil belum pernah naik ke server (p.server
     palsu), profilnya hanya ada di perangkat ini. Kartu dulu tetap menulis
     "berlaku di semua perangkat" — 6 Okt 2026 dua profil Owner ternyata tidak
     pernah naik sejak v1.304.0, dan kalimat itu yang menutupinya. Tindakan
     "naik" hanya muncul selama itu; dimatikan juga, bukan cuma disembunyikan. */
  const naik = $('#setLabelProfilAksi option[value="naik"]');
  if (naik) { naik.hidden = !!p.server; naik.disabled = !!p.server; }
  const info = $('#infoLabelProfil');
  if (info) {
    const berubah = await Label.profilBerubah();
    info.textContent = !p.server
      ? (boleh
        ? (berubah ? 'Setelan di bawah sudah diubah dan BELUM disimpan ke profil ini. ' : '') +
          'Profil ini masih tersimpan di perangkat ini saja — perangkat lain belum memakainya. Pilih Tindakan profil → "Berlakukan di semua perangkat".'
        : 'Profil di perangkat ini saja: Owner belum memberlakukan profil untuk semua perangkat.')
      : !boleh
      ? (berubah ? 'Setelan di bawah sudah diubah — berlaku di perangkat ini saja. ' : '') +
        'Profil diatur Owner dan berlaku di semua perangkat; di sini Anda memilih profilnya.'
      : berubah
        ? 'Setelan di bawah sudah diubah dan BELUM disimpan ke profil ini — pilih "Simpan ke profil ini" atau "Simpan sebagai profil baru…".'
        : 'Profil menyimpan empat setelan di bawah ini dan berlaku di semua perangkat. Ukuran kertas di atas tidak ikut profil. Keranjang stiker memakai profil bawaan, dan bisa memilih profil lain.';
  }
}

/* PAKET 430.10: Nomor SKU / Nama barang memakai kendali bersegmen Tebal · Normal. Nilainya tetap
   disimpan di <select hidden> yang sama (id lama, dibaca simpanUkuranLabel); segmen hanya cerminnya. */
function segmenLabelIkut() {
  document.querySelectorAll('[data-segmen-label]').forEach((g) => {
    const sel = document.getElementById(g.dataset.segmenLabel);
    if (!sel) return;
    g.querySelectorAll('button[data-nilai]').forEach((b) => {
      const pas = b.dataset.nilai === sel.value;
      b.classList.toggle('pas', pas);
      b.setAttribute('aria-pressed', pas ? 'true' : 'false');
    });
  });
}

async function perbaruiInfoLabel() {
  if (typeof Label === 'undefined' || !$('#setLabelLebar')) return;
  const u = await Label.ukuran();
  $('#setLabelLebar').value = u.lebar_mm;
  if ($('#setLabelTinggi')) $('#setLabelTinggi').value = u.tinggi_mm;
  if ($('#setLabelJarak')) $('#setLabelJarak').value = u.jarak_mm;
  if ($('#setLabelKolom')) $('#setLabelKolom').value = u.kolom;
  if ($('#setLabelHurufKode')) $('#setLabelHurufKode').value = u.huruf_kode_mm;
  if ($('#setLabelHurufNama')) $('#setLabelHurufNama').value = u.huruf_nama_mm;
  if ($('#setLabelTinggiBar')) $('#setLabelTinggiBar').value = u.tinggi_bar_mm;
  if ($('#setLabelBarisNama')) $('#setLabelBarisNama').value = String(u.baris_nama || 1);
  if ($('#setLabelTebalKode')) $('#setLabelTebalKode').value = u.tebal_kode === false ? '0' : '1';
  if ($('#setLabelTebalNama')) $('#setLabelTebalNama').value = u.tebal_nama === false ? '0' : '1';
  if ($('#setLabelMarginAtas')) $('#setLabelMarginAtas').value = u.margin_atas_mm;
  if ($('#setLabelMarginBawah')) $('#setLabelMarginBawah').value = u.margin_bawah_mm;
  segmenLabelIkut();
  await gambarProfilLabel();
  /* Contoh hasil cetak digambar dari fungsi yang SAMA dengan yang mencetak.
     Pratinjau yang punya penggambar sendiri adalah pratinjau yang suatu hari
     akan berbeda dari kertasnya, dan hari itu tidak akan ada yang tahu mana
     yang benar. */
  if ($('#pratinjauLabelSetel') && typeof Label.svg === 'function') {
    try {
      /* Contohnya MEMBAWA NAMA, sejak ukuran huruf nama bisa disetel di layar
         ini juga: setelan yang akibatnya tidak kelihatan adalah setelan yang
         disetel dengan menebak. */
      $('#pratinjauLabelSetel').innerHTML =
        Label.svg({ kode: 'TG01030006', nama: 'Contoh nama produk' }, u);
    } catch (e) {
      $('#pratinjauLabelSetel').innerHTML =
        `<p style="color:var(--bahaya);font-size:var(--fs-12);margin:0">${esc(e.message)}</p>`;
    }
  }
  /* Angkanya ditulis di layar, bukan disembunyikan di kode: pemilik toko yang
     memilih format kodenya perlu tahu berapa karakter yang muat SEBELUM ia
     terlanjur menamai seratus produk. */
  if ($('#infoLabelMuat')) {
    const tersedia = u.lebar_mm - 2 * Label.BAWAAN.margin_mm;
    /* Tiga bentuk, bukan satu angka. CODE128 memuat DUA digit dalam satu simbol
       tapi hanya satu huruf — jadi "maksimal 7 karakter" benar untuk kode yang
       seluruhnya huruf dan salah jauh untuk kode seperti TG01030006 (10 karakter,
       tetap muat). Satu angka di sini akan membuat pemilik toko menamai produknya
       lebih pendek dari yang perlu, atau lebih panjang dari yang bisa dicetak. */
    const s = simbolData(tersedia);
    $('#infoLabelMuat').textContent =
      `Ruang barcode ${desimalTampil(tersedia, 0)} mm. Muat ${s * 2} digit bila angka semua · ` +
      `2 huruf + ${Math.max(0, (s - 3) * 2)} digit · ${s} karakter bila huruf semua.`;
  }
}

/* Berapa simbol ISI yang muat, DIHITUNG dari lebar yang tersedia — bukan angka
   hafalan yang akan meleset begitu ukuran stikernya diganti.
   CODE128 memakai `11 × simbol + 13` modul, dan dari jumlah simbol itu DUA
   dipakai simbol mulai dan simbol cek — bukan isi. Huruf memakai satu simbol per
   karakter; angka dua digit per simbol; berpindah dari huruf ke angka memakan
   satu simbol lagi. */
function simbolData(tersediaMm) {
  const modul = Math.floor(tersediaMm * Label.TITIK_PER_MM / Label.BAWAAN.sempit);
  return Math.max(0, Math.floor((modul - 13) / 11) - 2);
}

/* Pratinjau struk di Perangkat & Printer dibuang (PAKET 429.11): kertas pratinjau ada di Pengaturan Sistem › Struk &
   cetak, disusun Struk.baris() yang sama dengan cetakan. Halaman ini tinggal setelan printer perangkat ini. */

/* ==================== CARI DI BANTUAN ====================
 * Layar Bantuan 27 bagian. Sampai v1.152.0 satu-satunya cara menemukan sesuatu
 * di sana adalah menggulir seluruhnya sambil membaca judul; diminta pemilik
 * 9 Sep 2026.
 *
 * DUA hal sekaligus, dan yang kedua yang membuatnya berguna:
 *   1. bagian yang tidak memuat kata kuncinya DISEMBUNYIKAN — Ctrl+F peramban
 *      menemukan katanya tapi meninggalkan 26 bagian lain di sekelilingnya,
 *      jadi yang ketemu tetap terkubur;
 *   2. kata yang cocok DITANDAI, supaya mata tahu harus berhenti di mana pada
 *      bagian yang panjangnya belasan baris.
 *
 * Penandanya memakai TEXT NODE, tidak pernah innerHTML. Menyisipkan <mark>
 * lewat innerHTML berarti menyusun ulang HTML halaman ini dari teksnya sendiri
 * setiap ketukan tombol — dan satu tanda kurung di dalam sebuah <strong> sudah
 * cukup untuk merusaknya secara permanen, karena yang rusak lalu jadi sumber
 * penulisan berikutnya.
 */
const bantuanKartu = () => $$('#layarBantuan .kartu').filter(k => !k.classList.contains('cari-bantuan'));

/** Cabut seluruh penanda dan satukan kembali teks yang terpotong olehnya. */
function bersihkanSorotBantuan() {
  $$('#layarBantuan mark.sorot').forEach(m => {
    const induk = m.parentNode;
    if (!induk) return;
    induk.replaceChild(document.createTextNode(m.textContent), m);
    /* `normalize()` menyatukan potongan teks yang tertinggal. Tanpa itu satu
       kalimat berubah jadi belasan simpul teks setelah beberapa kali mencari,
       dan pencarian berikutnya tidak bisa lagi menemukan kata yang kebetulan
       jatuh di sambungannya. */
    induk.normalize();
  });
}

/** `kueri`: satu potongan, atau daftar kata (PAKET 463.9f: tiap kata ditandai). Yang terpanjang didahulukan. */
function sorotBantuan(kartu, kueri) {
  const daftar = (Array.isArray(kueri) ? kueri : [kueri]).map(k => String(k).toLowerCase()).filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!daftar.length) return;
  /* Kemunculan paling awal dari kata mana pun, mulai posisi `i`; di posisi yang sama, yang terpanjang. */
  const berikut = (t, i) => {
    let k = -1, n = 0;
    daftar.forEach(q => { const p = t.indexOf(q, i); if (p >= 0 && (k < 0 || p < k)) { k = p; n = q.length; } });
    return { k, n };
  };
  const jalan = document.createTreeWalker(kartu, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      if (!n.nodeValue || n.nodeValue.trim() === '') return NodeFilter.FILTER_REJECT;
      /* Judul kartu ikut ditandai; yang dilewati cuma yang bukan teks bacaan. */
      const t = n.parentNode && n.parentNode.nodeName;
      if (t === 'SCRIPT' || t === 'STYLE' || t === 'MARK') return NodeFilter.FILTER_REJECT;
      return berikut(n.nodeValue.toLowerCase(), 0).k >= 0
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  /* Dikumpulkan dulu, BARU diubah. Mengubah pohon sambil menelusurinya membuat
     penelusurnya melompat ke tempat yang tidak bisa ditebak siapa pun. */
  const simpul = [];
  for (let n = jalan.nextNode(); n; n = jalan.nextNode()) simpul.push(n);

  simpul.forEach(n => {
    const teks = n.nodeValue;
    const bagian = document.createDocumentFragment();
    let i = 0;
    for (;;) {
      const { k, n: panjang } = berikut(teks.toLowerCase(), i);
      if (k < 0) break;
      if (k > i) bagian.appendChild(document.createTextNode(teks.slice(i, k)));
      const m = document.createElement('mark');
      m.className = 'sorot';
      m.textContent = teks.slice(k, k + panjang);
      bagian.appendChild(m);
      i = k + panjang;
    }
    if (i < teks.length) bagian.appendChild(document.createTextNode(teks.slice(i)));
    n.parentNode.replaceChild(bagian, n);
  });
}

/* ---------- Bantuan: daftar topik + satu topik (PAKET 12.5) ----------------
   Dulu 35 kartu bertumpuk satu halaman (33.194 px di PC). Kini pola Pengaturan Sistem (12.2): > 900 px daftar
   topik di kiri (menggulir sendiri, kotak cari di atasnya), SATU topik di kanan; ≤ 900 px daftar = halaman
   pertama. Kerangkanya DIRAKIT dari kartu yang sudah ada di index.html — isi teks tidak disentuh dan tetap
   terbaca tanpa internet. Kelompok dari awalan judul: tanpa awalan = Mulai, A… = Kasir, B… = Back office;
   awalannya disembunyikan (span), bukan dihapus. */
const KELOMPOK_BANTUAN = { '': 'Mulai', A: 'Kasir', B: 'Back office' };
let _bantuanSiap = false;
function siapkanBantuan() {
  if (_bantuanSiap) return;
  const wadah = $('#layarBantuan .petak-tunggal');
  if (!wadah) return;
  _bantuanSiap = true;
  const cari = wadah.querySelector('.cari-bantuan');
  const kartu = bantuanKartu();
  const daftar = document.createElement('aside');
  daftar.className = 'bt2-daftar';
  const nav = document.createElement('nav');
  nav.className = 'bt2-nav';
  nav.setAttribute('aria-label', 'Topik bantuan');
  const isi = document.createElement('div');
  isi.className = 'bt2-isi';
  const dipakai = new Set();
  let kelompokKini = null;
  kartu.forEach((k) => {
    const h = k.querySelector('h3');
    const teks = (h ? h.textContent : '').replace(/\s+/g, ' ').trim();
    const m = teks.match(/^([AB])\d+[a-z]?\.\s+/);
    const nama = m ? teks.slice(m[0].length) : teks;
    /* Awalan dibungkus lewat simpul teks (bukan innerHTML) — aturan yang sama dengan penanda cari. */
    if (m && h && h.firstChild && h.firstChild.nodeType === 3 && h.firstChild.nodeValue.trimStart().startsWith(m[0].trim())) {
      const tn = h.firstChild, lead = tn.nodeValue.length - tn.nodeValue.trimStart().length;
      const sisa = tn.splitText(lead + m[0].length);
      const span = document.createElement('span');
      span.className = 'bt2-awalan';
      span.textContent = tn.nodeValue;
      h.replaceChild(span, tn);
      void sisa;
    }
    let id = nama.toLowerCase().replace(/&/g, 'dan').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'topik';
    while (dipakai.has(id)) id += '-2';
    dipakai.add(id);
    k.dataset.topik = id;
    k.hidden = true;
    const kembali = document.createElement('button');
    kembali.type = 'button';
    kembali.className = 'bt2-kembali';
    kembali.dataset.btKembali = '';
    kembali.textContent = '‹ Bantuan';
    k.insertBefore(kembali, k.firstChild);
    const kel = m ? m[1] : '';
    if (kel !== kelompokKini) {
      kelompokKini = kel;
      const j = document.createElement('p');
      j.className = 'bt2-kelompok';
      j.dataset.btKelompok = kel;
      j.textContent = KELOMPOK_BANTUAN[kel];
      nav.appendChild(j);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.btTopik = id;
    b.dataset.btKel = kel;
    b.dataset.cariTab = nama;
    b.textContent = nama;
    nav.appendChild(b);
    isi.appendChild(k);
  });
  if (cari) daftar.appendChild(cari);
  daftar.appendChild(nav);
  wadah.classList.add('bt2');
  wadah.dataset.hal = 'daftar';
  wadah.append(daftar, isi);
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bt-topik]');
    if (b) pilihTopikBantuan(b.dataset.btTopik, true);
  });
  isi.addEventListener('click', (e) => {
    if (e.target.closest('[data-bt-kembali]')) pilihTopikBantuan(($('#layarBantuan .bt2-nav .pas') || { dataset: {} }).dataset.btTopik, false);
  });
}
/** Buka satu topik; diingat di alamat (#/bantuan/garansi) tanpa memicu hashchange. */
function pilihTopikBantuan(id, rinci) {
  const kartu = bantuanKartu();
  if (!kartu.length) return;
  const k = kartu.find((x) => x.dataset.topik === id) || kartu[0];
  kartu.forEach((x) => { x.hidden = x !== k; });
  $$('#layarBantuan .bt2-nav [data-bt-topik]').forEach((b) => {
    const ini = b.dataset.btTopik === k.dataset.topik;
    b.classList.toggle('pas', ini);
    if (ini) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
  const w = $('#layarBantuan .bt2');
  if (w) w.dataset.hal = rinci ? 'rinci' : 'daftar';
  const hash = rinci ? '#/bantuan/' + k.dataset.topik : '#/bantuan';
  if (/^#\/bantuan(\/|$)/.test(location.hash) && location.hash !== hash) history.replaceState(null, '', hash);
  if (rinci && w && w.dataset.hal === 'rinci') { const el = $('#layarBantuan .bt2-isi'); if (el) el.scrollTop = 0; }
}
/** Saat layar Bantuan dibuka: topik dari alamat; tanpa alamat = topik pertama (PC) / daftar (HP & tablet tegak). */
function bukaBantuan() {
  siapkanBantuan();
  const sub = (String(location.hash).match(/^#\/bantuan\/([a-z0-9_-]+)$/i) || [])[1];
  pilihTopikBantuan(sub || '', !!sub);
}

/** Daftar topik ikut menyusut bersama kartunya; kelompok tanpa topik tersisa disembunyikan; topik pertama
    yang cocok dibuka bila yang terbuka tidak memuat katanya (PAKET 12.5). */
function saringDaftarBantuan(q) {
  const kartu = bantuanKartu();
  const peta = new Map(kartu.map((k) => [k.dataset.topik, k]));
  $$('#layarBantuan .bt2-nav [data-bt-topik]').forEach((b) => {
    const k = peta.get(b.dataset.btTopik);
    b.classList.toggle('sembunyi', !!k && k.classList.contains('sembunyi'));
  });
  $$('#layarBantuan .bt2-nav [data-bt-kelompok]').forEach((j) => {
    j.classList.toggle('sembunyi', !$$('#layarBantuan .bt2-nav [data-bt-topik]')
      .some((b) => b.dataset.btKel === j.dataset.btKelompok && !b.classList.contains('sembunyi')));
  });
  if (!q) return;
  const buka = kartu.find((k) => !k.hidden), pertama = kartu.find((k) => !k.classList.contains('sembunyi'));
  const w = $('#layarBantuan .bt2');
  if (pertama && (!buka || buka.classList.contains('sembunyi'))) pilihTopikBantuan(pertama.dataset.topik, !!w && w.dataset.hal === 'rinci');
}

function cariBantuan(kueri) {
  const kartu = bantuanKartu();
  const q = String(kueri || '').trim();
  bersihkanSorotBantuan();
  const info = $('#hasilBantuan');

  if (!q) {
    kartu.forEach(k => k.classList.remove('sembunyi'));
    saringDaftarBantuan('');
    if (info) info.textContent = '';
    return kartu.length;
  }

  /* PAKET 463.9f: seluruh ketikan utuh ATAU semua katanya ada ("retur barang", "cetak struk" dulu nol).
     Bagian yang memuat ketikannya utuh disorot utuh; yang cocok per kata disorot tiap katanya. */
  const ql = kataCari(q).join(' '), kata = kataCari(q);
  let cocok = 0, utuh = 0;
  kartu.forEach(k => {
    const teks = k.textContent.toLowerCase();
    const penuh = teks.indexOf(ql) >= 0;
    const ada = penuh || cocokKata(teks, q);
    k.classList.toggle('sembunyi', !ada);
    if (ada) { cocok++; if (penuh) utuh++; sorotBantuan(k, penuh ? ql : kata); }
  });
  saringDaftarBantuan(q);

  if (info) {
    /* Angka pembandingnya ikut ditulis. "3 bagian" saja tidak memberi tahu
       apakah itu banyak atau sedikit, dan yang mencari perlu tahu berapa yang
       sedang disembunyikan darinya. */
    info.textContent = cocok
      ? cocok + ' dari ' + kartu.length + (utuh === cocok ? ' bagian memuat "' : ' bagian memuat semua kata "') + q + '"'
      : 'Tidak ada bagian yang memuat "' + q + '" — coba kata yang lebih pendek';
  }
  return cocok;
}

/* ==================== EVENT ==================== */
function pasangEvent() {

  /* --- cari di bantuan --- */
  {
    siapkanBantuan();   /* PAKET 12.5: kerangka daftar topik; Cari menu membaca topiknya dari sini */
    const inp = $('#cariBantuan');
    if (inp) {
      /* Ditunda 150 md. Menyaring 27 bagian sekaligus menandai kata di dalamnya
         menyentuh ribuan simpul teks; dikerjakan tiap ketukan tombol, mengetik
         di kolom ini terasa tersendat pada tablet kasir. */
      let tunda = null;
      inp.addEventListener('input', () => {
        clearTimeout(tunda);
        tunda = setTimeout(() => cariBantuan(inp.value), 150);
      });
      /* Escape mengosongkan, dan mengosongkan SEKETIKA — orang menekannya
         justru karena ingin melihat seluruh halaman lagi sekarang. */
      inp.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        inp.value = ''; clearTimeout(tunda); cariBantuan('');
      });
      /* `search` berbunyi saat Enter ditekan di kolom type=search (silang bawaan peramban
         disembunyikan sejak PAKET 435.4; × "Hapus pencarian" mengirim event input).
         Tanpa ini Enter tidak langsung menyaring. */
      inp.addEventListener('search', () => { clearTimeout(tunda); cariBantuan(inp.value); });
    }
  }


  /* --- login ---
     TIDAK ADA login otomatis di digit ke-6; yang mengirim adalah tombol OK.
     Sampai v1.28 digit ke-6 langsung menembak server, dan itu punya dua akibat
     yang baru terasa saat dipakai sungguhan:
       1. OK tidak pernah bisa memasukkan siapa pun. Buffer dipatok 6, dan pas 6
          login sudah jalan — jadi OK hanya bisa ditekan di 0–5 digit, di mana
          login() langsung menolak "PIN 6 digit." Tombol mati yang menempel.
       2. Salah tekan digit KEENAM langsung jadi percobaan login yang gagal.
          Kasir tidak pernah punya kesempatan menekan ← untuk membetulkannya —
          padahal papan itu justru ada di sebelahnya.
     Dijaga uji/uji-login.mjs. Kalau suatu saat login otomatis mau dihidupkan
     lagi, baca dulu alasan no. 2. */
  $('#titikPin') && gambarPin();
  $$('.papan-pin button').forEach(b => b.addEventListener('click', () => {
    const v = b.dataset.pin;
    if (v === 'hapus') pinBuffer = pinBuffer.slice(0, -1);
    else if (v === 'masuk') return login(false);
    else if (pinBuffer.length < 6) pinBuffer += v;
    gambarPin();
  }));
  /* Papan ketik fisik. Di laptop, papan PIN yang hanya bisa diklik memaksa
     tangan pindah ke tetikus enam kali untuk sesuatu yang jarinya sudah hafal.
     Angka mengisi, Backspace menghapus, Enter mengirim — Enter mengikuti tombol
     OK persis: diam saja selama PIN belum genap enam digit.

     TIGA PENJAGA, dan yang pertama bukan kehati-hatian berlebihan.
     Penangan ini duduk di `document`, jadi tanpa penjaga pertama ia ikut menelan
     angka yang sedang diketik di kolom Username: username "kasir1" diam-diam
     mengisi PIN dengan "1", lalu digit pertama yang sebenarnya jadi digit KEDUA.
     Kasir tidak akan pernah tahu kenapa PIN-nya "salah".
       1. fokus sedang di kolom isian → biarkan kolomnya yang mengurus
       2. mode password sedang tampil → papan PIN tidak terlihat, dan buffer yang
          menumpuk tanpa terlihat siapa pun itu jebakan
       3. layar login sudah lewat → di dalam aplikasi, angka milik layar lain */
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target.closest('input, textarea, select')) return;
    if ($('#modePin').classList.contains('sembunyi')) return;
    if ($('#layarLogin').classList.contains('sembunyi')) return;

    if (e.key >= '0' && e.key <= '9' && e.key.length === 1) {
      if (pinBuffer.length < 6) pinBuffer += e.key;
    } else if (e.key === 'Backspace') {
      pinBuffer = pinBuffer.slice(0, -1);
    } else if (e.key === 'Enter') {
      if (pinBuffer.length === 6) login(false);
      return;
    } else return;

    e.preventDefault();   // Backspace tidak boleh memundurkan halaman
    gambarPin();
  });

  $('#btnLoginPassword').addEventListener('click', () => login(true));
  $('#inpPassword').addEventListener('keydown', e => { if (e.key === 'Enter') login(true); });
  $('#btnTukarMode').addEventListener('click', () => {
    const pin = $('#modePin').classList.toggle('sembunyi');
    $('#modePassword').classList.toggle('sembunyi', !pin);
    $('#btnTukarMode').textContent = pin ? 'Masuk dengan PIN' : 'Masuk dengan password';
  });

  /* Sapaan login (bagian 546). Tablet bisa menyala semalaman di layar ini, jadi
     diperiksa tiap menit; DOM hanya disentuh bila kalimatnya berganti. */
  const gambarSapaan = () => { const e = $('#sapaanLogin'), t = sapaanJam(); if (e && e.textContent !== t) e.textContent = t; };
  gambarSapaan();
  setInterval(gambarSapaan, 60000);

  /* Absen petugas (bagian 519): dari layar login dan dari header. */
  $('#btnAbsenLogin').innerHTML = svgIkon('absen') + '<span>Absen petugas</span>';
  $('#btnAbsen').innerHTML = svgIkon('absen');
  $('#btnAbsenLogin').addEventListener('click', bukaAbsen);
  $('#btnAbsen').addEventListener('click', bukaAbsen);

  /* PAKET 444.2: tautan DI DALAM layar yang membawa ke layar lain (chip Perlu perhatian, kotak bertautan, "Buka …")
     mendarat dengan tanda. Hanya mencatat niatnya — pindahnya tetap dikerjakan hash/bukaLayar seperti biasa.
     Sidebar, Cari menu, dan lonceng tidak termasuk: tujuannya seluruh layar. */
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('.layar a[data-layar]');
    if (!a || document.body.classList.contains('tunggu')) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const d = a.dataset;
    Lompat.keLayar(d.layar, { sel: d.lompatSorot || '', tab: d.lompatTab || '', baris: 'lompatBaris' in d ? { cabang: d.lompatBaris } : null });
  }, true);

  /* --- navigasi --- */
  $('#navSisi').addEventListener('click', e => {
    const a = e.target.closest('a[data-layar]');
    if (!a) return;
    /* Terkunci saat memuat. `pointer-events:none` di CSS sudah menahan
       tetikus, tapi TIDAK menahan Enter di atas tautan yang sedang fokus — dan
       itu jalur yang dipakai orang yang bekerja dengan papan ketik. */
    if (document.body.classList.contains('tunggu')) { e.preventDefault(); return; }
    /* Klik dengan penyerta dibiarkan sepenuhnya pada peramban — itu "buka di
       tab baru", dan sejak v1.147.0 item ini memang tautan sungguhan. Menangkap
       semua klik akan MENCURI perilaku itu dan menggambar layarnya di tab yang
       sedang dipakai orang. */
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    /* Tidak ada preventDefault: hash tetap ditulis peramban, dan
       `hashchange` di bawah akan mengenalinya sebagai layar yang SUDAH
       tergambar lalu berhenti. Yang dikerjakan di sini cuma menggambarnya
       lebih cepat — dan menutup laci saat item yang diklik ternyata layar
       yang sedang aktif, di mana hash tidak berubah dan `hashchange` tidak
       akan pernah berbunyi. */
    bukaLayar(a.dataset.layar);
  });

  /* FLYOUT mode terlipat. Dipasang SEKALI di sini, bukan per item nav:
     navnya digambar ulang tiap kali izin atau menu berubah, dan penangan
     per item harus dipasang ulang tiap kali — yang diam-diam menumpuk kalau
     satu saja lupa dilepas.
     `mouseover`/`mouseout` (yang menggelembung), bukan `mouseenter`/`mouseleave`
     (yang tidak) — pendelegasian menuntut peristiwa yang naik ke wadahnya. */
  /* POINTER events, bukan mouse events — dan ini inti perbaikan "nyangkut"
     kedua (9 Sep 2026, laporan kedua). Di laptop Windows berlayar sentuh,
     `(hover: hover)` bernilai BENAR karena penunjuk utamanya tetikus, jadi
     penyaring itu tidak menolong. Lalu setiap KETUKAN jari disintesis peramban
     jadi rangkaian mouse: touchstart → touchend → mouseover → mousedown → click.
     Penutup `touchstart` menyembunyikannya, dan `mouseover` sintetis yang
     datang SESUDAHNYA membukanya lagi — untuk item yang tidak sedang disentuh
     siapa pun. Pointer events membawa `pointerType`, dan ketukan jari datang
     sebagai 'touch', bukan 'mouse'. Jari tidak pernah membuka flyout, titik. */
  $('#navSisi').addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const a = e.target.closest('a[data-layar]');
    if (a) tampilFlyoutSisi(a);
  });
  $('#navSisi').addEventListener('pointerout', (e) => {
    /* Pindah DI DALAM satu item (dari ikon ke labelnya) juga menembakkan
       pointerout. Kalau tujuannya masih item yang sama, gelembungnya jangan
       ditutup — kalau ditutup, ia berkedip setiap kali kursor bergeser 2px. */
    const ke = e.relatedTarget;
    if (ke && ke.closest && ke.closest('#navSisi a[data-layar]') === e.target.closest('a[data-layar]')) return;
    sembunyiFlyoutSisi();
  });
  /* DUA JARING TERAKHIR, dan keduanya yang membuat "nyangkut" mustahil apa pun
     urutan peristiwa yang terlewat:
     1. Tekanan di mana pun menutupnya. Flyout adalah petunjuk SEBELUM menekan;
        begitu ada yang ditekan, petunjuknya sudah tidak ditanyakan lagi.
     2. Gerakan penunjuk di LUAR nav menutupnya. Kalau pointerout-nya hilang
        karena sebab apa pun — popover yang muncul di bawah kursor, gambar
        ulang nav, apa saja — gerakan pertama di luar nav tetap membereskannya.
        Diperiksa `hidden` dulu supaya ribuan pointermove per detik tidak
        membayar closest() untuk gelembung yang memang sedang tidak ada. */
  document.addEventListener('pointerdown', sembunyiFlyoutSisi, true);
  document.addEventListener('pointermove', (e) => {
    const el = $('#flyoutSisi');
    if (!el || el.hidden) return;
    if (e.target && e.target.closest && e.target.closest('#navSisi')) return;
    sembunyiFlyoutSisi();
  }, { passive: true });
  /* focusin/focusout, bukan focus/blur: yang terakhir tidak menggelembung. */
  $('#navSisi').addEventListener('focusin', (e) => {
    const a = e.target.closest('a[data-layar]');
    if (a) tampilFlyoutSisi(a);
  });
  $('#navSisi').addEventListener('focusout', sembunyiFlyoutSisi);
  /* Digulir = letak yang sudah dihitung sudah salah. Menghitung ulang tiap
     piksel gulir lebih mahal daripada menutupnya; yang mau melihatnya lagi
     tinggal berhenti di ikonnya. `passive` supaya gulirnya tidak tersendat. */
  $('.sisi-isi').addEventListener('scroll', sembunyiFlyoutSisi, { passive: true });
  /* Bayang tepi sidebar (ADR-0584): kelas ada-atas/ada-bawah. Gulir, ukuran kotak,
     dan tinggi isi (grup dibuka/ditutup, nav digambar ulang) sama-sama mengubahnya. */
  $('.sisi-isi').addEventListener('scroll', tandaiGulirSisi, { passive: true });
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => tandaiGulirSisi());
    ro.observe($('.sisi-isi'));
    /* Daftar menu dan hasil cari = anak kotak gulir, bukan kotaknya sendiri (kotak cari ikut tergulir,
       8 Des 2026): yang digambar ulang isi keduanya, jadi keduanya yang diamati. */
    const mo = new MutationObserver(() => { ro.disconnect(); ro.observe($('.sisi-isi')); ro.observe($('#navSisi')); ro.observe($('#hasilCariMenu')); $('.sisi-isi').querySelectorAll('.sisi-daftar').forEach((d) => ro.observe(d)); tandaiGulirSisi(); });
    mo.observe($('#navSisi'), { childList: true });
    mo.observe($('#hasilCariMenu'), { childList: true });
    ro.observe($('#navSisi'));
    ro.observe($('#hasilCariMenu'));
    $('.sisi-isi').querySelectorAll('.sisi-daftar').forEach((d) => ro.observe(d));
  }
  tandaiGulirSisi();
  /* Jaring pengaman, dan bukan pengulangan: gulir yang dimulai DI LUAR nav
     (halaman, atau layar sentuh yang menggulir seluruh badan) tidak pernah
     sampai ke pendengar di atas, sementara letak flyoutnya sudah salah begitu
     apa pun bergerak. Ketiganya `passive` supaya tidak menghambat gulirnya. */
  window.addEventListener('scroll', sembunyiFlyoutSisi, { passive: true });
  window.addEventListener('resize', sembunyiFlyoutSisi, { passive: true });
  /* Sentuhan menutupnya SEKETIKA. Di layar sentuh gelembungnya memang tidak
     pernah dibuka (lihat bolehFlyout), tapi papan sentuh laptop bisa keduanya:
     tetikus membukanya, lalu jari menggulir dan gelembungnya tertinggal. */
  document.addEventListener('touchstart', sembunyiFlyoutSisi, { passive: true });

  /* Melipat kelompok. Tombolnya di dalam <h2>, jadi kliknya ditangkap di sini
     — bukan dengan penangan per tombol, yang harus dipasang ulang tiap kali
     nav digambar ulang dan diam-diam menumpuk kalau lupa dilepas. */
  $('#navSisi').addEventListener('click', e => {
    const t = e.target.closest('.sisi-grup-tombol');
    if (!t) return;
    const daftar = $('#' + t.getAttribute('aria-controls'));
    const buka = t.getAttribute('aria-expanded') !== 'true';
    t.setAttribute('aria-expanded', String(buka));
    daftar.classList.toggle('tutup', !buka);
    const peta = bacaLipatGrup();
    peta[t.dataset.grup] = buka;
    simpanLipatGrup(peta);
    /* Titik masuk Tab dihitung ulang: item yang baru saja disembunyikan tidak
       boleh tetap memegangnya, kalau tidak Tab mendarat di elemen tak
       terlihat. */
    pindahTitikTab($('#navSisi a[data-layar].aktif'));
  });

  /* Popover kartu pengguna. */
  $('#btnKartuUser').addEventListener('click', () =>
    $('#popoverAkun').hidden ? bukaPopoverAkun() : tutupPopoverAkun(true));
  /* Klik di LUAR menutupnya. Dipasang di document dengan pemeriksaan
     `contains`, bukan penangan blur pada popovernya: blur berbunyi juga saat
     fokus berpindah ke dalam popover itu sendiri. */
  document.addEventListener('click', e => {
    if ($('#popoverAkun').hidden) return;
    if ($('#popoverAkun').contains(e.target) || $('#btnKartuUser').contains(e.target)) return;
    tutupPopoverAkun(false);
  });

  /* Router. Berbunyi untuk tombol Kembali/Maju, untuk tautan yang ditempel,
     dan untuk hash yang ditulis `bukaLayar` sendiri — yang terakhir berhenti
     di baris `id === layarKini`, jadi tidak ada layar yang tergambar dua kali. */
  window.addEventListener('hashchange', () => {
    const id = idDariHash();
    if (!id || id === layarKini) return;
    /* Tombol Kembali peramban & alamat yang diketik juga pindah layar (bagian
       262) — dulu lolos dari kunci karena CSS hanya menahan klik. Pindah layar
       dari KODE tidak tertahan: bukaLayar() menyamakan layarKini lebih dulu. */
    if (document.body.classList.contains('tunggu')) {
      if (layarKini) location.hash = '#/' + layarKini;
      Admin.toast('Tunggu, proses sebelumnya belum selesai.', 'info');
      return;
    }
    if (!bolehLayar(id)) {
      /* Dikembalikan ke layar terakhir yang sah, BUKAN dibiarkan menggambar
         layar kosong. Penulisan balik ini memicu `hashchange` sekali lagi,
         dan yang kedua berhenti sendiri karena id-nya sudah sama dengan
         layarKini. */
      if (layarKini) location.hash = '#/' + layarKini;
      return;
    }
    Alamat.dariRiwayat = true;   // PAKET 436.1 B10: Back/Maju/alamat ditempel → gulir ikut dipulihkan
    bukaLayar(id);
  });

  /* Roving tabindex: panah memindahkan fokus DI DALAM nav, Tab keluar darinya.
     Nav 23 butir yang tiap butirnya menerima Tab berarti 23 tekanan Tab untuk
     melewati sidebar — itu yang membuat orang berhenti memakai keyboard. */
  $('#navSisi').addEventListener('keydown', e => {
    const a = e.target.closest('a[data-layar]');
    if (!a) return;
    /* Panah TIDAK dikunci: memindahkan fokus tidak mengubah apa pun. Yang
       dikunci cuma yang membuka layar, dan itu ditangani penangan klik —
       Enter pada tautan menembakkan klik. */
    const item = itemNav();
    const i = item.indexOf(a);
    let j = -1;
    if (e.key === 'ArrowDown')    j = (i + 1) % item.length;
    else if (e.key === 'ArrowUp') j = (i - 1 + item.length) % item.length;
    else if (e.key === 'Home')    j = 0;
    else if (e.key === 'End')     j = item.length - 1;
    if (j === -1) return;
    e.preventDefault();
    /* tabindex ikut BERPINDAH, bukan cuma fokusnya. Kalau hanya fokus yang
       pindah, Tab keluar lalu masuk lagi akan mendarat di item lama — bukan
       di tempat orangnya berhenti. */
    pindahTitikTab(item[j]);
    item[j].focus();
  });
  $('#btnLaci').innerHTML = '<svg class="ikon-svg" viewBox="0 0 24 24"><path d="M4 5h16M4 12h16M4 19h16"/></svg>';
  /* Ikon DAN label. Sampai v1.147.0 tombol ini cuma ikon di kaki sidebar, dan
     labelnya hidup di `aria-label` saja; di dalam popover ia berdiri sejajar
     dengan "Akun saya" dan "Tentang", jadi ia harus terbaca seperti mereka. */
  $('#btnKeluar').innerHTML = '<svg class="ikon-svg" viewBox="0 0 24 24"><path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3"/><path d="m15.5 16.5 4.5-4.5-4.5-4.5"/><path d="M20 12H9"/></svg><span>Keluar</span>';
  $('#btnLaci').addEventListener('click', () =>
    $('#sisi').classList.contains('buka') ? tutupLaci() : bukaLaci());
  $('#tiraiSisi').addEventListener('click', tutupLaci);
  // Gambar ikonnya sekarang juga, jangan tunggu sesi dimulai — kalau tidak, tombolnya
  // sempat tampil kosong dan terlihat seperti bug.
  terapkanLipat(false, false);
  $('#btnLipat').addEventListener('click', () =>
    terapkanLipat(!$('#app').classList.contains('sisi-lipat')));
  /* Cari menu dan tab (ADR-0652). */
  $('#btnCariMenu').innerHTML = ikonAksi('cari');
  $('#btnCariMenu').addEventListener('click', fokusCariMenu);
  $('#inpCariMenu').addEventListener('input', gambarCariMenu);
  $('#inpCariMenu').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pilihCariMenu(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Enter') { e.preventDefault(); bukaHasilCariMenu(CariMenu.pilih); }
    else if (e.key === 'Escape' && $('#inpCariMenu').value) { e.preventDefault(); e.stopPropagation(); tutupHasilCariMenu(true); }
  });
  $('#hasilCariMenu').addEventListener('click', (e) => {
    const a = e.target.closest('.cari-item');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    bukaHasilCariMenu(Number(a.dataset.cariI));
  });
  /* Tanpa shortcut papan ketik (PAKET 12.3, pemilik 8 Des 2026: "hapus CTRL + K"): kotak dibuka dengan klik/ketuk,
     atau lewat ikon kaca pembesar saat sidebar terlipat. Ctrl+K dibiarkan milik peramban. */
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('#popoverAkun').hidden) { tutupPopoverAkun(true); return; }
    if (e.key === 'Escape' && $('#sisi').classList.contains('buka')) tutupLaci();
    /* Perangkap fokus selama laci terbuka. Laci menutupi seluruh layar di balik
       tirai, jadi Tab yang keluar darinya membawa orang ke tombol dan kolom
       yang tidak terlihat — mereka mengetik ke tempat yang tidak ada.
       Hanya berlaku saat `.buka` menyala, dan `.buka` hanya pernah menyala di
       tata letak laci (≤1024px); di layar lebar penangan ini tidak pernah
       melakukan apa pun. */
    if (e.key === 'Tab' && $('#sisi').classList.contains('buka')) {
      const f = fokusSisi();
      if (!f.length) return;
      const awal = f[0], akhir = f[f.length - 1];
      if (!e.shiftKey && document.activeElement === akhir) { e.preventDefault(); awal.focus(); }
      else if (e.shiftKey && document.activeElement === awal) { e.preventDefault(); akhir.focus(); }
      else if (!$('#sisi').contains(document.activeElement)) { e.preventDefault(); awal.focus(); }
    }
    /* String(e.key || ''): sebagian perangkat mengirim keydown TANPA key
       (IME / isi-otomatis / pemindai). 19 kali sehari di Dasbor, 22 Sep 2026,
       ditangkap telinga bagian 219 — bagian 230. */
    if (String(e.key || '').toLowerCase() === 'b' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
      e.preventDefault();
      terapkanLipat(!$('#app').classList.contains('sisi-lipat'));
    }
  });

  /**
   * Keluar tidak boleh meninggalkan shift yang masih terbuka.
   *
   * Shift adalah pertanggungjawaban uang laci: kas awal, penerimaan tunai, dan
   * hitungan fisik saat serah terima. Kasir yang keluar tanpa menutupnya
   * meninggalkan laci yang tidak pernah dicocokkan, dan shift itu akan
   * menggantung di laporan tanpa ada yang merasa bertanggung jawab.
   *
   * Tapi menutup shift butuh server. Blokir mutlak berarti kasir yang internetnya
   * mati tidak bisa pulang tanpa menghapus data browser — dan itu ikut membuang
   * nota yang belum terkirim. Jadi: online ditolak tanpa pengecualian, offline
   * diberi jalan keluar yang TERCATAT.
   */
  $('#btnKeluar').addEventListener('click', async () => {
    const tbl = $('#btnKeluar');
    if (tbl.classList.contains('sibuk')) return;

    if (APP_STATE.idShift && API.online) {
      bukaLayar('shift');
      // Admin.toast, bukan toast: `toast` hanya hidup di dalam IIFE admin.js.
      // Memanggilnya telanjang di sini melempar ReferenceError, dan penolakannya
      // jadi tidak pernah terlihat — kasir cuma melihat layar melompat.
      Admin.toast('Tutup shift dulu sebelum keluar — laci ini belum dicocokkan.', 'galat');
      return;
    }

    /* Shift PULSA yang dibuka akun ini juga menahan Keluar (bagian 299).
       Pemilik, 1 Okt 2026: petugas pulang tanpa mengisi saldo akhir, penjualan,
       dan uang laci. Hanya PEMBUKANYA yang ditahan — shift pulsa milik cabang,
       dan Owner yang sekadar melihat tidak boleh terkurung olehnya. Gagal
       membaca (offline) = dibolehkan, sama seperti keluarSesudahTutupShift:
       yang dicegah sesi yang tertinggal, bukan petugas yang terjebak. */
    if (API.online && bolehIzin('pulsa', 'buat')) {
      tbl.classList.add('sibuk');
      let sp = null;
      try { sp = await API.shiftPulsaAktif({}); } catch (e) { sp = null; }
      finally { tbl.classList.remove('sibuk'); }
      const saya = String((APP_STATE.user && APP_STATE.user.id_user) || '');
      if (sp && sp.aktif && saya && String(sp.id_user || '') === saya) {
        bukaLayar('pulsa');
        Admin.toast('Shift pulsa yang Anda buka belum ditutup. Isi saldo akhir, penjualan, dan uang laci, ' +
                    'lalu tekan Kunci hitungan — sesudah itu baru bisa keluar.', 'galat');
        return;
      }
    }

    /* SATU pertanyaan, dirakit dari keadaannya — bukan dua dialog berturut-turut.
     *
     * Dua sebab. Pertama, sampai v1.33 jalur yang paling biasa (tanpa shift,
     * tanpa nota tertahan) tidak bertanya apa pun: satu sentuhan di ikon Keluar
     * yang duduk tepat di bawah nama pengguna langsung mengakhiri sesi, dan
     * ongkos salah sentuh adalah login ulang enam digit di tengah antrean.
     * Kedua, dialog yang muncul beruntun melatih orang menekan "OK" tanpa
     * membaca — dan yang hilang justru peringatan yang paling penting. */
    const alasan = [];
    if (APP_STATE.idShift) alasan.push(
      'Sedang offline, jadi shift tidak bisa ditutup sekarang. Kalau Anda tetap ' +
      'keluar, shift ini menggantung tanpa hitungan kas — dan kejadiannya akan ' +
      'tercatat atas nama Anda begitu perangkat tersambung lagi.');
    tbl.classList.add('sibuk');
    let belum;
    try { belum = await notaBelumMasuk(); } finally { tbl.classList.remove('sibuk'); }
    if (belum.menunggu || belum.ditolak) alasan.push(
      `Masih ada ${teksNotaBelumMasuk(belum)}. Nota tetap tersimpan di perangkat ini` +
      (belum.menunggu ? '; yang belum terkirim dikirim saat Anda masuk lagi.' : '.'));

    if (!(await Admin.tanya('Keluar dari akun ini?',
          alasan.map(x => `<div class="pesan peringatan">${esc(x)}</div>`).join(''),
          { ya: 'Keluar', jenis: 'bahaya' }))) return;

    if (APP_STATE.idShift) {
      // Disimpan sekarang, dilaporkan saat login berikutnya — sesi yang sedang
      // berjalan sudah tidak punya jalan ke server.
      await antrikanKeluarPaksa({ sebab: 'OFFLINE' });
    }

    /* Mengakhiri sesi butuh jaringan, dan di jaringan seluler itu beberapa detik.
       Tanpa penanda, ikon yang tidak bereaksi mengundang sentuhan kedua. */
    tbl.classList.add('sibuk'); tbl.disabled = true;
    try {
      await keluarAkun();
    } finally {
      /* Biasanya halaman sudah memuat ulang sebelum baris ini berarti apa-apa.
         Ia ada untuk jalur yang TIDAK sampai ke sana — kvSet gagal, penyimpanan
         penuh — supaya tombolnya tidak tertinggal berputar selamanya dengan
         satu-satunya jalan keluar berupa muat ulang manual. */
      tbl.classList.remove('sibuk'); tbl.disabled = false;
    }
  });

  /* bolehGantiCabang/siapkanGantiCabang/mulaiGantiCabang (bagian 280) di
     LINGKUP ATAS berkas, dekat bukaPopoverAkun — lihat catatan di sana. */
  $('#btnGantiCabang').addEventListener('click', async () => {
    tutupPopoverAkun(false);
    /* Nama cabang untuk tampilan saja — daftar yang BOLEH dituju tetap
       `APP_STATE.daftarCabang` (dari jawaban login), sama persis dengan yang
       diperiksa server. `cabang_list` cuma sumber nama; kalau kosong (perangkat
       baru, belum pernah menarik master) daftarnya tetap tampil, cuma tanpa nama. */
    const semua = await DB.kvGet('cabang_list', []);
    const nama = {};
    (semua || []).forEach(c => { nama[c.kode] = c.nama; });
    const tujuan = (APP_STATE.daftarCabang || [])
      .filter(k => k !== APP_STATE.cabang)
      .sort(urutNama);
    if (!tujuan.length) return;

    Admin.modal('Ganti cabang',
      `<p class="petunjuk">Cabang aktif sekarang <strong>${esc(APP_STATE.cabang)}</strong>. ` +
      `Pilih satu untuk pindah — langsung berlaku, tanpa keluar dari akun.</p>` +
      `<div class="daftar-ganti-cabang">${tujuan.map(k =>
        `<button class="tombol penuh" data-cabang="${esc(k)}">${esc(k)}${nama[k] ? ' — ' + esc(nama[k]) : ''}</button>`
      ).join('')}</div>`);
    $$('#modalUmum [data-cabang]').forEach(b =>
      b.addEventListener('click', () => mulaiGantiCabang(b.dataset.cabang, b)));
  });

  /* --- pencarian & produk --- */
  let timerCari;
  $('#inpCari').addEventListener('input', e => {
    // Mengetik lagi berarti Enter berikutnya memang milik orangnya — alur
    // panah-lalu-Enter tidak boleh ikut tertelan penanda ini.
    APP_STATE.baruAutoTambah = false;
    clearTimeout(timerCari);
    timerCari = setTimeout(() => gambarProduk(e.target.value), 120);
  });
  // Kategori digambar seketika, tanpa jeda: ini pilihan yang ditekan sekali,
  // bukan ketikan yang datang beruntun.
  $('#kasirKategori').addEventListener('change', () => gambarProduk($('#inpCari').value));
  $('#inpCari').addEventListener('keydown', async e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      /* Scanner barcode mengetik sangat cepat lalu langsung menekan Enter —
         jauh di bawah jeda 120ms. Tanpa dua baris di bawah ini, Enter datang
         SEBELUM daftar sempat disaring, sehingga `produkTampil` masih berisi
         hasil pencarian sebelumnya dan yang masuk keranjang adalah produk yang
         sama sekali lain. Jadi: batalkan jeda, saring dulu, baru ambil. */
      clearTimeout(timerCari);
      const kueri = e.target.value;
      /* Kolom kosong DAN barusan dikosongkan program = barangnya sudah masuk
         keranjang lewat jeda 120 ms. Tidak ada yang perlu ditambahkan lagi.
         Kolom kosong tanpa penanda tetap dilayani: itu alur panah-lalu-Enter
         yang memang disengaja. */
      const barusanOtomatis = APP_STATE.baruAutoTambah;
      APP_STATE.baruAutoTambah = false;
      if (!kueri.trim() && barusanOtomatis) return;
      if (kueri.trim()) {
        /* PAKET 452.4: gambar ini bisa DISALIP gambar lain (stok:diperbarui di tengah pindaian) dan pulang tanpa
           menulis. Diulang sampai daftar kata INI yang tampil, atau kolomnya sudah dikosongkan (barcode persis
           sudah masuk keranjang). */
        const q = kueri.toLowerCase().trim();
        for (let coba = 0; coba < 5; coba++) {
          await gambarProduk(kueri);
          if (!$('#inpCari').value.trim() || _kueriTampil === q) break;
        }
        // gambarProduk mengosongkan kolom sendiri bila barcode-nya cocok persis
        // dan barangnya sudah masuk keranjang — tidak perlu ditambah dua kali.
        if (!$('#inpCari').value.trim()) return;
        /* Daftar yang tampil bukan milik kata ini: jangan mengambil produk kata lain. */
        if (_kueriTampil !== q) return;
      }
      const p = APP_STATE.produkTampil[APP_STATE.indeksSorot];
      if (p && p._uji) return bukaUjiKecocokan(p.sku, p._uji);   // PAKET 464
      if (p) { await tambahKeKeranjang(p); $('#inpCari').value = ''; gambarProduk(''); }
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = APP_STATE.produkTampil.length;
      APP_STATE.indeksSorot = (APP_STATE.indeksSorot + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      $$('.kartu-produk').forEach((el, i) => el.classList.toggle('sorot', i === APP_STATE.indeksSorot));
      $$('.kartu-produk')[APP_STATE.indeksSorot]?.scrollIntoView({ block: 'nearest' });
    }
  });
  /* Angka stok kini kendali yang bisa difokus (`role=button`, `tabindex=0`).
     Kendali yang bisa difokus tapi tidak bisa ditekan dari papan ketik adalah
     kendali yang setengah ada — dan di konter, papan ketik sering satu-satunya
     yang tersentuh karena tangan yang lain memegang barang. */
  $('#daftarProduk').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target.closest('[data-stok-cabang]');
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    lihatStokCabangLain(el.dataset.stokCabang);
  });
  $('#daftarProduk').addEventListener('click', async e => {
    // Angka stok berada DI DALAM kartu — menekannya jangan sampai ikut menambah ke keranjang
    const btnLain = e.target.closest('[data-stok-cabang]');
    if (btnLain) { e.stopPropagation(); return lihatStokCabangLain(btnLain.dataset.stokCabang); }

    const k = e.target.closest('.kartu-produk'); if (!k) return;
    if (k.dataset.uji) return bukaUjiKecocokan(k.dataset.sku, k.dataset.uji);   // PAKET 464: diuji dulu
    const p = await DB.get('produk', k.dataset.sku);
    if (p) await tambahKeKeranjang(p);
  });

  document.addEventListener('click', e => {
    const b = e.target.closest('#btnCekStokTerkini');
    if (b) lihatStokCabangLain(b.dataset.sku, true);
  });

  /* Satu pendengar untuk seluruh bar alat, didelegasikan — bukan empat
     pendengar terpisah. Dropdown pramuniaga digambar ULANG setiap kali
     keranjang berubah, jadi pendengar yang dipasang pada elemennya akan
     hilang bersama elemennya (jebakan yang sama sudah tercatat di §12). */
  $('.baris-alat-kasir')?.addEventListener('change', tandaiKendaliKasir);
  /* Cip ini cuma MENGANTAR ke kartu shift; tidak ada dokumen yang dibuat di
     sini, jadi tidak ada yang perlu ditanyakan. Pertanyaannya menunggu di
     tombol Buka shift, tempat shiftnya benar-benar dibuat. */
  $('#btnBukaShiftKasir')?.addEventListener('click', menujuBukaShift);
  const cipPetugas = $('#lncPetugasKosong');
  cipPetugas?.addEventListener('click', () => tarikUlangMaster());
  cipPetugas?.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); tarikUlangMaster();
  });
  $('#selLevel').addEventListener('change', e => { Keranjang.setLevel(e.target.value); gambarKeranjang(); gambarProduk($('#inpCari').value); });
  $('#btnPilihPelanggan')?.addEventListener('click', bukaPilihPelanggan);
  $('#selPelanggan').addEventListener('change', async e => {
    const p = e.target.value ? await DB.get('pelanggan', e.target.value) : null;
    Keranjang.setPelanggan(p);
    // Keranjang.level sudah dinormalkan; menyetel <select> dengan nilai mentah
    // ('reseller' dari pelanggan lama) menghasilkan selectedIndex -1 — kotaknya
    // tampak KOSONG dan kasir tidak tahu harga mana yang sedang dipakai.
    $('#selLevel').value = Keranjang.level;   // juga saat pelanggan dilepas: levelnya kembali (PAKET 465.2)
    gambarKeranjang(); gambarProduk($('#inpCari').value);
  });

  /* --- klaim petugas ---
     Satu pendengar untuk DUA kolom: `#selPetugas` di bar alat kasir dan
     `#selPetugasBayar` di layar bayar. Yang kedua digambar ulang setiap kali
     ringkasan bayar berubah, jadi pendengarnya dipasang di document (delegasi)
     — memasangnya langsung pada elemennya akan hilang bersama elemennya. */
  const ubahPetugasNota = (nilai) => {
    // Satu nama, selalu — `setPetugasNota` sendiri yang memangkasnya.
    Keranjang.setPetugasNota(nilai ? [{ kode: nilai }] : []);
    gambarPilihanPetugas();
    /* setPetugasNota ikut mengubah tim baris: tanpa ini keranjang tetap memajang penjual lama, atau pemasang yang
       sudah dilepas — notanya terkirim tanpa klaim pemasang dan tidak ada yang tahu. */
    gambarKeranjang();
    if ($('#tiraiBayar').classList.contains('tampil')) gambarRingkasBayar();
  };
  document.addEventListener('change', e => {
    if (e.target.id === 'selPetugas' || e.target.id === 'selPetugasBayar') {
      ubahPetugasNota(e.target.value);
    }
    if (e.target.id === 'selPemasangBayar') {
      Keranjang.setPemasangNota(e.target.value);
      /* Keranjang ikut digambar ulang: baris yang butuh dipasang sekarang
         menampilkan timnya, jadi kasir melihat akibat pilihannya di tempat
         barangnya berada — bukan cuma di panel ringkasan. */
      gambarKeranjang();
      gambarRingkasBayar();
    }
  });
  /* Tombol ini hidup di dalam modal yang dibuka `tampilkanDitolak()`. Modalnya
     milik Admin, jadi delegasinya harus dipasang di sini — penangan klik Admin
     tidak tahu apa-apa tentang outbox. */
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-kirim-ulang]');
    if (!b) return;
    b.disabled = true;
    kirimUlangDitolak(b.dataset.kirimUlang)
      .catch(x => Admin.toast(x && x.message ? x.message : 'Kirim ulang gagal.', 'galat'))
      .finally(() => { b.disabled = false; });
  });

  $('#btnBatalTim').addEventListener('click', () => {
    $('#tiraiTim').classList.remove('tampil');
    APP_STATE.timBaris = null;
  });
  $('#btnSimpanTim').addEventListener('click', simpanTim);
  /* Tidak ada lagi kolom yang bisa diketik di sini — hanya siapa orangnya.
     Poin datang dari master produk, pembagiannya dari bobot peran, dan keduanya
     milik back office. Yang tersisa untuk kasir adalah keputusan yang memang
     hanya dia yang tahu: siapa yang mengerjakan. */
  $('#timDaftar').addEventListener('change', e => {
    if (e.target.dataset.f !== 'kode') return;
    const d = APP_STATE._timDraft;
    d[Number(e.target.dataset.i)].kode = e.target.value;
    gambarBagianTim();
  });

  /* --- keranjang --- */
  /* PAKET 465.2h: gambarKeranjang membuang kotak/tombol yang sedang berfokus, jadi fokus jatuh ke halaman dan scan
     berikutnya hilang. Dikembalikan ke kotak scan HANYA bila memang tidak ada yang berfokus (kasir yang mengklik kotak
     lain tidak direbut), di perangkat bermouse — di layar sentuh fokus berarti papan ketik terbuka. */
  const kembaliKeScan = () => setTimeout(() => {
    const a = document.activeElement;
    if ((!a || a === document.body) && kasirBebas() && window.matchMedia('(hover: hover) and (pointer: fine)').matches) $('#inpCari').focus();
  }, 0);
  $('#isiKeranjang').addEventListener('click', async e => {
    const btn = e.target.closest('button'); if (!btn) return;
    const id = e.target.closest('.baris-item').dataset.id;
    const b = Keranjang.baris.find(x => x.id === id);
    if (btn.dataset.aksi === 'tambah') Keranjang.ubahQty(id, b.qty + 1);
    if (btn.dataset.aksi === 'kurang') Keranjang.ubahQty(id, b.qty - 1);
    if (btn.dataset.aksi === 'tim')    return bukaTim(id);
    if (btn.dataset.aksi === 'detail') return bukaDetailItem(b);
    gambarKeranjang();
    kembaliKeScan();
  });
  $('#isiKeranjang').addEventListener('change', e => {
    if (e.target.dataset.aksi !== 'qty') return;
    // Nilai dikirim mentah — Keranjang.ubahQty yang membedakan "kosong" dari "nol".
    Keranjang.ubahQty(e.target.closest('.baris-item').dataset.id, e.target.value);
    gambarKeranjang();
    kembaliKeScan();
  });
  $('#btnKosongkan').addEventListener('click', async () => {
    /* Keranjang kosong tidak ditanya apa-apa: tidak ada yang bisa hilang, dan
       pertanyaan atas tindakan yang tidak berakibat mengajari orang menjawab
       tanpa membaca. */
    if (!Keranjang.kosong && !(await Admin.tanya('Kosongkan keranjang?',
          '<p class="petunjuk">Seluruh baris, pelanggan, dan pramuniaga nota ini dilepas.</p>',
          { ya: 'Kosongkan', jenis: 'bahaya' }))) return;
    Tahanan.kosongkanLayarKeranjang();
  });
  $('#pegangan').addEventListener('click', () => $('#panelKeranjang').classList.toggle('buka'));

  /* --- nota ditahan --- */
  const tahanSekarang = async () => {
    if (Keranjang.kosong) return Admin.toast('Keranjang kosong — tidak ada yang ditahan.', 'galat');
    /* Batasnya diperiksa SEBELUM bertanya — mengetik ciri pembeli lalu ditolak
       adalah dua langkah yang terbuang di depan antrean. */
    if ((await Tahanan.jumlah()) >= TAHANAN_MAKS) {
      return Admin.toast(`Sudah ${TAHANAN_MAKS} nota ditahan. Lanjutkan atau buang salah satu dulu.`, 'galat');
    }
    /* Satu isian opsional, Enter langsung menyimpan: antreannya sedang
       menunggu, tapi tanpa ciri apa pun tiga tahanan "2 item" tidak bisa
       dibedakan lima menit kemudian. */
    const label = await Admin.tanya('Tahan nota ini?',
      '<p class="petunjuk">Keranjang dikosongkan untuk pembeli berikutnya; nota ini bisa dilanjutkan dari lencana <strong>Tahanan</strong>.</p>',
      { isian: 'Ciri pembeli, mis. "bapak jaket hitam" (opsional)', ya: 'Tahan' });
    if (label === null) return;
    const t = await Tahanan.tahan(label);
    if (!t) return;
    /* Di HP panel keranjang (lembar bawah) dilipat lagi: keranjangnya kosong,
       dan yang dibutuhkan untuk pembeli berikutnya adalah daftar produk. */
    $('#panelKeranjang').classList.remove('buka');
    Admin.toast(`Nota ditahan (${t.jumlah_item} item, ${rpTeks(t.total)}).`, 'sukses');
  };
  $('#btnTahan').addEventListener('click', () => (modeLihat() ? Admin.toast(TEKS_MODE_LIHAT, 'info') : tahanSekarang()));
  /* Kirim draft keranjang ke WhatsApp (bagian 344). Tidak menyimpan apa pun,
     jadi mode lihat pun boleh. */
  $('#btnKirimWa')?.addEventListener('click', async () => {
    if (Keranjang.kosong) { Admin.toast('Keranjang kosong — belum ada yang bisa dikirim.', 'galat'); return; }
    const tel = await KirimWa.teleponPelanggan(Keranjang.pelanggan);
    KirimWa.kirim(KirimWa.teksDraft(KirimWa.dataKeranjang()), tel);
  });
  $('#btnKirimWaSukses')?.addEventListener('click', async () => {
    if (!_arsipSukses) return;
    hentikanTimerSukses();
    $('#btnSelesaiSukses').textContent = 'Selesai';
    const tel = await KirimWa.teleponPelanggan({ kode: _arsipSukses.kode_pelanggan });
    const r = await KirimWa.struk(_arsipSukses, tel);
    /* 'ketuk' = izin ketukan kedaluwarsa (lembar Bagikan), bukan pop-up yang diblokir. */
    if (!r.terbuka) Admin.toast(r.cara === 'ketuk' ? 'Lembar Bagikan belum terbuka — ketuk sekali lagi "Kirim struk ke WhatsApp".'
                                                : 'WhatsApp tidak terbuka — izinkan pop-up untuk POS ini, lalu coba lagi.', 'galat');
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-struk-kirim]');
    if (b) aturPilihanStruk(b.dataset.strukKirim).catch(() => {});
  });
  $('#lncTahanan').addEventListener('click', () => Tahanan.bukaDaftar());
  $('#lncTahanan').addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); Tahanan.bukaDaftar(); }
  });
  document.addEventListener('click', async e => {
    const lanjut = e.target.closest('[data-tahan-lanjut]');
    const buang = e.target.closest('[data-tahan-buang]');
    const wa = e.target.closest('[data-tahan-wa]');
    if (wa) {
      /* Draft yang ditahan dikirim apa adanya — harga saat ditahan (bagian 344). */
      const t = (await Tahanan.daftar()).find((x) => x.id === wa.dataset.tahanWa);
      if (!t) { Admin.toast('Nota tahanan itu sudah tidak ada.', 'galat'); return; }
      const tel = await KirimWa.teleponPelanggan(t.pelanggan);
      KirimWa.kirim(KirimWa.teksDraft(KirimWa.dataTahanan(t)), tel);
      return;
    }
    if (!lanjut && !buang) return;
    if (buang) {
      if (!(await Admin.tanya('Buang nota tahanan ini?',
            '<p class="petunjuk">Barisnya hilang dari perangkat ini. Stok dan nota tidak tersentuh.</p>',
            { ya: 'Buang', jenis: 'bahaya' }))) return;
      await Tahanan.buang(buang.dataset.tahanBuang);
      return Tahanan.bukaDaftar();
    }
    const adaIsi = !Keranjang.kosong;
    const r = await Tahanan.lanjutkan(lanjut.dataset.tahanLanjut);
    Admin.tutupModal();
    if (!r) return;
    $('#panelKeranjang').classList.add('buka');
    const pesan = [];
    if (adaIsi) pesan.push('keranjang sebelumnya ikut ditahan');
    if (r.berubah.length) pesan.push('harga berubah: ' + r.berubah.join(', '));
    if (r.hilang.length) pesan.push('dilepas (tidak dijual lagi di sini): ' + r.hilang.join(', '));
    Admin.toast('Nota dilanjutkan' + (pesan.length ? ' — ' + pesan.join(' · ') : '.'),
                r.hilang.length ? 'galat' : 'sukses');
  });

  /* --- detail item --- */
  let itemAktif = null;
  function bukaDetailItem(b) {
    itemAktif = b;
    $('#itmNama').textContent = b.nama;
    $('#itmQty').value = b.qty;
    $('#itmHarga').value = ribuan(b.harga_satuan);
    $('#itmHarga').disabled = !APP_STATE.flag.ubah_harga_saat_jual;
    $('#itmDiskon').value = ribuan(b.diskon);
    const satuanLain = [{ nama: b._produk.satuan || 'pcs', isi: 1 }, ...(b._produk.satuan_lain || [])];
    $('#itmSatuan').innerHTML = satuanLain.map(s =>
      `<option value="${esc(s.nama)}" ${s.nama === b.satuan ? 'selected' : ''}>${esc(s.nama)} (isi ${s.isi})</option>`).join('');
    $('#itmInfo').textContent =
      `Sumber harga: ${b.sumber_harga} · batas diskon peran Anda ${APP_STATE.diskonMaks}%` +
      (APP_STATE.flag.ubah_harga_saat_jual ? '' : ' · Anda tidak berhak mengubah harga');
    /* Ditawarkan hanya kalau barisnya BERPOIN: membagi pekerjaan yang tidak
       bernilai poin tidak mengubah apa pun, dan tombol yang tidak mengubah apa
       pun cuma menambah pertanyaan. Baris yang butuh dipasang sudah punya
       tombolnya sendiri di keranjang, jadi di sini ia tetap ditawarkan sebagai
       jalan kedua — bukan disembunyikan dengan aturan tambahan yang harus
       diingat orang. */
    $('#btnTimItem').classList.toggle('sembunyi', !(Number(b.poin_satuan) > 0));
    $('#tiraiItem').classList.add('tampil');
  }
  $('#btnTimItem').addEventListener('click', () => {
    if (!itemAktif) return;
    $('#tiraiItem').classList.remove('tampil');
    bukaTim(itemAktif.id);
  });
  $('#btnSimpanItem').addEventListener('click', () => {
    if (!itemAktif) return;
    const satuanBaru = $('#itmSatuan').value;
    /* PAKET 465.2d: qty dikirim MENTAH — Number('') bernilai 0, dan kotak yang dikosongkan dulu menghapus barangnya
       diam-diam. Kosong = tidak berubah. */
    if (satuanBaru !== itemAktif.satuan) {
      try { Keranjang.gantiSatuan(itemAktif.id, satuanBaru, $('#itmQty').value, angkaDari($('#itmDiskon').value)); }
      catch (e) { Admin.toast(e.message, 'galat'); return; }   // jendelanya tetap terbuka, barisnya utuh
    } else {
      const hargaBaru = angkaDari($('#itmHarga').value);
      const hargaLama = itemAktif.harga_satuan;
      Keranjang.ubahQty(itemAktif.id, $('#itmQty').value);
      /* Hanya bila harganya memang diganti: ubahHarga menandai baris "manual" dan mematikan harga bertingkatnya. */
      if (APP_STATE.flag.ubah_harga_saat_jual && hargaBaru > 0 && hargaBaru !== hargaLama) Keranjang.ubahHarga(itemAktif.id, hargaBaru);
      Keranjang.ubahDiskon(itemAktif.id, angkaDari($('#itmDiskon').value));
    }
    $('#tiraiItem').classList.remove('tampil');
    gambarKeranjang();
  });
  /* Menutup saja — tidak menyentuh keranjang sama sekali. Isian jendela ini
     memang diisi ulang dari barisnya setiap kali dibuka (`bukaDetailItem`),
     jadi tidak ada yang perlu dikembalikan; yang penting justru TIDAK memanggil
     Keranjang.ubah* apa pun. Tombol bernama "Batal" yang diam-diam menyimpan
     lebih berbahaya daripada tidak ada tombolnya sama sekali. */
  $('#btnBatalItem').addEventListener('click', () => {
    $('#tiraiItem').classList.remove('tampil');
  });
  $('#btnHapusItem').addEventListener('click', () => {
    if (itemAktif) Keranjang.hapus(itemAktif.id);
    $('#tiraiItem').classList.remove('tampil');
    gambarKeranjang();
  });

  /* --- pembayaran --- */
  $('#btnBayar').addEventListener('click', bukaBayar);
  /* 13.10 C: "Bayar ›" di bilah bawah = tombol BAYAR yang sama (pemeriksaan, body.tunggu, shift). Ketukannya
     tidak diteruskan ke bilah — bilah itu membuka keranjang. */
  $('#btnBayarPeg')?.addEventListener('click', (e) => { e.stopPropagation(); $('#btnBayar').click(); });
  /* PAKET 457.8 g: layar sentuh — kalimat kotak cari tanpa "(F2)" (di HP dulu terpotong di "tipe H"). */
  if (layarSentuh()) { $('#inpCari').placeholder = 'Scan atau cari produk'; $('#btnBayar').textContent = 'BAYAR'; }
  $('#btnBatalBayar').addEventListener('click', () => $('#tiraiBayar').classList.remove('tampil'));
  $('#btnSelesaiSukses').addEventListener('click', tutupLayarSukses);
  $('#btnCetakUlangSukses').addEventListener('click', async () => {
    /* Hitung mundur DIHENTIKAN begitu kasir menekan cetak ulang: layarnya
       tidak boleh menutup diri di tengah orang mengurus struk. Sesudah ini
       hanya tombol Selesai yang menutupnya. */
    hentikanTimerSukses();
    $('#btnSelesaiSukses').textContent = 'Selesai';
    try { await cetakUlangNota(_uuidSukses, false); }
    catch (e) { pesan('#skPesan', 'Gagal mencetak: ' + e.message, 'galat'); }
  });
  $('#btnTambahMetode').addEventListener('click', () => {
    const t = Keranjang.total().total;
    const sudah = APP_STATE.metodeBayar.reduce((a, m) => a + Number(m.jumlah || 0), 0);
    APP_STATE.metodeBayar.push({ metode: '', jumlah: Math.max(0, t - sudah), referensi: '' });
    gambarBayar();
    /* Baris barunya bisa jatuh di bawah batas gulir dialog (Paket 458): tanpa ini kasir
       mengira tombolnya tidak bekerja. Digulir seperlunya, lalu pilihan metodenya berfokus. */
    const baru = $$('#byrDaftarMetode select[data-f=metode]').pop();
    if (baru) { baru.scrollIntoView({ block: 'nearest' }); baru.focus({ preventScroll: true }); }
  });
  $('#byrDaftarMetode').addEventListener('input', e => {
    const i = Number(e.target.dataset.i), f = e.target.dataset.f;
    if (f !== 'jumlah') return;
    APP_STATE.metodeBayar[i].jumlah = angkaDari(e.target.value);
    // Hanya ringkasannya yang diperbarui — kolom yang sedang diketik JANGAN disentuh.
    gambarRingkasBayar();
  });
  $('#byrDaftarMetode').addEventListener('change', e => {
    const i = Number(e.target.dataset.i), f = e.target.dataset.f;
    if (f !== 'metode') return;
    APP_STATE.metodeBayar[i].metode = e.target.value;
    gambarBayar();          // barisnya berubah susunan (deret pecahan muncul/hilang)
  });
  $('#byrDaftarMetode').addEventListener('click', e => {
    const t = e.target.closest('[data-f]');
    if (!t) return;
    const f = t.dataset.f, i = Number(t.dataset.i);
    const m = APP_STATE.metodeBayar[i];

    if (f === 'hapus') { APP_STATE.metodeBayar.splice(i, 1); return gambarBayar(); }
    if (!m) return;

    if (f === 'pecahan')   m.jumlah = Number(m.jumlah || 0) + Number(t.dataset.nilai);
    else if (f === 'nol')  m.jumlah = 0;
    else if (f === 'pas') {
      // "Uang pas" = sisa yang belum tertutup metode lain, bukan total nota.
      const lain = APP_STATE.metodeBayar.reduce((a, x, j) => j === i ? a : a + Number(x.jumlah || 0), 0);
      m.jumlah = Math.max(0, Keranjang.total().total - lain);
    } else return;

    const inp = $(`#byrDaftarMetode input[data-f=jumlah][data-i="${i}"]`);
    if (inp) inp.value = ribuan(m.jumlah);   // isi kolomnya langsung, tanpa gambar ulang
    gambarRingkasBayar();
  });
  $('#byrDiskonNota').addEventListener('input', e => {
    Keranjang.setDiskonNota(angkaDari(e.target.value));
    /* Jumlah uang yang diterima TIDAK ikut diubah di sini. Diskon mengubah yang
       harus dibayar, bukan yang sudah dipegang kasir; menimpanya akan menghapus
       angka yang barusan diketik. */
    gambarKeranjang(); gambarRingkasBayar();
  });
  $('#btnSelesaikan').addEventListener('click', selesaikanTransaksi);

  /* --- persetujuan diskon --- */
  $('#byrJagaDiskon').addEventListener('click', e => {
    if (e.target.id === 'btnMintaOtorisasi') bukaOtorisasiDiskon();
    if (e.target.id === 'btnAjukanDiskonOwner') ajukanDiskonKeOwner();
    if (e.target.id === 'btnTarikPengajuanDiskon') tarikPengajuanDiskon();
  });
  $('#btnBatalOtorisasi').addEventListener('click', () => {
    $('#otPin').value = '';
    $('#tiraiOtorisasi').classList.remove('tampil');
  });
  $('#btnKirimOtorisasi').addEventListener('click', kirimOtorisasiDiskon);
  $('#otPin').addEventListener('keydown', e => { if (e.key === 'Enter') kirimOtorisasiDiskon(); });
  $('#otAlasan').addEventListener('keydown', e => { if (e.key === 'Enter') kirimOtorisasiDiskon(); });

  /* --- shift --- */
  $('#btnBukaShift').addEventListener('click', async () => {
    /* Akun pagi di jam malam (dan sebaliknya) ditanya dulu — bagian 284. */
    if (!(await konfirmasiJamShift())) return;
    try {
      const d = await API.bukaShift({ kas_awal: angkaDari($('#inpKasAwal').value) });
      APP_STATE.idShift = d.id_shift;
      await simpanShift(d.id_shift);
      gambarKeadaanShift();          // seketika, tanpa menunggu periksaShift()
      await periksaShift();
      Admin.toast('Shift dibuka: ' + d.id_shift);
    } catch (e) { Admin.toast('Gagal membuka shift: ' + e.message, 'galat'); }
  });
  $('#btnTutupShift').addEventListener('click', async () => {
    if (!APP_STATE.idShift) return Admin.toast('Tidak ada shift aktif.', 'galat');
    /* Penanda menunggu dipasang tangan di sini.
     *
     * pasangPenandaSibuk() hanya menyalakan tombol yang memicu permintaan ke
     * SERVER, dan tombol ini tidak: pekerjaannya membaca antrean outbox dari
     * IndexedDB. Pada laci yang menumpuk banyak nota belum terkirim, bacaan itu
     * cukup lama untuk terasa seperti klik yang tidak masuk — persis keluhan
     * yang melahirkan penanda sibuk itu sendiri (§11). Kelasnya sengaja SAMA
     * (`sibuk`), bukan gaya baru, supaya rupanya tidak berbeda sedikit pun dari
     * tombol lain yang sedang menunggu.
     */
    const b = $('#btnTutupShift');
    b.classList.add('sibuk');
    /* PAKET 465.1c: antreannya dikirim DULU, lalu yang tersisa disebut — termasuk yang DITOLAK. Nota yang masuk
       sesudah shift ditutup menjurnal kasnya sendiri, padahal kurangnya laci sudah dijurnal sebagai selisih. */
    if (b.disabled) return;
    b.disabled = true;
    let belum;
    try { belum = await notaBelumMasuk(); }
    finally { b.classList.remove('sibuk'); b.disabled = false; }
    // Penandanya dilepas DULU supaya tidak ada tombol yang berputar-putar di
    // belakang pertanyaan yang justru sedang menunggu manusia.
    if (belum.menunggu || belum.ditolak) {
      if (!(await Admin.tanya('Tutup shift sekarang?',
            `<div class="pesan peringatan">Masih ada ${teksNotaBelumMasuk(belum)}, jadi kas sistem belum lengkap.
               Kalau notanya masuk sesudah shift ditutup, uangnya bisa tercatat dua kali.</div>`,
            { ya: 'Lanjutkan', jenis: 'bahaya' }))) return;
    }
    /* Nota yang DITAHAN ikut dibuang bersama shift (keputusan pemilik 10 Sep
       2026) — dan itu disebut SEBELUM menutup, bukan sesudahnya. */
    /* Toko grosir menyimpan draft hari ini lewat tutup shift (bagian 344) —
       tidak ada yang hilang, jadi tidak ada yang perlu ditanyakan. */
    const ditahan = tokoGrosirIni() ? 0 : await Tahanan.jumlah();
    if (ditahan > 0) {
      if (!(await Admin.tanya('Tutup shift sekarang?',
            `<div class="pesan peringatan">Masih ada ${ditahan} nota ditahan di perangkat ini.
               Semuanya akan dibuang saat shift ditutup — lanjutkan atau bayar dulu bila masih ditunggu pembelinya.</div>`,
            { ya: 'Lanjutkan', jenis: 'bahaya' }))) return;
    }
    $('#tsHasil').innerHTML = '';
    $('#tiraiTutupShift').classList.add('tampil');
  });
  $('#btnBatalTutup').addEventListener('click', () => $('#tiraiTutupShift').classList.remove('tampil'));

  /* --- kas masuk/keluar --- */
  $('#btnKonfirmasiTutup').addEventListener('click', async () => {
    try {
      const d = await API.tutupShift({ id_shift: APP_STATE.idShift,
        kas_fisik: angkaDari($('#tsKasFisik').value), catatan: $('#tsCatatan').value });
      APP_STATE.idShift = null;
      await DB.kvSet('id_shift', null);
      await Tahanan.bersihkanTutupShift();
      /* Hasilnya dipindah ke layar Shift, lalu modalnya ditutup.
         Membiarkan modal terbuka setelah berhasil membuat orang mengira prosesnya
         belum selesai — dan menutupnya begitu saja akan membuang angka selisih,
         justru angka yang paling perlu dibaca saat serah terima laci. */
      APP_STATE.hasilTutupShift = d;
      /* Pop-up TIDAK ditutup di sini (ADR-0644, PAKET 10.1): dulu ia hilang lalu layar diam selama periksaShift
         dan pemeriksaan shift pulsa (dua permintaan) sebelum dialog "Shift ditutup" muncul. Kini ia tetap
         terbuka dengan tombolnya berputar (penanda sibuk mengikuti rantai permintaannya) sampai keduanya
         selesai. */
      const tutupPopup = () => {
        if (!$('#tiraiTutupShift').classList.contains('tampil')) return;
        $('#tsHasil').innerHTML = '';
        $('#tsKasFisik').value = '0';
        $('#tsCatatan').value = '';
        $('#tiraiTutupShift').classList.remove('tampil');
      };
      /* Layar di belakang modal disegarkan SEKARANG, dari keadaan yang sudah
         pasti (notanya diterima server, shiftnya tertutup) — bukan menunggu
         periksaShift() yang masih harus bertanya lagi ke server. Tanpa ini ada
         jeda selebar satu permintaan penuh di mana modalnya sudah hilang tapi
         layarnya masih menawarkan "Tutup shift" untuk shift yang barusan
         ditutup, lengkap dengan tombol yang masih bisa dipencet. */
      gambarKeadaanShift();
      await periksaShift();
      Admin.toast(Math.abs(d.selisih) < 1
        ? 'Shift ditutup, kas cocok.'
        : `Shift ditutup — selisih ${rp(d.selisih)}.`,
        Math.abs(d.selisih) < 1 ? 'sukses' : 'galat');
      /* Akun shift dikeluarkan sesudah hasilnya dibaca — bagian 284. */
      await keluarSesudahTutupShift(Math.abs(d.selisih) < 1
        ? 'Kas cocok.' : 'Selisih kas ' + rpTeks(d.selisih) + '.', 'kasir', tutupPopup);
      tutupPopup();
    } catch (e) {
      /* Shift yang TIDAK ADA di server, atau yang ternyata sudah tertutup,
         harus dilepaskan perangkat ini — bukan ditampilkan sebagai galat lalu
         dibiarkan.
         Sebelum ini perangkat menyimpan id_shift-nya selamanya: server menjawab
         "Shift tidak ditemukan", pesan itu muncul di modal, dan penandanya tetap
         di tempat. Akibatnya kasir tidak bisa menutup shift itu DAN tidak bisa
         membuka shift baru — perangkatnya berhenti bisa berjualan sama sekali,
         dan satu-satunya jalan keluar adalah membersihkan IndexedDB lewat
         Console. Terjadi sungguhan 28 Agu 2026: shift uji coba seorang petugas
         terhapus bersama pembersihan database cabang, lalu perangkatnya buntu.
         `periksaShift()` sudah bisa memulihkan keadaan ini sendiri, tapi HANYA
         saat online — dan tidak pernah terpanggil di jalur galat ini. */
      /* SHIFT_ORANG_LAIN (bagian 379): id_shift disimpan per PERANGKAT; bila
         pengecekan shift saat login gagal sesaat, perangkat masih memegang
         shift pemakai sebelumnya. Server menolak menutupnya — perangkat
         melepasnya, shift itu tetap terbuka untuk pemiliknya. */
      if (e.kode === 'NOTFOUND' || e.kode === 'STATUS' || e.kode === 'SHIFT_ORANG_LAIN') {
        APP_STATE.idShift = null;
        await DB.kvSet('id_shift', null);
        APP_STATE.hasilTutupShift = null;
        $('#tiraiTutupShift').classList.remove('tampil');
        gambarKeadaanShift();
        Admin.toast(e.kode === 'SHIFT_ORANG_LAIN'
          ? 'Shift yang tersimpan di perangkat ini milik petugas lain, jadi dilepas dari perangkat ini — '
            + 'shift itu tetap terbuka untuk pemiliknya. Silakan buka shift Anda sendiri.'
          : 'Shift itu sudah ditutup dari perangkat lain, jadi dilepas dari perangkat ini. '
            + 'Silakan buka shift baru.', 'galat');
        return;
      }
      $('#tsHasil').innerHTML = `<div class="pesan galat">${esc(e.message)}</div>`;
    }
  });

  /* --- pengaturan --- */
  /* Menyambung printer Bluetooth bisa memakan belasan detik dan TIDAK lewat
     API sama sekali, jadi penanda otomatis tidak akan pernah mengenainya.
     Tanpa pemintal, tombol yang diam belasan detik ditekan lagi — dan tekanan
     kedua memunculkan dialog pemilihan perangkat kedua di atas yang pertama. */
  $('#btnHubungkanPrinter').addEventListener('click', async () => {
    const b = $('#btnHubungkanPrinter');
    b.classList.add('sibuk'); b.disabled = true;
    try { const n = await Struk.hubungkanBluetooth(); Admin.toast('Printer terhubung: ' + n); perbaruiInfoData(); }
    catch (e) { Admin.toast('Gagal menghubungkan printer: ' + e.message, 'galat'); }
    finally { b.classList.remove('sibuk'); b.disabled = false; }
  });
  /* Disimpan begitu diubah, tanpa tombol Simpan. Setelan ini dicari orang
     justru saat printernya sedang salah, dan tombol Simpan yang terlewat berarti
     mereka menyimpulkan sakelarnya tidak berpengaruh. */
  $('#setPrinterPotong')?.addEventListener('change', async (e) => {
    await DB.kvSet('printer_potong', !!e.target.checked);
    Admin.toast(e.target.checked ? 'Struk akan dipotong otomatis.'
                                 : 'Perintah potong dimatikan untuk perangkat ini.', 'sukses');
  });
  $('#setPrinterUmpan')?.addEventListener('change', async (e) => {
    /* Dijepit 0..6 DI SINI juga, bukan hanya di atribut min/max: `type=number`
       tidak menghalangi angka yang diketik langsung, dan 400 baris kosong per
       struk menghabiskan segulung kertas sebelum ada yang sempat menyadarinya. */
    const n = Math.max(0, Math.min(6, Math.round(Number(e.target.value) || 0)));
    e.target.value = n;
    await DB.kvSet('printer_umpan', n);
    Admin.toast(`Ujung struk: ${n} baris kosong.`, 'sukses');
  });
  $('#btnUjiLabel')?.addEventListener('click', async () => {
    /* Satu BARIS penuh, bukan satu label. Yang paling sering salah pada kertas
       3 line bukan isi labelnya melainkan penjajarannya antar kolom, dan itu
       hanya kelihatan kalau ketiganya dicetak sekaligus. */
    try {
      const u = await Label.ukuran();
      await Label.cetak([{ kode: 'UJI12345', nama: 'Uji cetak', lembar: u.kolom || 1 }]);
    } catch (e) { Admin.toast('Gagal uji cetak label: ' + e.message, 'galat'); }
  });
  const simpanUkuranLabel = async () => {
    const u = await Label.simpanUkuran({
      lebar_mm: Number($('#setLabelLebar').value),
      tinggi_mm: Number($('#setLabelTinggi').value),
      jarak_mm: Number($('#setLabelJarak').value),
      kolom: Number($('#setLabelKolom')?.value),
      huruf_kode_mm: Number($('#setLabelHurufKode')?.value),
      huruf_nama_mm: Number($('#setLabelHurufNama')?.value),
      tinggi_bar_mm: Number($('#setLabelTinggiBar')?.value),
      baris_nama: Number($('#setLabelBarisNama')?.value) || 1,
      /* Kotak yang tidak ada (layar lama) → undefined → simpanUkuran memakai yang tersimpan. */
      tebal_kode: $('#setLabelTebalKode') ? $('#setLabelTebalKode').value !== '0' : undefined,
      tebal_nama: $('#setLabelTebalNama') ? $('#setLabelTebalNama').value !== '0' : undefined,
      /* Teks apa adanya: kotak yang dikosongkan kembali ke bawaan, bukan 0 mm. */
      margin_atas_mm: $('#setLabelMarginAtas') ? $('#setLabelMarginAtas').value : undefined,
      margin_bawah_mm: $('#setLabelMarginBawah') ? $('#setLabelMarginBawah').value : undefined
    });
    await perbaruiInfoLabel();
    /* Angka yang dilaporkan dibaca dari HASIL penjepitan, bukan dari kolomnya.
       Kalau seseorang mengetik huruf 40mm, yang tersimpan 8mm — dan pesan yang
       mengulang "40" akan membuatnya mengira setelannya masuk. */
    Admin.toast(`Kertas label: ${u.lebar_mm} × ${u.tinggi_mm} mm, ${u.kolom} per baris. ` +
                `Huruf ${u.huruf_kode_mm}/${u.huruf_nama_mm} mm, barcode ` +
                (u.tinggi_bar_mm > 0 ? `${u.tinggi_bar_mm} mm` : 'otomatis') + `, nama ${u.baris_nama} baris` +
                `, nomor ${u.tebal_kode ? 'tebal' : 'normal'}, nama ${u.tebal_nama ? 'tebal' : 'normal'}` +
                `, margin atas ${u.margin_atas_mm} mm, bawah ${u.margin_bawah_mm} mm.`, 'sukses');
  };
  ['#setLabelLebar', '#setLabelTinggi', '#setLabelJarak', '#setLabelKolom',
   '#setLabelHurufKode', '#setLabelHurufNama', '#setLabelTinggiBar', '#setLabelBarisNama',
   '#setLabelTebalKode', '#setLabelTebalNama', '#setLabelMarginAtas', '#setLabelMarginBawah']
    .forEach(id => $(id)?.addEventListener('change', simpanUkuranLabel));

  /* Profil isi stiker (bagian 332). Memilih profil memasang isinya ke setelan
     perangkat ini; tindakannya lewat dropdown kedua, yang selalu kembali ke
     "Pilih tindakan…" supaya tindakan yang sama bisa dipilih lagi. */
  document.querySelectorAll('[data-segmen-label]').forEach((g) => g.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-nilai]');
    const sel = document.getElementById(g.dataset.segmenLabel);
    if (!b || !sel || sel.value === b.dataset.nilai) return;
    sel.value = b.dataset.nilai;
    segmenLabelIkut();
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }));

  $('#setLabelProfil')?.addEventListener('change', async (e) => {
    try {
      await Label.pilihProfil(e.target.value);
      await perbaruiInfoLabel();
      Admin.toast('Profil dipasang: ' + (e.target.selectedOptions[0]?.textContent || ''), 'sukses');
    } catch (x) { Admin.toast(x.message, 'galat'); await perbaruiInfoLabel(); }
  });
  $('#setLabelProfilAksi')?.addEventListener('change', async (e) => {
    const aksi = e.target.value;
    e.target.value = '';
    if (!aksi) return;
    try {
      const p = await Label.profil();
      const kini = p.daftar.find(x => x.id === p.aktif);
      if (aksi === 'simpan') {
        await Label.simpanProfil(p.aktif);
        Admin.toast('Tersimpan ke profil "' + kini.nama + '".', 'sukses');
      } else if (aksi === 'baru') {
        const nama = await Admin.tanya('Simpan sebagai profil baru',
          '<p class="petunjuk">Setelan isi stiker yang sedang terpasang disimpan dengan nama ini.</p>',
          { isian: 'Nama profil, mis. Nama dua baris', ya: 'Simpan' });
        if (nama === null) return;
        await Label.profilBaru(nama);
        Admin.toast('Profil baru tersimpan.', 'sukses');
      } else if (aksi === 'naik') {
        /* Daftar dan bawaannya naik apa adanya — jadikanBawaan atas bawaan yang
           sama tidak mengubah isi apa pun, hanya menuliskannya ke server. */
        await Label.jadikanBawaan(p.bawaan);
        Admin.toast('Profil berlaku di semua perangkat — perangkat lain menerimanya pada pembaruan data berikutnya.', 'sukses');
      } else if (aksi === 'bawaan') {
        await Label.jadikanBawaan(p.aktif);
        Admin.toast('"' + kini.nama + '" jadi profil bawaan — itu yang dipakai Keranjang stiker saat dibuka.', 'sukses');
      } else if (aksi === 'nama') {
        const nama = await Admin.tanya('Ganti nama profil "' + kini.nama + '"', '', { isian: 'Nama baru', ya: 'Ganti' });
        if (nama === null) return;
        await Label.gantiNamaProfil(p.aktif, nama);
        Admin.toast('Nama profil diganti.', 'sukses');
      } else if (aksi === 'hapus') {
        if (!(await Admin.tanya('Hapus profil "' + kini.nama + '"?',
              '<p class="petunjuk">Profilnya hilang dari semua perangkat. Stiker yang sudah tercetak tidak terpengaruh.</p>',
              { ya: 'Hapus', jenis: 'bahaya' }))) return;
        await Label.hapusProfil(p.aktif);
        await Label.pilihProfil((await Label.profil()).aktif);
        Admin.toast('Profil dihapus.', 'sukses');
      }
    } catch (x) { Admin.toast(x.message, 'galat'); }
    await perbaruiInfoLabel();
  });

  $('#btnUjiCetak').addEventListener('click', () => {
    Struk.cetak({
      no_nota: 'UJI-CETAK', tanggal: tanggalLokal(), jam: new Date().toTimeString().substring(0, 8),
      level_harga: 'eceran', kode_pelanggan: '',
      item: [{ nama: 'Uji cetak struk', qty: 1, satuan: 'pcs', harga_satuan: 1000, diskon: 0 }],
      diskon_nota: 0, ppn: 0, total: 1000,
      bayar: [{ metode: 'tunai', jumlah: 1000 }],
      _total: { bruto: 1000, diskon_item: 0 }, _kembali: 0
    }).catch((x) => Admin.toast('Gagal mencetak: ' + x.message, 'galat'));
  });
  $('#btnTarikMaster').addEventListener('click', () => tarikUlangMaster());
  $('#btnKirimSekarang').addEventListener('click', async () => { await Sync.kirim(); await perbaruiInfoData(); });

  /* Master baru turun — dari tombol "Tarik ulang", dari sinkron berkala, atau
     setelah petugas disimpan di back office. Tanpa penyegaran ini, nama yang baru
     ditambahkan tidak muncul di layar kasir sampai aplikasinya dimuat ulang. */
  document.addEventListener('master:diperbarui', async () => {
    /* Setting ikut disegarkan, bukan cuma daftar petugas.
       Sebelumnya APP_STATE.setting hanya ditulis saat login, jadi bobot peran
       yang baru disimpan MEMANTUL kembali ke angka lama di layar admin — dan yang
       lebih berbahaya, pratinjau poin di dialog Tim memakai bobot lama sepanjang
       sesi sementara server mencatat bobot baru. Dua angka yang bertentangan,
       persis yang dijanjikan tidak mungkin terjadi. */
    try {
      APP_STATE.setting = await DB.kvGet('setting', {});
      bacaSettingKeState();
      APP_STATE.daftarPetugas = await DB.all('petugas');
      await bacaCabangKeState();
      await bacaLiniKeState();
    } catch (e) { return; }
    gambarPilihanPetugas();
    /* Pemilih cabang Laporan digambar sekali saat mulai, jadi ia TIDAK ikut
       tersegarkan oleh APP_STATE saja — opsinya sudah terlanjur jadi HTML. */
    pasangPilihCabangLaporan();
    /* Profil label diubah Owner di perangkat lain (bagian 340): kartu yang
       sedang terbuka ikut diperbarui — SESUDAH setelannya dibaca ulang. */
    if ($('#setLabelProfil')) gambarProfilLabel().catch(() => {});
  });

  $('#btnGantiPin').addEventListener('click', async () => {
    const baru = $('#pinBaru').value;
    if (!/^\d{6}$/.test(baru)) return pesan('#pesanGantiPin', 'PIN baru harus 6 digit angka.', 'galat');
    try {
      await API.gantiPin({ pin_lama: $('#pinLama').value, pin_baru: baru });
      /* Sidik login offline ikut PIN baru (bagian 379) — PIN lama tidak boleh
         tetap membuka perangkat ini saat internet mati. */
      try { if (APP_STATE.user && APP_STATE.user.username) await catatSidikPin(APP_STATE.user.username, baru, APP_STATE.user.peran, APP_STATE.flag); } catch (e) { /* tanpa WebCrypto */ }
      $('#pinLama').value = ''; $('#pinBaru').value = '';
      pesan('#pesanGantiPin', 'PIN berhasil diganti.', 'sukses');
    } catch (e) { pesan('#pesanGantiPin', e.message, 'galat'); }
  });

  /* --- laporan --- */
  /* Tidak ada tombol Tampilkan (v1.156): dropdown periode, kedua kolom tanggal
     kustom, dan penyaring cabang masing-masing memuat sendiri. */
  /* Komponen digambar di sini, sebelum pendengarnya dipasang. */
  $('#wadahPeriodeLaporan').innerHTML = Periode.html(PERIODE_LAPORAN);
  $('#lapPeriode').addEventListener('change', e => terapkanPeriodeLaporan(e.target.value));
  /* Rentang kustom memuat begitu tanggal AKHIR diketuk di kalender — kedua nilai terisi bersamaan (ADR-0637). */
  Periode.saatKustom(PERIODE_LAPORAN, () => { periodeLaporanDimuat = 'kustom'; tampilkanLaporan(); });
  /* Cetak: dialog pilih bagian, lalu dokumen A4 di jendela sendiri — bukan
     pencetakan peramban atas halaman aplikasi. Lihat "CETAK LAPORAN: DOKUMEN A4". */
  $('#btnCetakLaporan').addEventListener('click', bukaDialogCetakLaporan);
  document.addEventListener('click', e => {
    if (e.target.closest('#btnCetakLaporanJalan')) jalankanCetakLaporan();
  });

  /* Tab laporan. Datanya ditarik di `gambarTabLaporan`, sekali per tab per
     rentang — lihat komentar di sana. */
  $('#tabLaporan').addEventListener('click', e => {
    const t = e.target.closest('[data-tab-lap]');
    if (t) { LAP.saringNota = null; gambarTabLaporan(t.dataset.tabLap); }
  });

  /* Tab Per pelanggan (bagian 396): urutan digambar ulang dari data yang sama;
     baris pelanggan (klik / Enter) membuka dokumennya. */
  $('#hasilLaporan').addEventListener('change', e => {
    if (e.target.id !== 'lapUrutPelanggan' || !LAP.data.pelanggan) return;
    LAP.urutPelanggan = e.target.value;
    gambarLapPelanggan($('#hasilLaporan'), LAP.data.pelanggan);
  });
  const bukaBarisPelanggan = (e) => {
    const tr = e.target.closest('tr[data-pelanggan]');
    if (tr && LAP.tab === 'pelanggan') bukaDokumenPelanggan(tr.dataset.pelanggan);
  };
  $('#hasilLaporan').addEventListener('click', bukaBarisPelanggan);
  $('#hasilLaporan').addEventListener('keydown', e => { if (e.key === 'Enter') bukaBarisPelanggan(e); });

  /* Penyaring di dalam tab riwayat: delegasi, karena isinya digambar ulang
     terus-menerus. */
  document.addEventListener('input', e => {
    if (['lapNotaCari', 'lapNotaShift', 'lapNotaKasir'].includes(e.target.id)) {
      /* PAKET 452.3: kotak cari menunggu jeda ketik; pilihan Shift dan Kasir tetap langsung. */
      const tab = LAP.tab;
      const gambar = () => { const d = LAP.tab === tab && LAP.data[tab]; if (d) gambarLapNotaTabel(d); };
      if (e.target.id === 'lapNotaCari') tundaCari(gambar, e); else { batalCari(); gambar(); }
    }
    /* Saringan tab Per produk (bagian 452): dari data yang sudah ada. */
    const kunciProduk = { lapProdukKategori: 'kategori', lapProdukRincian: 'rincian', lapProdukCari: 'cari' }[e.target.id];
    if (kunciProduk && LAP.data.produk) {
      LAP.produkSaring[kunciProduk] = e.target.value;
      const gambar = () => { if (LAP.data.produk) gambarHasilLapProduk(LAP.data.produk); };
      if (kunciProduk === 'cari') tundaCari(gambar, e); else { batalCari(); gambar(); }
    }
  });
  /* Keuangan: periode bulanan lewat komponen (Bulan ini · Bulan lalu · Kustom…).
     Laporan yang terakhir dibuka dihitung ulang saat periodenya berganti —
     tiga tombolnya memilih laporan mana, bukan "tampilkan". */
  $('#wadahPeriodeKeu').innerHTML = Periode.html(PERIODE_KEU);
  Periode.pasang(PERIODE_KEU, () => { tandaDihitung(null); if (keuTerakhir) keuTerakhir(); });
  /* Hitung ulang (5.10): paksa hitung bulan berjalan di server, lalu tab yang terbuka dimuat ulang. */
  $('#btnHitungUlang').innerHTML = ikonAksi('segarkan') + '<span>Hitung ulang</span>';
  $('#btnHitungUlangBaris').innerHTML = ikonAksi('segarkan');   /* PAKET 445.2: ikon tanpa bingkai, namanya di aria-label */
  /* Dua tombol, satu tindakan: ikon di baris HP (#btnHitungUlang), tautan di baris saringan (PAKET 11.3). */
  const hitungUlangKeu = () => API.tugas(async () => {
    try {
      await API.hitungUlangBulan({ periode: $('#keuPeriode').value });
      if (keuTerakhir) await keuTerakhir();
    } catch (e) { Admin.toast(e.message, 'galat'); }
  });
  $('#btnHitungUlang').addEventListener('click', hitungUlangKeu);
  $('#btnHitungUlangBaris').addEventListener('click', hitungUlangKeu);
  /* Cabang berganti → laporan yang sedang dibuka dihitung ulang, sama seperti
     periode (bagian 329). Sampai v1.295.0 pemilih cabang ini TIDAK punya
     pendengar: nilainya baru terbaca saat tab diklik lagi, dan pemilik
     membacanya sebagai "dropdown-nya tidak berfungsi" (4 Okt 2026). */
  $('#keuCabang').addEventListener('change', () => { tandaDihitung(null); if (keuTerakhir) keuTerakhir(); });
  /* Jurnal & Tutup Buku (bagian 306): bulan/cabang berganti → daftar jurnal
     dimuat ulang, dan hasil uji bulan sebelumnya dibuang — hasil uji yang
     tertinggal di bawah bulan lain terbaca sebagai milik bulan itu. */
  $('#wadahPeriodeJrn').innerHTML = Periode.html(PERIODE_JRN);
  /* Status periode tidak bergantung pada Periode/Cabang (PAKET 16.1) — menggantinya tidak memanggil server lagi. */
  const muatUlangJurnal = () => { $('#hasilUji').innerHTML = ''; jrnDimuat = true; return jrnTab === 'periode' ? null : muatTabJrn(); };
  Periode.pasang(PERIODE_JRN, muatUlangJurnal);
  $('#jrnCabang').addEventListener('change', muatUlangJurnal);
  /* Pendengar di LAYARNYA, bukan di #hasilKeuangan: Cetak A4 ada di baris saringan dan di ⋮ baris tab —
     keduanya di luar hasil (ADR-0649). Sebelumnya butir ⋮ HP juga di luar hasil dan tidak mencetak apa pun. */
  $('#layarKeuangan').addEventListener('click', e => {
    if (e.target.closest('#btnCetakKerugian, [data-cetak-kerugian]') && !document.body.classList.contains('tunggu')) cetakKerugianKeu();
    /* PAKET 461, tab Laporan Tahunan: Cetak A4, Isi/Ubah angka Januari–Juli 2026, Buka Pengaturan pajak. */
    const lt = e.target.closest('[data-lt], [data-lt-cetak], [data-lt-isi]');
    if (lt && !document.body.classList.contains('tunggu')) {
      const grup = lt.closest('.ekspor');
      if (grup) { grup.classList.remove('buka'); grup.querySelector('[data-ekspor-buka]')?.setAttribute('aria-expanded', 'false'); }
      if (lt.dataset.lt === 'atur') location.hash = '#/sistem/pajak';
      else if (lt.dataset.lt === 'isi' || lt.hasAttribute('data-lt-isi')) bukaIsi2026();
      else cetakTahunan();
    }
  });
  /* Tahun berganti = muat dari server; bagian berganti = gambar ulang dari jawaban yang sudah ada. */
  $('#ltTahun').addEventListener('change', () => { if (keuTerakhir === tampilkanTahunan) tampilkanTahunan(); });
  $('#ltBagian').innerHTML = LT_BAGIAN.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
  $('#ltBagian').addEventListener('change', () => { if (keuTerakhir === tampilkanTahunan) (_ltData && !$('#hasilKeuangan').dataset.basiGalat ? gambarTahunan() : tampilkanTahunan()); });
  $('#ltCakupan').innerHTML = LT_CAKUPAN.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
  $('#ltCakupan').addEventListener('change', (e) => { _ltCakupan = e.target.value; if (keuTerakhir === tampilkanTahunan && _ltData) gambarTahunan(); });
  $('#hasilKeuangan').addEventListener('input', (e) => { if (e.target.closest('#simIsian input[data-sim]')) ubahSimulasi(e.target); });
  $('#modalUmum').addEventListener('click', (e) => { if (e.target.closest('#btnSimpanIsi2026') && !document.body.classList.contains('tunggu')) simpanIsi2026(); });
  $('#tabKeu').addEventListener('click', e => {
    const t = e.target.closest('[data-tab-keu]');
    if (t) pilihTabKeu(t.dataset.tabKeu);
  });
  $('#tabJrn').addEventListener('click', e => {   /* bagian 572 */
    const t = e.target.closest('[data-tab-jrn]');
    if (t) pilihTabJrn(t.dataset.tabJrn);
  });
  /* Borang jurnal penyesuaian (bagian 220): satu pendengar untuk seluruh
     kartunya, karena barisnya lahir dan hilang selama diisi. Sejak PAKET 12.7 borangnya di panel (#modalUmum),
     daftar + tombol "Jurnal baru" + Balikkan di #hasilJurnal — satu penangan untuk keduanya. */
  const klikJurnal = async e => {
    const t = e.target.closest('button');
    if (!t || document.body.classList.contains('tunggu')) return;
    if (t.id === 'btnJurnalBaru') { bukaJurnalBaru(); return; }
    if (t.id === 'btnBarisJurnal') {
      const tb = $('#tabelJurnal tbody');
      tb.insertAdjacentHTML('beforeend', barisJurnalHtml(tb.children.length));
      hitungSelisihJurnal(); return;
    }
    if (t.classList.contains('jmHapus')) {
      const tb = $('#tabelJurnal tbody');
      if (tb.children.length > 2) t.closest('tr').remove();
      hitungSelisihJurnal(); return;
    }
    if (t.id === 'btnSimpanJurnal') {
      /* Konfirmasi (bagian 245): jurnal langsung masuk buku besar. */
      if (!(await Admin.tanya('Simpan jurnal penyesuaian?',
            '<p class="petunjuk">Jurnal ini langsung masuk buku besar. Salah catat hanya bisa dibetulkan dengan membaliknya.</p>',
            { ya: 'Simpan jurnal' }))) return;
      t.disabled = true;
      try { await simpanJurnalManual(); } catch (x) { Admin.toast(x.message, 'galat'); t.disabled = false; }
      return;
    }
    if (t.dataset.balikJurnal) {
      t.disabled = true;
      try { await balikJurnalManual(t.dataset.balikJurnal, t.dataset.no); }
      catch (x) { Admin.toast(x.message, 'galat'); t.disabled = false; }
    }
  };
  $('#hasilJurnal').addEventListener('click', klikJurnal);
  $('#modalUmum').addEventListener('click', (e) => { if (e.target.closest('#borangJurnal, #btnSimpanJurnal')) klikJurnal(e); });
  $('#modalUmum').addEventListener('input', e => {
    if (e.target.closest('#tabelJurnal') || e.target.id === 'jmKet') hitungSelisihJurnal();
  });
  $('#hasilKeuangan').addEventListener('change', e => {
    if (e.target.id === 'bbAkun') { _bbAkun = e.target.value; tampilkanBukuBesar(); }
    if (e.target.closest('#simIsian select[data-sim]')) ubahSimulasi(e.target);
  });
  /* Klik baris → sumber (bagian 538). Satu pendengar di dokumen: baris akun ada
     di layar Keuangan, COA, Kas & Bank, dan Konsolidasi. Klik pada tombol, menu ⋮
     (popovernya anak baris), atau kendali isian di dalam baris BUKAN klik baris. */
  const klikBarisSumber = (e) => {
    if (document.body.classList.contains('tunggu')) return;
    if (e.target.closest('button, a[href], input, select, textarea, label, [role="menu"], .menu-lain, [data-tanpa-klik]')) return;
    /* Kotak angka yang = jumlah daftar di layar yang sama (Paket 2 butir 2.6 blok 4): wadahnya membawa
       `data-kotak-gulir` (pemilih daftarnya); ketukan kotak menggulir ke sana. Satu tanda di wadah,
       bukan atribut di tiap pembuat kotak lokal. */
    const kg = e.target.closest('[data-kotak-gulir] > :is(.mini, .statistik)');
    if (kg && !kg.closest('[data-asal-angka], [data-buka-sumber], [data-lap-saring]')) {
      if (e.type === 'keydown') { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); }
      return gulirKeSumber(kg.parentElement.dataset.kotakGulir);
    }
    /* Baris, SEL, atau KOTAK (Paket 2 butir 2.6 blok 1): yang terdekat ke titik klik menang, jadi
       sel yang membawa tujuannya sendiri mengalahkan tujuan barisnya. */
    const tr = tujuanKlik(e.target, '[data-bb-akun], [data-jurnal], [data-lr-cabang], [data-nota], [data-lap-saring], [data-buka-sumber], [data-lapshift]');
    if (!tr) return;
    /* Angka tersimpan (data-basi): penjaga pos.js hanya mendengar click — Enter dari
       keyboard ditolak di sini dengan kalimat yang sama (peninjau-rilis bagian 538). */
    if (tr.closest('[data-basi]')) {
      if (e.type === 'keydown' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        try { Admin.toast('Tunggu angka terbaru — yang tampil masih angka tersimpan.', 'info'); } catch (x) { /* toast belum siap */ }
      }
      return;
    }
    if (e.type === 'keydown') { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); }
    return jalankanSumber(tr);
  };
  /* Enter/Spasi pada kendali yang difokus DITAHAN selama wadahnya memuat (ADR-0606, Paket 3 butir 3.3):
     .memuat hanya mematikan klik tetikus (pointer-events) — papan ketik dulu tetap menembus, dan baris
     yang bisa diklik pun ikut terbuka lewat Enter. Dipasang FASE TANGKAP sebelum pendengar lain. Tombol
     Tutup tetap jalan: pengecualian yang sama dengan aturan CSS .memuat. */
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const t = e.target;
    if (!t || !t.closest || !t.closest('.memuat')) return;
    if (t.closest('[data-tutup], [data-tutup-lapshift]')) return;
    /* Kotak isian tidak ditahan (peninjau-rilis): pemindai barcode mengetik lalu menekan Enter, dan
       Enter yang ditelan diam-diam membuat hasil scan tidak pernah dikirim. */
    if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  document.addEventListener('click', klikBarisSumber);
  document.addEventListener('keydown', klikBarisSumber);
  document.addEventListener('click', e => {
    const j = e.target.closest('[data-nota-jurnal]');
    if (j && !document.body.classList.contains('tunggu')) return bukaRincianJurnal(j.dataset.notaJurnal, '');
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('#btnJurnalDokumen');
    if (!b || document.body.classList.contains('tunggu')) return;
    const { jenis, uuid, cabang, retur, tanggal } = b.dataset;
    bukaDokumenSumber({ jenis, uuid, cabang, retur, tanggal });
  });
  /* Uji kebenaran (bagian 306: di layar Jurnal & Tutup Buku). Hasilnya di
     wadah sendiri di atas daftar jurnal. */
  $('#btnUji').addEventListener('click', () => {
    if (document.body.classList.contains('tunggu')) return;
    tampilkanUji();
  });
  $('#btnTutupBuku').addEventListener('click', async () => {
    const periode = $('#jrnPeriode').value;
    if (!(await Admin.tanya(`Tutup buku periode ${teksBulan(periode)}?`,
          '<p class="petunjuk">Setelah dikunci, tidak ada transaksi baru yang bisa masuk'
          + ' ke periode itu — koreksi harus lewat periode berjalan.</p>',
          { ya: 'Tutup buku', jenis: 'bahaya' }))) return;
    try {
      await API.tutupBuku({ periode });
      Admin.toast('Periode ' + teksBulan(periode) + ' dikunci.');
      if (jrnTab === 'periode') tampilkanStatusPeriode();   /* PAKET 16.1: bulan yang baru dikunci langsung terlihat */
    } catch (e) {
      $('#hasilUji').innerHTML = `<div class="pesan galat">${esc(e.message)}
        ${e.detail ? `<ul style="margin:8px 0 0 16px">${e.detail.map(h =>
          `<li>${esc(h.uji)} — ${esc(h.nilai)}</li>`).join('')}</ul>` : ''}</div>`;
    }
  });

  $('#isiRiwayat').addEventListener('click', async e => {
    const uuid = e.target.dataset?.cetak; if (!uuid) return;
    try { await cetakUlangNota(uuid, false); }
    catch (x) { Admin.toast('Gagal mencetak: ' + x.message, 'galat'); }
  });
  $('#hasilNotaLama').addEventListener('click', async e => {
    const uuid = e.target.dataset?.cetak; if (!uuid) return;
    try { await cetakUlangNota(uuid, e.target.dataset.luarShift === '1'); }
    catch (x) { Admin.toast('Gagal mencetak: ' + x.message, 'galat'); }
  });
  /* Shift: dropdown periode memuat sendiri (v1.182), tidak ada tombol Tampilkan. */
  $('#wadahPeriodeShift').innerHTML = Periode.html(PERIODE_SHIFT);
  Periode.pasang(PERIODE_SHIFT, () => muatDaftarShift());
  document.addEventListener('change', e => {
    if (e.target.id !== 'cabangShift') return;
    cabangShift = e.target.value;
    API.tugas(() => muatDaftarShift(), { baca: true });
  });
  document.addEventListener('click', e => {
    if (e.target.dataset?.tutupLapshift) $('#tiraiLapShift').classList.remove('tampil');
  });
  /* Koreksi kas fisik di jendela Laporan shift (bagian 387). */
  $('#lapShiftIsi').addEventListener('click', e => {
    if (e.target.dataset?.koreksiKasBuka) {
      $('#kartuKoreksiKas')?.classList.remove('sembunyi');
      e.target.classList.add('sembunyi');
      $('#koreksiKasFisik')?.focus();
    }
    /* Koreksi pembayaran nota (bagian 446). closest: klik bisa jatuh di ikon/teks tombolnya. */
    const t = e.target.closest?.('button');
    if (!t) return;
    /* Form hanya menambah ke daftar; kartu daftar yang menyimpan (bagian 464). */
    if (t.id === 'btnKoreksiKas') tambahKoreksiKas();
    if (t.dataset.drafBuangKas) buangDrafKoreksi(null);
    if (t.dataset.drafBuangNota) buangDrafKoreksi(t.dataset.drafBuangNota);
    if (t.id === 'btnSimpanKoreksi') simpanDrafKoreksi(t);
    if (t.dataset.koreksiBayar) formKoreksiBayar(t.dataset.koreksiBayar);
    if (t.dataset.koreksiBayarBatal) $('#wadahKoreksiBayar').innerHTML = '';
    if (t.dataset.koreksiBayarTambah) {
      $('#barisKoreksiBayar').insertAdjacentHTML('beforeend', barisKoreksiBayar($('#wadahKoreksiBayar')._pilihan || [], '', 0));
    }
    if (t.id === 'btnKoreksiBayar') tambahKoreksiBayar();
  });
  $('#btnCariNotaRiwayat').addEventListener('click', () => cariNotaLama());
  $('#cariNotaRiwayat').addEventListener('keydown', e => {
    if (e.key === 'Enter') cariNotaLama();
  });

  /* --- status sinkronisasi --- */
  document.addEventListener('sync:status', e => {
    const s = e.detail;
    const el = $('#lncSync');
    const umur = Number(s.umur_jam) || 0;
    let judulBasi = '';
    if (!API.online)          { el.textContent = 'Offline'; el.className = 'lencana merah'; }
    else if (s.mengirim)      { el.textContent = 'Mengirim…'; el.className = 'lencana kuning'; }
    /* Sinkronisasi yang DITOLAK server, bukan yang sedang menunggu jaringan.
       `status.galat` sudah ditulis sejak lama dan tidak pernah sekali pun
       dibaca — saya sisir seluruh web/js. Nilai yang tidak pernah dibaca bukan
       penanganan galat, cuma catatan untuk diri sendiri. Akibatnya antrean yang
       macet permanen (peran kasir kehilangan izin `penjualan · buat`, misalnya)
       tampil KUNING "8 menunggu" — rupanya sama persis dengan antrean sehat.
       sync.js sengaja mengosongkan galat untuk gangguan jaringan, jadi cabang
       ini hanya menyala untuk sebab yang tidak akan sembuh sendiri. */
    else if (s.galat)         { el.textContent = s.tertahan > 0 ? '⚠ ' + s.tertahan + ' gagal terkirim'
                                                                : '⚠ Gagal sinkron';
                                el.className = 'lencana merah'; }
    /* DATA MASTER BASI. `CONFIG.PERINGATAN_UMUR_JAM` ada sejak lama dan sampai
       v1.63 tidak pernah dibaca satu berkas pun — tetapan yang tidak pernah
       dibaca bukan pengaturan, cuma angka di dalam berkas.

       Yang diperingatkan bukan "kamu offline" (itu sudah punya lencananya
       sendiri, dan kasir tahu) melainkan HARGA YANG DIPAKAI SUDAH LAMA. Perangkat
       yang seminggu tidak menarik master berjualan dengan harga seminggu lalu,
       dan pada aplikasi yang memang dirancang tetap jalan saat internet mati,
       keadaan itu bukan pengecualian melainkan rancangan. */
    else if (umur >= CONFIG.PERINGATAN_UMUR_JAM) {
      const hari = umur / 24;
      el.textContent = '⚠ Harga ' + (hari >= 1 ? Math.floor(hari) + ' hari' :
                                     Math.floor(umur) + ' jam') + ' lalu';
      el.className = 'lencana kuning';
      judulBasi = 'Data master terakhir ditarik ' + desimalTampil(umur, 1) +
                  ' jam lalu. Sambungkan internet supaya harga dan produk ikut segar.';
    }
    else if (s.tertahan > 0)  { el.textContent = s.tertahan + ' menunggu'; el.className = 'lencana kuning'; }
    else                      { el.textContent = 'Tersinkron'; el.className = 'lencana hijau'; }
    if (s.tertahan >= CONFIG.PERINGATAN_OUTBOX) {
      el.textContent = '⚠ ' + s.tertahan + ' tertahan'; el.className = 'lencana merah';
    }
    /* Nota yang tertahan karena MILIK CABANG LAIN — dibuat di SK01, lalu
       perangkatnya login ke SK02. Sejak v1.114.0 nota membawa cabangnya sendiri
       dan tidak lagi ikut terkirim ke cabang yang sedang aktif; konsekuensinya
       ia menunggu, dan menunggu tanpa diberitahu sama saja dengan hilang.
       Menang atas "N menunggu" yang kuning: yang ini tidak sembuh dengan
       menunggu jaringan, ia butuh orang yang login ke cabang itu. */
    const asingCabang = Object.keys(s.tertahan_cabang || {}).sort();   // urut kode cabang (ADR-0634)
    let judulAsing = '';
    if (asingCabang.length) {
      const n = asingCabang.reduce((a, k) => a + s.tertahan_cabang[k], 0);
      el.textContent = '⚠ ' + n + ' nota cabang ' + asingCabang.join(', ');
      el.className = 'lencana merah';
      judulAsing = n + ' nota dibuat di cabang ' + asingCabang.join(', ') +
                   ' dan belum terkirim. Notanya aman di perangkat ini; login ke ' +
                   'cabang itu dengan akun kasir supaya terkirim ke pembukuan yang benar.';
    }
    /* Nota yang DITOLAK server tidak lagi dihitung "menunggu", jadi tanpa baris
       ini lencana kembali hijau seolah semuanya beres — padahal ada uang yang
       tidak pernah sampai ke pembukuan. Ini harus menang atas status lain. */
    if (s.ditolak > 0) {
      el.textContent = '⚠ ' + s.ditolak + ' nota ditolak';
      el.className = 'lencana merah bisa-klik';
      el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0');
      el.title = 'Klik untuk melihat nota yang ditolak server';
    } else {
      el.removeAttribute('role'); el.removeAttribute('tabindex'); el.removeAttribute('title');
      /* Alasannya, bukan cuma warnanya. Lencana merah tanpa keterangan hanya
         bisa dilaporkan sebagai "lencananya merah" — dan itu tidak cukup untuk
         menebak bahwa yang hilang adalah satu centang izin di layar Peran. */
      if (judulAsing) el.title = judulAsing;
      else if (s.galat) el.title = s.galat;
      /* `removeAttribute('title')` di atas ikut menghapus keterangan harga basi,
         jadi peringatannya harus dipasang ulang di sini — kalau tidak, lencana
         kuning itu muncul tanpa penjelasan apa pun saat ditunjuk. */
      else if (judulBasi) el.title = judulBasi;
    }
  });
  $('#lncSync').addEventListener('click', () => { if (Sync.status.ditolak > 0) tampilkanDitolak(); });
  $('#lncSync').addEventListener('keydown', e => {
    if (Sync.status.ditolak > 0 && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tampilkanDitolak(); }
  });
  document.addEventListener('koneksi:berubah', () => document.dispatchEvent(
    new CustomEvent('sync:status', { detail: Sync.status })));
  document.addEventListener('sesi:berakhir', async () => {
    /* PAKET 463.8: jalur ini yang menutup sesinya — periksaSesiBangun tidak ikut mencatat shift yang sama
       bila layar mati lalu menyala selagi dialog di bawah masih terbuka. */
    _menutupSesiHabis = true;
    KunciLayar.lepasPaksa();   // bagian 415 — dialog di bawah ini harus bisa ditekan
    /* Tokennya HARUS dihapus sebelum reload. Tanpa itu `mulai()` memulihkan token
       yang sudah mati, aplikasi terbuka kembali dengan sesi hantu — dan sejak
       tombol Keluar dijaga shift, kasir terkurung: tidak bisa keluar, dan tidak
       bisa menutup shift karena setiap panggilan server ditolak.

       Shift yang menggantung tetap dicatat, dengan alasan yang sama seperti
       keluar-paksa saat offline: pertanggungjawaban lacinya tidak boleh lenyap
       hanya karena sesinya kedaluwarsa. */
    try { if (APP_STATE.idShift) await antrikanKeluarPaksa({ sebab: 'SESI_BERAKHIR' }); }
    catch (e) { console.warn('Catatan shift menggantung gagal disimpan:', e.message); }
    // Kosong dengan sengaja: sesinya sudah mati di server, jadi token yang
    // gagal dibuang tidak membuka apa pun — dan muat ulang di bawah tetap
    // harus terjadi.
    try { await DB.kvSet('token', null); } catch (e) {}
    /* DITUNGGU, bukan toast. Baris sesudahnya memuat ulang halaman: kabar yang
       cuma lewat tiga detik tidak akan pernah terbaca, dan orangnya kembali ke
       layar masuk tanpa tahu kenapa. */
    await Admin.tanya('Sesi berakhir',
      '<p class="petunjuk">Silakan masuk lagi. Nota yang belum terkirim tetap aman di perangkat ini.</p>',
      { ya: 'Masuk lagi', tanpaBatal: true });
    location.reload();
  });
  document.addEventListener('stok:diperbarui', () => gambarProduk($('#inpCari').value));
  document.addEventListener('stok_cabang:diperbarui', () => gambarProduk($('#inpCari').value));
  /* PAKET 465.1f: server menyebut shift nota yang baru diterima sudah TUTUP (ditutup dari perangkat lain). Notanya
     tetap masuk; perangkat ini berhenti berjualan ke shift itu. */
  document.addEventListener('shift:sudah-tutup', async () => {
    const id = APP_STATE.idShift;
    if (!id) return;
    await periksaShift();
    if (APP_STATE.idShift === id) return;   // tidak tersambung: diperiksa lagi pada kiriman berikutnya
    if (!APP_STATE.idShift) Admin.toast('Shift ini sudah ditutup dari perangkat lain. Buka shift baru untuk melanjutkan.', 'galat');
  });

  /* --- pintasan keyboard (kasir PC bisa bekerja tanpa mouse) --- */
  document.addEventListener('keydown', e => {
    /* PAKET 457.8 a, b — F12 dan F2 hanya bekerja di layar Kasir yang BEBAS: tanpa dialog, tanpa layar kunci, tidak
       sedang memuat. Dulu F12 saat dialog Pembayaran terbuka memanggil bukaBayar() lagi: uang yang sudah diketik
       jadi 0, uuid nota berganti, dan pengajuan diskon yang menunggu terlepas dari notanya; F2 memindah kursor ke
       kotak scan di BELAKANG dialog. Tombolnya tetap ditelan (F12 = alat pengembang peramban). */
    if (e.key === 'F2') { e.preventDefault(); if (kasirBebas()) { $('#inpCari').focus(); $('#inpCari').select(); } }
    if (e.key === 'F12') { e.preventDefault(); if (kasirBebas()) bukaBayar(); }
    /* 465.1b: F9 mengikuti syarat yang sama — dulu ia menembus dialog Pembayaran dan mengosongkan keranjangnya. */
    if (e.key === 'F9' && $('#layarKasir').classList.contains('aktif')) { e.preventDefault(); if (kasirBebas()) $('#btnTahan').click(); }
    if (e.key === 'Escape') {
      /* Modal hasil retur (bagian 502): Escape = Selesai, supaya daftarnya ikut
         dimuat ulang — dulu Escape menutup tanpa memuat dan daftar lama menetap. */
      const selesai = document.querySelector('#tiraiUmum.tampil #btnSelesaiRetur, #tiraiUmum.tampil #btnSelesaiReturBeli');
      /* Selama body.tunggu kliknya ditolak penjaga tindakan — Escape tetap menutup seperti dulu. */
      if (selesai && !document.body.classList.contains('tunggu')) { e.preventDefault(); selesai.click(); return; }
      /* Penampil nota di atas Laporan shift (bagian 541): Escape hanya menutup yang teratas —
         laporannya menyimpan draf koreksi yang hilang bila ikut tertutup. */
      if ($('#tiraiUmum').classList.contains('tampil') && $('#tiraiLapShift').classList.contains('tampil')) { Admin.tutupModal(); return; }
      /* #tiraiUmum lewat satu pintunya (ADR-0650): panel geser ikut bergerak keluar, berkas Accurate yang
         menunggu ikut dilepas — sama dengan Batal dan klik latar. */
      /* Panel isian yang sudah diisi (PAKET 12.7): ditanya dulu, tirai lain tidak ikut disapu. */
      if (Admin.isianPanelBerubah && Admin.isianPanelBerubah()) { e.preventDefault(); Admin.tutupDijaga(); return; }
      if ($('#tiraiUmum').classList.contains('tampil')) Admin.tutupModal();
      $$('.tirai').forEach(t => t.classList.remove('tampil'));
    }
    if (e.key === 'Enter' && $('#tiraiBayar').classList.contains('tampil')
        && !document.querySelector('.tirai.tampil:not(#tiraiBayar)')   // Enter milik dialog di atasnya (465.1b)
        && !$('#btnSelesaikan').disabled && e.target.tagName !== 'SELECT') {
      e.preventDefault(); selesaikanTransaksi();
    }
  });
}

/* ==================== VERSI BARU ====================
 * sw.js memakai skipWaiting + clients.claim, jadi SW baru mengambil alih pada
 * muat pertama sesudah terbit — tapi halaman yang SEDANG terbuka sudah
 * terlanjur menjalankan JS/CSS lama dari cache lama. Yang baru dipakai pada
 * muat ulang berikutnya. Dibuktikan 10 Sep 2026 di peramban pemilik: muat
 * pertama CONFIG.VERSI 1.149.0 dengan cache bernama possk-v1.153.0; muat kedua
 * baru 1.153.0. Tiga laporan "masih nyangkut" berturut-turut lahir dari sini:
 * perbaikannya sudah terbit, yang diuji build sebelumnya.
 *
 * TIDAK memuat ulang sendiri. Kasir yang sedang mengetik nota tidak boleh
 * kehilangan keranjangnya karena toko menerbitkan versi baru. Spanduk + tombol,
 * dan tombolnya bertanya dulu kalau keranjang berisi.
 */
function pantauVersiBaru() {
  if (!('serviceWorker' in navigator)) return;
  /* Dicatat SEBELUM register(): ada pengendali berarti ini bukan kunjungan
     pertama, jadi `controllerchange` berikutnya adalah PEMBARUAN. Pada kunjungan
     pertama controllerchange juga berbunyi (clients.claim), dan spanduk
     "versi baru" pada kunjungan pertama adalah kebohongan. */
  const adaPengendali = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW gagal:', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (adaPengendali) tandaiVersiTertinggal();
  });

  /* MEMERIKSA SENDIRI, tidak menunggu dimuat ulang.
     ------------------------------------------------------------------
     controllerchange di atas hanya berbunyi saat halaman DIMUAT. Tablet
     karyawan dibiarkan menyala berhari-hari tanpa sekali pun dimuat ulang,
     jadi jalur itu tidak pernah menjangkaunya: perbaikan sudah terbit, yang
     dipakai di konter masih build minggu lalu, dan tidak ada satu pun tanda
     di layarnya. Dilaporkan pemilik 13 Sep 2026.

     Jawaban ping membawa versi yang sedang dijalankan server. Kalau berbeda
     dari yang sedang berjalan di sini, tablet ini tertinggal — titik. */
  periksaVersiServer();
  pasangPenangkapGalat();
  /* Pintu satu arah untuk admin.js: ia boleh MEMINTA lencana disegarkan
     tanpa memanggil fungsi app.js. Arahnya sengaja cuma satu — app.js
     tidak pernah memanggil apa pun milik admin.js. */
  document.addEventListener('possk:segarkan-lencana', (e) => tarikLencanaNav(true, !!(e.detail && e.detail.segar)));
  /* Lonceng (bagian 305): ikon dari IKON (bukan jalur ketik), toggle, tutup di
     luar & Escape — perilaku sama dengan popover akun. */
  const lonceng = $('#btnLonceng');
  if (lonceng) {
    lonceng.innerHTML = svgIkon('lonceng') + '<span class="lonceng-angka" id="loncengAngka" hidden></span>';
    lonceng.addEventListener('click', (e) => { e.stopPropagation(); bukaPopoverLonceng(); });
    $('#popoverLonceng').addEventListener('click', (e) => {
      if (e.target.closest('[data-lonceng-buka]')) { tutupPopoverLonceng(); bukaLayar('persetujuan'); }
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('#popoverLonceng, #btnLonceng')) tutupPopoverLonceng(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') tutupPopoverLonceng(); });
    gambarLonceng(Number((APP_STATE.lencanaNav || {}).persetujuan) || 0);
  }
  setInterval(periksaVersiServer, CONFIG.VERSI_POLL_MS);
  /* Tahapnya maju sendiri walau tidak ada permintaan baru, dan kuncinya
     menunggu keranjang kosong — keduanya butuh jam yang berdetak. */
  setInterval(gambarPeringatanVersi, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) periksaVersiServer(); });
  window.addEventListener('online', periksaVersiServer);
}

/* Kapan ketinggalan ini PERTAMA kali terlihat. Tahapnya dihitung dari sini,
   bukan dari kapan versinya terbit: yang diukur adalah berapa lama tablet INI
   dibiarkan memakai yang lama. */
let _versiSejak = 0;
let _versiTundaSampai = 0;

/**
 * Apakah versi a lebih baru daripada b. Keduanya "x.y.z" angka.
 *
 * ARAHNYA PENTING, dan ini nyaris lolos ke toko pada 13 Sep 2026. Bentuk
 * pertama fungsi di bawah cuma membandingkan TIDAK SAMA — dan penerbitan ini
 * sendiri membuktikan kenapa itu salah: clasp push gagal tiga kali karena
 * sambungan terputus, jadi GitHub Pages sudah menyajikan v1.186.0 sementara
 * Apps Script masih menjalankan v1.185.0. Dengan pembanding "tidak sama",
 * SETIAP tablet yang memuat build baru akan menganggap dirinya tertinggal,
 * menghitung mundur, lalu MENGUNCI DIRI — dan memuat ulang tidak menolong,
 * karena yang tertinggal justru servernya.
 *
 * Terbitan separuh jadi bukan keadaan langka: ia terjadi setiap kali salah
 * satu dari dua tujuan gagal, dan hari ini terjadi pada percobaan pertama.
 */
function versiLebihBaru(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i], y = pb[i];
    /* Versi yang tidak bisa diurai TIDAK pernah dianggap lebih baru. Mengunci
       kasir karena jawaban server tak terbaca adalah menukar gangguan kecil
       dengan gangguan besar. */
    if (!isFinite(x) || !isFinite(y)) return false;
    if (x !== y) return x > y;
  }
  return false;
}

async function periksaVersiServer() {
  if (!navigator.onLine || _versiSejak) return;
  try {
    const d = await API.ping({ latar: true });
    if (d && d.versi && versiLebihBaru(d.versi, CONFIG.VERSI)) {
      tandaiVersiTertinggal();
      /* Dorong Service Worker mengambil build barunya sekarang, supaya saat
         orangnya menekan Muat ulang yang dipakai benar-benar yang baru dan
         bukan cache lama — kalau tidak, ia memuat ulang dua kali. */
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) reg.update().catch(() => {});
    }
  } catch (e) { /* latar: gangguan jaringan bukan urusan pemakainya */ }
}

function tandaiVersiTertinggal() {
  if (!_versiSejak) _versiSejak = Date.now();
  gambarPeringatanVersi();
}

/** 0 tidak tertinggal, 1 mengingatkan, 2 mendesak, 3 mengunci. */
function tahapVersi() {
  if (!_versiSejak) return 0;
  const lewat = Date.now() - _versiSejak;
  if (lewat >= CONFIG.VERSI_TAHAP3_MS) return 3;
  if (lewat >= CONFIG.VERSI_TAHAP2_MS) return 2;
  return 1;
}

function _menitTertinggal() {
  return Math.max(1, Math.round((Date.now() - _versiSejak) / 60000));
}

/**
 * Gambar ulang peringatannya menurut tahap dan keadaan keranjang.
 *
 * KUNCI HANYA SAAT KERANJANG KOSONG. Kasir yang sedang mengetik nota di depan
 * pelanggan tidak boleh kehilangan pekerjaannya karena toko menerbitkan versi
 * baru; itu kerugian yang nyata, sementara memakai build lama sepuluh menit
 * lagi tidak. Selama keranjang berisi, yang tampil spanduk merah tanpa tombol
 * tunda — dan kuncinya turun sendiri begitu notanya selesai, karena fungsi ini
 * dipanggil ulang tiap 15 detik.
 */
function gambarPeringatanVersi() {
  const sp = $('#spandukVersi');
  const kunci = $('#kunciVersi');
  const tahap = tahapVersi();
  if (!sp || !kunci) return;

  if (!tahap) { sp.hidden = true; kunci.hidden = true; return; }

  const keranjangKosong = typeof Keranjang === 'undefined' || Keranjang.kosong;
  const menit = _menitTertinggal();

  if (tahap === 3 && keranjangKosong) {
    const t = $('#kunciVersiTeks');
    if (t) {
      t.textContent = 'Tablet ini sudah tertinggal ' + menit +
        ' menit dari versi yang dipakai toko. Muat ulang sekarang sebelum menjual lagi.';
    }
    kunci.hidden = false;
    sp.hidden = true;
    return;
  }
  kunci.hidden = true;

  /* Tunda hanya berlaku di tahap 1. Sesudah itu tombolnya memang hilang. */
  if (tahap === 1 && Date.now() < _versiTundaSampai) { sp.hidden = true; return; }

  const teks = $('#spandukVersiTeks');
  const nanti = $('#btnNantiVersi');
  sp.classList.toggle('tahap2', tahap === 2);
  sp.classList.toggle('tahap3', tahap === 3);
  if (teks) {
    teks.textContent = tahap === 1
      ? 'Versi baru sudah siap. Muat ulang untuk memakainya.'
      : tahap === 2
        ? 'Tablet ini masih memakai versi lama, ' + menit + ' menit tertinggal.'
        : 'Versi lama. Selesaikan nota yang sedang berjalan, lalu muat ulang.';
  }
  if (nanti) nanti.hidden = tahap !== 1;
  sp.hidden = false;
}

async function muatUlangVersiBaru() {
  if (typeof Keranjang !== 'undefined' && !Keranjang.kosong) {
    const ya = await Admin.tanya('Keranjang masih berisi',
      '<p class="petunjuk">Memuat ulang akan mengosongkan keranjang yang sedang dikerjakan. Selesaikan notanya dulu, atau muat ulang sekarang.</p>',
      { ya: 'Muat ulang sekarang', batal: 'Selesaikan nota dulu' });
    if (!ya) return;
  }
  location.reload();
}

/* ==================== MULAI ==================== */
/* PAKET 462.1 — ZOOM DIKUNCI DI SEMUA LAYAR, bukan hanya layar kunci (keputusan pemilik 16 Des 2026; foto Dashboard
   di tablet 28 Des 2026: "masih bisa dizoom"). user-scalable=no di index.html diabaikan sebagian peramban tablet
   (Safari iPad, Chrome dengan "Paksa aktifkan zoom"), jadi cubitan dua jari dibatalkan di sini dan lewat
   touch-action di app.css. Geser SATU jari tidak disentuh. absen.html tidak memuat berkas ini. */
function kunciZoom() {
  document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
  ['gesturestart', 'gesturechange'].forEach((nama) => document.addEventListener(nama, (e) => e.preventDefault(), { passive: false }));
}
/* PAKET 462.5 — HALAMAN LAMA BERTEMU KODE BARU. Saat Service Worker berganti, index.html bisa datang dari cache lama
   sedangkan berkas ini dari cache baru: elemen yang dicari pasangEvent tidak ada, dan tombol yang dipasang sesudah
   titik itu mati. Bila elemen TERMUDA index.html tidak ada, halaman dimuat ulang SEKALI; penanda di sessionStorage
   mencegahnya berputar bila halamannya tetap lama. Setiap elemen baru di index.html yang dicari saat mulai
   ditambahkan ke daftar ini. */
const RANGKA_WAJIB = ['#hasilCariMenu', '#ltCakupan'];
function rangkaLama() {
  if (RANGKA_WAJIB.every((q) => document.querySelector(q))) { try { sessionStorage.removeItem('possk_muat_rangka'); } catch (e) { /* tanpa izin */ } return false; }
  try {
    if (sessionStorage.getItem('possk_muat_rangka')) return false;
    sessionStorage.setItem('possk_muat_rangka', '1');
  } catch (e) { return false; }
  location.reload();
  return true;
}
(async function mulai() {
  kunciZoom();
  if (rangkaLama()) return;
  pantauVersiBaru();
  $('#btnMuatUlangVersi')?.addEventListener('click', muatUlangVersiBaru);
  $('#btnKunciMuatUlang')?.addEventListener('click', muatUlangVersiBaru);
  /* "Nanti" MENUNDA, tidak lagi menyembunyikan selamanya. Tombol yang membuang
     peringatannya untuk seterusnya membuat tablet bisa tertinggal berhari-hari
     hanya karena seseorang menekannya sekali di hari Senin. */
  $('#btnNantiVersi')?.addEventListener('click', () => {
    _versiTundaSampai = Date.now() + CONFIG.VERSI_TAHAP2_MS;
    gambarPeringatanVersi();
  });
  await DB.buka();

  /* IDENTITAS PERANGKAT DIAMANKAN DI SINI, bukan cuma di jalur login.
   *
   * Sampai v1.194.0 `idPerangkat()` hanya dipanggil saat orang login. Artinya
   * kedua lapis pertahanannya — penyimpanan awet dan cadangan localStorage —
   * tidak pernah berjalan di perangkat yang sudah terlanjur masuk dan tidak
   * pernah keluar lagi. Yaitu persis perangkat toko, yang paling perlu
   * dilindungi dan paling jarang login ulang.
   *
   * BUKAN dugaan: diperiksa di peramban pemilik 16 Sep 2026, sesudah v1.192.0
   * tayang — `id_perangkat` ada di IndexedDB, localStorage KOSONG.
   *
   * Yang paling terancam dua ponsel ecer pulsa di SK02 dan SK03. Android
   * membuang data situs sendiri saat memori menipis, dan ponsel dipakai untuk
   * banyak hal lain — tidak seperti tablet yang menempel di meja. Pemiliknya
   * tidak pernah masuk toko; alat dan akun inilah satu-satunya cara ia tahu
   * bahwa yang tercatat memang terjadi di meja itu.
   *
   * DITUNGGU, bukan dilepas: tanpa itu ia bisa berjalan berbarengan dengan
   * `idPerangkat()` di jalur login, keduanya tidak menemukan id, dan keduanya
   * membuat id BARU — yang tersimpan beda dengan yang dikirim ke server.
   * Ongkosnya satu-dua pembacaan IndexedDB. */
  await idPerangkat();

  pasangEvent();
  Admin.pasang();

  /* Nilai awal kolom tanggal Laporan & bulan Keuangan sudah diisi komponen Periode. */

  pasangPenandaSibuk();
  pasangPenjagaRoda();
  pasangPengawasTabel();

  // Coba lanjutkan sesi yang tersimpan (termasuk saat offline)
  const token = await DB.kvGet('token', null);
  const sesi = await DB.kvGet('sesi', null);
  /* PAKET 463.8: pesan yang dititipkan penutup sesi sebelum memuat ulang (lihat periksaSesiBangun). */
  let pesanMasuk = '';
  try { pesanMasuk = sessionStorage.getItem(KUNCI_PESAN_MASUK) || ''; sessionStorage.removeItem(KUNCI_PESAN_MASUK); } catch (e) { /* mode privat */ }
  if (token && sesi && sesiSudahHabis(sesi.habis)) {
    /* Sudah lewat jam 04.00: mulaiSesi TIDAK dipanggil — aplikasi tidak pernah tampil, tidak ada permintaan data. */
    await tutupSesiHabis(sesi);
    pesanMasuk = PESAN_SESI_HABIS;
    $('#inpUsername').focus();
  } else if (token && sesi) {
    API.setToken(token);
    await mulaiSesi(sesi);
  } else {
    $('#inpUsername').focus();
  }
  if (pesanMasuk && !$('#layarLogin').classList.contains('sembunyi')) pesan('#pesanLogin', pesanMasuk, 'info');
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') periksaSesiBangun(); });
  window.addEventListener('pageshow', periksaSesiBangun);
  PosisiLayar.pasang();   /* PAKET 474 */
})();
