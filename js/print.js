/**
 * POS SINDIKAT KARTU — print.js
 * Cetak struk. Dua jalur:
 *   1. ESC/POS lewat Web Bluetooth  — untuk printer thermal Bluetooth (paling andal & cepat)
 *   2. HTML window.print()          — cadangan universal (USB, PDF, printer apa pun)
 *
 * Catatan: Web Bluetooth hanya tersedia di Chrome/Edge Android & desktop, dan wajib HTTPS.
 *
 * Daftar "siapa mengerjakan apa" TIDAK disusun di sini. Aturannya milik domain
 * klaim, bukan domain cetak, dan dipakai juga oleh panel di layar bayar — jadi ia
 * tinggal di pos.js (`susunPeranNota`). Menyalinnya ke sini akan melahirkan
 * daftar kedua, dan dua daftar yang berbeda persis keluhan yang melahirkannya.
 */

const Struk = (() => {

  const ESC = { INIT: [0x1b, 0x40], TENGAH: [0x1b, 0x61, 0x01], KIRI: [0x1b, 0x61, 0x00],
                KANAN: [0x1b, 0x61, 0x02], TEBAL_ON: [0x1b, 0x45, 0x01], TEBAL_OFF: [0x1b, 0x45, 0x00],
                BESAR: [0x1d, 0x21, 0x11], NORMAL: [0x1d, 0x21, 0x00],
                POTONG: [0x1d, 0x56, 0x42, 0x00], LACI: [0x1b, 0x70, 0x00, 0x19, 0xfa] };

  const rupiah = (n) => new Intl.NumberFormat(CONFIG.LOCALE).format(Math.round(Number(n) || 0));

  /* PAKET 429.11 (ADR-0608): printer ESC/POS membaca SATU bita per huruf, sedangkan bitaStruk mengirim UTF-8 —
     "·", "–", "é" yang diketik di pembuka, penutup, atau nama barang tercetak sebagai 2–3 tanda acak. Setiap baris
     keluaran baris() dijadikan ASCII di SATU tempat, jadi Bluetooth, jendela cetak, struk gambar WhatsApp, dan
     pratinjau di Pengaturan Sistem tidak bisa berbeda. Huruf beraksen → huruf dasarnya, tanda pisah → "-",
     petik melengkung → petik lurus, elipsis → "...", spasi khusus → spasi; sisanya "?". */
  const GANTI_ASCII = {
    '·': '-', '•': '-', '–': '-', '—': '-', '‐': '-', '‑': '-', '−': '-',
    '‘': "'", '’': "'", '‚': "'", '′': "'", '“': '"', '”': '"', '„': '"', '″': '"',
    '…': '...', ' ': ' ', ' ': ' ', ' ': ' ', '\t': ' '
  };
  const keAscii = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, (h) => (GANTI_ASCII[h] !== undefined ? GANTI_ASCII[h] : '?'));

  /* Pembuka struk cabang (setelan pembuka_struk = JSON {kode_cabang: teks}, PAKET 429.11). Rusak/kosong = ''. */
  function pembukaCabang(nilai, kode) {
    let o = {};
    try { o = JSON.parse(String(nilai || '') || '{}') || {}; } catch (e) { o = {}; }
    return typeof o === 'object' && !Array.isArray(o) ? String(o[kode] || '').trim() : '';
  }

  /* Baris jumlah barang (PAKET 429.11): "2 barang, 3 pcs"; satuan campur (pcs dan m) → "3 barang" saja. */
  function jumlahBarang(item) {
    const d = item || [];
    const satuan = Array.from(new Set(d.map((it) => String(it.satuan || '').trim())));
    const qty = Math.round(d.reduce((a, it) => a + (Number(it.qty) || 0), 0) * 1000) / 1000;
    return d.length + ' barang' + (satuan.length === 1 && satuan[0] ? ', ' + qty + ' ' + satuan[0] : '');
  }

  /* barisBayar() PINDAH ke pos.js (bagian 344): struk WhatsApp kasir grosir
     memakai baris pembayaran yang SAMA dengan kertas, dan modul cetak bukan
     tempat yang bisa diandalkan pesan — di panggung uji ia diganti tiruan. */

  /** Susun baris teks struk (dipakai kedua jalur cetak). */
  function baris(nota, opsi = {}) {
    /* PAKET 429.11: pratinjau di Pengaturan Sistem memanggil baris() dengan setelan yang SEDANG diketik dan cabang
       pilihannya (opsi.setting, opsi.cabang, opsi.namaCabang) — tanpa mengubah APP_STATE, tanpa penyusun kedua. */
    const s = opsi.setting || APP_STATE.setting;
    const kodeCab = opsi.cabang || APP_STATE.cabang;
    const namaCab = opsi.cabang ? (opsi.namaCabang || opsi.cabang) : (APP_STATE.namaCabang || APP_STATE.cabang);
    const L = Number(opsi.lebar || s.lebar_struk || 58) === 80 ? 42 : 32;
    const garis = '-'.repeat(L);
    const out = [];

    /**
     * Potong teks menjadi baris-baris yang MUAT di kertas.
     *
     * Printer termal tidak tahu apa itu kata: begitu satu baris melewati lebar
     * kolomnya, ia patah di karakter ke-33 — di tengah kata, kadang di tengah
     * angka. Footer toko ini panjangnya 131 karakter dan alamatnya 37, jadi
     * setiap struk keluar dengan dua blok teks yang patah sembarangan. Itulah
     * "struk berantakan" yang dilaporkan pemilik 28 Agu 2026, hari pertama
     * jualan. Yang salah bukan printernya — tidak ada satu pun baris di sini
     * yang pernah dipotong sebelum dikirim.
     *
     * Pemotongan sadar-kata: kata yang tidak muat pindah baris utuh. Kata yang
     * SENDIRIAN lebih panjang dari kertas (nama produk migrasi seperti
     * "TGOGRL5/RLC20/RLC21/…" panjangnya 77 karakter tanpa satu spasi pun)
     * dipatah paksa per L karakter — itu satu-satunya pilihan yang tersisa, dan
     * jauh lebih baik daripada dibuang diam-diam.
     */
    /* PAKET 430.4: teks masukan dijadikan ASCII SEBELUM ditata — "…" (1 huruf) jadi "..." (3 huruf) sesudah baris
       dua kolom dihitung dulu menurunkan nominalnya ke baris berikutnya. selesai() tetap sebagai pengaman. */
    const bungkus = (t) => {
      const teks = keAscii(t);
      if (teks.length <= L) return [teks];
      const hasil = [];
      let kini = '';
      teks.split(/\s+/).filter(Boolean).forEach(kata => {
        while (kata.length > L) {                 // kata tunggal lebih lebar dari kertas
          if (kini) { hasil.push(kini); kini = ''; }
          hasil.push(kata.slice(0, L));
          kata = kata.slice(L);
        }
        if (!kini) { kini = kata; }
        else if (kini.length + 1 + kata.length <= L) { kini += ' ' + kata; }
        else { hasil.push(kini); kini = kata; }
      });
      if (kini) hasil.push(kini);
      return hasil.length ? hasil : [''];
    };
    const satuBaris = (t) => t.length >= L ? t : ' '.repeat(Math.floor((L - t.length) / 2)) + t;
    /* Tengah selalu mengembalikan LARIK: teks panjang ditengahkan baris demi
       baris sesudah dipotong, bukan dikirim utuh lalu dipatah printer. */
    const tengah = (t) => bungkus(t).map(satuBaris);
    /* Teks berbaris baru (pembuka, penutup): dipecah per baris DULU, lalu tiap baris dipotong dan ditengahkan —
       bungkus() memisah di spasi mana pun dan menelan baris baru. Baris kosong di tengah tetap kosong. */
    const tengahPerBaris = (t) => {
      const b = String(t == null ? '' : t).split(/\r?\n/).map((x) => keAscii(x).trim());
      while (b.length && !b[0]) b.shift();
      while (b.length && !b[b.length - 1]) b.pop();
      return b.flatMap((x) => (x ? tengah(x) : ['']));
    };
    /* Akhir setiap jalur: ASCII (lihat keAscii), dan baris yang memanjang karena "…" → "..." tetap muat kertas. */
    const selesai = (arr) => arr.map(keAscii).flatMap((x) => (x.length <= L ? [x]
      : x.trimStart().length <= L ? [x.trimStart()] : bungkus(x.trim())));
    /**
     * Dua kolom: keterangan di kiri, nilainya rata kanan. Mengembalikan LARIK,
     * karena tidak semua pasangan muat dalam satu baris.
     *
     * Tiga keadaan, sengaja dibedakan:
     *   1. muat  → satu baris, kanan menempel di tepi kertas
     *   2. kanan masih muat sendirian → kiri yang dipendekkan (keterangan boleh
     *      terpotong; nilainya tidak — itu nominal yang dibayar orang, atau nama
     *      pelanggan di struknya sendiri)
     *   3. kanan SAJA sudah selebar kertas (nama pelanggan panjang) → kanan
     *      turun ke barisnya sendiri dan ikut dipotong
     *
     * Keadaan 3 dulu menghasilkan `substring(0, angka negatif)`, yang diam-diam
     * mengembalikan '' — barisnya justru jadi LEBIH panjang dari kertas dan
     * dipatah printer di tengah nama.
     */
    const duaKolom = (kiri, kanan) => {
      kiri = keAscii(kiri); kanan = keAscii(kanan);
      const sisa = L - kiri.length - kanan.length;
      if (sisa > 0) return [kiri + ' '.repeat(sisa) + kanan];
      if (kanan.length + 2 <= L) return [kiri.substring(0, L - kanan.length - 1) + ' ' + kanan];
      return bungkus(kiri).concat(bungkus(kanan));
    };

    out.push(...tengah((s.nama_usaha || 'SINDIKAT KARTU').toUpperCase()));
    /* Pembuka cabang (PAKET 429.11) menggantikan alamat & telepon Identitas usaha; kosong = keduanya seperti dulu. */
    const pembuka = pembukaCabang(s.pembuka_struk, kodeCab);
    if (pembuka) out.push(...tengahPerBaris(pembuka));
    else {
      if (s.alamat_usaha) out.push(...tengah(s.alamat_usaha));
      if (s.telepon_usaha) out.push(...tengah(s.telepon_usaha));
    }
    /* NPWP. Setelan `npwp` duduk di layar Pengaturan sejak awal dan tidak pernah
       dicetak di mana pun — toko yang mengisinya percaya struknya sudah memuatnya.
       Hanya untuk toko PKP: struk non-PKP yang mencantumkan NPWP mengesankan PPN
       yang tidak pernah dipungut. */
    if (boolStruk(s.pkp) && String(s.npwp || '').trim()) {
      out.push(...tengah('NPWP ' + String(s.npwp).trim()));
    }
    /* Nama cabang: setelan nama_cabang_struk (ADR-0695) — belum diatur = nama di menu Cabang, dikosongkan = tidak dicetak. */
    const namaTampil = namaCabangStruk(s.nama_cabang_struk, kodeCab, namaCab);
    if (namaTampil) out.push(...tengah(namaTampil));
    out.push(garis);
    if (nota.internal) out.push(...tengah('SURAT KIRIMAN INTERNAL'));   // PAKET 13.11
    out.push(...duaKolom('No', nota.no_nota));
    out.push(...duaKolom(tglCetak(nota.tanggal), nota.jam));
    /* Kasir NOTANYA, bukan pengguna yang sedang mencetak (pemilik 8 Nov 2026,
       bagian 488): cetak ulang oleh kasir lain dulu menyebut namanya sendiri.
       `_nama_kasir` disimpan di arsip lokal saat penjualan; `nama_kasir` dari
       nota yang ditarik server. Nota lama tanpa keduanya: arsip lokal TIDAK
       membawa id_user (server yang mengisinya — temuan peninjau-rilis), jadi
       kasirnya dikenali dari SHIFT: satu shift satu kasir, nota dari shift yang
       sedang berjalan = yang login. Shift lain: baris TIDAK dicetak — kosong
       lebih baik daripada nama yang salah. Tanpa uuid (uji cetak) = yang login. */
    const login = APP_STATE.user || {};
    const samaKasir = !nota.uuid ||
      (nota.id_user ? nota.id_user === login.id_user
                    : !!nota.id_shift && nota.id_shift === APP_STATE.idShift);
    const kasir = nota._nama_kasir || nota.nama_kasir || (samaKasir ? login.nama : '');
    if (kasir) out.push(...duaKolom('Kasir', kasir));
    /* PAKET 13.11: kiriman internal — barang + jumlah, TANPA harga; nilai modal tidak dicetak (kasir belum
       tentu berhak melihatnya, dan nilainya baru dihitung server). Ruang tanda tangan dua pihak. */
    if (nota.internal) {
      out.push(...duaKolom('Tujuan', nota._nama_pelanggan || nota.kode_pelanggan || ''));
      out.push(garis);
      let jml = 0;
      nota.item.forEach((it) => {
        out.push(...bungkus(it.nama));
        out.push(...duaKolom('', it.qty + ' ' + it.satuan));
        jml += Number(it.qty) || 0;
      });
      out.push(garis);
      out.push(...duaKolom('Jumlah barang', String(jml)));
      out.push('');
      out.push(...duaKolom('Pengirim', 'Penerima'));
      out.push('', '');
      out.push(...duaKolom('(__________)', '(__________)'));
      if (nota._offline) out.push(...tengah('* belum tersinkron *'));
      out.push('');
      return selesai(out);
    }
    /* SELURUH yang terlibat, termasuk tim per baris — bukan hanya klaim nota.
       Angka poinnya sengaja TIDAK dicetak: itu angka internal toko, dan struk
       adalah kertas milik pelanggan. Yang perlu terbaca di sini cuma namanya,
       supaya petugas yang bersangkutan bisa memeriksanya di tempat. */
    const pp = susunPeranNota(nota, APP_STATE.daftarPetugas);
    if (pp.penjual.length) out.push(...duaKolom('Dilayani', pp.penjual.join(', ')));
    if (pp.pemasang.length) out.push(...duaKolom('Dipasang', pp.pemasang.join(', ')));
    if (nota.kode_pelanggan && nota.kode_pelanggan !== 'C001') {
      out.push(...duaKolom('Plgn', nota._nama_pelanggan || nota.kode_pelanggan));
    }
    if (nota.level_harga !== 'eceran') out.push(...duaKolom('Harga', nota.level_harga.toUpperCase()));
    out.push(garis);

    nota.item.forEach(it => {
      /* Nama produk DIPOTONG jadi beberapa baris, bukan dipangkas.
         `substring(0, L)` membuang sisanya tanpa tanda apa pun: nama migrasi
         "TGOGRL5/RLC20/RLC21/OPA585G/VOY20/…" tercetak sebagai
         "TGOGRL5/RLC20/RLC21/OPA585G/VOY2" — pelanggan memegang struk yang
         menyebut barang yang tidak persis ia beli, dan tidak ada yang tahu ada
         yang hilang. */
      out.push(...bungkus(it.nama));
      const kiri = `  ${it.qty} ${it.satuan} x ${rupiah(it.harga_satuan)}`;
      out.push(...duaKolom(kiri, rupiah(it.qty * it.harga_satuan)));
      if (it.diskon > 0) out.push(...duaKolom('  Diskon', '-' + rupiah(it.diskon)));
    });

    out.push(garis);
    out.push(...bungkus(jumlahBarang(nota.item)));   // PAKET 429.11
    const t = nota._total || {};
    out.push(...duaKolom('Subtotal', rupiah(t.bruto)));
    if (t.diskon_item > 0) out.push(...duaKolom('Diskon item', '-' + rupiah(t.diskon_item)));
    if (nota.diskon_nota > 0) out.push(...duaKolom('Diskon nota', '-' + rupiah(nota.diskon_nota)));
    /* PAKET 461: PPN di dalam harga (total = subtotal − diskon) ditulis "Termasuk PPN" — angkanya tidak
       menambah total, dan label "PPN" saja akan terbaca seolah ditambahkan. */
    if (nota.ppn > 0) out.push(...duaKolom(ppnDiDalamNota({ ppn: nota.ppn, total: nota.total, ppn_termasuk: t.ppn_termasuk,
      netto: (Number(t.bruto) || 0) - (Number(t.diskon_item) || 0) - (Number(nota.diskon_nota) || 0) }) ? 'Termasuk PPN' : 'PPN', rupiah(nota.ppn)));
    out.push(...duaKolom('TOTAL', rupiah(nota.total)));
    out.push(garis);

    barisBayar(nota).forEach(b => {
      // "transfer_bca" → "TRF BCA" (bagian 300) — sama dengan labelMetode() di pos.js.
      out.push(...duaKolom(String(b.metode).replace(/^transfer_/, 'trf_').replace(/_/g, ' ').toUpperCase(), rupiah(b.jumlah)));
    });
    if (nota._kembali > 0) out.push(...duaKolom('KEMBALI', rupiah(nota._kembali)));
    if (nota.jatuh_tempo) out.push(...duaKolom('Jatuh tempo', tglCetak(nota.jatuh_tempo)));
    if (nota.garansi_hari > 0) {
      out.push(...bungkus(`Garansi ${nota.garansi_hari} hari (s.d. ${tglCetak(nota.garansi_sampai)})`));
    }

    out.push('');
    out.push(...tengahPerBaris(s.footer_struk || 'Terima kasih'));
    if (nota._offline) out.push(...tengah('* belum tersinkron *'));
    out.push('');
    return selesai(out);
  }

  /* ---------- Jalur 1: Bluetooth ESC/POS ---------- */

  /* Jalur Bluetooth-nya MILIK `bt.js`, bukan berkas ini.

     Sejak ada printer label, dua printer memakai urutan yang persis sama:
     pilih perangkat, sambung GATT, cari characteristic yang bisa ditulis,
     tulis per potongan, sambung ulang kalau putus, lepaskan saat tab tidak
     dilihat. Menyalinnya ke label.js akan melahirkan dua salinan yang pasti
     berpisah jalan — dan yang satu akan diperbaiki sementara yang lain tidak.
     Penyimak `visibilitychange` juga tinggal di sana, satu untuk semua slot.

     Yang tetap di sini cuma yang memang urusan STRUK: bahasanya (ESC/POS),
     ekor kertasnya, dan laci uangnya. */
  const slotStruk = BT.buat('struk');

  async function hubungkanBluetooth() {
    const nama = await slotStruk.pilih();
    /* `printer_nama` dipertahankan apa adanya: layar Perangkat dan Tentang
       sudah membacanya sejak lama, dan mengganti nama kunci berarti nama
       printer hilang dari layar setiap kasir tanpa satu pun galat. */
    await DB.kvSet('printer_nama', nama);
    return nama;
  }

  /** Siap dipakai — memilih perangkat bila belum pernah, menyambung ulang bila putus. */
  async function pastikanTersambung() {
    if (!slotStruk.terpilih) return hubungkanBluetooth();
    return slotStruk.pastikan();
  }

  /** Lepaskan printer struk supaya aplikasi lain bisa memakainya. */
  function lepasPrinter() { slotStruk.lepas(); }

  /**
   * Ekor struk: berapa baris kosong, lalu potong atau tidak.
   *
   * `GS V 66 0` bukan sekadar "potong". Artinya "MAJUKAN kertas sampai posisi
   * pisau, lalu potong". Printer yang punya pisau memotong di situ dan hasilnya
   * pas. Printer yang TIDAK punya pisau tetap menjalankan bagian majukannya —
   * 2-3 cm kertas kosong keluar setiap struk, lalu tidak terjadi apa-apa.
   * Itu sebabnya dua printer yang diberi data yang sama persis mengeluarkan
   * panjang kertas yang berbeda; dilaporkan pemilik 28 Agu 2026.
   *
   * Tidak ada cara menanyakan ke printer apakah ia berpisau, jadi ini setelan
   * PER PERANGKAT (IndexedDB, bukan setting global): satu toko bisa memakai dua
   * printer berbeda di dua meja, dan setting global akan selalu salah untuk
   * salah satunya. Bawaannya `true` supaya printer yang selama ini sudah benar
   * tidak berubah perilaku; yang tanpa pisau tinggal dimatikan sakelarnya.
   */
  const EKOR_BAWAAN = { potong: true, umpan: 3 };

  /** Penjepit nilai ekor. Sengaja MURNI & sinkron supaya bisa diuji apa adanya. */
  const normalEkor = (potong, umpan) => ({
    potong: potong !== false,
    umpan: Math.max(0, Math.min(6, Math.round(Number(umpan)) || 0))
  });

  async function bacaEkor() {
    try {
      return normalEkor(await DB.kvGet('printer_potong', EKOR_BAWAAN.potong),
                        await DB.kvGet('printer_umpan', EKOR_BAWAAN.umpan));
    } catch (e) { return { ...EKOR_BAWAAN }; }
  }

  /**
   * Rakit bita ESC/POS dari baris teks yang sudah jadi. MURNI dan SINKRON —
   * tidak menyentuh Bluetooth maupun IndexedDB.
   *
   * Dipisah dari `cetakBluetooth` bukan demi kerapian, melainkan supaya isinya
   * bisa diuji sungguhan: penjalan uji di repo ini (`uji()` di uji/uji.js)
   * memanggil fungsi ujinya secara SINKRON dan mengabaikan Promise yang
   * dikembalikan. Uji apa pun yang harus `await` di sana akan selalu hijau,
   * apa pun isinya. Selama perakitan bita masih terkunci di dalam fungsi async,
   * ia tidak bisa dijaga uji sama sekali.
   */
  function bitaStruk(isi, ekor) {
    const enc = new TextEncoder();
    const buf = [];
    const push = (arr) => buf.push(...arr);
    /* TIDAK ada perintah rata-tengah di sini, dan itu disengaja.

       `satuBaris()` di baris() SUDAH menambahkan spasi supaya teksnya duduk di
       tengah kertas. Sampai v1.207.0 baris pertama juga dikirimi ESC a 1, jadi
       printer menengahkan LAGI teks yang sudah berspasi — nama toko tercetak
       bergeser ke kanan sebanyak separuh spasi yang sudah ditambahkan. Dilaporkan
       pemilik 19 Sep 2026: "nama tokonya tidak center ditengah".

       Gejala keduanya lebih halus dan menunjuk ke sebab yang sama: nama toko yang
       sampai DUA baris tercetak timpang — baris pertama bergeser, baris kedua
       tidak, karena ESC a 0 dikirim tepat di antara keduanya.

       Sekarang perataan datang dari SATU tempat saja, yaitu spasi di dalam
       teksnya. Itu juga yang membuat jalur HTML dan jalur Bluetooth mencetak hal
       yang sama persis: pratinjau di layar tidak lagi berbeda dari kertasnya.
       Tebal tetap dipakai — ESC E tidak mengubah lebar karakter. */
    push(ESC.INIT); push(ESC.TEBAL_ON);
    push(Array.from(enc.encode(isi[0] + '\n')));
    push(ESC.TEBAL_OFF);
    isi.slice(1).forEach(b => push(Array.from(enc.encode(b + '\n'))));
    for (let i = 0; i < ekor.umpan; i++) push([0x0a]);
    if (ekor.potong) push(ESC.POTONG);
    return new Uint8Array(buf);
  }

  async function cetakBluetooth(nota) {
    await pastikanTersambung();
    const ekor = await bacaEkor();
    /* Disusun SEKALI. Dulu `baris(nota)` dipanggil dua kali — sekali untuk kop,
       sekali untuk sisanya — jadi seluruh struk dirakit dua kali per cetak, dan
       kalau isinya sempat berubah di antara dua panggilan itu, kop dan badan
       struk berasal dari dua versi yang berbeda. */
    const data = bitaStruk(baris(nota), ekor);
    await slotStruk.tulis(data);
  }

  /* Setelan datang dari sheet sebagai TEKS: 'true'/'false', bukan boolean. */
  const boolStruk = (v) => v === true || String(v).toLowerCase() === 'true';

  /**
   * Perlukah laci uang ditendang untuk nota ini?
   *
   * `buka_laci` ada di editor peran sejak awal dengan NOL rujukan, dan
   * `bukaLaci()` di bawah — lengkap dengan bita ESC/POS-nya — tidak pernah
   * dipanggil satu baris pun. Laci uang tidak pernah dibuka aplikasi ini.
   *
   * Hanya nota yang ADA TUNAINYA. Laci yang terbuka sendiri pada setiap nota
   * QRIS adalah laci yang dibiarkan terbuka, dan uang di dalamnya sudah tidak
   * dijaga siapa pun. Bawaan flagnya `false`, kebalikan dari jual_stok_minus:
   * yang satu menghentikan penjualan bila salah, yang ini cuma tidak membuka
   * laci — dan membuka laci orang yang tidak berhak jauh lebih mahal.
   */
  function perluBukaLaci(nota, flag) {
    if (!flag || flag.buka_laci !== true) return false;
    /* Sumbernya sama dengan yang tercetak: baris tunai yang habis terpotong
       sudah dibuang dari `bayar`, dan laci justru tidak terbuka pada nota
       yang uang tunainya benar-benar berpindah tangan. */
    return barisBayar(nota).some(b => String(b.metode).toLowerCase() === 'tunai');
  }

  async function bukaLaci() {
    if (!slotStruk.terpilih) return;
    await slotStruk.tulis(new Uint8Array(ESC.LACI));
  }

  /* ---------- Jalur 3: struk sebagai GAMBAR (bagian 393) ---------- */

  /**
   * Struk WhatsApp toko grosir sebagai gambar kertas struk bertepi bergerigi
   * (pemilik: "bentuk gambar kertas struk seperti layaknya struk sungguhan yang
   * dipotong bergerigi"). Isinya baris() yang SAMA dengan kertas — gambar yang
   * punya penyusun sendiri suatu hari akan berbeda dari kertasnya. Huruf
   * monospace tebal seperti cetakan Bluetooth; kolom 32/42 karakter ikut
   * `lebar_struk`. Digambar 2× supaya tajam saat diperbesar di WhatsApp.
   * Memulangkan Blob PNG.
   */
  function gambar(nota) {
    const L = baris(nota);
    const kolom = Number(APP_STATE.setting.lebar_struk || 58) === 80 ? 42 : 32;
    const S = 2, FS = 15, LH = 20, PAD = 20, GIGI = 8, TEPI = 20;
    const HURUF = `bold ${FS}px monospace`;
    const c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = HURUF;
    const kw = Math.ceil(g.measureText('M').width * kolom) + PAD * 2;
    const kh = L.length * LH + PAD * 2 + GIGI * 2;
    c.width = (kw + TEPI * 2) * S; c.height = (kh + TEPI * 2) * S;
    g.scale(S, S);
    /* Latar abu muda, bukan transparan: PNG transparan tampil HITAM di
       sebagian penampil WhatsApp, dan gerigi putihnya hilang. */
    g.fillStyle = '#eceff1'; g.fillRect(0, 0, kw + TEPI * 2, kh + TEPI * 2);
    const x0 = TEPI, y0 = TEPI, x1 = TEPI + kw, y1 = TEPI + kh;
    const n = Math.max(1, Math.round(kw / (GIGI * 2))), lg = kw / n;
    g.beginPath(); g.moveTo(x0, y0 + GIGI);
    for (let i = 0; i < n; i++) { g.lineTo(x0 + lg * (i + 0.5), y0); g.lineTo(x0 + lg * (i + 1), y0 + GIGI); }
    g.lineTo(x1, y1 - GIGI);
    for (let i = n; i > 0; i--) { g.lineTo(x0 + lg * (i - 0.5), y1); g.lineTo(x0 + lg * (i - 1), y1 - GIGI); }
    g.closePath();
    g.save(); g.shadowColor = 'rgba(0,0,0,.18)'; g.shadowBlur = 10; g.shadowOffsetY = 3;
    g.fillStyle = '#fffdf7'; g.fill(); g.restore();
    g.fillStyle = '#222'; g.font = HURUF; g.textBaseline = 'top';
    L.forEach((t, i) => g.fillText(t, x0 + PAD, y0 + GIGI + PAD + i * LH));
    return new Promise((jadi, gagal) => c.toBlob((b) => (b ? jadi(b) : gagal(new Error('Gambar struk gagal dibuat.'))), 'image/png'));
  }

  /* ---------- Jalur 2: HTML print (cadangan universal) ---------- */

  function cetakHtml(nota) {
    const lebar = Number(APP_STATE.setting.lebar_struk || 58);
    const isi = baris(nota).join('\n');
    const w = window.open('', '_blank', 'width=380,height=640');
    // Peramban kiosk sering memblokir pop-up, dan izin klik pengguna sudah
    // kedaluwarsa setelah beberapa await. Tanpa ini, `w.document` melempar
    // TypeError yang tersamar jadi "gagal cetak" tanpa sebab yang bisa dibaca.
    if (!w) throw new Error('Jendela cetak diblokir peramban — izinkan pop-up untuk situs ini.');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${nota.no_nota}</title>
<style>
  @page { size: ${lebar}mm auto; margin: 2mm; }
  body { margin:0; font-family: 'Courier New', monospace; font-size: ${lebar === 80 ? 11 : 10}px;
         line-height: 1.35; white-space: pre; }
</style></head><body>${isi.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => { w.print(); }, 250);
  }

  /**
   * Buka jendela dokumen KOSONG bertulisan "Menyusun…" — dipanggil SEBELUM
   * await pertama. Izin pop-up peramban terikat pada klik pengguna, dan klik
   * itu sudah kedaluwarsa begitu pemanggilnya menunggu server; jendela yang
   * dibuka sesudah await diblokir diam-diam di peramban kiosk. Isinya
   * dipasang `isiJendelaDokumen()` belakangan.
   */
  function bukaJendelaDokumen(judul) {
    const j = String(judul == null ? '' : judul)
      .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const w = window.open('', '_blank', 'width=860,height=900');
    if (!w) throw new Error('Jendela cetak diblokir peramban — izinkan pop-up untuk situs ini.');
    w.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${j}</title>
<style>body{font-family:Arial,Helvetica,sans-serif;color:#555;padding:24px}</style></head>
<body><p>Menyusun ${j}…</p></body></html>`);
    w.document.close();
    return w;
  }

  /**
   * Gaya dokumen A4. SATU untuk semua dokumen arsip — transfer, laporan —
   * supaya kertas yang keluar dari sistem ini seragam. Hitam-putih, tabel
   * bergaris, angka rata kanan.
   */
  const GAYA_DOKUMEN = `
  @page { size: A4 portrait; margin: 14mm; }
  * { box-sizing: border-box; }
  /* Dokumen arsip dicetak HITAM-PUTIH: latar abu judul tabel ikut tercetak hanya
     kalau peramban diberi izin ini, dan tanpa latarnya baris judul menyatu
     dengan baris data. */
  body { margin: 0; color: #000; background: #fff; line-height: 1.35;
         font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt;
         -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  h1 { font-size: 15pt; margin: 0; }
  h2 { font-size: 12pt; margin: 12px 0 8px; padding-top: 8px; border-top: 2px solid #000; }
  h2.judul-dok { border-top: none; padding-top: 0; margin: 10px 0 6px; font-size: 13pt; }
  h3 { font-size: 10.5pt; margin: 12px 0 4px; break-after: avoid; page-break-after: avoid; }
  .sub { margin: 2px 0 0; font-size: 9pt; }
  table { width: 100%; border-collapse: collapse; }
  table.info td { padding: 2px 8px 2px 0; vertical-align: top; }
  table.info td.k { width: 92px; }
  table.isi { margin-top: 10px; }
  table.isi th, table.isi td { border: 1px solid #000; padding: 4px 6px; font-size: 9.5pt; }
  table.isi th { background: #e8e8e8; text-align: left; }
  table.isi td.n, table.isi th.n { text-align: right; white-space: nowrap; }
  table.isi tfoot td { font-weight: bold; }
  table.isi.rapat th, table.isi.rapat td { font-size: 8pt; padding: 3px 4px; }
  table.isi td.kosong { color: #555; font-style: italic; }
  table.isi thead { display: table-header-group; }
  /* Kolom tanda tangan dokumen (bagian 262). Tidak terbelah antar halaman. */
  table.ttd { width: 100%; margin-top: 28px; border-collapse: collapse; page-break-inside: avoid; }
  table.ttd td { width: 33%; text-align: center; vertical-align: top; font-size: 9.5pt; padding: 0 10px; border: 0; }
  table.ttd .peran { font-weight: bold; }
  table.ttd .cab { font-size: 8.5pt; color: #444; }
  table.ttd .garis { height: 60px; border-bottom: 1px solid #000; margin: 0 8px 4px; }
  table.isi tr { break-inside: avoid; page-break-inside: avoid; }
  /* Kotak angka ringkas: deret kotak bergaris, empat sebaris. */
  .kpi { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 8px 0 4px; }
  .kpi > div { border: 1px solid #000; padding: 5px 8px; }
  .kpi .k { display: block; font-size: 8.5pt; color: #333; }
  .kpi b { display: block; font-size: 12pt; margin-top: 1px; }
  .kpi .e { display: block; font-size: 8pt; color: #555; }
  .bagian { break-inside: auto; }
  .bagian + .bagian { margin-top: 14px; }
  .kode-redup { color: #555; font-size: 8pt; }
  .lencana { font-weight: bold; }
  /* Kartu catatan. Dipakai bagian Kerugian persediaan untuk kalimat "ini
     belum kerugian" — dan kalimat itu WAJIB terbaca di kertas, bukan cuma di
     layar: halaman berisi daftar stok mati tanpa kalimat itu bisa dibaca
     sebagai tagihan kerugian oleh siapa pun yang menerimanya. Di layar
     kelas .kartu yang menggayainya; di sini .kartu tidak dikenal sama sekali,
     jadi tanpa aturan ini ia tercetak sebagai teks polos yang menyatu dengan
     tabel di atasnya. */
  .catatan { border: 1px solid #000; padding: 6px 9px; margin: 10px 0; font-size: 9.5pt; }
  .catatan p { margin: 0 0 4px; }
  .catatan p:last-child { margin-bottom: 0; }
  .kaki { margin-top: 14px; padding-top: 5px; border-top: 1px solid #000; font-size: 8.5pt; }
  /* Kop berlogo (ADR-0643): logo ikon aplikasi di kiri nama usaha. */
  .kop-cetak { display: flex; align-items: center; gap: 12px; }
  .kop-cetak .logo-dok { width: 46px; height: 46px; border-radius: 10px; flex: none; }
`;

  /**
   * Pasang isi ke jendela yang sudah dibuka `bukaJendelaDokumen()`, lalu cetak.
   *
   * `isiHtml` dipasang APA ADANYA — penyusunnya yang wajib meloloskan setiap
   * nilai lewat `esc()`. Nama produk di toko ini memuat `"` (`TG Bening 6.1"`)
   * dan `&`; satu saja yang lolos mentah akan memotong tabelnya di tengah.
   */
  /* LOGO DI KOP CETAK (ADR-0643, PAKET 9.5): satu pintu untuk semua dokumen A4 —
     dokumen yang diawali kop usaha (<h1> nama usaha + baris .sub alamat/telepon)
     mendapat logo ikon aplikasi di kirinya. Dokumen berkop sendiri (tidak diawali
     <h1>) dibiarkan. URL-nya mutlak: jendela cetak about:blank. */
  function denganLogo(html) {
    const m = /^\s*(<h1>[\s\S]*?<\/h1>(?:\s*<p class="sub">[\s\S]*?<\/p>)*)/.exec(html);
    if (!m) return html;
    const src = new URL('ikon/ikon-192.png', document.baseURI).href;
    return '<div class="kop-cetak"><img class="logo-dok" src="' + src + '" alt=""><div>' + m[1] + '</div></div>' + html.slice(m[0].length);
  }
  function isiJendelaDokumen(w, judul, isiHtml) {
    const j = String(judul == null ? '' : judul)
      .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    /* Tanpa document.open() eksplisit: dokumen yang sudah ditutup dibuka ulang
       sendiri oleh document.write berikutnya (langkah "document open" di
       spesifikasi HTML), dan isi "Menyusun…" tadi terhapus bersamanya. */
    w.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${j}</title>
<style>${GAYA_DOKUMEN}</style></head><body>${denganLogo(keTanggalCetak(isiHtml))}</body></html>`);
    w.document.close();
    w.focus();
    /* Cetak sesudah logonya termuat (paling lama 2 detik) — tanpa ini kertas pertama bisa keluar tanpa logo. */
    const img = typeof w.document.querySelector === 'function' ? w.document.querySelector('.logo-dok') : null, mulai = Date.now();
    const cetakNanti = () => (!img || img.complete || Date.now() - mulai > 2000) ? w.print() : setTimeout(cetakNanti, 100);
    setTimeout(cetakNanti, 250);
  }

  /**
   * Cetak DOKUMEN A4 lewat jendela peramban. Bukan struk.
   *
   * Tidak ada ESC/POS, tidak ada printer Bluetooth, tidak ada lebar kertas dari
   * setelan. Yang lewat sini dokumen arsip — bukti, rekap, surat — yang masuk
   * map admin, bukan kertas yang diserahkan ke pembeli. Menumpangkannya pada
   * `cetakHtml` akan memaksa dokumen A4 memakai `@page 58mm` dan font monospasi
   * struk; tabel apa pun akan patah di kolom ketiga.
   *
   * Dua langkah di atas dijadikan satu: untuk pemanggil yang isinya sudah di
   * tangan saat tombol ditekan (dokumen Transfer). Laporan penjualan memakai
   * keduanya terpisah karena harus menarik data dulu.
   */
  function cetakDokumen(judul, isiHtml) {
    isiJendelaDokumen(bukaJendelaDokumen(judul), judul, isiHtml);
  }

  /** Cetak dengan jalur terbaik yang tersedia; tidak pernah menggagalkan transaksi. */
  async function cetak(nota) {
    try {
      if (slotStruk.terpilih || (await DB.kvGet('printer_nama', null))) {
        await cetakBluetooth(nota);
        /* Sesudah struk, bukan sebelumnya: laci yang terbuka sementara printer
           masih menulis membuat kasir mengambil uang lebih dulu dan struknya
           tertinggal di printer. Kegagalannya ditelan — laci yang tidak mau
           terbuka bukan alasan untuk menggagalkan cetak struk. */
        if (perluBukaLaci(nota, APP_STATE.flag)) {
          try { await bukaLaci(); } catch (e) { console.warn('Laci gagal dibuka:', e.message); }
        }
        return 'bluetooth';
      }
    } catch (e) {
      console.warn('Cetak Bluetooth gagal, beralih ke HTML:', e.message);
    }
    cetakHtml(nota);
    return 'html';
  }

  /* Cetak Bluetooth menunggu printernya — wadahnya membeku selama itu (bagian
     433, API.tahanLayar; Kasir dikecualikan di sana). Cetak dokumen A4 tidak
     dibungkus: dialog cetak peramban sudah membekukan halamannya sendiri. */
  const tahan = (f) => function (...a) { return (typeof API !== 'undefined' && API.tahanLayar) ? API.tahanLayar(() => f.apply(this, a)) : f.apply(this, a); };
  return { cetak: tahan(cetak), cetakHtml, cetakDokumen, bukaJendelaDokumen, isiJendelaDokumen, cetakBluetooth: tahan(cetakBluetooth), hubungkanBluetooth, bukaLaci, perluBukaLaci,
           pastikanTersambung, lepasPrinter,
           baris, gambar, rupiah, barisBayar, keAscii, jumlahBarang, pembukaCabang,
           bacaEkor, bitaStruk, normalEkor, EKOR_BAWAAN };
})();

// Ekspor untuk pengujian di Node (lihat uji/uji.js). Hanya fungsi murni yang
// diekspor — Struk sendiri bergantung pada DOM/Web Bluetooth dan tidak masuk akal
// dipanggil di luar browser.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {};
}
