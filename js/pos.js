/**
 * POS SINDIKAT KARTU — pos.js
 * Mesin harga & keranjang. Ini logika bisnis paling kritis di sisi kasir:
 * salah sedikit di sini, seluruh laporan laba ikut salah.
 *
 * Urutan penentuan harga (yang lebih spesifik menang):
 *   1. Satuan bertingkat  (lusin/box)  -> harga satuan tersebut menurut level pelanggan
 *   2. Tier qty           (>= qty_min) -> hanya berlaku untuk satuan dasar
 *   3. Harga level dasar  (eceran / grosir)
 *   4. + selisih harga varian
 */
const Harga = (() => {

  /**
   * @param {Object} p     produk { sku, satuan, harga:{eceran,grosir} }
   * @param {Object} opsi  { level, qty, satuan, varian, daftarSatuan, daftarTier }
   * @return {Object} { harga_satuan, faktor, satuan, sumber }
   */
  function hitung(p, opsi = {}) {
    /* Dinormalkan SEKALI di sini, lalu dipakai jalur tier maupun jalur level
       dasar. Sebelumnya hanya pilihLevel() yang memetakan reseller, sedangkan
       pencarian tier tetap memakai nilai mentah — jadi pelanggan reseller lama
       mendapat harga grosir dasar tapi kehilangan seluruh diskon qty-nya.
       Diam, tanpa galat, dan arahnya selalu merugikan pelanggan. */
    const level = normalLevel(opsi.level);
    const qty = Number(opsi.qty) || 1;
    const satuan = opsi.satuan || p.satuan || 'pcs';
    const daftarSatuan = opsi.daftarSatuan || [];
    const daftarTier = opsi.daftarTier || [];

    let harga, faktor = 1, sumber = 'level';

    // 1) Satuan bertingkat
    if (satuan !== (p.satuan || 'pcs')) {
      const s = daftarSatuan.find(x => x.nama === satuan);
      if (!s) throw new Error(`Satuan "${satuan}" tidak terdaftar untuk ${p.sku}`);
      faktor = Number(s.isi) || 1;
      harga = pilihLevel(s.harga, level);
      // Bila harga satuan turunan belum diisi, turunkan dari harga dasar × isi
      if (!harga) harga = pilihLevel(p.harga, level) * faktor;
      sumber = 'satuan';
    } else {
      // 2) Tier qty (hanya untuk satuan dasar) — daftar sudah terurut menurun di server
      const tier = daftarTier
        .filter(t => t.level === level && qty >= Number(t.qty_min))
        .sort((a, b) => b.qty_min - a.qty_min)[0];
      if (tier) { harga = Number(tier.harga); sumber = 'tier'; }
      else      { harga = pilihLevel(p.harga, level); }
    }

    // 4) Selisih varian
    if (opsi.varian && opsi.varian.selisih) harga += Number(opsi.varian.selisih);

    if (!(harga > 0)) throw new Error(`Harga ${p.sku} belum diatur untuk level ${level}`);
    return { harga_satuan: bulat(harga), faktor, satuan, sumber };
  }

  /**
   * Petakan level apa pun ke level yang masih hidup.
   *
   * `reseller` dihapus v1.12 tapi masih ADA di data: baris `pelanggan` lama dan
   * seluruh riwayat `penjualan.level_harga`. Ia dipetakan ke grosir — tingkat
   * terdekat di bawahnya — bukan dibiarkan jatuh ke eceran.
   *
   * Bedanya besar dan senyap: dibiarkan tak dikenal, pelanggan grosir lama
   * mendadak ditagih harga ECERAN, dan tidak ada satu pun galat yang memberi
   * tahu. Notanya tetap tercetak dan tetap seimbang.
   */
  function normalLevel(l) {
    const v = String(l || '').toLowerCase();
    return (v === 'grosir' || v === 'reseller') ? 'grosir' : 'eceran';
  }

  /**
   * Harga menurut level, turun bertingkat bila level itu belum diisi.
   *
   * `reseller` dihapus v1.12, tapi masih ADA di data: baris `pelanggan` lama dan
   * seluruh riwayat `penjualan.level_harga` menyimpannya. Ia sengaja dipetakan ke
   * grosir — tingkat terdekat di bawahnya — bukan dibiarkan jatuh ke eceran.
   *
   * Bedanya besar dan senyap: dibiarkan tak dikenal, pelanggan grosir lama
   * mendadak ditagih harga ECERAN, dan tidak ada satu pun galat yang memberi tahu.
   * Nota tetap tercetak, angkanya saja yang salah.
   */
  function pilihLevel(h, level) {
    if (!h) return 0;
    if (normalLevel(level) === 'grosir') return Number(h.grosir || h.eceran || 0);
    return Number(h.eceran || 0);
  }

  const bulat = (n) => Math.round(Number(n) || 0);

  return { hitung, pilihLevel, normalLevel, bulat };
})();


/**
 * Keranjang belanja. Menyimpan baris, menghitung total, dan menyusun dokumen nota.
 */
const Keranjang = (() => {
  let baris = [];
  /* Penghitung id baris (bagian 239). Sampai v1.238 id = jam milidetik + dadu
     0–999: dua baris yang masuk pada milidetik yang sama (pemindai barcode,
     tombol cepat beruntun) punya peluang 1/1000 berbagi id, dan ubahQty/hapus
     lalu mengenai baris yang salah. Ketahuan sebagai uji-audit yang merah
     sesekali di deploy, 23 Sep 2026. Penghitung tidak pernah kembar; jamnya
     tetap ikut supaya id tetap unik lintas muat ulang halaman (nota tahanan). */
  let urutBaris = 0;
  let level = 'eceran';
  let pelanggan = null;
  let diskonNota = 0;
  let catatan = '';
  /**
   * Klaim penjualan — siapa yang berhak atas penjualan ini.
   *
   * `petugasNota` berlaku untuk seluruh baris yang TIDAK punya timnya sendiri.
   * Baris yang punya `tim` keluar dari cakupan itu; kalau tidak, pemasangan
   * tempered glass akan terhitung dua kali — sekali untuk timnya, sekali lagi
   * untuk pramuniaga yang memegang notanya.
   *
   * Bentuk anggota: { kode } saja — paling banyak dua orang.
   *
   * Tidak ada peran maupun poin di sini, dan itu disengaja. Peran ditentukan
   * urutan (yang pertama menjual, yang kedua memasang) dan poin berasal dari
   * master produk; keduanya diputuskan server. Menyimpannya di perangkat hanya
   * menciptakan angka kedua yang bisa berbeda dari yang tercatat.
   */
  let petugasNota = [];

  /**
   * Pemasang untuk seluruh nota — SATU kode, bukan daftar.
   *
   * Dipilih sekali di layar bayar dan berlaku pada setiap baris yang butuh
   * dipasang dan belum punya timnya sendiri. Disimpan terpisah, bukan langsung
   * ditulis ke `baris[].tim`, karena penjualnya masih bisa berganti sesudahnya:
   * kalau sudah terlanjur tertulis, tim baris memegang penjual yang lama dan
   * layarnya menampilkan yang baru.
   */
  let pemasangNota = '';

  /* PAKET 465.4: dari mana level harga yang berlaku. `levelTangan` = pilihan terakhir kasir di kotak Harga (bawaan
     eceran); `levelDariPelanggan` = level sekarang dibawa pelanggan, jadi melepas pelanggannya mengembalikan level
     ke `levelTangan`. Dulu "Pelanggan umum" sesudah pelanggan grosir tetap memakai harga grosir. */
  let levelTangan = 'eceran', levelDariPelanggan = false;

  /* PAKET 465.1a: diskon baris yang baru saja dipotong ulang, dibaca sekali oleh layar (ambilDiskonDisesuaikan).
     Per BARIS (id → nilai akhir): satu Simpan di jendela titik tiga bisa memotong baris yang sama dua kali (jumlah lalu
     harga), dan jumlah kedua potongannya bukan diskon siapa pun. */
  let disesuaikan = null;

  /** Batas diskon satu baris menurut peran, dibulatkan KE BAWAH — Math.round bisa lewat batas server
   *  (07_Sales.gs: diskon / bruto > batas). 1e-6: 50.000 × 5% tidak boleh jadi 2.499 karena pecahan biner. */
  const batasDiskon = (b) => {
    const bruto = Math.round(b.qty * b.harga_satuan);
    return Math.max(0, Math.min(bruto, Math.floor(bruto * (Number(APP_STATE.diskonMaks) || 0) / 100 + 1e-6)));
  };
  /** Potong diskon baris ke batasnya. `sebab` ditulis di pesan kasir; tanpa sebab = diam. */
  const potongDiskon = (b, sebab) => {
    const maks = batasDiskon(b);
    if (!(b.diskon > maks)) return b;
    b.diskon = maks;
    if (sebab) { disesuaikan = { oleh: (disesuaikan && disesuaikan.oleh) || new Map(), sebab }; disesuaikan.oleh.set(b.id, maks); }
    return b;
  };
  /** Baris terakhir hilang = nota pembeli ini selesai dibatalkan: diskon nota dan pemasangnya tidak boleh
   *  menempel ke pembeli berikutnya (PAKET 465.2c). Pelanggan dan pramuniaga tetap. */
  const bilaKosong = () => { if (!baris.length) { diskonNota = 0; pemasangNota = ''; } };

  const total = () => {
    const bruto = baris.reduce((a, b) => a + b.qty * b.harga_satuan, 0);
    const diskonItem = baris.reduce((a, b) => a + (b.diskon || 0), 0);
    const netto = bruto - diskonItem - diskonNota;
    /* PAKET 461: kategori yang PPN-nya sudah dipungut distributor tidak dihitung lagi. Diskon nota dibagi rata
       menurut nilai baris, jadi bagian bebasnya = nilai baris bebas × (netto / nilai sebelum diskon nota).
       Baris tanpa data produk (tidak tahu kategorinya) dianggap kena. Harga termasuk PPN: total TIDAK bertambah. */
    const bebas = APP_STATE.pkp && (APP_STATE.ppnBebas || []).length ? APP_STATE.ppnBebas : null;
    const nilaiBebas = bebas ? baris.reduce((a, b) => a + (bebas.includes(String((b._produk && b._produk.kategori) || '').trim().toLowerCase())
      ? b.qty * b.harga_satuan - (b.diskon || 0) : 0), 0) : 0;
    const sebelumNota = bruto - diskonItem;
    const termasuk = !!(APP_STATE.pkp && APP_STATE.ppnTermasuk);
    const ppn = hitungPpnNota(netto, APP_STATE.pkp, APP_STATE.tarifPpn,
      { termasuk, nettoBebas: nilaiBebas && sebelumNota > 0 ? nilaiBebas * netto / sebelumNota : 0 });
    return {
      bruto: Math.round(bruto),
      diskon_item: Math.round(diskonItem),
      diskon_nota: Math.round(diskonNota),
      netto: Math.round(netto),
      ppn,
      ppn_termasuk: termasuk && ppn > 0,
      total: Math.round(netto + (termasuk ? 0 : ppn)),
      jumlah_item: baris.reduce((a, b) => a + b.qty * b.faktor, 0)
    };
  };

  return {
    get baris()     { return baris; },
    get level()     { return level; },
    get pelanggan() { return pelanggan; },
    get diskonNota(){ return diskonNota; },
    get kosong()    { return baris.length === 0; },
    get petugasNota(){ return petugasNota; },
    get levelTangan() { return levelTangan; },
    get levelDariPelanggan() { return levelDariPelanggan; },
    total,

    /** Diskon baris yang dipotong ulang sejak terakhir ditanya: { nilai, sebab } atau null. */
    ambilDiskonDisesuaikan() {
      const d = disesuaikan; disesuaikan = null;
      return d && d.oleh.size ? { nilai: [...d.oleh.values()].reduce((a, n) => a + n, 0), sebab: d.sebab } : null;
    },

    /** Level pilihan KASIR (kotak Harga). Yang dibawa pelanggan lewat setPelanggan. */
    setLevel(l) {
      this._pasangLevel(l);
      levelTangan = level; levelDariPelanggan = false;
    },

    _pasangLevel(l) {
      // Dinormalkan di pintu masuk, supaya nilai yang sudah dihapus tidak pernah
      // sampai ke <select> di layar — di sana ia menghasilkan kotak KOSONG.
      level = Harga.normalLevel(l);
      // Harga seluruh baris dihitung ulang mengikuti level baru
      baris = baris.map(b => this._hitungUlang(b, 'harga berubah'));
    },

    setPelanggan(p) {
      pelanggan = p;
      if (p && p.level_harga) { this._pasangLevel(p.level_harga); levelDariPelanggan = true; }
      else if (levelDariPelanggan) { this._pasangLevel(levelTangan); levelDariPelanggan = false; }
    },

    setDiskonNota(n) { diskonNota = Math.max(0, Math.round(Number(n) || 0)); },

    /**
     * Persentase SELURUH diskon (baris + nota) terhadap nilai bruto.
     *
     * Batas peran harus diukur dari angka gabungan ini, bukan dari salah satunya.
     * Membatasi diskon baris saja meninggalkan kolom "Diskon nota" terbuka lebar —
     * dan itulah celah yang membuat batas kasir 5% dulu tidak ada artinya.
     */
    persenDiskon() {
      const t = total();
      if (t.bruto <= 0) return 0;
      return (t.diskon_item + t.diskon_nota) / t.bruto * 100;
    },

    /* ---------- Klaim petugas ---------- */

    /** Daftar petugas yang mengklaim seluruh nota (di luar baris yang punya tim). */
    setPetugasNota(daftar) {
      /* DIPANGKAS jadi satu nama, di sini, bukan di penggambarnya.

         Satu nota = satu penjual (keputusan pemilik 8 Sep 2026). Aturan itu
         dijaga di TIGA tempat karena tiga-tiganya bisa dilewati sendiri-
         sendiri: server memangkas klaim nota, dialognya cuma punya satu slot,
         dan di sini — satu-satunya pintu masuk ke keadaan keranjang. Yang
         terakhir ini yang menutup jalur yang tidak lewat layar sama sekali.

         Nama kedua di klaim nota berarti PEMASANG menurut `_peranUrut`, dan
         pemasang tingkat nota menempel ke SELURUH baris sisa — casing yang
         tidak pernah dipasang pun ikut terbagi. */
      const lama = String((petugasNota[0] || {}).kode || '');
      petugasNota = (daftar || []).filter(x => x && x.kode).slice(0, 1);
      /* PAKET 465.2b: tim baris memegang nama penjualnya sendiri. Pramuniaga yang diganti SESUDAH pemasang dipilih
         dulu meninggalkan poin baris itu di penjual lama (menyimpang dari ADR-0107: satu nota, satu penjual).
         Pemasangnya tetap; penjual kosong atau sama dengan pemasangnya = tim baris dilepas. */
      const kini = String((petugasNota[0] || {}).kode || '');
      if (kini === lama) return;
      baris.forEach(b => {
        const tim = b.tim || [];
        if (!tim.length) return;
        const pemasang = String((tim[tim.length > 1 ? 1 : 0] || {}).kode || '');
        if (!kini || kini === pemasang) delete b.tim;
        else b.tim = [{ kode: kini }, { kode: pemasang }];
      });
    },

    get pemasangNota() { return pemasangNota; },
    setPemasangNota(kode) { pemasangNota = String(kode || ''); },

    /** Ada barang yang butuh dipasang dan belum punya timnya sendiri? */
    adaButuhPasang() {
      return baris.some(b => b.butuh_pasang && !(b.tim || []).length);
    },

    /** Tim yang BERLAKU untuk satu baris — lihat timEfektifBaris(). */
    timEfektif(b) { return timEfektifBaris(b, petugasNota, pemasangNota); },

    /** Nilai poin bawaan sebuah baris: qty dasar x poin per satuan produknya. */
    poinBaris(id) {
      const b = baris.find(x => x.id === id);
      if (!b) return 0;
      return Math.round(b.qty * b.faktor * (Number(b.poin_satuan) || 0) * 100) / 100;
    },


    /** Tim yang mengerjakan satu baris. Daftar kosong = baris itu ikut klaim nota. */
    setTimBaris(id, daftar) {
      const b = baris.find(x => x.id === id);
      if (!b) return;
      const bersih = (daftar || []).filter(x => x && x.kode);
      if (bersih.length) b.tim = bersih; else delete b.tim;
    },

    timBaris(id) {
      const b = baris.find(x => x.id === id);
      return (b && b.tim) ? b.tim : [];
    },


    /** @param sebab  kata di pesan kasir bila diskon barisnya ikut dipotong (PAKET 465.1a). */
    _hitungUlang(b, sebab = 'jumlah barang berubah') {
      const h = Harga.hitung(b._produk, {
        level, qty: b.qty, satuan: b.satuan, varian: b._varian,
        daftarSatuan: b._satuan, daftarTier: b._tier
      });
      return potongDiskon({ ...b, harga_satuan: b.hargaManual ? b.harga_satuan : h.harga_satuan,
                            faktor: h.faktor, sumber_harga: h.sumber }, sebab);
    },

    /** Tambah produk. Bila SKU+varian+satuan sudah ada, qty-nya ditambah. */
    tambah(produk, { qty = 1, satuan = null, varian = null, daftarSatuan = [], daftarTier = [] } = {}) {
      const st = satuan || produk.satuan || 'pcs';
      const kodeVarian = varian ? varian.kode : '';
      const idx = baris.findIndex(b => b.sku === produk.sku && b.kode_varian === kodeVarian && b.satuan === st);
      /* Diperiksa SEBELUM digabung: ganti satuan ke satuan yang sudah ada barisnya dulu menggabung qty 0, -3, atau NaN —
         barang hilang diam-diam atau barisnya jadi negatif. */
      if (!(Number(qty) > 0)) throw new Error('Qty harus lebih dari 0.');

      if (idx >= 0 && !baris[idx].hargaManual) {
        baris[idx].qty += qty;
        baris[idx] = this._hitungUlang(baris[idx]);   // qty naik bisa memicu tier harga
        return baris[idx];
      }
      const h = Harga.hitung(produk, { level, qty, satuan: st, varian,
                                        daftarSatuan, daftarTier });
      const b = {
        id: 'B' + Date.now() + '-' + (++urutBaris),
        sku: produk.sku, kode_varian: kodeVarian,
        nama: produk.nama + (varian ? ' — ' + varian.nama : ''),
        qty, satuan: st, faktor: h.faktor,
        harga_satuan: h.harga_satuan, diskon: 0,
        sumber_harga: h.sumber, hargaManual: false,
        // Disalin ke baris, bukan dibaca ulang dari produk saat dibutuhkan: baris
        // nota harus tetap tahu ia butuh tim dan bernilai berapa poin walau master
        // produk berubah di tengah transaksi (mis. tarik master kebetulan jalan
        // saat itu juga).
        butuh_tim: !!produk.butuh_tim,
        butuh_pasang: !!produk.butuh_pasang,
        poin_satuan: Number(produk.poin_satuan) || 0,
        _produk: produk, _varian: varian, _satuan: daftarSatuan, _tier: daftarTier
      };
      baris.push(b);
      return b;
    },

    /**
     * Ubah qty sebuah baris.
     *
     * Nilainya diterima MENTAH, bukan sudah lewat Number(). Sebabnya: Number('')
     * bernilai 0, sehingga "kolom sedang dikosongkan untuk diketik ulang" tidak
     * bisa dibedakan dari "qty-nya nol" — dan barisnya terhapus tepat saat kasir
     * hendak mengoreksinya. Penjagaannya ditaruh di sini, bukan di pemanggil,
     * supaya berlaku juga untuk pemanggil berikutnya.
     */
    ubahQty(id, qty) {
      const i = baris.findIndex(b => b.id === id);
      if (i < 0) return;
      // Termasuk yang hanya berisi spasi: Number('   ') juga bernilai 0.
      if (qty === null || qty === undefined || String(qty).trim() === '') return;
      const n = Number(qty);
      if (!Number.isFinite(n)) return;
      if (n <= 0) { baris.splice(i, 1); bilaKosong(); return; }
      baris[i].qty = n;
      baris[i] = this._hitungUlang(baris[i]);
    },

    /**
     * Ganti satuan sebuah baris (jendela titik tiga). Baris baru dibuat DULU, yang lama baru dilepas: qty yang salah
     * melempar sebelum ada yang hilang, dan keranjang satu baris tidak sempat kosong (diskon nota ikut terhapus).
     * Varian, diskon, dan tim baris ikut; harga dihitung ulang dari satuan barunya.
     */
    gantiSatuan(id, satuan, qty, diskon) {
      const lama = baris.find(x => x.id === id);
      if (!lama || satuan === lama.satuan) return lama;
      const kosong = qty === null || qty === undefined || String(qty).trim() === '';
      const baru = this.tambah(lama._produk, { qty: kosong ? lama.qty : Number(qty), satuan, varian: lama._varian,
                                               daftarSatuan: lama._satuan, daftarTier: lama._tier });
      baris = baris.filter(b => b !== lama && b.id !== id);
      baru.diskon = (baru.diskon || 0) + (diskon === undefined ? lama.diskon || 0 : Math.max(0, Math.round(Number(diskon) || 0)));
      potongDiskon(baru, 'satuan berubah');
      if ((lama.tim || []).length && !(baru.tim || []).length) baru.tim = lama.tim;
      return baru;
    },

    /** Ubah harga manual — hanya boleh bila peran punya flag ubah_harga_saat_jual. */
    ubahHarga(id, harga) {
      const b = baris.find(x => x.id === id);
      if (!b) return;
      b.harga_satuan = Math.round(Number(harga) || 0);
      b.hargaManual = true;
      b.sumber_harga = 'manual';
      potongDiskon(b, 'harga berubah');
    },

    /** Diskon per baris. Dibatasi flag diskon_maks_persen dari peran. */
    ubahDiskon(id, nilai, persen = false) {
      const b = baris.find(x => x.id === id);
      if (!b) return;
      const bruto = b.qty * b.harga_satuan;
      let d = persen ? bruto * (Number(nilai) || 0) / 100 : (Number(nilai) || 0);
      const maks = batasDiskon(b);
      d = Math.round(Math.max(0, d));
      b.diskonDipotong = d > maks;
      b.diskon = Math.min(d, maks);
      /* Diskon yang barusan diketik menggantikan yang dipotong: pesannya menyebut angka ini, atau tidak ada pesan. */
      if (disesuaikan && disesuaikan.oleh.has(b.id)) { if (b.diskonDipotong) disesuaikan.oleh.set(b.id, b.diskon); else disesuaikan.oleh.delete(b.id); }
    },

    hapus(id) { baris = baris.filter(b => b.id !== id); bilaKosong(); },

    kosongkan() {
      baris = []; diskonNota = 0; catatan = ''; pelanggan = null; level = 'eceran';
      levelTangan = 'eceran'; levelDariPelanggan = false; disesuaikan = null;
      // Petugas nota ikut dikosongkan. Membiarkannya menempel ke nota berikutnya
      // terasa praktis, tapi berarti pramuniaga sebelumnya diam-diam mengklaim
      // penjualan yang tidak ia layani.
      petugasNota = [];
      pemasangNota = '';
    },

    /** Susun dokumen nota yang akan disimpan lokal & dikirim ke server. */
    dokumen({ uuid, no_nota, id_shift, bayar, jatuh_tempo, id_otorisasi, garansi_hari }) {
      const t = total();
      const now = new Date();
      const tgl = tanggalLokal(now);
      // Dibulatkan & tidak boleh negatif — kolom preset di layar Bayar sudah
      // menjamin ini, tapi dokumen() tidak boleh percaya begitu saja pada
      // pemanggilnya sendiri.
      const garansiHari = Math.max(0, Math.round(Number(garansi_hari) || 0));
      return {
        uuid, no_nota,
        tanggal: tgl,
        jam: now.toTimeString().substring(0, 8),
        id_shift,
        /* PAKET 465.1d: kasir PEMBUAT nota. Nota yang tertahan bisa terkirim oleh akun lain; server memakainya hanya
           bila cocok dengan pemilik shift nota ini. */
        id_user: String((APP_STATE.user && APP_STATE.user.id_user) || ''),
        kode_pelanggan: pelanggan ? pelanggan.kode : '',
        level_harga: level,
        item: baris.map(b => ({
          sku: b.sku, kode_varian: b.kode_varian, nama: b.nama,
          qty: b.qty, satuan: b.satuan, faktor: b.faktor,
          harga_satuan: b.harga_satuan, diskon: b.diskon,
          /* Tim EFEKTIF, bukan `b.tim` mentah: pemasang yang dipilih di layar
             bayar harus ikut terkirim, kalau tidak layarnya menyebut sebuah nama
             dan notanya tidak — dan selisihnya baru ketahuan saat bagi hasil,
             saat sudah tidak ada yang ingat notanya.
             Isinya tetap dikirim mentah; server yang memutuskan sah atau tidak. */
          klaim: timEfektifBaris(b, petugasNota, pemasangNota).map(t => ({ kode: t.kode }))
        })),
        klaim: petugasNota.map(t => ({ kode: t.kode })),
        bayar,
        diskon_nota: t.diskon_nota,
        ppn: t.ppn,
        total: t.total,
        jatuh_tempo: jatuh_tempo || '',
        // 0 berarti "tidak ada garansi" — garansi_sampai sengaja dikosongkan,
        // bukan ditulis sama dengan tanggal nota, supaya struk & layar Riwayat
        // tidak perlu menerka apakah "0 hari" berarti tidak bergaransi atau
        // bergaransi tapi kedaluwarsa hari itu juga.
        garansi_hari: garansiHari,
        garansi_sampai: garansiHari > 0 ? tanggalTambahHari(tgl, garansiHari) : '',
        catatan,
        id_otorisasi: id_otorisasi || '',
        dibuat_lokal: now.toISOString()
      };
    }
  };
})();

/**
 * PAKET 16.3 (ADR-0677): "qty satuan" dalam satu sel tabel — "2 pcs" tidak boleh patah jadi "2" lalu "pcs"
 * saat kolom lain (nama barang panjang) mendesak lebarnya. Satu penolong untuk semua sel Qty; gaya
 * nowrap ditulis di elemennya juga, karena dokumen A4 (jendela cetak) tidak memuat app.css.
 * Di pos.js, bukan app.js: beberapa test harness memuat admin.js + pos.js tanpa app.js (ADR-0672).
 * esc() dipanggil saat dirender, sesudah app.js (atau stub harness) tersedia.
 */
function qtySatuan(qty, satuan) {
  const t = String(qty == null ? '' : qty) + (satuan ? ' ' + satuan : '');
  return '<span class="qty-satuan" style="white-space:nowrap">' + esc(t) + '</span>';
}

/** Tanggal lokal format yyyy-MM-dd (jangan pakai toISOString — itu UTC dan bisa mundur sehari). */
function tanggalLokal(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Tambahkan N hari ke tanggal 'yyyy-MM-dd', kembalikan format yang sama.
 *
 * Dipakai untuk menghitung tanggal jatuh tempo garansi. Lewat komponen
 * tahun/bulan/tanggal murni, BUKAN toISOString(), dengan alasan yang sama persis
 * dengan tanggalLokal(): itu UTC dan bisa mundur/maju sehari tergantung jam saat
 * nota dibuat.
 */
function tanggalTambahHari(tglYmd, hari) {
  const b = String(tglYmd).split('-').map(Number);
  return tanggalLokal(new Date(b[0], b[1] - 1, b[2] + (Math.round(Number(hari)) || 0)));
}

/** TEKS BERJALAN (bagian 511, 514). NAMANYA SENGAJA BARU: app.min.js v1.379
    menyatakan `const WARNA_TEKS_BERJALAN` di tingkat teratas. Bila sebuah
    perangkat sempat memuat app.min.js lama bersama pos.min.js ini, nama yang
    sama dinyatakan dua kali dan peramban menolak SELURUH app.min.js — Kasir
    mati, bukan cuma teksnya (temuan peninjau-rilis, bagian 514). */
const LEVEL_WARNA_PESAN = ['biasa', 'biru', 'hijau', 'kuning', 'merah'];

/**
 * Urai `teks_berjalan` jadi daftar pesan {warna, teks} (bagian 514). Satu baris
 * satu pesan, berbentuk `merah|Stok opname`. Awalan yang BUKAN warna dikenal
 * tidak diurai — tanda | di tengah kalimat tetap teks. Baris tanpa awalan
 * (bentuk bagian 511) memakai `bawaan`: setelan lama `teks_berjalan_warna`.
 * Dipakai bilah atas Kasir (app.js) dan penyunting Pengaturan (admin.js).
 */
function uraiTeksBerjalan(nilai, bawaan) {
  const awal = LEVEL_WARNA_PESAN.includes(String(bawaan || '')) ? String(bawaan) : 'biasa';
  return String(nilai || '').split(/\r?\n/).map((baris) => {
    const m = /^([a-z]+)\|(.*)$/.exec(baris.trim());
    return m && LEVEL_WARNA_PESAN.includes(m[1])
      ? { warna: m[1], teks: m[2].trim() } : { warna: awal, teks: baris.trim() };
  }).filter((p) => p.teks);
}

/* ==================== TAMPILAN TANGGAL ====================
 * Tanggal DISIMPAN sebagai teks `yyyy-MM-dd` dan dibandingkan sebagai teks di
 * seluruh backend (`String(x.tanggal) >= dari`). Format itu TIDAK boleh diubah —
 * yang diubah hanya rupanya di layar.
 *
 * SATU pemformat untuk seluruh aplikasi. Sebelum ini ada tiga yang berbeda-beda
 * (tglPendek di grafik.js, toLocaleString di app.js, Utilities.formatDate di
 * 17_Ekspor.gs) dan tidak satu pun jadi acuan — tiga rupa tanggal di satu
 * aplikasi membuat orang mengira dua layar menampilkan hal yang berbeda.
 */

/**
 * `yyyy-MM-dd` (atau ISO lengkap) -> `DD/MM/YY`. Untuk DILIHAT DI LAYAR, bukan disimpan.
 *
 * GARIS MIRING, TAHUN DUA ANGKA, sejak bagian 342. Keputusan pemilik 5 Okt
 * 2026: "standart baru / disemua layar", lalu "DD/MM/YY bukan DD/MM/YYYY".
 * KERTAS tetap DD/MM/YYYY (`tglCetak`): alasan 2 Sep di bawah — "26" bisa
 * 2026 atau 1926 — berlaku untuk kertas yang disimpan bertahun-tahun, bukan
 * untuk layar yang dibaca hari itu juga. Paragraf di bawah ini sejarahnya.
 *
 * TANDA HUBUNG, bukan garis miring, sejak v1.260 (bagian 266). Keputusan
 * pemilik 26 Sep 2026: "koreksi tanggal DD-MM-YYYY (catat dan jadikan
 * standart format tanggal)" — untuk LAYAR saja; struk, dokumen A4, dan ekspor
 * tetap DD/MM/YYYY lewat `tglCetak()`. Keputusan 2 Sep di bawah (empat
 * angka tahun) tetap berlaku; yang diganti hanya pemisahnya.
 *
 * TAHUNNYA EMPAT ANGKA, dan itu keputusan pemilik (2 Sep 2026): "semua bagian
 * yang berkaitan dengan tanggal harus DD/MM/YYYY". Sebelumnya dua angka —
 * `25/08/26`. Dua angka menghemat tiga karakter dan membeli satu keraguan:
 * pada dokumen yang dicetak dan disimpan bertahun-tahun, `03/04/26` bisa
 * dibaca sebagai 2026 atau 1926, dan tidak ada apa pun di kertas itu yang
 * menjawabnya.
 *
 * Nilai yang tidak berbentuk tanggal harian dikembalikan APA ADANYA, tidak
 * dipaksa: `yyyy-MM` (periode bulanan) tetap utuh, dan data rusak tampil rusak
 * alih-alih menjelma jadi tanggal yang tampak masuk akal.
 */
function tglTampil(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : s;
}

/**
 * Kembaran tglTampil untuk KERTAS: struk, dokumen A4 (transfer, slip gaji,
 * laporan penjualan). Tetap DD/MM/YYYY — keputusan pemilik 26 Sep 2026,
 * "layar saja, cetakan tetap /".
 */
function tglCetak(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
}

/**
 * Isi dokumen cetak disusun dengan pemformat LAYAR di banyak tempat (tabel
 * laporan yang sama dipakai layar dan kertas). Daripada menggandakan tiap
 * penyusunnya, pintu cetak mengembalikan tanggalnya ke bentuk kertas di SATU
 * tempat: DD/MM/YY layar (bagian 342) -> DD/MM/20YY, dan DD-MM-YYYY lama
 * (bagian 266) -> DD/MM/YYYY. Hanya pola tanggal UTUH yang diganti — tiga
 * pasang angka berdiri sendiri; nomor dokumen di aplikasi ini tidak berbentuk
 * begitu (TF-SK01/2609/0001, SP-SK01-20260925-…).
 */
function keTanggalCetak(html) {
  return String(html == null ? '' : html)
    .replace(/(^|[^\d\/-])(\d{2})\/(\d{2})\/(\d{2})(?![\d\/-])/g, '$1$2/$3/20$4')
    .replace(/(^|[^\d-])(\d{2})-(\d{2})-(\d{4})(?![\d-])/g, '$1$2/$3/$4');
}

/**
 * `yyyy-MM-ddTHH:mm:ss` (atau berspasi) -> `DD/MM/YY HH:mm:ss` (bagian 342).
 *
 * Detiknya ikut kalau ada di sumbernya; yang dipotong hanya milidetik dan zona
 * waktu, karena keduanya tidak pernah dibaca manusia dan hanya memanjangkan
 * lajur tabel.
 */
/**
 * Umur dalam KATA, bukan tanggal (pindah dari admin.js, PAKET 430.10).
 *
 * "2026-09-07T23:21" menuntut orang menghitung sendiri sebelum bisa
 * memutuskan. "9 hari lalu" menjawab pertanyaannya langsung — dan pertanyaan
 * yang sedang dijawab orang di layar Perangkat selalu sama: masih dipakai
 * atau sudah bisa dibuang? Dipakai juga untuk umur data master di Akun ›
 * Perangkat & Printer (dulu "0,0 jam lalu").
 */
function umurKata(iso) {
  if (!iso) return '';
  const t = new Date(String(iso).replace(' ', 'T')).getTime();
  if (!isFinite(t)) return '';
  const menit = Math.floor((Date.now() - t) / 60000);
  if (menit < 1) return 'barusan';
  if (menit < 60) return menit + ' menit lalu';
  const jam = Math.floor(menit / 60);
  if (jam < 24) return jam + ' jam lalu';
  const hari = Math.floor(jam / 24);
  if (hari < 31) return hari + ' hari lalu';
  const bulan = Math.floor(hari / 30);
  return bulan + ' bulan lalu';
}

function waktuTampil(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '—';
  const jam = s.length > 10 ? ' ' + s.substring(11, 19) : '';
  const tgl = tglTampil(s);
  return tgl === s ? s : tgl + jam;
}
/** Seperti waktuTampil, jamnya sampai MENIT (`DD/MM/YY HH:mm`) — untuk kolom sempit yang tidak butuh detik
 *  (Riwayat persetujuan, PAKET 455). Dirakit dari waktuTampil supaya bentuk tanggalnya tetap satu sumber. */
function waktuMenit(v) {
  const t = waktuTampil(v);
  return /\d\d:\d\d:\d\d$/.test(t) ? t.slice(0, -3) : t;
}

/**
 * Bagian JAM saja, `HH:mm:ss`. Untuk kalimat yang tanggalnya sudah jelas dari
 * kalimatnya sendiri ("dikunci pada 14:30:05" — hari ini, baru saja).
 *
 * Ada di sini, bukan dipotong di tempat pemakaian: tiap pemotongan sendiri
 * adalah satu tempat lagi yang bisa berbeda dari yang lain, dan itulah yang
 * membuat tiga tempat menggambar ISO mentah sampai 2 Sep 2026.
 */
function jamTampil(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '—';
  const m = /(\d{2}:\d{2}(?::\d{2})?)/.exec(s.length > 10 ? s.substring(10) : s);
  return m ? m[1] : s;
}

/**
 * Penomoran nota yang aman offline: prefix cabang + kode perangkat + urutan lokal.
 *
 * Urutannya disimpan DUA tempat: IndexedDB (sumber utama, dinaikkan dalam satu
 * transaksi) dan cadangan di localStorage. Yang dipakai selalu yang terbesar.
 * Lahir dari bagian 564: 01/11/2026 IndexedDB tablet SK01 hilang di tengah
 * hari, sedangkan localStorage selamat — identitas perangkat pulih (kode SLW
 * tetap, lihat idPerangkat di app.js), tetapi penghitungnya mulai lagi dari 1
 * dan enam nomor nota terpakai dua kali. Pola cadangannya sama dengan
 * id_perangkat: dua penyimpanan jarang hilang bersamaan, dan kalau keduanya
 * hilang perangkatnya mendapat kode baru, jadi nomornya tetap tidak kembar.
 */
/** PPN satu nota (PAKET 430.8): satu penghitung untuk Keranjang dan nota contoh pratinjau struk. */
/* PENGHITUNG PAJAK BERSAMA (PAKET 461). Bagian di antara dua penanda INTI-PAJAK SAMA PERSIS dengan
   apps-script/33_Pajak.gs (dijaga uji.js): jangan disunting di satu tempat saja. Ditaruh di pos.js, bukan
   berkas sendiri, supaya setiap halaman dan panggung uji yang memuat pos.js otomatis memilikinya. */
/* INTI-PAJAK-MULAI */
var PJ_BENTUK = ['', 'OP', 'PT_PERORANGAN', 'CV', 'PT'];
var PJ_NAMA_BENTUK = { '': 'Belum dipilih', OP: 'Orang pribadi', PT_PERORANGAN: 'PT perorangan', CV: 'CV', PT: 'PT' };
var PJ_CARA = ['UMUM', 'FINAL'];
var PJ_NAMA_CARA = { UMUM: 'Tarif umum, dari laba', FINAL: 'Final 0,5%, dari omzet' };
var PJ_STATUS_PTKP = ['TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3'];
var PJ_KET_PTKP = { 'TK/0': 'lajang tanpa tanggungan', 'TK/1': 'lajang, 1 tanggungan', 'TK/2': 'lajang, 2 tanggungan',
  'TK/3': 'lajang, 3 tanggungan', 'K/0': 'menikah tanpa tanggungan', 'K/1': 'menikah, 1 tanggungan',
  'K/2': 'menikah, 2 tanggungan', 'K/3': 'menikah, 3 tanggungan' };
var PJ_BATAS_OMZET_FINAL = 4800000000, PJ_BATAS_OMZET_FASILITAS = 50000000000, PJ_OMZET_BEBAS_OP = 500000000;
/* Tarif efektif rata-rata PPh 21 (Lampiran PP 58/2023): [batas atas bruto sebulan termasuk, persen]. */
var PJ_TER = { A: [[5400000,0],[5650000,0.25],[5950000,0.5],[6300000,0.75],[6750000,1],[7500000,1.25],[8550000,1.5],[9650000,1.75],[10050000,2],[10350000,2.25],[10700000,2.5],[11050000,3],[11600000,3.5],[12500000,4],[13750000,5],[15100000,6],[16950000,7],[19750000,8],[24150000,9],[26450000,10],[28000000,11],[30050000,12],[32400000,13],[35400000,14],[39100000,15],[43850000,16],[47800000,17],[51400000,18],[56300000,19],[62200000,20],[68600000,21],[77500000,22],[89000000,23],[103000000,24],[125000000,25],[157000000,26],[206000000,27],[337000000,28],[454000000,29],[550000000,30],[695000000,31],[910000000,32],[1400000000,33],[null,34]],
  B: [[6200000,0],[6500000,0.25],[6850000,0.5],[7300000,0.75],[9200000,1],[10750000,1.5],[11250000,2],[11600000,2.5],[12600000,3],[13600000,4],[14950000,5],[16400000,6],[18450000,7],[21850000,8],[26000000,9],[27700000,10],[29350000,11],[31450000,12],[33950000,13],[37100000,14],[41100000,15],[45800000,16],[49500000,17],[53800000,18],[58500000,19],[64000000,20],[71000000,21],[80000000,22],[93000000,23],[109000000,24],[129000000,25],[163000000,26],[211000000,27],[374000000,28],[459000000,29],[555000000,30],[704000000,31],[957000000,32],[1405000000,33],[null,34]],
  C: [[6600000,0],[6950000,0.25],[7350000,0.5],[7800000,0.75],[8850000,1],[9800000,1.25],[10950000,1.5],[11200000,1.75],[12050000,2],[12950000,3],[14150000,4],[15550000,5],[17050000,6],[19500000,7],[22700000,8],[26600000,9],[28100000,10],[30100000,11],[32600000,12],[35400000,13],[38900000,14],[43000000,15],[47400000,16],[51200000,17],[55800000,18],[60400000,19],[66700000,20],[74500000,21],[83200000,22],[95600000,23],[110000000,24],[134000000,25],[169000000,26],[221000000,27],[390000000,28],[463000000,29],[561000000,30],[709000000,31],[965000000,32],[1419000000,33],[null,34]] };
var PJ_KATEGORI_TER = { 'TK/0': 'A', 'TK/1': 'A', 'K/0': 'A', 'TK/2': 'B', 'TK/3': 'B', 'K/1': 'B', 'K/2': 'B', 'K/3': 'C' };
var PJ_LAPIS_17 = [[60000000, 5], [250000000, 15], [500000000, 25], [5000000000, 30], [null, 35]];

function _pjAngka(x) { var n = Number(x); return isFinite(n) ? n : 0; }
function _pjRibuan(n) { return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
function _pjPersen(p) { return String(p).replace('.', ','); }
function _pjStatusSah(s) { return PJ_STATUS_PTKP.indexOf(String(s)) >= 0 ? String(s) : 'TK/0'; }
function _pjBentukSah(b) { return PJ_BENTUK.indexOf(String(b == null ? '' : b)) >= 0 ? String(b == null ? '' : b) : ''; }

/** PTKP setahun: 54 juta, + 4,5 juta bila menikah, + 4,5 juta per tanggungan (paling banyak 3). */
function _pjPtkp(status) {
  var s = _pjStatusSah(status), t = Number(s.split('/')[1]) || 0;
  return 54000000 + (s.charAt(0) === 'K' ? 4500000 : 0) + t * 4500000;
}

/** Tarif Pasal 17 berlapis atas penghasilan kena pajak (sudah dibulatkan turun ke ribuan). */
function _pjPasal17(pkp) {
  var sisa = Math.max(0, Math.floor(_pjAngka(pkp) / 1000) * 1000), bawah = 0, lapis = [], pajak = 0;
  for (var i = 0; i < PJ_LAPIS_17.length && sisa > 0; i++) {
    var atas = PJ_LAPIS_17[i][0], lebar = atas === null ? sisa : Math.min(sisa, atas - bawah);
    var p = Math.round(lebar * PJ_LAPIS_17[i][1] / 100);
    lapis.push({ tarif: PJ_LAPIS_17[i][1], dasar: lebar, pajak: p });
    pajak += p; sisa -= lebar; bawah = atas;
  }
  return { pajak: pajak, lapis: lapis };
}

/** Boleh memakai final 0,5%? Dasarnya omzet SELURUH usaha tahun pajak sebelumnya. */
function _pjBolehFinal(o) {
  o = o || {};
  if (o.omzetLalu === null || o.omzetLalu === undefined || o.omzetLalu === '') {
    return { boleh: false, alasan: o.alasanKosong || 'Omzet tahun sebelumnya belum diketahui.' };
  }
  if (_pjAngka(o.omzetLalu) > PJ_BATAS_OMZET_FINAL) {
    return { boleh: false, alasan: '0,5% tidak bisa dipilih: omzet ' + (o.tahunLalu || 'tahun sebelumnya') + ' di atas Rp4,8 miliar.' };
  }
  return { boleh: true, alasan: '' };
}

var PJ_NAMA_LAPIS = ['pertama', 'kedua', 'ketiga', 'keempat', 'kelima'];
/**
 * PPh usaha setahun. o: { bentuk, cara, ptkp, laba, omzet }.
 * Pulang { pph, langkah: [[nama, keterangan, jumlah, tebal]] }; bentuk kosong = pph null.
 */
function _pjPphUsaha(o) {
  o = o || {};
  var bentuk = _pjBentukSah(o.bentuk), cara = o.cara === 'FINAL' ? 'FINAL' : 'UMUM';
  var laba = Math.round(_pjAngka(o.laba)), omzet = Math.round(_pjAngka(o.omzet)), L = [];
  if (!bentuk) return { pph: null, langkah: [] };
  if (cara === 'FINAL') {
    if (bentuk === 'OP') {
      var kena = Math.max(0, omzet - PJ_OMZET_BEBAS_OP), pf = Math.round(kena * 0.005);
      L.push(['Omzet setahun', 'Seluruh usaha, sebelum diskon', omzet, 0]);
      L.push(['Omzet yang tidak kena pajak', 'Rp500.000.000 pertama untuk orang pribadi', -Math.min(omzet, PJ_OMZET_BEBAS_OP), 0]);
      L.push(['Omzet kena pajak', 'Omzet dikurangi bagian yang bebas', kena, 1]);
      L.push(['PPh setahun', '0,5% × ' + _pjRibuan(kena), pf, 1]);
      return { pph: pf, langkah: L };
    }
    var pb = Math.round(omzet * 0.005);
    L.push(['Omzet setahun', 'Seluruh usaha, sebelum diskon', omzet, 0]);
    L.push(['PPh setahun', '0,5% × ' + _pjRibuan(omzet), pb, 1]);
    return { pph: pb, langkah: L };
  }
  L.push(['Laba sebelum pajak', 'Omzet dikurangi modal barang dan beban', laba, 0]);
  if (bentuk === 'OP') {
    var st = _pjStatusSah(o.ptkp), bebas = _pjPtkp(st);
    var pk = Math.max(0, Math.floor((laba - bebas) / 1000) * 1000), h = _pjPasal17(pk);
    L.push(['PTKP (' + st + ')', 'Bagian yang tidak kena pajak, ' + st + ' = ' + PJ_KET_PTKP[st], -bebas, 0]);
    L.push(['Penghasilan kena pajak', 'Laba dikurangi PTKP', pk, 1]);
    h.lapis.forEach(function (x, i) {
      L.push(['Lapis ' + PJ_NAMA_LAPIS[i] + ' ' + x.tarif + '%', x.tarif + '% × ' + _pjRibuan(x.dasar), x.pajak, 0]);
    });
    L.push(['PPh setahun', h.lapis.length ? 'Jumlah semua lapis' : 'Laba tidak melebihi PTKP', h.pajak, 1]);
    return { pph: h.pajak, langkah: L };
  }
  var pkb = Math.max(0, Math.floor(laba / 1000) * 1000), pph;
  L.push(['Penghasilan kena pajak', 'Laba dibulatkan turun ke ribuan', pkb, 1]);
  if (omzet > PJ_BATAS_OMZET_FASILITAS) {
    pph = Math.round(pkb * 0.22);
    L.push(['PPh setahun', '22% × ' + _pjRibuan(pkb), pph, 1]);
  } else if (omzet <= PJ_BATAS_OMZET_FINAL) {
    pph = Math.round(pkb * 0.11);
    L.push(['PPh setahun', '11% × ' + _pjRibuan(pkb) + ', separuh tarif karena omzet sampai Rp4,8 miliar', pph, 1]);
  } else {
    var f = Math.round(pkb * PJ_BATAS_OMZET_FINAL / omzet), a = Math.round(f * 0.11), b = Math.round((pkb - f) * 0.22);
    pph = a + b;
    L.push(['Bagian omzet sampai Rp4,8 miliar', '11% × ' + _pjRibuan(f) + ', separuh tarif', a, 0]);
    L.push(['Bagian selebihnya', '22% × ' + _pjRibuan(pkb - f), b, 0]);
    L.push(['PPh setahun', 'Jumlah kedua bagian', pph, 1]);
  }
  return { pph: pph, langkah: L };
}

/** PPN dari sebuah dasar. termasuk = harga sudah memuat PPN (tarif/(100+tarif)). */
function _pjPpn(dasar, tarif, termasuk) {
  var d = _pjAngka(dasar), t = _pjAngka(tarif);
  if (!(t > 0) || !d) return 0;
  return Math.round(termasuk ? d * t / (100 + t) : d * t / 100);
}

/** PKP pada sebuah tanggal (yyyy-MM-dd)? s: { pkp, pkp_mulai }. Tanpa tanggal mulai = sejak awal. */
function _pjPkpPada(s, tanggal) {
  s = s || {};
  if (String(s.pkp).toLowerCase() !== 'true') return false;
  var mulai = String(s.pkp_mulai || '').slice(0, 10);
  return !mulai || !tanggal || String(tanggal).slice(0, 10) >= mulai;
}

/** Tarif TER PPh 21 untuk bruto sebulan. */
function _pjTarifTer(bruto, status) {
  var t = PJ_TER[PJ_KATEGORI_TER[_pjStatusSah(status)]], b = _pjAngka(bruto);
  for (var i = 0; i < t.length; i++) if (t[i][0] === null || b <= t[i][0]) return t[i][1];
  return t[t.length - 1][1];
}
/** PPh 21 bulan biasa (Januari sampai November): bruto sebulan × TER. */
function _pjPph21Bulan(bruto, status) {
  var b = Math.max(0, Math.round(_pjAngka(bruto))), t = _pjTarifTer(b, status);
  return { tarif: t, pph: Math.round(b * t / 100), ket: _pjPersen(t) + '% × ' + _pjRibuan(b) };
}
/**
 * PPh 21 bulan terakhir (Desember atau bulan terakhir bekerja).
 * o: { brutoSetahun, bulan (jumlah bulan bekerja), status, sudahDipotong }. pph boleh minus (lebih potong).
 */
function _pjPph21Akhir(o) {
  o = o || {};
  var bruto = Math.max(0, Math.round(_pjAngka(o.brutoSetahun))), bulan = Math.min(12, Math.max(1, Math.round(_pjAngka(o.bulan)) || 12));
  var st = _pjStatusSah(o.status), bj = Math.min(Math.round(bruto * 0.05), 500000 * bulan), bebas = _pjPtkp(st);
  var pk = Math.max(0, Math.floor((bruto - bj - bebas) / 1000) * 1000), h = _pjPasal17(pk), sudah = Math.round(_pjAngka(o.sudahDipotong));
  return { biayaJabatan: bj, ptkp: bebas, pkp: pk, setahun: h.pajak, lapis: h.lapis, sudah: sudah, pph: h.pajak - sudah };
}

var PAJAK = {
  BENTUK: PJ_BENTUK, NAMA_BENTUK: PJ_NAMA_BENTUK, CARA: PJ_CARA, NAMA_CARA: PJ_NAMA_CARA, STATUS_PTKP: PJ_STATUS_PTKP, KET_PTKP: PJ_KET_PTKP, BATAS_OMZET_FINAL: PJ_BATAS_OMZET_FINAL,
  ribuan: _pjRibuan, persen: _pjPersen, statusSah: _pjStatusSah, bentukSah: _pjBentukSah, ptkp: _pjPtkp, pasal17: _pjPasal17, bolehFinal: _pjBolehFinal, pphUsaha: _pjPphUsaha, ppn: _pjPpn, pkpPada: _pjPkpPada, tarifTer: _pjTarifTer, pph21Bulan: _pjPph21Bulan, pph21Akhir: _pjPph21Akhir
};
/* INTI-PAJAK-SELESAI */

/**
 * PPN satu nota. `o` (PAKET 461, semua opsional): { termasuk, nettoBebas }.
 *   termasuk   = harga jual sudah memuat PPN: PPN dihitung dari DALAM harga dan total tidak bertambah;
 *   nettoBebas = bagian netto dari kategori yang PPN-nya sudah dipungut distributor (tidak dihitung lagi).
 * Tanpa `o`, hasilnya sama persis dengan sebelum Paket 461.
 */
function hitungPpnNota(netto, pkp, tarif, o) {
  if (!pkp) return 0;
  const kena = Math.max(0, netto - Math.max(0, Number(o && o.nettoBebas) || 0));
  return PAJAK.ppn(kena, tarif, !!(o && o.termasuk));
}
/** Nota yang PPN-nya di dalam harga: total lebih dekat ke netto daripada ke netto + PPN (sama dengan server). */
function ppnDiDalamNota(n) {
  const ppn = Number(n && n.ppn) || 0, total = Number(n && n.total) || 0;
  if (!(ppn > 0)) return false;
  if (n.ppn_termasuk === true) return true;
  const netto = n.netto !== undefined ? Number(n.netto)
    : (Number(n.subtotal !== undefined ? n.subtotal : n.bruto) || 0) - (Number(n.diskon_item) || 0) - (Number(n.diskon_nota) || 0) - (n.diskon_item === undefined ? Number(n.diskon) || 0 : 0);
  return Math.abs(total - netto) < Math.abs(total - (netto + ppn));
}

async function nomorNotaBerikutnya(prefixCabang, kodePerangkat, seri) {
  const d = new Date();
  const ym = String(d.getFullYear()).slice(-2) + String(d.getMonth() + 1).padStart(2, '0');
  /* PAKET 13.11: kiriman internal memakai SERI sendiri (penghitung terpisah), bukan nomor nota. */
  const kunci = 'urut_' + (seri ? seri + '_' : '') + ym;
  let cadangan = 0;
  try { cadangan = Number(localStorage.getItem(kunci)) || 0; } catch (e) { cadangan = 0; }
  // Dinaikkan dalam satu transaksi — lihat DB.naikkan(). Pola baca-lalu-tulis
  // yang lama bisa menghasilkan dua nota bernomor sama dari dua tab sekaligus.
  const urut = await DB.naikkan(kunci, cadangan);
  try {
    if (urut > (Number(localStorage.getItem(kunci)) || 0)) localStorage.setItem(kunci, String(urut));
  } catch (e) { /* localStorage diblokir — IndexedDB tetap sumbernya */ }
  return `${prefixCabang}-${kodePerangkat}/${ym}/${String(urut).padStart(5, '0')}`;
}

/* ==================== KOLOM ANGKA ====================
 *
 * Dua keluhan pemakai yang sebenarnya satu perkara:
 *
 *   1. Kolom yang sudah berisi `0` memaksa kasir menggeser kursor dan menghapus
 *      dulu sebelum bisa mengetik — tiga sentuhan untuk satu angka, puluhan kali
 *      sehari.
 *   2. `1500000` tidak terbaca. Satu nol lebih atau kurang tidak kelihatan
 *      sampai notanya tercetak.
 *
 * Jawaban no.1: isi kolom DIPILIH otomatis saat difokus, jadi ketikan pertama
 * langsung menimpanya. Berlaku untuk semua kolom angka, termasuk qty.
 *
 * Jawaban no.2: kolom uang bertitik ribuan sambil diketik. Ini menuntut kolomnya
 * `type="text"`, karena `type="number"` MENOLAK '1.000' — nilainya jadi kosong
 * dan angkanya hilang tanpa jejak.
 *
 * ⚠️ BAHAYA yang menentukan seluruh bentuk kode di bawah:
 * `Number('1.000')` bukan galat dan bukan NaN — hasilnya **1**. Satu pembaca
 * yang terlewat mengubah Rp 1.000.000 jadi Rp 1, diam-diam. Karena itu ada SATU
 * pengurai bersama (`angkaDari`), pengurainya dipasang di titik PENGUMPULAN
 * (`angka()` dan `kumpulkanAnak()` di admin.js) bukan di tiap pemakai, dan ada
 * uji bagian AS yang mendaftar setiap kolom uang satu per satu.
 *
 * Rupiah di aplikasi ini selalu bilangan bulat — tidak ada sen. Itu sebabnya
 * membuang semua titik aman di sini, dan TIDAK aman untuk `poin_satuan` yang
 * berlangkah 0,5. Pemilahannya lewat class `uang`, bukan menyapu semua kolom.
 */

/* ==================== URUTAN ====================
 *
 * Satu pembanding untuk seluruh aplikasi. Dilaporkan dari lapangan 28 Agu 2026:
 * dropdown dan tabel keluar dengan urutan baris sheet — yaitu urutan orang itu
 * diketik bertahun-tahun lalu, yang bagi pemakainya sama saja dengan acak.
 * Dengan 382 produk, mencari satu nama berarti membaca seluruh daftar.
 *
 * `numeric: true` bukan hiasan. Tanpanya urutan teks murni menghasilkan
 *
 *     Samsung A10 · Samsung A15 · Samsung A2 · Samsung A26 · Samsung A3
 *
 * karena dibandingkan karakter demi karakter. Katalog ini hampir seluruhnya
 * bernama "merek + angka", jadi tanpa perbandingan angka, mengurutkannya nyaris
 * tidak menolong siapa pun. Dengan `numeric`:
 *
 *     Samsung A2 · Samsung A3 · Samsung A10 · Samsung A15 · Samsung A26
 *
 * `sensitivity: 'base'` membuat besar-kecil huruf tidak memisahkan "iPhone"
 * dari "IPHONE" — katalog hasil migrasi memuat keduanya.
 */
const _KOLATOR = (typeof Intl !== 'undefined' && Intl.Collator)
  ? new Intl.Collator('id', { sensitivity: 'base', numeric: true })
  : null;

/** Bandingkan dua teks seperti manusia membacanya. Dipakai dropdown & tabel. */

/**
 * Baris skeleton — SATU pembuat untuk semua layar (ADR-0606, Paket 3 butir 3.3; dulu delapan salinan
 * yang hampir sama di admin.js, app.js, dan pos.js). `lebar` = daftar lebar yang diulang (bawaan
 * 90/72/84/66 %); `tinggiPx` (pilihan) = keping tinggi seukuran isinya (grafik kunjungan).
 */
function rangkaBaris(n, lebar, tinggiPx) {
  const l = lebar && lebar.length ? lebar : ['90%', '72%', '84%', '66%'];
  const gaya = (w) => tinggiPx ? ' tinggi" style="width:' + w + ';height:' + tinggiPx + 'px' : '" style="width:' + w;
  /* Pita kedua (rangka-ket) hanya tampil di HP: baris tabel di sana dua tingkat — judul + angka,
     lalu keterangan (Paket 5 butir 5.1). Tablet/PC tetap satu pita. */
  return Array.from({ length: n }, (_, i) =>
    '<div class="rangka-baris"><span class="rangka' + gaya(l[i % l.length]) + '"></span>' +
    (tinggiPx ? '' : '<span class="rangka rangka-ket"></span>') + '</div>').join('');
}

/* ==================== RANGKA MENIRU BENTUK ASLI (bagian 262) ====================
   Pemilik 25 Sep 2026: "betulkan juga skeleton loadernya, ada yang tidak sesuai
   dengan tampilan aslinya. sisir semua layar". Diukur di 28 layar: rangka umum
   (satu bar + satu daftar) membuat isinya MELOMPAT 80–1.040 px saat data tiba;
   kotak ringkasan & jumlah kartu tidak pernah ditiru. Pilihan pemilik: tiru
   bentuk ASLI — tiap kali layar selesai tergambar, bentuk tingkat atasnya
   (kartu, petak ringkasan, tinggi) diingat per perangkat & kelas lebar
   (HP/tablet/PC); pemuatan berikutnya menggambar rangka dari bentuk itu.
   Pembukaan pertama memakai rangka umum pemanggilnya. Penyimpanan yang gagal
   = rangka umum, bukan galat.

   SILUET (bagian 405). Pemilik 15 Okt 2026: "skeleton loader yang dinamis
   mengikuti layar yang terbaru". Sampai di sini yang diingat hanya blok
   teratas; isi kartunya tetap garis seragam, jadi judul, kolom tabel, tombol,
   dan kartu HP berlabel tetap "muncul tiba-tiba". Kini setiap teks, kotak
   isian, tombol, ikon, bingkai, dan garis yang terlihat di layar terakhir
   ikut direkam (kiri & lebar dalam permil lebar blok, atas & tinggi px) dan
   digambar di tempatnya. Dibatasi MAKS_KEPING per wadah dan ±1,5 tinggi
   layar, supaya Produk ratusan baris tetap ringan disimpan & diukur. */
const Rangka = (() => {
  /* Kuncinya membawa VERSI aplikasi (bagian 438, pilihan pemilik "A"): bentuk
     yang direkam versi lama tidak pernah dipakai sesudah rilis — pembukaan
     pertama sesudah rilis memakai rangka UMUM pemanggilnya, lalu bentuk baru
     direkam lagi. Bentuk lama yang jelas salah (mis. Kas sebelum jendela tab)
     lebih menipu daripada rangka umum. Simpanan versi lama dibersihkan sekali. */
  const KUNCI = 'possk_rangka_v5:' + ((typeof CONFIG !== 'undefined' && CONFIG && CONFIG.VERSI) || ''), MAKS = 60, MAKS_KEPING = 320;
  try {
    Object.keys(localStorage).filter((k) => /^possk_rangka_/.test(k) && k !== KUNCI).forEach((k) => localStorage.removeItem(k));
  } catch (e) { /* diblokir: biarkan */ }
  const kelasLebar = () => (window.innerWidth < 620 ? 'hp' : window.innerWidth < 1024 ? 'tab' : 'pc');
  /* Siluet diingat per TAB, bukan per wadah (ADR-0606, Paket 3 butir 3.3): satu wadah dipakai
     beberapa tab (Laporan, Laporan Keuangan, Audit, Kas, Stok…), dan siluet tab sebelumnya yang
     dipajang untuk tab lain adalah "berantakan" yang dilihat pemilik. Tab dikenali dari tombol
     ber-atribut data-tab… yang bertanda .aktif (atau aria-selected) di layar aktif — KECUALI tab di
     dalam wadah itu sendiri: saat memuat bilah tabnya belum tergambar, saat merekam sudah, dan kunci
     yang berbeda di dua saat itu tidak pernah cocok. */
  const tabAktif = (w) => {
    const l = document.querySelector('.layar.aktif');
    if (!l) return '';
    const out = [];
    l.querySelectorAll('button.aktif, [role="tab"][aria-selected="true"]').forEach((b) => {
      if (w && w.contains(b)) return;
      for (const a of b.attributes) if (/^data-tab/.test(a.name)) { out.push(a.name.replace(/^data-tab-?/, '') + '=' + a.value); break; }
    });
    return out.join(',');
  };
  /* Pop-up (tanpaLayar, bagian 470) sama bentuknya dari layar mana pun ia dibuka. */
  const kunci = (nama, tanpaLayar, w) => (tanpaLayar ? '' : (document.querySelector('.layar.aktif')?.id || '') + '~' + tabAktif(w)) + '|' + nama + '|' + kelasLebar();
  const baca = () => { try { return JSON.parse(localStorage.getItem(KUNCI) || '{}'); } catch (e) { return {}; } };
  const tulis = (k, b) => {
    try {
      const s = baca(); s[k] = { b, t: Date.now() };
      const ks = Object.keys(s);
      if (ks.length > MAKS) ks.sort((x, y) => s[x].t - s[y].t).slice(0, ks.length - MAKS).forEach((x) => delete s[x]);
      localStorage.setItem(KUNCI, JSON.stringify(s));
    } catch (e) { /* penuh/diblokir: tetap rangka umum */ }
  };
  const garis = (n) => rangkaBaris(n);
  const nGaris = (h) => Math.max(1, Math.min(14, Math.round((h - 36) / 30)));
  /**
   * Rangka dari bentuk yang diingat. Tiap blok dibingkai setinggi JARAK ke blok
   * berikutnya (sudah memuat margin, termasuk margin yang saling tumpang), dan
   * bloknya sendiri bermargin 0 — jadi posisi setiap blok persis seperti aslinya.
   */
  /** Satu keping siluet: [jenis, kiri‰, atas px, lebar‰, tinggi px, radius px].
   *  Teks digambar sebagai pita setinggi ±60% barisnya, di tengah barisnya. */
  function keping(x) {
    const kiri = 'left:' + x[1] / 10 + '%;width:' + x[3] / 10 + '%;';
    const kotak = kiri + 'top:' + x[2] + 'px;height:' + x[4] + 'px;border-radius:' + (x[5] || 0) + 'px';
    switch (x[0]) {
      case 'T': {
        const t = Math.max(6, Math.min(16, Math.round(x[4] * 0.6)));
        return '<span class="rangka rs rs-t" style="' + kiri + 'top:' + (x[2] + Math.round((x[4] - t) / 2)) + 'px;height:' + t + 'px"></span>';
      }
      case 'F': return '<span class="rs rs-f" style="' + kotak + '"></span>';
      case 'f': return '<span class="rs rs-f halus" style="' + kotak + '"></span>';
      case 'K': return '<span class="rs rs-k" style="' + kotak + '"></span>';
      case 'G': return '<span class="rs rs-g" style="' + kiri + 'top:' + x[2] + 'px"></span>';
      case 'L': return '<span class="rs rs-l" style="' + kotak + '"></span>';
      case 'C': return '<span class="rs rs-c" style="' + kotak + '"></span>';
      default:  return '<span class="rangka rs" style="' + kotak + '"></span>';
    }
  }
  function gambar(bt) {
    const b = bt.b || [];
    const isi = b.map((x, i) => {
      let dalam;
      if (x.s && x.s.length) {
        dalam = '<div class="siluet" aria-busy="true" aria-label="Memuat" style="height:' + x.h + 'px">' + x.s.map(keping).join('') + '</div>';
      } else if (x.j === 'P') {
        dalam = `<div class="${x.c}" aria-busy="true" style="height:${x.h}px;margin:0;overflow:hidden">${Array.from({ length: x.n }, () =>
          `<div class="${x.cc}"><span class="rangka" style="width:60%"></span><div style="margin-top:8px"><span class="rangka tinggi" style="width:80%"></span></div></div>`).join('')}</div>`;
      } else if (x.j === 'K') {
        dalam = `<div class="kartu" aria-busy="true" aria-label="Memuat" style="height:${x.h}px;margin:0;overflow:hidden">${garis(nGaris(x.h))}</div>`;
      } else {
        dalam = `<div aria-busy="true" style="height:${x.h}px;overflow:hidden">${x.h >= 60 ? garis(nGaris(x.h + 24)) : ''}</div>`;
      }
      /* Margin TEPI blok pertama & terakhir dipasang lagi di bingkainya: di
         tampilan asli margin itu bertumpuk dengan elemen di luar wadah, dan
         tanpa itu seluruh layar di bawahnya bergeser selebar margin. */
      const tepi = (i === 0 && x.mt ? `margin-top:${x.mt}px;` : '') + (i === b.length - 1 && x.mb ? `margin-bottom:${x.mb}px;` : '') +
        (x.kw ? `margin-left:${x.kl / 10}%;margin-right:${x.kw > 1000 ? (1000 - x.kl - x.kw) / 10 + '%' : 'auto'};width:${x.kw / 10}%;flex:0 0 ${x.kw / 10}%;max-width:${x.kw / 10}%;` : '');
      return `<div style="height:${i === b.length - 1 ? x.h : Math.max(0, x.langkah)}px;${tepi}">${dalam}</div>`;
    }).join('');
    return isi;
  }
  const jelas = (c) => !!c && c !== 'transparent' && !/^rgba\([^)]*,\s*0\)$/.test(c);
  /** Latar efektif induk terdekat yang berwarna — pembanding "latar ini berbeda". */
  const latarInduk = (e) => {
    for (let p = e.parentElement; p; p = p.parentElement) { const c = getComputedStyle(p).backgroundColor; if (jelas(c)) return c; }
    return '';
  };
  let _kanvas = null;
  /** Teks ::before (label kartu HP lewat attr(data-l)) tidak punya simpul teks
   *  untuk diukur, jadi lebarnya dihitung dari hurufnya, letaknya dari gayanya. */
  function labelSemu(e, r, g) {
    const ps = getComputedStyle(e, '::before');
    const c = ps.content;
    if (!c || c === 'none' || c === 'normal' || ps.display === 'none') return null;
    const a = c.match(/^attr\(([\w-]+)\)$/);
    const teks = (a ? e.getAttribute(a[1]) || '' : c.replace(/^["']|["']$/g, '')).trim();
    if (!teks) return null;
    if (!_kanvas) _kanvas = document.createElement('canvas').getContext('2d');
    _kanvas.font = ps.font || (ps.fontWeight + ' ' + ps.fontSize + ' ' + ps.fontFamily);
    const ukHuruf = parseFloat(ps.fontSize) || 12;
    let lb = _kanvas.measureText(teks).width;
    const batas = parseFloat(ps.width);
    if (ps.position === 'absolute' && /px$/.test(ps.width) && batas > 0) lb = Math.min(lb, batas);
    const kiri = ps.position === 'absolute' ? r.left + (parseFloat(ps.left) || 0) : r.left + (parseFloat(g.paddingLeft) || 0) + (parseFloat(g.borderLeftWidth) || 0);
    const atas = ps.position === 'absolute' ? r.top + (parseFloat(ps.top) || 0) : r.top + (parseFloat(g.paddingTop) || 0) + (parseFloat(g.borderTopWidth) || 0);
    const tinggi = parseFloat(ps.lineHeight) || ukHuruf * 1.4;
    return { left: kiri, top: atas, width: lb, height: tinggi, right: kiri + lb, bottom: atas + tinggi };
  }
  const BINGKAI_KUAT = '.kartu, .mini, .petak > *, .petak-mini > *';
  /**
   * Siluet satu blok: keping-keping yang terlihat, relatif terhadap blok `rb`.
   * `ang.n` = sisa jatah keping untuk seluruh wadah; `batasY` = batas bawah
   * (koordinat layar) yang masih direkam.
   */
  function siluet(blok, rb, ang, batasY) {
    const out = [], garisan = [];
    const lebar = rb.width || 1;
    const permil = (v) => Math.round(v / lebar * 1000);
    const taruh = (j, r, rad) => {
      if (ang.n <= 0 || r.width < 2 || r.height < 2) return;
      if (r.top > batasY || r.bottom <= rb.top || r.top >= rb.bottom || r.left >= rb.right || r.right <= rb.left) return;
      const kiri = Math.max(0, permil(r.left - rb.left));
      const lb = Math.min(1000 - kiri, permil(r.width));
      if (lb < 1) return;
      out.push([j, kiri, Math.round(r.top - rb.top), lb, Math.round(r.height), Math.round(Math.min(rad || 0, r.height / 2))]);
      ang.n--;
    };
    /* PAKET 450.4: teks yang dipotong "…" punya kotak sepanjang teks ASLINYA (getClientRects tidak tahu soal
       overflow), jadi batangnya dulu menembus tepi kartu. Kotak teks dipotong pada induk-induknya yang
       ber-overflow selain visible; bagian yang tidak terlihat tidak direkam. */
    const iris = (a, b) => {
      if (!b) return a;
      const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top), right = Math.min(a.right, b.right), bottom = Math.min(a.bottom, b.bottom);
      return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    };
    const jalan = (e, klipInduk) => {
      if (ang.n <= 0) return;
      const r = e.getBoundingClientRect();
      if (r.top > batasY) return;
      const g = getComputedStyle(e);
      if (g.display === 'none' || g.visibility === 'hidden' || Number(g.opacity) === 0) return;
      const klip = (g.overflowX !== 'visible' || g.overflowY !== 'visible') && g.display !== 'inline' ? iris(r, klipInduk) : klipInduk;
      /* Disembunyikan dari mata tapi tetap di HTML (kepala tabel kartu HP):
         teks di dalamnya tetap punya kotak, jadi harus dilewati di sini. */
      if ((g.clip && g.clip !== 'auto') || (g.clipPath && g.clipPath !== 'none')) return;
      const tag = e.tagName.toUpperCase();
      const rad = parseFloat(g.borderTopLeftRadius) || 0;
      if (tag === 'SVG' || tag === 'IMG' || tag === 'CANVAS' || tag === 'VIDEO') { taruh('I', r, rad || 4); return; }
      if (tag === 'INPUT' && e.type === 'hidden') return;
      if (tag === 'INPUT' && /^(checkbox|radio)$/.test(e.type)) { taruh('I', r, e.type === 'radio' ? 99 : 3); return; }
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') { taruh('K', r, rad); return; }
      const sisi = ['Top', 'Right', 'Bottom', 'Left'].map((k) => (parseFloat(g['border' + k + 'Width']) || 0) >= 1 && jelas(g['border' + k + 'Color']));
      const latar = jelas(g.backgroundColor);
      if ((tag === 'BUTTON' || e.classList.contains('tombol')) && (latar || sisi.every(Boolean))) { taruh('B', r, rad); return; }
      if (e.classList.contains('lencana')) { taruh('B', r, rad); return; }
      if (sisi.every(Boolean)) taruh(e.matches(BINGKAI_KUAT) ? 'F' : 'f', r, rad);
      else {
        /* LATAR BERWARNA tanpa bingkai (bagian 438): jalur & badan jendela tab,
           kepala tabel, kepala Konsolidasi — dulu tidak terekam, jadi rangka
           layar bertab kehilangan bingkainya. Hanya bila warnanya berbeda dari
           latar induknya; digambar SEBELUM isinya (urutan jalan = urutan cat). */
        /* KARTU (ADR-0606): sejak bagian 527 tepinya tembus pandang, jadi ia sampai di sini — dan
           .rs-l bercat --panel-2, SAMA dengan badan jendela tab di tema gelap: kartunya lenyap dari
           rangka. Kartu direkam 'C', dicat warna kartu (--panel). */
        if (latar && r.width >= 24 && r.height >= 12 && g.backgroundColor !== latarInduk(e)) taruh(e.classList.contains('kartu') ? 'C' : 'L', r, rad);
        if (sisi[0]) garisan.push([r.left, r.top, r.width]);
        if (sisi[2]) garisan.push([r.left, r.bottom - 1, r.width]);
      }
      const semu = labelSemu(e, r, g);
      if (semu) taruh('T', iris(semu, klip), 4);
      for (const n of e.childNodes) {
        if (n.nodeType === 3) {
          if (!n.nodeValue.trim()) continue;
          const rg = document.createRange(); rg.selectNodeContents(n);
          for (const t of rg.getClientRects()) taruh('T', iris(t, klip), 4);
        } else if (n.nodeType === 1) jalan(n, klip);
      }
    };
    jalan(blok, null);
    /* Garis tabel datang per SEL — digabung per tinggi supaya satu baris tabel
       jadi satu garis, bukan dua belas keping. */
    garisan.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const gabung = [];
    for (const x of garisan) {
      const l = gabung[gabung.length - 1];
      if (l && Math.abs(l[1] - x[1]) <= 1 && x[0] <= l[0] + l[2] + 2) l[2] = Math.max(l[2], x[0] + x[2] - l[0]);
      else gabung.push(x.slice());
    }
    for (const x of gabung) taruh('G', { left: x[0], top: x[1], width: x[2], height: 2, right: x[0] + x[2], bottom: x[1] + 2 }, 0);
    return out;
  }
  /** Bentuk tingkat atas sebuah wadah yang sudah berisi data: tinggi tiap blok
   *  dan jarak dari puncaknya ke puncak blok berikutnya (atau ke dasar wadah),
   *  ditambah siluet isinya (bagian 405). */
  function ukur(w) {
    /* Wadah kartu kerja (Paket 20, ADR-0686) ber-display: contents — tanpa kotak sendiri. Ukurannya
       dibaca dari kotak terdekat (.kartu-kerja), bloknya = keturunan berkotak yang ber-order isi (≥ 9);
       saringan, bar, dan keterangan (order < 9) bukan isi wadah dan hilang saat rangka terpasang. */
    const lebur = isiLebur(w), kotak = lebur ? kotakWadah(w) : w;
    const g = getComputedStyle(kotak), rw = kotak.getBoundingClientRect();
    const ang = { n: MAKS_KEPING };
    const el = (lebur ? blokLebur(w) : [...w.children].filter((e) => e.offsetParent !== null)).slice(0, 30);
    const r = el.map((e) => e.getBoundingClientRect());
    const batasY = (lebur && r.length ? r[0].top : rw.top) + Math.max(900, window.innerHeight * 1.5);
    const dasar = rw.bottom - (parseFloat(g.paddingBottom) || 0) - (parseFloat(g.borderBottomWidth) || 0);
    /* Antarbaris flex kartu kerja: rangka digambar sebagai butir flex juga, jadi celahnya ditambahkan lagi. */
    const celah = lebur ? (parseFloat(g.rowGap) || 0) : 0;
    /* Ruang di atas blok pertama yang ikut hilang bersama keterangan isi wadah (order < 9): jarak dari dasar
       butir kartu kerja yang TETAP ada (di luar wadah) ke blok pertama — dipasang sebagai margin atasnya. */
    let lead = 0;
    if (lebur && r.length) {
      let dasarLuar = -Infinity;
      const jalan = (p) => { for (const e of p.children) {
        if (e === w) continue;
        if (getComputedStyle(e).display === 'contents') jalan(e);
        else if (e.offsetParent !== null) {
          /* Margin bawah butir luar itu TETAP ada selama rangka terpasang (PAKET 450.3: kotak cari Nomor bahan
             bermargin 8 px) — bukan ruang yang hilang, jadi tidak ikut dipasang lagi sebagai margin blok pertama. */
          const kotakLuar = e.getBoundingClientRect();
          if (kotakLuar.bottom <= r[0].top + 1) dasarLuar = Math.max(dasarLuar, kotakLuar.bottom + (parseFloat(getComputedStyle(e).marginBottom) || 0));
        }
      } };
      jalan(kotak);
      if (dasarLuar > -Infinity) lead = Math.max(0, Math.round(r[0].top - celah - dasarLuar));
    }
    /* Blok yang LEBIH SEMPIT dari wadahnya (kartu Laba Rugi, ADR-0606) diingat kiri & lebarnya (permil isi
       wadah). Tanpa ini ia digambar selebar wadah, dan keping di dalamnya ikut melar. */
    const kiri0 = rw.left + (parseFloat(g.paddingLeft) || 0) + (parseFloat(g.borderLeftWidth) || 0);
    const isiW = Math.max(1, kotak.clientWidth - (parseFloat(g.paddingLeft) || 0) - (parseFloat(g.paddingRight) || 0));
    const b = el.map((e, i) => {
      const h = Math.min(6000, Math.round(r[i].height));
      const langkah = Math.round((i + 1 < el.length ? r[i + 1].top - celah : dasar) - r[i].top);
      const gs = getComputedStyle(e);
      const mt = i === 0 ? (lebur ? lead : Math.round(parseFloat(gs.marginTop) || 0)) : 0;
      const mb = i === el.length - 1 ? Math.round(parseFloat(gs.marginBottom) || 0) : 0;
      const s = siluet(e, r[i], ang, batasY);
      if (e.matches('.petak-mini, .petak')) {
        return { j: 'P', h, langkah, mt, mb, s, n: Math.min(12, e.children.length), c: e.className, cc: (e.children[0] && e.children[0].className) || '' };
      }
      const o = { j: e.classList.contains('kartu') ? 'K' : 'L', h, langkah, mt, mb, s };
      const kw = Math.round(r[i].width / isiW * 1000);
      /* Lebur: tabel menjorok ke tepi kartu kerja (margin negatif) — kirinya boleh sedikit minus, dan lebarnya boleh
         melewati isi kartu (tabel laporan PAKET 476, 16 px di tiap sisi). */
      if (kw < 985 || (lebur && kw > 1010)) { o.kw = kw; o.kl = Math.max(lebur ? -50 : 0, Math.round((r[i].left - kiri0) / isiW * 1000)); }
      return o;
    });
    return { b };
  }
  /**
   * Pasang rangka di `w`: bentuk yang diingat untuk (layar, nama, lebar), atau
   * `umum` (html rangka lama). Lalu rekam bentuk ASLI tiap kali isinya tenang —
   * tanpa rangka tersisa, bukan kotak galat, layar & lebar yang sama — selama
   * 15 dtk (sebagian layar menggambar bagiannya menyusul).
   *
   * opsi (bagian 470), untuk pop-up yang isinya diubah TANGAN orang sesudah
   * datang (form Koreksi, kartu daftar koreksi): `sekali` = berhenti merekam
   * begitu bentuk pertama tersimpan — yang ditambah orang sesudahnya bukan
   * bentuk laporannya; `tanpaLayar` = kunci tanpa id layar aktif.
   */
  /** Wadah tanpa kotak sendiri (display: contents, kartu kerja Paket 20). */
  function isiLebur(w) { return getComputedStyle(w).display === 'contents'; }
  function kotakWadah(w) { let e = w; while (e && getComputedStyle(e).display === 'contents') e = e.parentElement; return e || w; }
  /** Blok isi wadah lebur: keturunan berkotak (menembus display: contents) yang ber-order ≥ 9, urut letak. */
  function blokLebur(w) {
    const out = [];
    const jalan = (p) => { for (const e of p.children) {
      if (getComputedStyle(e).display === 'contents') jalan(e);
      else if (e.offsetParent !== null && (parseInt(getComputedStyle(e).order, 10) || 0) >= 9) out.push(e);
    } };
    jalan(w);
    return out.map((e) => [e, e.getBoundingClientRect()]).sort((a, b) => a[1].top - b[1].top || a[1].left - b[1].left).map((x) => x[0]);
  }
  /** Wadah tampak: kotaknya sendiri, atau (lebur) ada blok isinya yang tampak. */
  function tampakWadah(w) { return w.offsetParent !== null || (isiLebur(w) && blokLebur(w).length > 0); }
  function pasang(w, umum, nama, opsi) {
    if (!w) return;
    const o = opsi || {};
    const k = kunci(nama || w.id || '', o.tanpaLayar, w);
    w.dataset.rangka = nama || w.id || '';   // penanda wadah berangka (dibaca uji-rangka)
    const s = baca()[k];
    w.innerHTML = s && s.b && s.b.b && s.b.b.length ? gambar(s.b) : umum;
    if (w._rekamRangka) w._rekamRangka.disconnect();
    let t = null;
    const selesai = Date.now() + 15000;
    const obs = new MutationObserver((ms) => {
      /* Bagian yang BERGERAK TERUS (gambar toko Dashboard, PAKET 456: orang, kendaraan, hujan ditambah dan dibuang
         beberapa kali per detik) tidak ikut menunda rekaman. Tanpa ini jeda 350 ms tidak pernah tercapai, bentuk
         yang diingat berhenti di keadaan setengah terisi, dan pemuatan berikutnya melompat (uji-rangka, 25 Des 2026). */
      if (ms.every((m) => m.target.nodeType === 1 && m.target.closest('[data-rangka-abai]'))) return;
      clearTimeout(t);
      if (Date.now() > selesai) { obs.disconnect(); w._rekamRangka = null; return; }
      t = setTimeout(() => {
        if (w.querySelector('.rangka, [aria-busy="true"]')) return;
        if (!w.isConnected || !tampakWadah(w) || kunci(nama || w.id || '', o.tanpaLayar, w) !== k) return;
        if (w.querySelector(':scope > .pesan.galat')) return;
        const b = ukur(w);
        if (!b.b.length) return;
        tulis(k, b);
        if (o.sekali) { obs.disconnect(); w._rekamRangka = null; }
      }, 350);
    });
    obs.observe(w, { childList: true, subtree: true });
    w._rekamRangka = obs;
  }
  /**
   * Rekam bentuk `w` yang SUDAH berisi (ADR-0606, Paket 3 butir 3.3). Untuk pop-up dokumen: isinya
   * digambar ulang utuh (wadah rangkanya ikut diganti), jadi pengamat pasang() tidak menyaksikan
   * kedatangannya. Syaratnya sama dengan rekaman pasang(): tanpa rangka tersisa, bukan kotak galat.
   */
  function ingat(w, nama, opsi) {
    if (!w) return;
    const o = opsi || {};
    const k = kunci(nama, o.tanpaLayar, w);
    setTimeout(() => {
      if (!w.isConnected || !tampakWadah(w) || kunci(nama, o.tanpaLayar, w) !== k) return;
      if (w.querySelector('.rangka, [aria-busy="true"]') || w.querySelector(':scope > .pesan.galat')) return;
      const b = ukur(w);
      if (b.b.length) tulis(k, b);
    }, 350);
  }
  return { pasang, ingat, gambar, ukur, KUNCI };
})();

/** Mode lihat (bagian 257): peran yang mengawasi tanpa berjualan (Owner &
 *  Head Admin). Layar penjual terbuka, yang menyimpan dikunci — dan servernya
 *  menolak juga (wajibBerjualan), jadi ini bukan satu-satunya pagar. Di pos.js
 *  karena app.js (Kasir, Shift) dan admin.js (Shift pulsa) sama-sama memakainya. */
function modeLihat() { return !!(typeof APP_STATE !== 'undefined' && APP_STATE.flag && APP_STATE.flag.mode_lihat); }

/**
 * Nama orang di layar (bagian 22, 483): NAMA yang tampil, kodenya diredupkan di
 * belakangnya; tanpa nama = kodenya; tanpa keduanya = "—". Memulangkan HTML.
 * Kertas (A4) memakai namanya saja, bukan penolong ini.
 */
function orangTampil(nama, id) {
  const n = String(nama || ''), k = String(id || '');
  if (!n && !k) return '—';
  return esc(n || k) + (n && k && n !== k ? ' <span class="kode-redup">' + esc(k) + '</span>' : '');
}

/* ---------- Avatar petugas (bagian 552) ----------
   Foto bila diisi, siluet netral bila kosong — sama untuk semua orang. Fotonya ditarik SEKALI per
   pemuatan halaman, di latar, dan hanya disimpan di memori (bukan di perangkat). */
let _fotoPetugas = null, _fotoMilik = '', _fotoMuat = null, _fotoLokal = {}, _karPetugas = {}, _cabPetugas = {}, _cabLokal = {};
/* Gambar orang DIPUSATKAN di kotak 24 (bagian 576): kepala cy 8,5, bahu
   berakhir di y 20,5 — pusat gambar di y 12. Bentuk lama (bahu sampai y 24)
   duduk 2,5 px di bawah tengah lingkaran, dan di kartu gelap, tempat
   lingkarannya hampir tak terlihat, avatar terbaca "tidak sejajar lurus"
   (pemilik 27 Nov 2026, pilihan A). */
/* PAKET 448.1 (pemilik 24 Des 2026: "avatar yang lucu dan warnanya berbeda tiap cabang", "manusia",
   "bedakan cewek cowok"). Delapan karakter; yang berganti per cabang hanya latar {W} dan baju/hijab {G}.
   Warna = cabang ASAL petugas, sama di kedua tema; cabang di luar daftar (dan "semua cabang") abu-abu.
   Keluarganya mengikuti WARNA_CAB_DASH di admin.js (SK02 biru langit, 448.5). */
const WARNA_AVATAR = { SK01: ['#8db600', '#567000'], SK02: ['#22b8f0', '#0b5f8a'], SK03: ['#8a6cf0', '#5a3fc0'],
                       SKG01: ['#e0609f', '#a8326a'], '*': ['#8f959c', '#5b636b'] };
const warnaAvatar = (cab) => WARNA_AVATAR[String(cab || '')] || WARNA_AVATAR['*'];
const KARAKTER_PETUGAS = [
  '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="{W}"/><path d="M3.5 25c0-4.600 3.600-7 8.500-7s8.500 2.400 8.500 7z" fill="{G}"/><path d="M5.300 11C4.500 3 19.500 3 18.700 11v8q-6.700 2-13.400 0z" fill="#2b2220"/><path d="M10.200 15h3.600v3.600q-1.800 1.600-3.600 0z" fill="#f6cda6"/><circle cx="6.500" cy="12.300" r="1.100" fill="#f6cda6"/><circle cx="17.500" cy="12.300" r="1.100" fill="#f6cda6"/><ellipse cx="12" cy="11.800" rx="5.400" ry="5.700" fill="#f6cda6"/><path d="M6.300 11.200C5.500 3.800 18.500 3.800 17.700 11.200 15 10.500 13.500 9.500 12.700 7.800 11.500 9.800 9 11 6.500 11.200z" fill="#2b2220"/><circle cx="9.8" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="14.2" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="8.300" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><circle cx="15.700" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><path d="M10.400 14.500q1.600 1.500 3.200 0" stroke="#1d2226" stroke-width=".8" fill="none" stroke-linecap="round"/></svg>',
  '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="{W}"/><path d="M3.5 25c0-4.600 3.600-7 8.500-7s8.500 2.400 8.500 7z" fill="{G}"/><path d="M10.200 15h3.600v3.600q-1.800 1.600-3.600 0z" fill="#e9b588"/><circle cx="6.500" cy="12.300" r="1.100" fill="#e9b588"/><circle cx="17.500" cy="12.300" r="1.100" fill="#e9b588"/><ellipse cx="12" cy="11.800" rx="5.400" ry="5.700" fill="#e9b588"/><path d="M6.300 11.600C5.200 4 9 3.800 12.500 4c4.500.2 6 3 5.200 7.600-.8-1-1-2-1.200-3-3 .6-6.200.3-8.300-.6-.6 1.200-1.200 2.500-1.900 3.600z" fill="#2b2220"/><circle cx="9.8" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="14.2" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="8.300" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><circle cx="15.700" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><path d="M10.400 14.500q1.600 1.500 3.200 0" stroke="#1d2226" stroke-width=".8" fill="none" stroke-linecap="round"/></svg>',
  '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="{W}"/><path d="M3.5 25c0-4.600 3.600-7 8.500-7s8.500 2.400 8.500 7z" fill="#fff"/><path d="M12 3.600c5 0 7.200 3.700 7.200 8.400 0 3.600.4 5.800 1.300 7.600-2.500 2.200-14.500 2.200-17 0 .9-1.800 1.300-4 1.300-7.600 0-4.700 2.200-8.400 7.200-8.400z" fill="{G}"/><ellipse cx="12" cy="12" rx="4.900" ry="5.300" fill="#f6cda6"/><circle cx="9.8" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="14.2" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="8.300" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><circle cx="15.700" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><path d="M10.400 14.500q1.600 1.500 3.200 0" stroke="#1d2226" stroke-width=".8" fill="none" stroke-linecap="round"/></svg>',
  '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="{W}"/><path d="M3.5 25c0-4.600 3.600-7 8.500-7s8.500 2.400 8.500 7z" fill="{G}"/><path d="M10.200 15h3.600v3.600q-1.800 1.600-3.600 0z" fill="#d99f70"/><circle cx="6.500" cy="12.300" r="1.100" fill="#d99f70"/><circle cx="17.500" cy="12.300" r="1.100" fill="#d99f70"/><ellipse cx="12" cy="11.800" rx="5.400" ry="5.700" fill="#d99f70"/><path d="M6.500 10.800l-.4-3.800 2 .5.300-2.700 2.300 1.300 1.300-2.500 1.700 2.300 2.500-1.300.200 2.800 1.900-.200-.8 3.600c-3-2-8-2-11 0z" fill="#2b2220"/><circle cx="9.8" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="14.2" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="8.300" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><circle cx="15.700" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><path d="M10.400 14.500q1.600 1.500 3.200 0" stroke="#1d2226" stroke-width=".8" fill="none" stroke-linecap="round"/></svg>',
  '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="{W}"/><path d="M3.5 25c0-4.600 3.600-7 8.500-7s8.500 2.400 8.500 7z" fill="{G}"/><circle cx="12" cy="4.200" r="2.500" fill="#5a3a28"/><path d="M10.200 15h3.600v3.600q-1.800 1.600-3.600 0z" fill="#e9b588"/><circle cx="6.500" cy="12.300" r="1.100" fill="#e9b588"/><circle cx="17.500" cy="12.300" r="1.100" fill="#e9b588"/><ellipse cx="12" cy="11.800" rx="5.400" ry="5.700" fill="#e9b588"/><path d="M6.400 11.400C6 4.600 18 4.600 17.600 11.400 16.500 8.600 14.500 7.900 12 7.900s-4.500.7-5.600 3.500z" fill="#5a3a28"/><path d="M8.700 12.500q1.100-1.200 2.200 0M13.100 12.500q1.100-1.200 2.200 0" stroke="#1d2226" stroke-width=".8" fill="none" stroke-linecap="round"/><circle cx="8.300" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><circle cx="15.700" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><path d="M10 14.300h4q-.4 2-2 2t-2-2z" fill="#1d2226"/></svg>',
  '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="{W}"/><path d="M3.5 25c0-4.600 3.600-7 8.500-7s8.500 2.400 8.500 7z" fill="{G}"/><path d="M10.200 15h3.600v3.600q-1.800 1.600-3.600 0z" fill="#f6cda6"/><circle cx="6.500" cy="12.300" r="1.100" fill="#f6cda6"/><circle cx="17.500" cy="12.300" r="1.100" fill="#f6cda6"/><ellipse cx="12" cy="11.800" rx="5.400" ry="5.700" fill="#f6cda6"/><path d="M6.300 11.200C5.400 4.200 10 3.600 12.300 3.800c4.200.2 6.200 3 5.400 7.400-1.200-1.600-1.700-2.400-2-3.400-2 1.600-6 1.500-9.400 3.400z" fill="#5a3a28"/><circle cx="9.8" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="14.2" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="8.300" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><circle cx="15.700" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><path d="M10.400 14.500q1.600 1.500 3.200 0" stroke="#1d2226" stroke-width=".8" fill="none" stroke-linecap="round"/><g fill="none" stroke="#1d2226" stroke-width=".7"><circle cx="9.600" cy="12.300" r="1.900"/><circle cx="14.400" cy="12.300" r="1.900"/><path d="M11.500 12.200h1"/></g></svg>',
  '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="{W}"/><path d="M3.5 25c0-4.600 3.600-7 8.500-7s8.500 2.400 8.500 7z" fill="#fff"/><path d="M12 3.600c5 0 7.200 3.700 7.200 8.400 0 3.600.4 5.800 1.300 7.600-2.500 2.200-14.500 2.200-17 0 .9-1.800 1.300-4 1.300-7.600 0-4.700 2.200-8.400 7.200-8.400z" fill="#2f3350"/><ellipse cx="12" cy="12" rx="4.900" ry="5.300" fill="#e9b588"/><path d="M8.700 12.500q1.100-1.200 2.200 0M13.100 12.500q1.100-1.200 2.200 0" stroke="#1d2226" stroke-width=".8" fill="none" stroke-linecap="round"/><circle cx="8.300" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><circle cx="15.700" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><path d="M10 14.300h4q-.4 2-2 2t-2-2z" fill="#1d2226"/></svg>',
  '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="{W}"/><path d="M3.5 25c0-4.600 3.600-7 8.500-7s8.500 2.400 8.500 7z" fill="{G}"/><path d="M10.200 15h3.600v3.600q-1.800 1.600-3.600 0z" fill="#e9b588"/><circle cx="6.500" cy="12.300" r="1.100" fill="#e9b588"/><circle cx="17.500" cy="12.300" r="1.100" fill="#e9b588"/><ellipse cx="12" cy="11.800" rx="5.400" ry="5.700" fill="#e9b588"/><path d="M6.500 11.400c0-1.500.100-2.500.500-3.400h10c.4.900.500 1.900.500 3.400-.8-.7-1-1.300-1.200-2H7.700c-.2.700-.4 1.300-1.200 2z" fill="#2b2220"/><path d="M6.200 8.700C6.200 2.500 17.800 2.500 17.800 8.700z" fill="{T}"/><path d="M5 8.300h9.500v1.500H5q-1.200-.700 0-1.500z" fill="{T}"/><path d="M5 8.300h9.500v1.500H5q-1.200-.700 0-1.500z" fill="#000" fill-opacity=".28"/><circle cx="9.8" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="14.2" cy="12.3" r="0.85" fill="#1d2226"/><circle cx="8.300" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><circle cx="15.700" cy="14.200" r=".9" fill="#f08a80" opacity=".7"/><path d="M10.400 14.500q1.600 1.500 3.200 0" stroke="#1d2226" stroke-width=".8" fill="none" stroke-linecap="round"/></svg>'
];
/* Nama tiap karakter untuk pembaca layar; urutannya = nomor yang disimpan (kr:1 … kr:8). */
const NAMA_KARAKTER_PETUGAS = ['Perempuan, rambut panjang', 'Laki-laki, rambut pendek', 'Perempuan, berhijab warna cabang',
  'Laki-laki, rambut jabrik', 'Perempuan, rambut dicepol', 'Laki-laki, berkacamata', 'Perempuan, berhijab gelap', 'Laki-laki, bertopi'];
const KELOMPOK_KARAKTER_PETUGAS = [['Laki-laki', [2, 4, 6, 8]], ['Perempuan', [1, 3, 5, 7]]];
const POLA_KARAKTER = /^kr:([1-8])$/;
function gambarKarakter(n, cab) {
  const t = KARAKTER_PETUGAS[Number(n) - 1], w = warnaAvatar(cab);
  /* {T} = topi (PAKET 457.18): warna GELAP cabangnya, bukan putih (pemilik: topi putih terbaca peci haji). Lidahnya
     dua lapis: warna topi + hitam 28 %. */
  return t ? t.split('{T}').join(w[1]).split('{W}').join(w[0]).split('{G}').join(w[1]) : '';
}
const siluetAvatar = (cab) => '<svg viewBox="0 0 24 24"><rect width="24" height="24" fill="' + warnaAvatar(cab)[0] + '"/><circle cx="12" cy="8.5" r="4.1" fill="#fff"/><path d="M5 19.3c0-3.9 3.1-6.5 7-6.5s7 2.6 7 6.5c0 .7-.5 1.2-1.2 1.2H6.2c-.7 0-1.2-.5-1.2-1.2z" fill="#fff"/></svg>';
/** Isi avatar dari NILAI sel foto ('kr:N', base64 JPEG, atau kosong). Urutan: foto, karakter, siluet putih berlatar warna cabang. */
function isiAvatarDari(nilai, cab) {
  const v = String(nilai || ''), m = POLA_KARAKTER.exec(v);
  if (m) return gambarKarakter(m[1], cab);
  return v ? '<img alt="" src="data:image/jpeg;base64,' + esc(v) + '">' : siluetAvatar(cab);
}
/** Nilai avatar petugas yang berlaku sekarang, bentuknya sama dengan sel foto. */
const nilaiAvatarPetugas = (kode) => (_karPetugas[kode] ? 'kr:' + _karPetugas[kode] : ((_fotoPetugas || {})[kode] || ''));
const isiAvatar = (kode) => isiAvatarDari(nilaiAvatarPetugas(kode), _cabPetugas[kode]);
/* Yang baru disimpan di perangkat ini menang atas bacaan server yang berangkat sebelum tulisannya. */
function _terapAvatarLokal() {
  _fotoPetugas = Object.assign({}, _fotoPetugas);
  Object.keys(_fotoLokal).forEach((kd) => {
    const v = String(_fotoLokal[kd] || ''), m = POLA_KARAKTER.exec(v);
    if (m) { _karPetugas[kd] = Number(m[1]); delete _fotoPetugas[kd]; }
    else { delete _karPetugas[kd]; if (v) _fotoPetugas[kd] = v; else delete _fotoPetugas[kd]; }
  });
  Object.assign(_cabPetugas, _cabLokal);
}
function muatFotoPetugas() {
  const u = typeof APP_STATE !== 'undefined' && APP_STATE.user ? String(APP_STATE.user.id_user || '') : '';
  if (_fotoMilik !== u) { _fotoPetugas = null; _fotoMuat = null; _fotoLokal = {}; _karPetugas = {}; _cabPetugas = {}; _cabLokal = {}; _fotoMilik = u; }
  if (_fotoMuat || !u || typeof API === 'undefined' || typeof API.fotoPetugas !== 'function' || !bolehIzin('petugas', 'lihat')) return;
  _fotoMuat = API.fotoPetugas({ latar: true }).then((d) => {
    if (_fotoMilik !== u) return;
    /* Server lama tidak mengirim karakter/cabang: avatarnya foto atau siluet abu-abu, seperti semula. */
    _fotoPetugas = Object.assign({}, d && d.foto); _karPetugas = Object.assign({}, d && d.karakter); _cabPetugas = Object.assign({}, d && d.cabang);
    _terapAvatarLokal();
    document.querySelectorAll('[data-av]').forEach((e) => { e.innerHTML = isiAvatar(e.dataset.av); });
  }).catch(() => { setTimeout(() => { _fotoMuat = null; }, 60000); });   // gagal: siluet tetap, dicoba lagi nanti
}
/** Avatar yang baru disimpan langsung tampil di semua avatar petugas itu. `foto` undefined = tidak diganti;
 *  `cabang` = cabang asal yang baru (penentu warna). */
function gantiFotoPetugas(kode, foto, cabang) {
  if (foto !== undefined) _fotoLokal[kode] = foto;
  if (cabang !== undefined) _cabLokal[kode] = String(cabang || '');
  _terapAvatarLokal();
  document.querySelectorAll('[data-av]').forEach((e) => { if (e.dataset.av === String(kode)) e.innerHTML = isiAvatar(e.dataset.av); });
}
function avatarPetugas(kode, kelas) {
  if (_fotoMilik !== String((APP_STATE.user || {}).id_user || '')) { _fotoPetugas = null; _karPetugas = {}; _cabPetugas = {}; }   // ganti akun: avatar akun lama tidak terlukis
  if (!_fotoMuat || !_fotoPetugas) queueMicrotask(muatFotoPetugas);
  return '<span class="av ' + (kelas || '') + '" aria-hidden="true"' + (kelas === 'besar' ? '' : ' data-av="' + esc(String(kode || '')) + '"') + '>' + isiAvatar(String(kode || '')) + '</span>';
}
/* Avatar AKUN yang sedang masuk, di kartu bawah sidebar (PAKET 475, menggantikan inisial). Hanya akun sendiri, dibaca
   di latar sesudah masuk, disimpan di memori saja. Gagal dibaca = gambar orang polos. */
let _tiketAvatarAkun = 0;
function lukisAvatarAkun(nilai, cabang) {
  const w = document.getElementById('avatarUser');
  if (w) w.innerHTML = isiAvatarDari(nilai, cabang);
}
function muatAvatarAkun() {
  const tiket = ++_tiketAvatarAkun, u = String((APP_STATE.user || {}).id_user || '');
  if (!u || !API.online) return;
  API.avatarAkun({}, { latar: true }).then((d) => {
    /* Ganti akun selagi jawabannya di jalan: avatar akun lama tidak terlukis. */
    if (tiket !== _tiketAvatarAkun || String((APP_STATE.user || {}).id_user || '') !== u || !d || d.id_user !== u) return;
    lukisAvatarAkun(d.nilai, d.cabang);
  }).catch(() => {});
}
/** Nama petugas berikut avatarnya; `isi` = HTML yang sudah aman. */
const orangPetugas = (kode, isi) => '<span class="orang">' + avatarPetugas(kode) + '<span class="orang-isi">' + isi + '</span></span>';

function urutNama(a, b) {
  const x = String(a == null ? '' : a), y = String(b == null ? '' : b);
  return _KOLATOR ? _KOLATOR.compare(x, y) : (x < y ? -1 : x > y ? 1 : 0);
}

/**
 * SALINAN larik yang sudah urut menurut satu kunci.
 *
 * Mengembalikan salinan, tidak mengurutkan di tempat: sebagian daftar yang
 * diurutkan untuk dropdown juga dipegang APP_STATE dan dibaca bagian lain yang
 * mengandalkan urutan aslinya — urutan anggota tim menentukan PERANNYA (lihat
 * `_peranUrutKlaim`). Mengurutkan di tempat akan menukar penjual dan pemasang.
 */
function urutkanOleh(arr, ambil) {
  return (arr || []).slice().sort((a, b) => urutNama(ambil(a), ambil(b)));
}

/* ==================== PEMASANGAN ====================
 *
 * Diminta pemilik 29 Agu 2026, dari praktik lapangan: tempered glass dipasang,
 * casing tidak; dan sebagian petugas bisa menjual tapi tidak bisa memasang.
 *
 * Dua kolom baru menampung kenyataan itu — `produk.butuh_pasang` dan
 * `petugas.bisa_jual` / `petugas.bisa_pasang` — dan dua fungsi di bawah adalah
 * SATU-SATUNYA tempat aturannya ditulis. Panel "poin masuk ke siapa" di layar
 * bayar, struk, dan isi nota yang dikirim ke server semuanya membacanya dari
 * sini; kalau masing-masing menghitung sendiri, ketiganya pasti berpisah jalan
 * dan yang paling sering salah adalah yang paling jarang dilihat.
 */

/**
 * Petugas yang boleh mengisi sebuah peran.
 *
 * Cadangan "kembalikan semua" bukan kelalaian: kolomnya baru, dan sampai
 * pemiliknya sempat mengisi, menyaring dengan kolom kosong akan mengosongkan
 * dropdown pemasang di layar kasir. Dari lantai toko, dropdown kosong terbaca
 * sebagai aplikasi rusak — bukan sebagai "datanya memang belum diisi".
 */
/**
 * Petugas "Back office" (ADR-0593): admin yang tercatat sebagai petugas supaya
 * ada di Absensi dan Gaji, tetapi tidak berjualan. Tidak pernah ditawarkan di
 * layar Kasir — di kolom Pramuniaga, di kolom Pemasang, maupun lewat cadangan
 * "kembalikan semua" di bawah.
 */
function petugasBackOffice(p) {
  return String((p && p.peran_utama) || '').toUpperCase() === 'BACK_OFFICE';
}

function petugasUntukPeran(daftar, peran, hariIni) {
  /* Petugas TAMU (bagian 520): petugas cabang lain yang absen di cabang ini
     turun bertanda `tamu_tanggal`. Ia hanya ditawarkan PADA tanggal itu —
     besoknya servernya menolak klaimnya, dan nota tidak boleh gagal gara-gara
     nama basi di dropdown. */
  const kini = hariIni || tanggalLokal();
  /* Back office dibuang SEBELUM cadangan dihitung (ADR-0593): kedua centangnya
     memang kosong, jadi tanpa ini ia muncul persis saat cadangan "semua nama"
     bekerja — toko yang belum menandai satu pun pemasang akan ditawari adminnya. */
  const semua = (daftar || []).filter(p => p && !petugasBackOffice(p) && (!p.tamu_tanggal || p.tamu_tanggal === kini));
  const kunci = String(peran).toUpperCase() === 'PEMASANG' ? 'bisa_pasang' : 'bisa_jual';
  // Sel Sheets bisa mengirim boolean maupun teks 'true'; keduanya diterima.
  const cocok = semua.filter(p => p && (p[kunci] === true || p[kunci] === 'true'));
  return cocok.length ? cocok : semua;
}

/**
 * Tim yang BERLAKU untuk satu baris keranjang.
 *
 * Pemasang dipilih sekali di layar bayar, lalu menempel hanya pada baris yang
 * memang butuh dipasang. Yang lain tetap ikut klaim nota, karena menempelkan
 * pemasang ke casing berarti memotong poin penjualnya untuk pekerjaan yang
 * tidak pernah ada.
 *
 * Empat keadaan yang dijawab di sini, semuanya pernah jadi pertanyaan nyata:
 *   · tim baris diisi tangan  → itu yang menang, selalu
 *   · penjual = pemasang      → jangan dipecah; satu orang berhak penuh
 *   · belum ada penjual       → pemasang sendirian sah (peran BARIS tunggal
 *                               memang PEMASANG, lihat _peranUrutKlaim)
 *   · klaim nota sudah berdua → pemasangnya sudah disebut; jangan tambah lagi
 */
function timEfektifBaris(baris, petugasNota, pemasangNota) {
  const b = baris || {};
  const tim = b.tim || [];
  if (tim.length) return tim;
  const pemasang = String(pemasangNota || '');
  if (!b.butuh_pasang || !pemasang) return [];
  const nota = petugasNota || [];
  if (nota.length > 1) return [];
  const penjual = String((nota[0] || {}).kode || '');
  if (!penjual) return [{ kode: pemasang }];
  if (penjual === pemasang) return [];
  return [{ kode: penjual }, { kode: pemasang }];
}

/* ==================== MENCARI PRODUK ====================
 *
 * Katalog toko ini punya satu bentuk yang merusak pencarian naif: satu tempered
 * glass cocok untuk sepuluh tipe HP, dan sepuluh tipe itu tidak muat di nama
 * produk. Akibatnya 98 dari 382 SKU memakai salah satu dari empat nama generik
 * — yang terbesar dipakai 41 SKU sekaligus. Mencari lewat nama saja
 * mengembalikan 41 baris yang tidak bisa dibedakan satu pun.
 *
 * Yang membedakannya ada di kolom lain yang MEMANG sudah terisi: tipe_hp, baris
 * produk_kompatibel, dan kata_kunci (tempat menaruh nama barang versi
 * supplier). Ketiganya ikut dicari di sini.
 */

/** Semua teks yang bisa dipakai menemukan satu produk, digabung & huruf kecil. */
function tokenProduk(p) {
  const o = p || {};
  return [o.nama, o.sku, o.barcode, o.merek, o.kategori, o.tipe_hp, o.kata_kunci, o.deskripsi,
          (o.kompatibel || []).map(k => `${k.merek || ''} ${k.tipe || ''}`).join(' ')]
    .filter(Boolean).join(' ').toLowerCase();
}

/**
 * Cocok bila SETIAP kata pada kueri ada — bukan satu potongan berurutan.
 *
 * Inilah yang tidak bisa dilakukan `<datalist>` bawaan peramban, dan alasan
 * pemilihnya digambar sendiri: dengan puluhan SKU bernama sama, satu kata tidak
 * pernah cukup mempersempit. "og a11" harus menyisakan satu baris, dan dua kata
 * itu hidup di dua kolom yang berbeda.
 */
function cocokProduk(p, kueri) {
  const kata = String(kueri == null ? '' : kueri).toLowerCase().split(/\s+/).filter(Boolean);
  if (!kata.length) return true;
  const t = tokenProduk(p);
  return kata.every(k => t.indexOf(k) !== -1);
}

/**
 * Seberapa COCOK sebuah produk dengan kata-kata yang dicari — makin kecil makin cocok.
 *
 * Penyaringnya mencocokkan potongan huruf di mana saja, dan itu perlu ("a11" ada di dalam "SM-A115").
 * Tetapi diurutkan menurut abjad saja, potongan itu menyesatkan: huruf "e" ada di dalam kata "case",
 * jadi "fashion case e" cocok dengan SEMUA Fashion Case dan "Case A" tampil di atas "Case E"
 * (laporan pemilik 28 Des 2026). Maka tiap kata dinilai: kata UTUH 0, AWAL kata 1, di TENGAH kata 2;
 * cocok di luar nama (tipe HP, kata kunci, SKU) dihitung setengah langkah di bawah cocok di nama.
 */
function skorCari(nama, lain, kata, kunci) {
  const pecah = (s) => String(s == null ? '' : s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const kelas = (daftar, k) => { let terbaik = 2; for (let i = 0; i < daftar.length; i++) { if (daftar[i] === k) return 0; if (terbaik === 2 && daftar[i].indexOf(k) === 0) terbaik = 1; } return terbaik; };
  /* Pecahan kata diingat per produk (kunci = objeknya) selama teksnya tidak berubah: pencarian berjalan di
     SETIAP ketikan, dan memecah ribuan nama tiap huruf itulah yang terasa menunggu di tablet. */
  let c = kunci && _pecahCari.get(kunci);
  if (!c || c.nama !== nama || c.lain !== lain) { c = { nama, lain, n: pecah(nama), l: pecah(lain) }; if (kunci) _pecahCari.set(kunci, c); }
  let jumlah = 0;
  for (let i = 0; i < (kata || []).length; i++) { const a = kelas(c.n, kata[i]); jumlah += a === 0 ? 0 : Math.min(a, kelas(c.l, kata[i]) + 0.5); }
  return jumlah;
}
const _pecahCari = new WeakMap();

/**
 * Hasil pencarian yang sudah urut dan dibatasi jumlahnya.
 *
 * Pengurutan keduanya memakai tipe HP, tidak berhenti di nama. Untuk 41 SKU
 * bernama sama, berhenti di nama berarti urutannya ditentukan urutan baris di
 * sheet — urutan yang tidak pernah diputuskan siapa pun. Daftar yang posisinya
 * tidak stabil membuat orang berhenti memakai posisi sebagai petunjuk, lalu
 * membaca seluruh daftar lagi setiap kali.
 *
 * Batas jumlah bukan kerapian: barisnya digambar ulang pada SETIAP ketikan, dan
 * 382 baris per ketikan membuat modalnya tersendat di HP.
 */
function cariProduk(daftar, kueri, batas) {
  const kata = kataKueri(kueri);
  /* Kotak kosong: abjad, seperti sebelumnya. Berisi: satu pencari untuk semua layar (temukanProduk). */
  const hasil = kata.length ? temukanProduk(daftar, kueri)
    : (daftar || []).slice().sort((a, b) => urutNama(a.nama, b.nama) || urutNama(a.tipe_hp, b.tipe_hp) || urutNama(a.sku, b.sku));
  return hasil.slice(0, batas || 30);
}

/* ---------- PAKET 463: SATU pencari untuk semua layar ----------
   Sampai v1.448.0 tiap layar punya aturannya sendiri: Kasir dan tabel Produk mencocokkan ketikan sebagai satu
   potongan utuh ("tg poco x3" nol hasil), pemilih produk per kata, Stok hanya SKU dan nama. Pemilik 29 Des 2026:
   "di menu produk misal poco x3 itu TG tidak keluar sedangkan di kasir keluar". Satu aturan, satu tempat. */

/** Kata-kata sebuah ketikan: huruf kecil, spasi ganda dianggap satu. */
function kataKueri(kueri) {
  return String(kueri == null ? '' : kueri).toLowerCase().trim().split(/\s+/).filter(Boolean);
}

/**
 * Cocok bila teksnya memuat seluruh ketikan sebagai satu potongan, ATAU semua katanya ada (urutan bebas).
 * Untuk kotak cari yang BUKAN barang: pelanggan, akun, nota, Bantuan. "cell maju" menemukan Toko Maju Cell.
 */
function cocokKata(teks, kueri) {
  const kata = kataKueri(kueri);
  if (!kata.length) return true;
  const t = String(teks == null ? '' : teks).toLowerCase();
  if (t.indexOf(kata.join(' ')) !== -1) return true;
  for (let i = 0; i < kata.length; i++) if (t.indexOf(kata[i]) === -1) return false;
  return true;
}

/** Teks yang dicari pada satu produk, TANPA barcode (barcode hanya dicocokkan utuh). */
function teksCariProduk(p) {
  const o = p || {};
  if (o._cari) return o._cari;
  return [o.nama, o.sku, o.merek, o.kategori, o.tipe_hp, o.kata_kunci, o.deskripsi,
          (o.kompatibel || []).map(k => `${(k && k.merek) || ''} ${(k && k.tipe) || ''}`).join(' ')]
    .filter(Boolean).join(' ').toLowerCase();
}

/** Benar bila `k` muncul di AWAL sebuah kata pada `t` (didahului bukan huruf/angka). */
function awalKata(t, k) {
  let i = t.indexOf(k);
  while (i !== -1) {
    if (i === 0) return true;
    const c = t.charCodeAt(i - 1);
    if (!((c >= 97 && c <= 122) || (c >= 48 && c <= 57))) return true;
    i = t.indexOf(k, i + 1);
  }
  return false;
}

/** Kata pendek (1 sampai 2 huruf) dan kata yang seluruhnya angka hanya boleh cocok di awal kata. */
const kataKetat = (k) => k.length < 3 || /^\d+$/.test(k);

const _kataTeksCari = new WeakMap();
/** Kata-kata teks sebuah produk, diingat selama teksnya tidak berubah (pencarian berjalan di tiap ketikan). */
function kataTeksCari(kunci, teks) {
  let c = kunci && typeof kunci === 'object' ? _kataTeksCari.get(kunci) : null;
  if (!c || c.teks !== teks) {
    c = { teks, kata: teks.split(/[^a-z0-9]+/).filter(Boolean), rapat: null };
    if (kunci && typeof kunci === 'object') _kataTeksCari.set(kunci, c);
  }
  return c;
}

/**
 * Tambahan nilai untuk kata yang TIDAK bersebelahan: 1 per pasangan kata ketikan yang berurutan tetapi di
 * teksnya terpisah. "tg redmi 9" menaruh Redmi 9 di atas Redmi NOTE 9.
 */
function jarakKataCari(daftarKata, kata) {
  let jumlah = 0;
  for (let i = 0; i + 1 < kata.length; i++) {
    const a = kata[i], b = kata[i + 1];
    let sebelah = false;
    for (let j = 0; j + 1 < daftarKata.length && !sebelah; j++) {
      if (daftarKata[j].indexOf(a) !== -1 && daftarKata[j + 1].indexOf(b) === 0) sebelah = true;
    }
    if (!sebelah) jumlah += 1;
  }
  return jumlah;
}

/**
 * Produk yang cocok dengan ketikan, SUDAH URUT menurut kecocokan dan belum dipotong.
 *
 * Aturannya (PAKET 463 butir 1 dan 9g), berurutan dan berhenti di langkah pertama yang berhasil:
 *  1. teksnya memuat seluruh ketikan sebagai satu potongan (aturan lama, barcode ikut di sini saja), ATAU
 *     setiap katanya ada: kata 3 huruf ke atas di mana saja; kata pendek dan angka hanya di awal kata
 *     ("redmi 9" tidak cocok dengan angka 9 di tengah SKU);
 *  2. nol hasil dan katanya lebih dari satu: setiap kata boleh di mana saja;
 *  3. nol hasil: ketikan dipecah di tanda baca ("type-c" sama dengan "type c"), langkah 1 dan 2 diulang;
 *  4. nol hasil dan hurufnya 4 ke atas: dicocokkan tanpa spasi dan tanda baca ("iphone11", "poco x 3").
 * Langkah 2 sampai 4 hanya jalan saat nol, jadi tidak ada hasil langkah 1 yang hilang.
 *
 * @param {Array} daftar
 * @param {string} kueri
 * @param {function(object): string} [ambilTeks] teks yang dicari pada satu baris (bawaan: teksCariProduk)
 */
function temukanProduk(daftar, kueri, ambilTeks) {
  const sumber = daftar || [];
  let kata = kataKueri(kueri);
  if (!kata.length) return sumber.slice();
  const q = kata.join(' ');
  const ambil = ambilTeks || teksCariProduk;
  const peta = new Map();
  const teks = (p) => { let t = peta.get(p); if (t === undefined) { t = String(ambil(p) || '').toLowerCase(); peta.set(p, t); } return t; };
  const perKata = (t, kt, longgar) => {
    for (let i = 0; i < kt.length; i++) {
      if (!longgar && kataKetat(kt[i]) ? !awalKata(t, kt[i]) : t.indexOf(kt[i]) === -1) return false;
    }
    return true;
  };
  const saring = (kt, longgar) => sumber.filter(p => perKata(teks(p), kt, longgar));

  let cocok = sumber.filter(p => {
    const t = teks(p);
    if (t.indexOf(q) !== -1) return true;
    if (p && p.barcode && String(p.barcode).toLowerCase().indexOf(q) !== -1) return true;
    return perKata(t, kata, false);
  });
  if (!cocok.length && kata.length > 1) cocok = saring(kata, true);
  if (!cocok.length) {
    const pecah = q.split(/[^a-z0-9]+/).filter(Boolean);
    if (pecah.length && pecah.join(' ') !== q) {
      let lagi = saring(pecah, false);
      if (!lagi.length && pecah.length > 1) lagi = saring(pecah, true);
      if (lagi.length) { cocok = lagi; kata = pecah; }
    }
  }
  if (!cocok.length) {
    const rapat = q.replace(/[^a-z0-9]+/g, '');
    if (rapat.length >= 4) {
      cocok = sumber.filter(p => {
        const c = kataTeksCari(p, teks(p));
        if (c.rapat === null) c.rapat = c.kata.join('');
        return c.rapat.indexOf(rapat) !== -1;
      });
    }
  }

  const skor = new Map();
  cocok.forEach(p => {
    const t = teks(p);
    skor.set(p, skorCari(p.nama, t, kata, p) + jarakKataCari(kataTeksCari(p, t).kata, kata));
  });
  return cocok.sort((a, b) => {
    // SKU yang diketik utuh — biasanya disalin dari faktur supplier — didahulukan.
    const sa = String(a.sku || '').toLowerCase() === q ? 0 : 1;
    const sb = String(b.sku || '').toLowerCase() === q ? 0 : 1;
    if (sa !== sb) return sa - sb;
    const beda = skor.get(a) - skor.get(b);
    if (beda) return beda;
    return urutNama(a.nama, b.nama) || urutNama(a.tipe_hp, b.tipe_hp) || urutNama(a.sku, b.sku);
  });
}

/**
 * Teks satu baris untuk produk yang SUDAH dipilih.
 *
 * Nama saja tidak cukup: kolom yang berbunyi "TG OG Multi_Device" tidak memberi
 * tahu apa pun kepada orang berikutnya yang memeriksa faktur itu.
 */
function teksProduk(p) {
  const o = p || {};
  const tipe = String(o.tipe_hp || (o.kompatibel || []).map(k => k.tipe).join(' / ') || '').trim();
  const nama = String(o.nama || o.sku || '').trim();
  return tipe ? nama + ' — ' + tipe : nama;
}

/**
 * Angka desimal untuk LAYAR: koma, bukan titik — "30,2%", "▲1,2 poin", "1,5 jam lalu"
 * (ADR-0606, Paket 3 butir 3.4; layar Indonesia memakai koma desimal). `d` = jumlah angka
 * di belakang koma, seperti toFixed. Satu penolong untuk persen, poin, jam, detik, dan mm.
 * Koordinat dan lebar SVG/CSS serta GPS TIDAK lewat sini: itu bukan teks yang dibaca orang.
 * Dijaga uji.js — toFixed( yang langsung disambung '%', ' poin', ' jam', atau 'mm' ditolak.
 */
function desimalTampil(n, d) {
  return (Number(n) || 0).toFixed(d == null ? 1 : d).replace('.', ',');
}

/**
 * Angka dari teks sel tabel, untuk PENGURUTAN saja.
 *
 * Berbeda dari `angkaDari()`, yang membuang seluruh titik dan koma karena
 * rupiah di aplikasi ini selalu bulat. Di sini desimal harus dipertahankan:
 * kolom Poin berlangkah 0,5 dan `angkaDari('0,5')` menghasilkan 5 — yang akan
 * menaruh 0,5 poin DI ATAS 3 poin. Urutan yang salah lebih buruk daripada tidak
 * ada urutan sama sekali, karena ia tetap terlihat rapi.
 */
function angkaUrut(t) {
  const s = String(t == null ? '' : t).replace(/[^\d,.-]/g, '');
  if (!s) return 0;
  const n = Number(s.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
}

/** '1.250.000' → 1250000 · 'Rp 1.000' → 1000 · '-5.000' → -5000 · '' → 0 */
function angkaDari(v) {
  if (typeof v === 'number') return Math.trunc(v) || 0;
  const s = String(v == null ? '' : v);
  const minus = /^\s*-/.test(s);
  const d = s.replace(/\D/g, '');
  if (!d) return 0;
  return (minus ? -1 : 1) * Number(d);
}

/**
 * 1250000 → '1.250.000'
 *
 * Menerima nilai yang SUDAH berformat dan mengembalikannya utuh. Kolom digambar
 * ulang berkali-kali dan nilainya dibaca balik dari DOM; ribuan() yang memakai
 * Number() mentah akan mengubah '1.250.000' jadi '0' — kerugian senyap.
 */
/** Label metode bayar untuk layar & laporan (bagian 300): "transfer_bca" →
 *  "TRF BCA". Garis bawah kode tidak boleh sampai ke mata orang, dan
 *  "TRANSFER MANDIRI" kepanjangan — disingkat TRF (pemilik, 1 Okt 2026). */
function labelMetode(m) {
  return String(m || '').replace(/^transfer_/, 'trf_').replace(/_/g, ' ').toUpperCase();
}
/** Metode GABUNGAN dari server ("transfer_bca, tunai" di Laporan shift,
 *  "tunai+qris" di Riwayat) → "TRF BCA + TUNAI" (bagian 449). */
function labelMetodeGabung(teks) {
  return String(teks || '').split(/\s*[+,]\s*/).filter(Boolean).sort(urutMetode).map(labelMetode).join(' + ');
}
/**
 * URUTAN TAMPIL metode bayar (ADR-0634, PAKET 8.3): sama dengan METODE_KASIR (app.js) dan
 * METODE_URUT server (01_Util.gs) — dijaga uji.js. Di luar daftar: sesudahnya menurut abjad.
 */
const METODE_URUT = ['tunai', 'transfer_bca', 'transfer_bni', 'transfer_bri', 'transfer_mandiri', 'qris'];
function urutMetode(a, b) {
  const x = METODE_URUT.indexOf(String(a)), y = METODE_URUT.indexOf(String(b));
  return (x < 0 ? 999 : x) - (y < 0 ? 999 : y) || String(a).localeCompare(String(b));
}

/**
 * NAMA CABANG per cabang (ADR-0695, pemilik 15 Des 2026: "cabang itu opsional dan bisa dikustom textnya").
 * Dua setelan TERPISAH berbentuk sama, JSON {kode_cabang: teks}: nama_cabang_struk (struk kertas & struk yang
 * dikirim lewat WhatsApp) dan wa_nama_cabang (draft WhatsApp grosir) — "jangan numpang", kata pemilik.
 * Cabang yang belum diatur (kuncinya tidak ada) memakai `cadangan` = nama di menu Cabang — struk lama tidak
 * berubah sampai pemilik mengubahnya. Kunci berisi "" = tidak ditulis. JSON rusak = cadangan. Di pos.js, bukan
 * print.js: draft WhatsApp memakainya juga, dan modul cetak diganti tiruan di panggung uji (lihat barisBayar).
 */
/* PAKET 430.3: "({tanggal})" di kaki draft WhatsApp grosir dibuang di SATU tempat. Benih lama (sebelum 429.12)
   memuatnya, dan setelan toko masih berisi benih itu apa adanya. Dipakai penyusun pesan (KirimWa.teksDraft) DAN
   pembaca form Pengaturan Sistem (uraiWaDraft) — pratinjau = pesan yang dikirim untuk setelan yang sama. */
function buangTanggalKakiWa(t) {
  return String(t == null ? '' : t).replace(/[ \t]*\(\{tanggal\}\)/g, '');
}

function namaCabangStruk(nilai, kode, cadangan) {
  let o = {};
  try { o = JSON.parse(String(nilai || '') || '{}') || {}; } catch (e) { o = {}; }
  if (typeof o !== 'object' || Array.isArray(o) || !Object.prototype.hasOwnProperty.call(o, kode)) return String(cadangan || '').trim();
  return String(o[kode] == null ? '' : o[kode]).trim();
}

/**
 * Pembayaran seperti yang dilihat PELANGGAN: uang yang benar-benar diserahkan.
 *
 * `nota.bayar` BUKAN itu, dan memang tidak boleh jadi itu. app.js sengaja
 * memotong kembalian dari baris tunai sebelum menyimpan, karena yang dijurnal
 * adalah kas bersih: nota 5.000 yang dibayar 20.000 masuk pembukuan sebagai
 * tunai 5.000, dan itu benar — kalau 20.000 yang dijurnal, kas dan neraca
 * ikut salah. Yang keliru adalah mencetak angka pembukuan itu di kertas
 * pelanggan. Struk SK01-SLW/2609/00071 (4 Sep 2026) berbunyi
 * "TUNAI 5.000 / KEMBALI 15.000" — kembalian lebih besar daripada uang yang
 * katanya diterima, dan tidak ada satu pun angka di kertas itu yang
 * menjelaskannya.
 *
 * Sumber utamanya `_diterima`, disimpan app.js di ARSIP LOKAL apa adanya.
 * Nota yang tersimpan SEBELUM perbaikan ini tidak punya — dan nota itulah
 * yang paling mungkin dicetak ulang minggu ini. Untuk mereka kembaliannya
 * dikembalikan ke baris tunai: kebalikan persis dari pemotongannya, bukan
 * tebakan. HANYA baris tunai — metode lain tidak pernah dipotong, dan
 * menambahinya akan mencetak setoran EDC yang tidak pernah terjadi.
 */
function barisBayar(nota) {
  const rapikan = (d) => (d || [])
    .map(b => ({ metode: b.metode, jumlah: Math.round(Number(b.jumlah) || 0) }))
    .filter(b => b.jumlah > 0);

  const diterima = rapikan(nota && nota._diterima);
  if (diterima.length) return diterima;

  const out = rapikan(nota && nota.bayar);
  const kembali = Math.round(Number(nota && nota._kembali) || 0);
  if (kembali <= 0) return out;

  const i = out.findIndex(b => String(b.metode).toLowerCase() === 'tunai');
  /* Tidak ada baris tunai sama sekali padahal ada kembalian: barisnya jatuh
     ke nol saat dipotong lalu dibuang `filter(m => m.jumlah > 0)`. Uangnya
     tetap pernah berpindah tangan, jadi barisnya dimunculkan kembali. */
  if (i === -1) out.push({ metode: 'tunai', jumlah: kembali });
  else out[i] = { metode: out[i].metode, jumlah: out[i].jumlah + kembali };
  return out;
}

function ribuan(n) {
  const x = angkaDari(n);
  return (x < 0 ? '-' : '') + String(Math.abs(x)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Kolom yang dilayani. Sengaja TIDAK memakai `inputmode`: kolom PIN bertype
 * password + inputmode=numeric, dan memilih isi kolom sandi bukan perilaku yang
 * diminta siapa pun.
 */
function kolomAngka(el) {
  return !!el && el.tagName === 'INPUT' && !el.disabled && !el.readOnly &&
         (el.type === 'number' || (el.classList && el.classList.contains('uang')));
}

/** Rapikan titik ribuan satu kolom, dengan kursor tetap di tempatnya. */
function rapikanUang(el) {
  const lama = String(el.value);
  /* Kolom kosong dibiarkan kosong (placeholder-nya masih berguna), dan '-'
     sendirian adalah keadaan sah di tengah mengetik angka negatif. */
  if (lama.trim() === '' || lama.trim() === '-') return;
  const baru = ribuan(lama);
  if (baru === lama) return;
  /* Kursor dihitung dari JUMLAH ANGKA di kirinya, bukan indeks huruf — titik
     yang baru muncul menggeser indeks, angkanya tidak. */
  const sebelum = (lama.slice(0, el.selectionStart == null ? lama.length : el.selectionStart)
                       .match(/\d/g) || []).length;
  el.value = baru;
  let i = 0, n = 0;
  while (i < baru.length && n < sebelum) { if (baru.charCodeAt(i) > 47 && baru.charCodeAt(i) < 58) n++; i++; }
  try { el.setSelectionRange(i, i); } catch (e) { /* sebagian peramban menolak */ }
}

function pasangKolomAngka(akar) {
  const doc = akar || document;

  doc.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!kolomAngka(el)) return;
    el._baruFokus = true;
    el._nilaiFokus = el.value;
    try { el.select(); } catch (err) { /* sebagian peramban menolak select() */ }
    /* Sebagian peramban menaruh kursornya SESUDAH focusin selesai; pemilihan
       diulang di gilir berikutnya supaya tidak keburu batal.
       ⚠️ Isi kolomnya DIPERIKSA dulu — dan inilah bagian yang pernah salah.
       "Gilir berikutnya" tidak dijamin datang sebelum orangnya mengetik: kalau
       mesinnya sibuk, ia tiba SESUDAH angka pertama masuk. Yang terpilih lalu
       bukan angka lama melainkan angka yang baru diketik, dan ketikan
       berikutnya menimpanya — Rp 250.000 menjadi Rp 50.000, masih masuk akal
       di layar, tanpa satu pun galat. Terjadi sungguhan 29 Agu 2026, dan hanya
       di mesin yang lebih lambat. Kalau isinya sudah berubah, berarti orangnya
       sudah memegang kendali dan pemilihan ulang tidak berhak lagi. */
    setTimeout(() => {
      if (document.activeElement === el && el._baruFokus && el.value === el._nilaiFokus) {
        try { el.select(); } catch (err) { /* sebagian peramban menolak select() */ }
      }
    }, 0);
  });

  /* Dengan tetikus, klik menaruh kursor lewat mouseup — sesudah focusin — dan
     itu membatalkan pemilihannya. mouseup PERTAMA sesudah fokus dibatalkan;
     klik kedua tetap bisa menaruh kursor seperti biasa. */
  doc.addEventListener('mouseup', (e) => {
    const el = e.target;
    if (kolomAngka(el) && el._baruFokus) { el._baruFokus = false; e.preventDefault(); }
  });
  doc.addEventListener('focusout', (e) => { if (e.target) e.target._baruFokus = false; });

  /* Satu penyimak untuk seluruh aplikasi: kolom yang digambar belakangan oleh
     admin.js ikut terlayani tanpa perlu didaftarkan satu per satu. */
  doc.addEventListener('input', (e) => {
    const el = e.target;
    if (el && el.classList && el.classList.contains('uang')) rapikanUang(el);
  });
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  pasangKolomAngka(document);
}

/**
 * Peran ditentukan URUTAN, bukan dipilih kasir. Cermin persis `_peranUrut()` di
 * 21_Klaim.gs — kalau keduanya berbeda, struk menyebut peran yang tidak sama
 * dengan yang dicatat sistem, dan tidak ada satu pun galat yang memberi tahu.
 */
function _peranUrutKlaim(jumlah, jenis) {
  if (jumlah <= 1) return [jenis === 'BARIS' ? 'PEMASANG' : 'PENJUAL'];
  return ['PENJUAL', 'PEMASANG'];
}

/**
 * Kata yang dipakai LAYAR untuk peran sebuah tim BARIS.
 *
 * Dibangun di atas `_peranUrutKlaim`, bukan ditulis ulang. Aturannya berlawanan
 * arah dengan aturan nota — satu orang di NOTA adalah PENJUAL, satu orang di
 * BARIS adalah PEMASANG — dan dua salinan aturan yang berlawanan arah pasti
 * berpisah jalan.
 *
 * Kenapa perannya perlu disebut di baris keranjang. Sebelum ini barisnya cuma
 * berbunyi `tim: Abdul Azis`, dan perannya baru terbaca dua layar kemudian di
 * panel poin layar Bayar. Dilaporkan pemilik 8 Sep 2026 sebagai logika yang
 * membingungkan — dan taruhannya bukan cuma kata: SATU nama di sebuah baris
 * mengambil seluruh poin, omzet, DAN laba baris itu (`_porsiDariBobot`
 * menormalkan bobot ke orang yang hadir), sementara pramuniaga notanya tidak
 * mendapat apa pun dari baris tersebut. Kasir harus bisa melihat akibat itu di
 * tempat ia mengisinya.
 *
 * Yang TIDAK hilang: bedanya tim yang diisi tangan dan tim yang diturunkan dari
 * kolom Pemasang tetap terbaca dari tombolnya — `Tim` untuk yang punya tim
 * sendiri, `+ Pemasang` untuk yang belum (lihat `tombolTimBaris`).
 */
function labelTimBaris(tim) {
  const n = (tim || []).length;
  if (!n) return '';
  return _peranUrutKlaim(n, 'BARIS').slice(0, n)
    .map(function (x) { return x === 'PEMASANG' ? 'pasang' : 'jual'; }).join('+');
}

/**
 * SATU daftar tunggal "siapa mengerjakan apa di nota ini".
 *
 * MASALAH YANG DISELESAIKAN (dilaporkan dari lapangan 28 Agu 2026, hari pertama
 * jualan). Ada dua tempat mengisi petugas — dropdown "Pramuniaga" untuk seluruh
 * nota, dan tombol "Tim" untuk satu baris — dan aturannya: baris yang punya tim
 * sendiri KELUAR dari klaim nota. Aturannya benar, tapi hasilnya tidak pernah
 * ditampilkan sebagai satu kesatuan:
 *
 *   · layar bayar hanya menyebut klaim NOTA
 *   · struk hanya mencetak klaim NOTA
 *   · yang memasang tempered glass tidak muncul di keduanya
 *
 * Jadi orang yang mengerjakan pekerjaan paling berat justru tidak terlihat di
 * mana pun sampai Laporan poin dibuka berhari-hari kemudian — sementara nama
 * yang TERCETAK di struk adalah orang yang tidak mengerjakan baris itu. Dari
 * lantai toko, itu terbaca sebagai dua aturan yang saling bertentangan.
 *
 * Fungsi ini jawabannya: dua jalur PENGISIAN boleh tetap berbeda (yang cepat
 * untuk nota biasa, yang rinci untuk baris pemasangan), tapi HASILNYA satu.
 * Layar bayar dan struk sama-sama membacanya dari sini — bukan masing-masing
 * menyusun daftarnya sendiri, karena dua penyusun selalu berakhir berbeda.
 *
 * Murni: tidak menyentuh APP_STATE/CONFIG/DOM, jadi bisa diuji di Node.
 * Menerima bentuk nota SIAP KIRIM (`item[].klaim`) maupun bentuk keranjang
 * (`item[].tim`) — layar bayar memakai yang kedua, sebelum notanya ada.
 *
 * Kode yang tidak ada di `daftarPetugas` (petugasnya sudah dinonaktifkan sejak
 * nota lama itu dibuat) ditampilkan APA ADANYA sebagai kode, bukan disembunyikan:
 * nota yang bisu lebih berbahaya daripada nota yang menyebut kode mentah.
 *
 * @param {{klaim?: Array, item?: Array}} nota
 * @param {Array<{kode:string,nama:string}>} daftarPetugas
 * @return {{penjual: string[], pemasang: string[],
 *           rinci: Array<{kode:string,nama:string,peran:string,pekerjaan:string}>,
 *           adaSisaNota: boolean, tanpaPetugas: string[]}}
 */
function susunPeranNota(nota, daftarPetugas) {
  const namaDari = (kode) => {
    const p = (daftarPetugas || []).find(x => String(x.kode) === String(kode));
    return p ? p.nama : String(kode);
  };
  const hasil = { penjual: [], pemasang: [], rinci: [], adaSisaNota: false, tanpaPetugas: [] };
  const sudah = {};
  const tambah = (peran, kode, pekerjaan) => {
    if (!kode) return;
    const nama = namaDari(kode);
    hasil.rinci.push({ kode: String(kode), nama: nama, peran: peran, pekerjaan: pekerjaan });
    /* Daftar nama untuk struk DIBUAT UNIK per peran. Satu orang yang memasang
       tiga baris cukup disebut sekali; mengulang namanya tiga kali membuat
       struk panjang tanpa menambah satu pun keterangan baru. */
    const kunci = peran + '|' + kode;
    if (sudah[kunci]) return;
    sudah[kunci] = true;
    (peran === 'PEMASANG' ? hasil.pemasang : hasil.penjual).push(nama);
  };

  const item = (nota && Array.isArray(nota.item)) ? nota.item : [];
  item.forEach(function (it) {
    const tim = (Array.isArray(it.klaim) && it.klaim.length) ? it.klaim
              : (Array.isArray(it.tim) ? it.tim : []);
    if (!tim.length) {
      hasil.adaSisaNota = true;
      // Baris berpoin yang tidak punya tim DAN tidak tertutup klaim nota =
      // pekerjaan yang tidak ada pemiliknya. Dikumpulkan supaya layar bayar bisa
      // menyebutnya sebelum notanya ditutup, bukan sesudah.
      if (Number(it.poin_satuan) > 0) hasil.tanpaPetugas.push(String(it.nama || it.sku || ''));
      return;
    }
    const peran = _peranUrutKlaim(tim.length, 'BARIS');
    tim.slice(0, 2).forEach((a, i) => tambah(peran[i], a.kode, String(it.nama || it.sku || '')));
  });

  /* Nota tanpa satu baris pun dianggap PUNYA sisa: dipakai layar Uji cetak dan
     nota lama yang itemnya tidak ikut tersimpan. Tanpa ini klaim notanya lenyap
     dari struk hanya karena daftar itemnya kosong. */
  if (!item.length) hasil.adaSisaNota = true;

  if (hasil.adaSisaNota) {
    const klaim = (nota && Array.isArray(nota.klaim)) ? nota.klaim : [];
    const peran = _peranUrutKlaim(klaim.length, 'NOTA');
    klaim.slice(0, 2).forEach((a, i) => tambah(peran[i], a.kode, 'nota'));
  } else {
    /* Seluruh baris sudah punya timnya sendiri, jadi klaim nota memang TIDAK
       dipakai sistem. Ia tidak boleh ikut tercetak — struk yang menyebut nama
       yang tidak mendapat apa-apa persis sumber kebingungan yang diperbaiki. */
    hasil.tanpaPetugas = [];
  }
  return hasil;
}

/**
 * Penjual & Pemasang dari klaim TINGKAT NOTA saja.
 *
 * Dipertahankan sebagai pembungkus tipis di atas `susunPeranNota()` — BUKAN
 * disalin ulang — supaya aturan peran hidup di satu tempat. Dua salinan aturan
 * yang sama selalu berpisah jalan, dan yang berpisah di sini berarti struk
 * menyebut peran yang berbeda dari yang dicatat sistem.
 *
 * @return {{penjual: ?string, pemasang: ?string}}
 */
function resolvePenjualPemasang(nota, daftarPetugas) {
  const r = susunPeranNota({ klaim: (nota || {}).klaim, item: [] }, daftarPetugas);
  return { penjual: r.penjual[0] || null, pemasang: r.pemasang[0] || null };
}

/**
 * TEMPATNYA DI SINI, BUKAN DI app.js.
 *
 * Sempat ditaruh di `app.js` dan langsung merah di `uji-hp.mjs`: panggung
 * `rupa.html` memuat pos.js, grafik.js, dan admin.js — TANPA app.js. Layar
 * Produk memanggil fungsi yang tidak ada di sana, gagal menggambar, dan
 * tabelnya kosong tanpa satu galat pun sampai ke `pageerror`. Bentuk jebakan
 * yang sama persis dengan `toast` di §12: admin.js TIDAK BOLEH bergantung pada
 * apa pun yang hidup di app.js. pos.js dimuat lebih dulu oleh keduanya.
 */
/**
 * Angka stok, dengan warna hanya saat warnanya berarti sesuatu.
 *
 * SATU fungsi untuk seluruh aplikasi: layar Kasir, tabel Produk, dan layar
 * Stok sebelumnya menggambarnya masing-masing: kasir memakai teks abu-abu,
 * dua layar back office memakai angka merah tebal, dan
 * ambangnya ditulis ulang di tiap tempat. Tiga tampilan untuk satu pengertian,
 * dan ambang yang disalin akan berbeda di salah satu salinannya cepat atau
 * lambat.
 *
 * Ambangnya `stok_min` MILIK PRODUK ITU, bukan angka tetap: tempered glass
 * yang laku puluhan sehari dan casing yang laku sebulan sekali tidak menipis
 * di angka yang sama.
 *
 * Yang normal TIDAK dilencanai. Lencana di setiap baris membuat tabel 3.300
 * baris jadi dinding warna, dan yang menandai semuanya sama saja dengan yang
 * tidak menandai apa pun.
 */
/**
 * Lencana setoran shift kasir & pulsa (bagian 462). `status` dari server:
 * 'DITERIMA', 'BELUM', atau '' — kosong (shift berjalan, laci kosong, atau
 * tidak diketahui) tidak dilencanai sama sekali, seperti lencanaStok yang
 * normal: tanda di setiap baris berhenti berarti apa-apa.
 */
function lencanaSetoran(status, teksSaja) {
  /* teksSaja: teks berwarna tanpa pil, MENGGANTIKAN kata TUTUP — untuk tabel
     Laporan pulsa, yang di laptop 1280 px tidak punya sisa satu piksel pun:
     pil "belum disetor" melebarkannya 59 px (keputusan pemilik, bagian 462). */
  if (teksSaja) {
    if (status === 'DITERIMA') return '<span class="teks-setoran hijau">diterima</span>';
    if (status === 'BELUM') return '<span class="teks-setoran kuning">belum disetor</span>';
    return '';
  }
  /* PAKET 22.17 butir 4: pil SAJA, tanpa spasi — pemanggil di aliran teks (sel tabel) menambah selaPil();
     kartu shift HP (flex ber-gap 8) tidak, sebab di flex sela jadi butir sendiri dan gap terhitung dua kali. */
  if (status === 'DITERIMA') return '<span class="lencana hijau">diterima</span>';
  if (status === 'BELUM') return '<span class="lencana kuning">belum disetor</span>';
  return '';
}

/**
 * PAKET 22.17 butir 4: jarak teks ↔ pil 8 px di ALIRAN TEKS. Spasinya tetap spasi (`.sela-pil`
 * font-size 0 + word-spacing 8 px): sebaris 8 px; saat pil turun baris ia hilang di ujung baris
 * seperti spasi biasa, jadi pil mulai rata kiri. textContent tetap satu spasi. JANGAN dipakai di
 * wadah flex/grid — di sana ia butir sendiri dan gap terhitung dua kali.
 */
function selaPil() { return '<span class="sela-pil"> </span>'; }

function lencanaStok(qty, stokMin, opsi) {
  const o = opsi || {};
  const min = Number(stokMin) || 0;
  const kosong = qty === null || qty === undefined;
  const aman = (t) => String(t).replace(/[&<>"']/g,
    c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const teks = aman(kosong ? (o.kosong || '-') : (o.awalan || '') + qty);
  const warna = kosong ? '' : qty <= 0 ? ' merah habis'
    : (min > 0 && qty <= min) ? ' kuning menipis' : '';

  /* Dua bentuk, satu aturan warna.

     Di tabel back office ia cuma angka: teks biasa saat normal, lencana
     berwarna saat tidak. Di layar kasir ia SEKALIGUS pintu ke stok cabang
     lain — angka stok di sini dan angka stok di cabang lain adalah
     pertanyaan yang sama, jadi jawabannya satu tempat, bukan dua kendali
     bersebelahan yang salah satunya cuma pengulangan.

     `bisa-klik` bukan kelas karangan: ia pola yang sudah dipakai lencana
     shift, lengkap dengan cincin fokus dan — yang menentukan di sini —
     `min-height: 40px` di bawah 620px dan pada layar sentuh. Sasaran
     sentuhnya karena itu sudah benar tanpa aturan baru.

     TEKSNYA tetap "stok N" persis: `uji-stok-nol.mjs` membacanya, dan
     ikon SVG tidak menyumbang teks apa pun ke `textContent`. */
  if (!o.tombol) {
    return `<span class="stok${warna ? ' lencana' + warna : ''}">${teks}</span>`;
  }
  return '<span class="stok lencana bisa-klik' + warna + '" role="button" tabindex="0"'
       + ' data-stok-cabang="' + aman(o.sku || '') + '"'
       + ' title="Lihat stok produk ini di seluruh cabang"'
       + ' aria-label="' + teks + ' — lihat stok di cabang lain">'
       + teks + (o.ikon || '') + '</span>';
}

/**
 * IKON — SATU kamus ikon untuk SELURUH aplikasi: sidebar, bar alat, tombol
 * tindakan, dan baris tabel. Sebelumnya ada tiga kamus (app.js untuk menu,
 * pos.js untuk tindakan, admin.js untuk baris perangkat) dan jalur yang disalin
 * ke index.html serta ke app.css. Lima tempat menggambar goresan yang sama, dan
 * lima salinan cepat atau lambat berbeda — bedanya tidak pernah muncul sebagai
 * bug, cuma sebagai dua kaca pembesar yang goresannya tidak sama di dua layar.
 *
 * SUMBERNYA SATU DAN DARI LUAR: Lucide (lucide-static, lisensi ISC, 2098 ikon).
 * Diminta pemilik 11 Sep 2026: "cari satu sumber yang bener2 lengkap dan kelas
 * global". Tidak satu pun jalur di bawah diketik tangan — semuanya disalin apa
 * adanya dari node_modules/lucide-static/icons/*.svg, dan uji.js membandingkan
 * tiap jalur dengan berkas aslinya supaya kamus ini tidak bisa menyimpang
 * diam-diam. `IKON_SUMBER` di bawah yang menyebut nama Lucide tiap ikon.
 *
 * TETAP DIGAMBAR SEBARIS, BUKAN DIAMBIL DARI CDN. Lucide dipakai sebagai
 * sumber pada waktu menulis kode, bukan sebagai berkas yang diunduh pemakai:
 * aplikasi ini harus utuh saat internet mati, dan itulah keadaan yang paling
 * sering dihadapi kasir.
 *
 * MEMILIH NAMANYA: nama Lucide dipilih sedekat mungkin dengan ikon yang sudah
 * hidup di layar kasir, supaya tidak ada yang harus belajar ulang. Di tempat
 * yang berbeda, alasannya ditulis di baris ikonnya.
 *
 * Goresan 1.8, viewBox 24 — dipasang di CSS `.ikon-svg`, bukan di tiap jalur.
 *
 * index.html dan app.css TETAP harus menyalin beberapa jalur (keduanya statis
 * dan tidak bisa memanggil fungsi). Salinan itu dijaga uji: jalurnya wajib ada
 * persis di kamus ini.
 */
/** Nama Lucide asal tiap ikon. Dipakai penjaga di uji.js. */
/* ==================== PERIODE: satu pemilih rentang untuk semua layar ====================
 * Standar desain pemilik (12 Sep 2026): rentang tanggal dipilih dari SATU dropdown —
 * Hari ini · Kemarin · 7 hari terakhir · 30 hari terakhir · Bulan ini · Bulan lalu ·
 * Kustom… — dan Kustom membuka kolom tanggalnya. Setiap perubahan LANGSUNG memuat;
 * tidak ada tombol Tampilkan. Lahir di Laporan (v1.156), jadi standar di v1.182.
 * Id kolom tanggalnya milik layar (lapDari, shiftDari, …) supaya pemuat dan ekspor
 * yang sudah ada tetap membaca tempat yang sama. Varian `bulanan` (Keuangan):
 * Bulan ini · Bulan lalu · Kustom… dengan satu kolom bulan. */
var PERIODE_PILIHAN = [['hari', 'Hari ini'], ['kemarin', 'Kemarin'], ['7', '7 hari terakhir'],
                       ['30', '30 hari terakhir'], ['bulan', 'Bulan ini'], ['bulan_lalu', 'Bulan lalu'],
                       ['kustom', 'Kustom…']];
var PERIODE_BULANAN = [['bulan', 'Bulan ini'], ['bulan_lalu', 'Bulan lalu'], ['kustom', 'Kustom…']];

/** Rentang { dari, sampai } sebuah pilihan; null untuk kustom (tanggalnya diketik). */
function rentangPeriode(jenis, kini) {
  if (jenis === 'kustom') return null;
  const hariIni = kini ? new Date(kini) : new Date();
  /* "Semua periode" (PAKET 441.1, hanya layar yang memintanya lewat Periode.html({ semua: true })):
     tanpa batas bawah, sampai hari ini. */
  if (jenis === 'semua') return { dari: '', sampai: tanggalLokal(hariIni) };
  const f = (d) => tanggalLokal(d);
  const mundur = (n) => { const d = new Date(hariIni); d.setDate(d.getDate() - n); return d; };
  let dari = hariIni, sampai = hariIni;
  if (jenis === 'kemarin')          { dari = sampai = mundur(1); }
  else if (jenis === '7')           { dari = mundur(6); }
  else if (jenis === '30')          { dari = mundur(29); }
  else if (jenis === 'bulan')       { dari = new Date(hariIni.getFullYear(), hariIni.getMonth(), 1); }
  else if (jenis === 'bulan_lalu')  {
    dari = new Date(hariIni.getFullYear(), hariIni.getMonth() - 1, 1);
    sampai = new Date(hariIni.getFullYear(), hariIni.getMonth(), 0);   // hari 0 = akhir bulan lalu
  }
  return { dari: f(dari), sampai: f(sampai) };
}

/** Bulan 'yyyy-MM' untuk varian bulanan; null = kustom. */
function bulanPeriode(jenis, kini) {
  if (jenis === 'kustom') return null;
  const t = kini ? new Date(kini) : new Date();
  const d = jenis === 'bulan_lalu' ? new Date(t.getFullYear(), t.getMonth() - 1, 1)
                                   : new Date(t.getFullYear(), t.getMonth(), 1);
  return tanggalLokal(d).substring(0, 7);
}

/* ==================== KLIK BARIS → SUMBER (bagian 538) ====================
   Dipakai app.js (Keuangan) dan admin.js (COA, Arus kas, Konsolidasi); pendengar
   kliknya satu, di app.js. PAKET 445.5 (pemilik 21 Des 2026): kalimat petunjuk untuk BARIS dibuang dari
   semua layar — membuka baris sudah kebiasaan. Penolong ini tinggal untuk petunjuk yang bukan baris
   (angka atau nama akun di dalam sel), yang memang tidak tertebak. */
const PETUNJUK_KLIK_BARIS = (teks) => '<p class="petunjuk-klik">' + teks + '</p>';

/**
 * PAKET 20a (ADR-0686), aturan 3: SATU baris keterangan di atas tabel — bagian-bagiannya dipisah " · ", dan
 * `tentang` menambah tautan "Tentang …" yang membuka penjelasan panjang (`.petunjuk-tentang`) di kartu kerja yang
 * sama. Bagian berupa HTML yang sudah aman (pemanggil meng-esc isian pengguna).
 */
function barisKet(bagian, tentang, label) {
  const isi = (bagian || []).filter(Boolean);
  /* Pil (lencana) berdiri sebagai bagiannya sendiri: dipisah selaPil() (8 px, PAKET 22.17), bukan " · " yang
     menempelkannya 2 px ke teks. Huruf besar untuk teks pertama sesudah pil pembuka. */
  const pil = (x) => /^<span class="lencana[ "]/.test(x);
  const awal = isi.findIndex((x) => !pil(x));
  if (awal >= 0 && /^[a-z]/.test(isi[awal]) && isi.slice(0, awal).every(pil)) isi[awal] = isi[awal][0].toUpperCase() + isi[awal].slice(1);
  if (tentang || label) isi.push('<button type="button" class="tautan-tentang" aria-expanded="false">' + (label || 'Tentang ' + tentang) + '</button>');
  return isi.length ? '<p class="baris-ket">' + isi.map((x, i) => (i ? (pil(x) || pil(isi[i - 1]) ? selaPil() : ' · ') : '') + x).join('') + '</p>' : '';
}
/** "2026-12" (atau "2026-12-01" dari Sheets) → "Desember 2026" — keterangan periode bulanan di baris keterangan. */
function teksBulan(p) {
  const s = String(p || '');
  return /^\d{4}-\d{2}/.test(s) ? (KAL_BULAN[Number(s.slice(5, 7)) - 1] || '') + ' ' + s.slice(0, 4) : s;
}

/** Atribut baris yang membuka Buku besar `kode`; '' bila tidak berhak membacanya. */
function atributBukaAkun(kode, periode, cabang) {
  if (!kode || typeof bolehIzin !== 'function' || !bolehIzin('laporan_keuangan', 'lihat')) return '';
  return 'class="baris-klik" tabindex="0" title="Buka Buku besar ' + esc(kode) + '" data-bb-akun="' + esc(kode) + '"' +
    (periode ? ' data-bb-periode="' + esc(periode) + '"' : '') + (cabang ? ' data-bb-cabang="' + esc(cabang) + '"' : '');
}

/** Atribut baris yang membuka penampil NOTA (bagian 541); '' tanpa penjualan·lihat.
 *  `retur` = uuid retur yang disorot di dalam nota (baris retur). */
function atributBukaNota(cabang, uuid, retur) {
  if (!cabang || !uuid || typeof bolehIzin !== 'function' || !bolehIzin('penjualan', 'lihat')) return '';
  return 'class="baris-klik" tabindex="0" title="Buka nota" data-nota="' + esc(uuid) + '" data-nota-cabang="' + esc(cabang) + '"' +
    (retur ? ' data-nota-retur="' + esc(retur) + '"' : '');
}
/** Baris ringkasan (banyak nota) → Riwayat transaksi tersaring (bagian 541).
 *  o: { tanggal?, cabang?, id_user?, id_shift?, judul } */
function atributSaringNota(o) {
  return 'class="baris-klik" tabindex="0" title="Buka Riwayat transaksi ' + esc(o.judul || '') + '" data-lap-saring="' + esc(JSON.stringify(o)) + '"';
}

/** Baris yang membuka sumber lain lewat bukaSumber (app.js, bagian 548); '' tanpa izin·lihat. */
function atributSumber(izin, judul, jenis, isi) {
  if (izin && (typeof bolehIzin !== 'function' || !bolehIzin(izin, 'lihat'))) return '';
  return 'class="baris-klik" tabindex="0" title="' + esc(judul) + '" data-buka-sumber="' + esc(jenis) + '" data-buka-isi="' + esc(JSON.stringify(isi)) + '"';
}
/** Pencari tujuan klik yang menghormati lipatan kolom (PAKET 21.11a, temuan peninjau rilis v1.427.0): ketukan di
    dalam .lk-isi tidak boleh membuka tujuan SEL INDUK yang memuat lipatannya — sel induk dilompati, pencarian lanjut
    ke barisnya. Lipatan sendiri membawa atribut tujuan sel aslinya (LK_TUJUAN, app.js). Dipakai app.js
    (klikBarisSumber) dan admin.js (bukaAsalDari). */
function tujuanKlik(target, pemilih) {
  const el = target.closest(pemilih), lk = target.closest('.lk-isi');
  if (!el || !lk || el === lk || !el.contains(lk) || !/^T[DH]$/.test(el.tagName)) return el;
  return el.parentElement ? el.parentElement.closest(pemilih) : null;
}
/**
 * Atribut "asal angka" (Paket 2 butir 2.6 blok 2): angka yang tidak punya satu layar sumber dibuka
 * jadi kotak kecil menempel berisi komponennya. a = { judul, ket?, baris: [{ label, nilai, atribut? }],
 * total?: { label, nilai } } — nilai angka diberi titik ribuan, nilai teks dipajang apa adanya.
 * Kotaknya digambar admin.js (bukaAsalAngka); dipakai app.js DAN admin.js, jadi tinggal di sini.
 */
function atributAsalAngka(a) {
  return 'class="baris-klik" tabindex="0" aria-haspopup="dialog" title="Lihat asal angka ' + esc(a.judul) + '" data-asal-angka="' + esc(JSON.stringify(a)) + '"';
}
/** Baris yang sudah punya tombol/butir rincian: klik barisnya = menekan tombol itu. */
const atributTombol = (judul, sel) => atributSumber('', judul, 'tombol', { sel });
/** Baris satu barang → kartu stok cabangnya ('' / '*' = cabang sesi, bisa diganti di pop-upnya). */
const atributKartuStok = (sku, cabang) => sku ? atributSumber('stok', 'Buka kartu stok ' + sku, 'stok', { sku: String(sku), cabang: cabang && cabang !== '*' ? String(cabang) : '' }) : '';
/** Baris satu jurnal → rincian jurnalnya; `akun` disorot. */
const atributJurnal = (uuid, akun) => uuid ? atributSumber('laporan_keuangan', 'Buka rincian jurnal', 'jurnal', { uuid: String(uuid), akun: akun || '' }) : '';
/* Mutasi stok → dokumen asalnya (bagian 549). Nota: server memetakan uuid void/retur ke notanya.
   Di pos.js (berkas bersama, bukan admin.js/app.js) sejak PAKET 441: Kartu stok, tab Riwayat Barang Rusak, dan tabel Barang rusak
   di Laporan Keuangan › Kerugian persediaan membuka dokumen lewat pintu yang sama.
   DOKUMEN_SUMBER milik app.js dan baru dibaca saat barisnya digambar. */
const DOK_MUTASI = { JUAL: 'NOTA', VOID_JUAL: 'NOTA', RETUR_JUAL: 'NOTA', RUSAK: 'NOTA', BELI: 'PEMBELIAN', BELI_BATAL: 'PEMBELIAN',
  TRANSFER_KELUAR: 'TRANSFER', TRANSFER_MASUK: 'TRANSFER', TRANSFER_BATAL: 'TRANSFER', OPNAME: 'OPNAME', RETUR_BELI: 'RETUR_BELI',
  PRODUKSI_PAKAI: 'PRODUKSI', PRODUKSI_GAGAL: 'PRODUKSI', PRODUKSI_HASIL: 'PRODUKSI', PRODUKSI_BATAL: 'PRODUKSI', PRODUKSI_KEMBALI: 'PRODUKSI',
  /* PAKET 430.2: tipe sendiri — RUSAK milik retur jual dan membuka NOTA. */
  BARANG_RUSAK: 'BARANG_RUSAK',
  KLAIM_GANTI: 'KLAIM_GARANSI' };   // PAKET 435.1: barang pengganti dari supplier
function atributMutasi(r, cab) {
  const jenis = DOK_MUTASI[String(r.tipe)];
  if (!jenis || !r.dokumen) return '';
  return atributSumber(DOKUMEN_SUMBER[jenis][0], DOKUMEN_SUMBER[jenis][1], 'dokumen', { jenis, uuid: String(r.dokumen), cabang: cab, tanggal: String(r.tanggal).substring(0, 10) });
}
/** Angka satu DOKUMEN tanpa penampil sendiri → jurnal-jurnalnya (Paket 2 butir 2.6 B11). `awalan`: TB-x & TB-x-B. */
const atributJurnalDokumen = (uuid, judul, awalan) => uuid ? atributSumber('laporan_keuangan', 'Buka jurnal ' + (judul || 'dokumen ini'), 'jurnal_dok',
  { uuid: String(uuid), judul: judul || '', awalan: !!awalan }) : '';
/* ==================== TABEL LAPORAN (PAKET 476 butir 10 dan 11) ====================
   SATU pembuat untuk Laba Rugi dan Neraca: Ringkasan Gabungan (admin.js) dan Laporan Keuangan (app.js). Baris
   akun di kolom Rincian, total grup dan hasil di kolom Total; nomor dan nama akun di lajurnya masing-masing.
   Gayanya di app.css, bagian TABEL LAPORAN BERSAMA. */
const NAMA_SUMBER = { POS: 'POS', PULSA: 'Pulsa', ACCURATE: 'Accurate' };
const titikSumber = (k) => NAMA_SUMBER[k] ? '<span class="tl-sumber" data-sumber="' + k + '">' + NAMA_SUMBER[k] + '</span>' : '';
/** Isi sel akun: nomor | nama; `ket` (HTML) menyambung namanya, `ekor` (HTML) di belakangnya. */
const selAkun = (kode, nama, ket, ekor) => '<span class="tl-akun"><span class="tl-no">' + esc(kode || '') + '</span> <span class="tl-nama">' +
  esc(nama) + (ket || '') + '</span>' + (ekor ? ' ' + ekor : '') + '</span>';
/** Kelas elemen digabung dengan kelas yang dibawa atribut klik: dua atribut class di satu elemen = yang kedua dibuang peramban. */
function atributKelas(kelas, atr) {
  const klik = /^class="baris-klik"/.test(atr || '');
  const k = [kelas, klik ? 'baris-klik' : ''].filter(Boolean).join(' ');
  return (k ? ' class="' + k + '"' : '') + (atr ? ' ' + String(atr).replace(/^class="baris-klik"\s*/, '') : '');
}
/**
 * isi = daftar berurutan, tiap butir salah satu dari:
 *   { grup, baris: [{ kode, nama, nilai, sumber?, ket?, atr? }], total: { nama, nilai, atr? } }
 *   { hasil, nilai, ket?, atr? }
 * Grup tanpa baris dan bertotal nol tidak ditulis. `ket` = keterangan kecil di samping nama.
 * o.sumber: kolom Sumber (di HP pindah ke bawah nama akun).
 * o.kolom: nama-nama kolom angka (Rinci per cabang) — nilai dan atr setiap butir jadi larik sepanjang kolom itu,
 * tanpa kolom Rincian dan Total; di HP memakai daftar ringkas yang umum (peran kolom di `<th data-hp>`).
 */
function tabelLaporan(isi, o) {
  o = o || {};
  const kol = o.kolom, lebar = kol ? kol.length + 1 : o.sumber ? 4 : 3;
  const ket = (t) => t ? '<small class="tl-ket">' + esc(t) + '</small>' : '';
  const kosong = '<td class="angka tl-kosong"></td>';
  const angka = (r, akun) => kol ? r.nilai.map((n, i) => '<td' + atributKelas('angka', r.atr && r.atr[i]) + '>' + rp(n) + '</td>').join('')
    : akun ? '<td class="angka tl-rinci">' + rp(r.nilai) + '</td>' + kosong : kosong + '<td class="angka tl-jumlah">' + rp(r.nilai) + '</td>';
  const baris = (kelas, nama, r, akun) => '<tr' + atributKelas(kelas, kol ? '' : r.atr) + '><td>' + nama + '</td>' +
    (o.sumber ? '<td class="tl-kosong">' + (akun ? titikSumber(r.sumber) : '') + '</td>' : '') + angka(r, akun) + '</tr>';
  const nolSemua = (n) => [].concat(n).every((x) => !(Math.abs(Number(x) || 0) >= 0.5));
  return '<div class="gulir-x"><table class="tl' + (kol ? ' tl-cabang' : ' hp-tabel') + (o.sumber ? ' tl-bersumber' : '') + '"' + (kol ? '' : ' data-hp="tetap"') + '><thead><tr>' +
    '<th' + (kol ? ' data-hp="judul"' : '') + '>Akun</th>' + (o.sumber ? '<th class="tl-k-sumber">Sumber</th>' : '') +
    (kol || ['Rincian', 'Total']).map((k, i) => '<th class="angka"' + (kol ? ' data-hp="' + (i === kol.length - 1 ? 'nilai' : i < 3 ? 'ket' : 'sisa') + '"' : '') + '>' + esc(k) + '</th>').join('') +
    '</tr></thead><tbody>' + isi.map((g) => {
      if (g.hasil) return baris('tl-hasil', esc(g.hasil) + ket(g.ket), g);
      const b = g.baris || [];
      if (!b.length && nolSemua(g.total.nilai)) return '';
      return '<tr class="tl-grup"><td colspan="' + lebar + '">' + esc(g.grup) + '</td></tr>' +
        b.map((r, i) => baris('tl-baris' + (i % 2 ? '' : ' belang') + (i === b.length - 1 ? ' tl-akhir' : ''),
          selAkun(r.kode, r.nama, ket(r.ket), (o.sumber ? '<span class="tl-sumber-hp">' + titikSumber(r.sumber) + '</span>' : '')), r, true)).join('') +
        baris('tl-total', esc(g.total.nama), g.total);
    }).join('') + '</tbody></table></div>';
}
/* Grup aset di Neraca POS dan gabungan; `kel` tiap baris dikirim server (_grupAsetPos), tidak dipetakan ulang di sini. */
const GRUP_ASET = [['kas', 'Kas & bank', 'Total Kas & Bank'], ['persediaan', 'Persediaan', 'Total Persediaan'],
  ['piutang', 'Piutang', 'Total Piutang'], ['lain', 'Aset lain', 'Total Aset Lain']];
/** Tombol "Buka jurnal" di dalam dokumen (Paket 2 butir 2.6 B11). Bukan <button>: pendengar klik sumber
 *  (app.js) sengaja melewati tombol sungguhan; ini elemen ber-atribut sumber yang berpenampilan tombol. */
const tombolJurnalDok = (atr, teks) => atr ? `<span class="tombol" role="button" ${String(atr).replace(/^class="baris-klik"\s*/, '')}>${ikonAksi('jurnal')}<span>${esc(teks || 'Buka jurnal')}</span></span>` : '';
/** Jurnal satu ASET (perolehan + penyusutan/amortisasi, Paket 2 butir 2.6 B12): penanda "| ASET:<kode>" di baris jurnal. */
const atributJurnalAset = (kode, judul) => kode ? atributSumber('laporan_keuangan', 'Buka jurnal aset ' + kode, 'jurnal_dok',
  { penanda: '| ASET:' + kode, judul: judul || 'aset ' + kode }) : '';

/* Jenis alasan void & retur jual (bagian 545) — awalan kolom alasan, "Jenis — keterangan".
   Daftarnya wajib sama dengan 00_Config.gs. Alasan lama/klien lama = "Belum berjenis". */
const JENIS_VOID = ['Salah barang', 'Salah jumlah', 'Salah harga', 'Salah pelanggan', 'Salah cara bayar',
                    'Stok tidak ada', 'Pelanggan batal atau ganti barang', 'Nota dobel', 'Lainnya'];
const JENIS_RETUR = ['Barang rusak atau cacat', 'Klaim garansi', 'Tidak cocok dengan HP pelanggan',
                     'Pelanggan berubah pikiran', 'Salah ambil barang oleh toko', 'Lainnya'];
const BELUM_BERJENIS = 'Belum berjenis';
const rakitAlasan = (jenis, ket) => jenis + ' — ' + ket;
/** { jenis, ket } dari teks alasan tersimpan. */
function uraiAlasan(teks, daftar) {
  const t = String(teks == null ? '' : teks).trim();
  const j = daftar.find((x) => t.indexOf(x + ' —') === 0);
  return j ? { jenis: j, ket: t.slice(j.length + 2).trim() } : { jenis: BELUM_BERJENIS, ket: t };
}
/** Pilihan jenis untuk <select>: kosong dulu, supaya tidak ada jenis yang terpilih tanpa sengaja. */
const opsiJenisAlasan = (daftar) => '<option value="">Pilih jenis alasan…</option>' +
  daftar.map((j) => '<option>' + esc(j) + '</option>').join('');

/** Selang dalam kata: 11 → "11 mnt", 1152 → "19 jam", 3000 → "2 hari"; null bila tak terbaca. */
function teksSelang(menit) {
  if (menit === null || menit === undefined || isNaN(menit)) return '';
  const m = Math.max(0, Math.round(menit));
  return m < 60 ? m + ' mnt' : m < 1440 ? Math.round(m / 60) + ' jam' : Math.round(m / 1440) + ' hari';
}
/** Menit dari a ke b ("yyyy-MM-dd HH:mm:ss" / bentuk T); null bila salah satunya tanpa jam. */
function menitAntara(a, b) {
  const t = (v) => { const s = String(v || ''); return /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(s) ? new Date(s.slice(0, 19).replace(' ', 'T')).getTime() : NaN; };
  const d = (t(b) - t(a)) / 60000;
  return isNaN(d) ? null : d;
}

/* Kotak angka laporan — dipakai Laporan (app.js) dan menu Void Nota/Retur Jual (admin.js, bagian 545). */
/* `atribut` (Paket 2 butir 2.6 tahap 2–3): kotak yang membuka SUMBER angkanya — atributSaringNota,
   atributAsalAngka, atributGulir, atributSumber …; kelas baris-klik digabung ke kelas kotaknya. */
const lapKotak = (label, nilai, ekor, atribut) => `<div class="kartu statistik${atribut ? ' baris-klik' : ''}"${
  atribut ? ' ' + String(atribut).replace(/^class="baris-klik"\s*/, '') : ''}>
  <div class="label">${esc(label)}</div><div class="nilai">${nilai}</div>
  <div class="mini-ekor" title="${esc(String(ekor || '').replace(/<[^>]*>/g, ''))}">${ekor || ''}</div></div>`;
const petakAngka = (daftar, kelas) =>
  `<div class="petak ${kelas || ''}">${daftar.map(a => lapKotak(a.label, a.nilai, a.ekor, a.atribut)).join('')}</div>`;
/** Kotak/baris → bagian lain di LAYAR YANG SAMA (tabel penyusun angkanya), digulir dan disorot
 *  (Paket 2 butir 2.6 blok 4 "saring di tempat"). `sel` relatif terhadap layar yang aktif. */
const atributGulir = (judul, sel) => atributSumber('', 'Ke ' + judul, 'gulir', { sel });
/** Kotak → tabel ber-`data-bagian` (lapTabel) di layar yang sama; `awalan` = judul tabelnya berekor. */
const keBagian = (judul, awalan) => atributGulir(judul, '[data-bagian' + (awalan ? '^' : '') + '="' + judul + '"]');
/** Fokus otomatis yang tidak memunculkan keyboard HP tanpa diminta (PAKET 436.1 B3). Kotak ketik (input teks/angka,
    textarea) hanya difokus bila perangkatnya bermouse (mouseHalus, app.js); tombol, select, dan centang tetap difokus
    di mana pun. Kotak pindai barcode dan cari Kasir TIDAK lewat sini — mereka memang menunggu ketikan/pindaian.
    Memulangkan true bila fokus dipindah. */
function fokusAwal(el) {
  if (!el || !el.focus) return false;
  const ketik = el.matches && el.matches('textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])');
  if (ketik && typeof mouseHalus === 'function' && !mouseHalus()) return false;
  el.focus();
  return true;
}
/** Gaya gulir yang menghormati setelan "kurangi gerak" perangkat (PAKET 436.1 A2): 'smooth', atau 'auto' (langsung
    lompat) bila prefers-reduced-motion: reduce. Dipakai semua scrollIntoView/scrollBy yang tadinya selalu 'smooth'. */
const gayaGulir = () => (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
/* ===== PAKET 444 (ADR-0728): satu tanda untuk semua lompatan =====
   Cincin .sorot-tujuan ±3 dtk di elemen tujuan (dilepas pengatur waktu, juga saat "kurangi gerak" — di sana
   cincinnya diam). Baris yang dimaksud (o.baris) diberi .sorot-baris: warna diam yang TIDAK dilepas di sini. */
const LAMA_SOROT = 3200;
/** o: { baris: [tr…], block, tanpaGulir, lewat (ms yang sudah berjalan, untuk elemen pengganti) } */
function sorotTujuan(el, o) {
  o = o || {};
  while (el && el.parentElement && getComputedStyle(el).display === 'contents') el = el.parentElement;   /* PAKET 20a: kartu kerja */
  if (!el) return null;
  const baris = o.baris ? [...o.baris] : [];
  baris.forEach((tr) => tr.classList.add('sorot-baris'));
  const tampak = baris.find((tr) => tr.getClientRects().length);
  if (!o.tanpaGulir) (tampak || el).scrollIntoView({ behavior: gayaGulir(), block: tampak ? 'center' : (o.block || 'start') });
  const lewat = Math.max(0, Number(o.lewat) || 0);
  el.classList.remove('sorot-tujuan');
  void el.offsetWidth;                 // paksa reflow agar animasi bisa diulang
  el.style.animationDelay = lewat ? '-' + lewat + 'ms' : '';
  el.classList.add('sorot-tujuan');
  clearTimeout(el._lepasSorot);
  el._lepasSorot = setTimeout(() => { el.classList.remove('sorot-tujuan'); el.style.animationDelay = ''; }, Math.max(0, LAMA_SOROT - lewat));
  return el;
}
/** Bagian penyusun angka di layar yang sama: digulir ke sana dan disorot sebentar (dipakai app.js & admin.js). */
function gulirKeSumber(sel) {
  const el = document.querySelector('.layar.aktif ' + sel) || document.querySelector(sel);
  if (!el) return;
  /* Rincian Accurate yang masih tertutup dibuka dulu lewat tombolnya sendiri (keadaan tombolnya ikut) —
     dulu kliknya menggulir ke elemen hidden dan tidak berbuat apa-apa (PAKET 444.2). */
  const tutup = el.closest('.acc-rinci[hidden]');
  if (tutup) { const b = tutup.parentElement && tutup.parentElement.querySelector('[data-rinciacc]'); if (b) b.click(); }
  sorotTujuan(el);
}
/**
 * Lompatan ANTAR layar (PAKET 444.1): tanda dipasang sesudah ISI tujuan tampil, bukan pada rangka; batas tunggu
 * 8 dtk, lewat itu tidak menyala. Bila isinya digambar ulang selama menyala (angka tersimpan lalu segar), cincin
 * dipasang lagi pada elemen baru untuk sisa waktunya. Baris yang dimaksud diingat sebagai NIAT sampai pindah
 * layar atau pengguna mengubah saringan daftarnya — pembuat daftar memanggil tandaiBaris() tiap menggambar.
 */
const Lompat = (() => {
  let tiket = null, niat = null;       // niat: { layar, cabang: [kode…] | null }
  const elLayar = (id) => document.getElementById('layar' + String(id)[0].toUpperCase() + String(id).slice(1));
  function tandaiBaris() {
    if (!niat) return [];
    const L = elLayar(niat.layar);
    if (!L) return [];
    const b = [...L.querySelectorAll('tr[data-dimaksud]')].filter((tr) => !niat.cabang || niat.cabang.includes(tr.dataset.dimaksud));
    b.forEach((tr) => tr.classList.add('sorot-baris'));
    return b;
  }
  function lepasBaris() {
    niat = null;
    document.querySelectorAll('tr.sorot-baris').forEach((tr) => tr.classList.remove('sorot-baris'));
  }
  /** o: { sel (pemilih kartu di layar tujuan), memuat (kartunya harus berisi pemilih ini; tanpa yang cocok jatuh ke
      kartu pertama), tab (nilai data-tab-layar yang dibuka dulu, SEKALI), baris: { cabang } } */
  function keLayar(id, o) {
    o = o || {};
    if (o.baris) {
      /* Cakupan SAMA dengan monitor server (11_Admin.gs): satu cabang → cabang itu; kelompok atau semua → semua
         cabang. Kalau kelompok ikut disaring di sini, jumlah baris yang menyala lebih kecil daripada angka chipnya. */
      const c = String(o.baris.cabang || '').split(',').filter((x) => x && x !== '*');
      niat = { layar: id, cabang: c.length === 1 ? c : null };
    }
    const t = (tiket = { layar: id, mulai: Date.now() });
    let el = null, pasang = 0, tabSudah = !o.tab;
    const memuatIsi = (L) => [...L.querySelectorAll('.rangka, [aria-busy="true"]')].some((x) => x.getClientRects().length);
    const cari = () => {
      const L = elLayar(id);
      if (!L || !L.classList.contains('aktif')) return null;
      /* Tab tujuan dibuka SEKALI: sesudah itu tab milik pengguna — ketukannya ke tab lain tidak ditarik balik. */
      if (!tabSudah) {
        const bt = L.querySelector('[data-tab-layar="' + o.tab + '"]');
        if (!bt) return null;
        tabSudah = true;
        if (!bt.classList.contains('aktif')) { bt.click(); return null; }
      }
      if (memuatIsi(L)) return null;
      const calon = [...L.querySelectorAll(o.sel || '.kartu:not(.statistik)')].filter((x) => x.getClientRects().length && !x.closest('.kartu.statistik'));
      return (o.memuat && calon.find((x) => x.querySelector(o.memuat))) || calon[0] || null;
    };
    const denyut = () => {
      if (tiket !== t) return;
      const kini = Date.now();
      if (!el) {
        if (kini - t.mulai > 8000) return;
        const k = cari();
        if (k) { el = sorotTujuan(k, { baris: o.baris ? tandaiBaris() : null }); pasang = kini; }
      } else if (kini - pasang >= LAMA_SOROT) return;
      else if (el.isConnected && elLayar(id) && memuatIsi(elLayar(id))) {
        /* Cincin sempat terpasang di isi LAMA (layar yang pernah dibuka), lalu isinya dimuat ulang: dilepas dan
           ditunggu lagi, supaya menyala penuh sesudah isi yang dimaksud tampil — bukan habis di atas rangka. */
        clearTimeout(el._lepasSorot); el.classList.remove('sorot-tujuan'); el.style.animationDelay = '';
        el = null;
      } else if (!el.isConnected) {
        /* Elemen DIGANTI (angka tersimpan lalu segar): cincin pindah ke penggantinya untuk sisa waktunya. Elemen
           yang cuma tersembunyi (pengguna pindah tab) dibiarkan — bukan alasan menyalakan kartu lain. */
        const k = cari();
        if (k) el = sorotTujuan(k, { tanpaGulir: true, lewat: kini - pasang, baris: o.baris ? tandaiBaris() : null });
      }
      setTimeout(denyut, 120);
    };
    /* Sesudah giliran ini: pemanggil sering masih menjadwalkan pilih-tab/muat (setTimeout 0) tepat sebelum ke sini. */
    setTimeout(denyut, 0);
  }
  /** Dipanggil bukaLayar: niat baris dan tanda yang masih ditunggu hanya hidup di layar tujuannya. */
  function pindah(id) {
    if (niat && niat.layar !== id) lepasBaris();
    if (tiket && tiket.layar !== id) tiket = null;
  }
  /* Pengguna sendiri mengubah saringan daftar itu → daftarnya bukan lagi daftar yang dimaksud lompatan. */
  const ubah = (e) => {
    if (!niat || !e.target || !e.target.closest) return;
    const L = elLayar(niat.layar);
    if (!L || !L.contains(e.target)) return;
    const isi = e.target.closest('[data-tab-isi]');
    if (!isi || isi.querySelector('tr.sorot-baris')) lepasBaris();
  };
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('change', ubah, true);
    document.addEventListener('input', ubah, true);
  }
  return { keLayar, tandaiBaris, lepasBaris, pindah };
})();
/* pantau = menu Void Nota (bagian 545): dua kotak pertama sama dengan tab Void di Laporan
   Penjualan (sumber yang sama), dua berikutnya cara bayar dan lama tunggu keputusan.
   Ekornya RINGKAS ("terbesar 3,5 jt") — rupiah penuh terpotong di HP. */
function angkaVoidLaporan(d, pantau) {
  const rows = d.nota || [];
  const nilai = rows.reduce((a, b) => a + (Number(b.total) || 0), 0);
  if (pantau) {
    const tanpa = rows.filter(n => n.sesudah && !n.sesudah.ada).length;
    const tunai = rows.filter(n => /(^|\+)tunai(\+|$)/i.test(n.metode || '')).length;
    const besar = rows.reduce((a, b) => Math.max(a, Number(b.total) || 0), 0);
    const tunggu = rows.map(n => menitAntara(n.waktu_minta, n.waktu_putus)).filter(m => m !== null && m >= 0).sort((a, b) => a - b);
    const tengah = tunggu.length ? (tunggu[(tunggu.length - 1) >> 1] + tunggu[tunggu.length >> 1]) / 2 : null;
    /* Menu Void Nota (Paket 2 butir 2.6): keempat angka dari daftar Riwayat void di bawahnya. */
    const keRiwayat = atributGulir('Riwayat void', '[data-bagian="Riwayat void"]');
    return [
      { label: 'Nota void', nilai: rows.length, ekor: rows.length ? tanpa + ' tanpa nota lanjut' : '' },
      { label: 'Nilai', nilai: rp(nilai), ekor: rows.length ? 'terbesar ' + esc(Grafik.ringkas(besar).replace('.', ',')) : '' },
      /* Cara bayar yang gagal dibaca bukan "bukan tunai" (himpunan kosong dari bacaan gagal). */
      (d.rincian_gagal || []).length ? { label: 'Dibayar tunai', nilai: '—', ekor: 'gagal dibaca' }
        : { label: 'Dibayar tunai', nilai: tunai, ekor: rows.length ? (rows.length - tunai) + ' bukan tunai' : '' },
      { label: 'Tunggu keputusan', nilai: tengah === null ? '—' : teksSelang(tengah),
        ekor: tunggu.length ? 'terlama ' + teksSelang(tunggu[tunggu.length - 1]) : 'tanpa pengajuan' }
    ].map((k) => ({ ...k, atribut: keRiwayat }));
  }
  const perOrang = {};
  rows.forEach(n => {
    const k = n.dibatalkan_oleh || '(tidak tercatat)';
    perOrang[k] = (perOrang[k] || 0) + 1;
  });
  /* Nota terbanyak dulu, seri → nama (ADR-0634): ekor dua nama tidak menyembunyikan pelaku terbanyak. */
  const orang = Object.keys(perOrang).sort((a, b) => perOrang[b] - perOrang[a] || a.localeCompare(b));
  /* Paket 2 butir 2.6: tab Void Laporan Penjualan — angka = jumlah tabel di bawahnya (atributGulir). */
  const ke = atributGulir('Riwayat void', '[data-bagian="Riwayat void"]');
  return [
    { label: 'Nota void', nilai: rows.length, ekor: '', atribut: ke },
    { label: 'Nilai', nilai: rp(nilai), ekor: '', atribut: ke },
    { label: 'Barang kembali', nilai: rows.reduce((a, b) => a + (b.item || []).length, 0), ekor: 'baris nota',
      atribut: atributGulir('Barang pada nota yang di-void', '[data-bagian="Barang pada nota yang di-void"]') },
    { label: 'Pelaku void', nilai: Object.keys(perOrang).length, atribut: atributAsalAngka({ ket: 'Orang yang mem-void nota pada periode ini.', judul: 'Pelaku void',
        baris: orang.map((k) => ({ label: k, nilai: perOrang[k] + ' nota' })), total: { label: 'Nota void', nilai: String(rows.length) } }),
      ekor: orang.slice(0, 2).map(k => esc(k) + ' ' + perOrang[k] + 'x').join(' · ') }
  ];
}

/* ==================== KALENDER RENTANG (ADR-0637, PAKET 8.6) ====================
   Pemilik: "cukup satu kalender saja bisa menitik awal dan akhir seperti di traveloka". Baris Kustom
   = SATU kotak (ikon + "09/11/26 – 21/11/26"); dua kotak tanggal tetap ADA sebagai penyimpan nilai
   (tersembunyi, data-tgl supaya rapikanTanggal melewatinya) — pemuat yang membaca $('#xDari').value
   tidak disentuh. Ketukan pertama = awal, kedua = akhir (lebih awal → jadi awal baru); kedua nilai
   diisi BERSAMAAN saat akhir diketuk, lalu layar memuat sekali. Ditutup sebelum itu: tidak ada yang
   berubah. Nilai tanggal tidak pernah setengah terisi — menggantikan kolomBerubah (bagian 444). */
const KAL_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const KAL_HARI = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const IKON_KALENDER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>';
const _tambahHariIso = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return tanggalLokal(d); };
const _lamaHariIso = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5) + 1;

const Periode = {
  PILIHAN: PERIODE_PILIHAN, BULANAN: PERIODE_BULANAN,
  rentang: rentangPeriode, bulan: bulanPeriode,
  /* PAKET 473: layar yang SELALU satu hari (Absensi › Foto Harian). Opt-in lewat o.satu; daftar layar lain tetap. */
  SATU_HARI: [['hari', 'Hari ini'], ['kemarin', 'Kemarin'], ['kustom', 'Pilih tanggal…']],
  /** id dropdown → { o, selesai }: dipakai kotak rentang (klik) dan dropdown "Kustom…". */
  _kustom: {},
  _kal: null,
  /**
   * @param o { id, dari, sampai?, kustom?, nilai?, bulanan?, label?, judul?, nilaiDari?, nilaiSampai?, maksHari?, semua? }
   *   `semua: true` menambah opsi "Semua periode" PALING ATAS (PAKET 441.1) — opt-in per layar; daftar
   *   PERIODE_PILIHAN tidak berubah, jadi dropdown layar lain tidak bertambah.
   *   `satu: true` = satu hari saja (PAKET 473): tiga pilihan SATU_HARI, kalendernya memilih satu tanggal;
   *   kedua kotak nilai (dari, sampai) selalu berisi tanggal yang sama.
   *   `label` membungkus dropdown dalam kotak berlabel (baris saringan Poin/Keuangan);
   *   `nilaiDari/nilaiSampai` mengisi rentang kustom yang sudah pernah dipilih (Dashboard
   *   menggambar ulang barnya tiap memuat). `maksHari` membatasi panjang rentang di kalender.
   */
  html(o) {
    const nilai = o.nilai || 'hari';
    const pil = o.satu ? Periode.SATU_HARI : o.bulanan ? PERIODE_BULANAN : (o.semua ? [['semua', 'Semua periode']].concat(PERIODE_PILIHAN) : PERIODE_PILIHAN);
    const aman = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const sel = '<select id="' + o.id + '" class="kendali-tetap periode-pilih" title="' + aman(o.judul || 'Periode') + '">' +
      pil.map(([v, l]) => '<option value="' + v + '"' + (v === nilai ? ' selected' : '') + '>' + l + '</option>').join('') +
      '</select>';
    let isi;
    if (o.bulanan) {
      isi = '<input type="month" id="' + o.dari + '" value="' + (o.nilaiDari || bulanPeriode(nilai) || '') + '" title="Bulan">';
    } else {
      const r = rentangPeriode(nilai);
      const d = o.nilaiDari || (r ? r.dari : ''), s = o.nilaiSampai || (r ? r.sampai : '');
      isi = '<input type="date" id="' + o.dari + '" value="' + aman(d) + '" data-tgl="1" hidden>' +
            '<input type="date" id="' + o.sampai + '" value="' + aman(s) + '" data-tgl="1" hidden>' +
            '<button type="button" class="rk-kotak" id="' + o.id + 'Kotak" data-periode-kotak="' + o.id + '" aria-haspopup="dialog" title="' + (o.satu ? 'Pilih tanggal' : 'Pilih rentang tanggal') + '">' +
            IKON_KALENDER + '<span>' + aman(Periode.teks(d, s, o.satu)) + '</span></button>';
    }
    const kustom = '<span class="rentang-kustom' + (o.bulanan ? '' : ' rentang-satu') + '" id="' + (o.kustom || (o.id + 'Kustom')) + '"' + (nilai === 'kustom' ? '' : ' hidden') + '>' + isi + '</span>';
    return (o.label ? '<div class="kendali-tetap"><label>' + aman(o.label) + '</label>' + sel + '</div>' : sel) + kustom;
  },
  /** Teks kotak rentang: "09/11/26 – 21/11/26" (tglTampil, standar layar); `satu` = satu tanggal saja. */
  teks(dari, sampai, satu) {
    return dari && sampai ? (satu ? tglTampil(dari) : tglTampil(dari) + ' – ' + tglTampil(sampai)) : 'Pilih tanggal';
  },
  /** Tulis teks kotak dari nilai kedua kotak tanggal. */
  segarkan(o) {
    const k = document.getElementById(o.id + 'Kotak'), d = document.getElementById(o.dari), s = o.sampai ? document.getElementById(o.sampai) : null;
    const span = k && k.querySelector('span');
    if (span) span.textContent = Periode.teks(d ? d.value : '', s ? s.value : '', o.satu);
  },
  /** Isi rentang kustom dari kode (drill-down Laporan): kedua nilai sekaligus, kotaknya ikut. */
  isi(o, dari, sampai) {
    Periode.terapkan(o, 'kustom');
    const d = document.getElementById(o.dari), s = document.getElementById(o.sampai);
    if (d) d.value = dari;
    if (s) s.value = sampai;
    Periode.segarkan(o);
  },
  /** Terapkan pilihan: isi kolom tanggal (atau buka kustom). @return true bila rentangnya lengkap. */
  terapkan(o, jenis) {
    const sel = document.getElementById(o.id);
    if (sel && sel.value !== jenis) sel.value = jenis;
    const kustom = document.getElementById(o.kustom || (o.id + 'Kustom'));
    const dari = document.getElementById(o.dari), sampai = o.sampai ? document.getElementById(o.sampai) : null;
    if (o.bulanan) {
      const b = bulanPeriode(jenis);
      if (kustom) kustom.hidden = !!b;
      if (b && dari) dari.value = b;
      return !!(dari && dari.value);
    }
    const r = rentangPeriode(jenis);
    if (kustom) kustom.hidden = !!r;
    if (r) { if (dari) dari.value = r.dari; if (sampai) sampai.value = r.sampai; }
    Periode.segarkan(o);
    if (jenis === 'semua') return true;   // tanpa batas bawah: rentangnya memang tidak punya "dari"
    return !!(dari && dari.value && sampai && sampai.value && dari.value <= sampai.value);
  },
  /** Daftarkan apa yang dijalankan saat rentang kustom DITERAPKAN (tombol Terapkan, ADR-0641). */
  saatKustom(o, selesai) { Periode._kustom[o.id] = { o, selesai }; },
  /**
   * Buka kalender rentang di bawah kotaknya (PC/tablet) atau di tengah bertirai (lebar < 600 atau
   * tinggi < 560). `batal` dijalankan bila ditutup tanpa Terapkan (Batal, Esc, ketuk di luar).
   * Tanggal akhir TIDAK memuat sendiri: Terapkan yang mengisi kedua nilai dan memuat satu kali —
   * kecualian atas "setiap perubahan langsung memuat", hanya untuk kalender Kustom (ADR-0641).
   */
  bukaKalender(o, batal) {
    Periode.tutupKalender(false);
    const d = document.getElementById(o.dari), s = document.getElementById(o.sampai);
    const kini = tanggalLokal(new Date());
    const awal = d && d.value ? d.value : '', akhir = s && s.value ? s.value : '';
    const k = Periode._kal = { o, batal, kini, awal, akhir, pilih: false,
      bulan: (akhir || awal || kini).slice(0, 7), fokus: akhir || awal || kini };
    const tengah = window.innerWidth < 600 || window.innerHeight < 560;
    if (tengah) {
      k.tirai = document.createElement('div');
      k.tirai.className = 'rk-tirai';
      k.tirai.addEventListener('click', () => Periode.tutupKalender(true));
      document.body.appendChild(k.tirai);
    }
    k.el = document.createElement('div');
    k.el.className = 'rk' + (tengah ? ' rk-tengah' : '');
    k.el.setAttribute('role', 'dialog');
    k.el.setAttribute('aria-label', o.satu ? 'Pilih tanggal' : 'Pilih rentang tanggal');
    k.el.addEventListener('click', Periode._klikKalender);
    document.body.appendChild(k.el);
    k.tutupLuar = (e) => {
      if (!Periode._kal || k.el.contains(e.target) || (k.tirai && e.target === k.tirai)) return;
      const kotak = document.getElementById(o.jangkar || (o.id + 'Kotak'));
      /* Ketukan di kotaknya sendiri MENUTUP: klik yang menyusul jangan membukanya lagi. */
      if (kotak && kotak.contains(e.target)) { e.preventDefault(); e.stopPropagation(); Periode._tutupDiKotak = Date.now(); }
      Periode.tutupKalender(true);
    };
    k.tombol = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); e.preventDefault();
      Periode.tutupKalender(true);
    };
    k.posisi = () => Periode._posisiKalender();
    setTimeout(() => { if (Periode._kal === k) document.addEventListener('pointerdown', k.tutupLuar, true); }, 0);
    document.addEventListener('keydown', k.tombol, true);
    window.addEventListener('resize', k.posisi);
    Periode._gambarKalender();
    const f = k.el.querySelector('.rk-t.awal:not([disabled])') || k.el.querySelector('.rk-t:not([disabled])');
    if (f) f.focus();
  },
  /** Tutup kalender. `batal` = ditutup tanpa rentang lengkap → panggil batal pemanggil. */
  tutupKalender(batal) {
    const k = Periode._kal;
    if (!k) return;
    Periode._kal = null;
    document.removeEventListener('pointerdown', k.tutupLuar, true);
    document.removeEventListener('keydown', k.tombol, true);
    window.removeEventListener('resize', k.posisi);
    if (k.el) k.el.remove();
    if (k.tirai) k.tirai.remove();
    const kotak = document.getElementById(k.o.jangkar || (k.o.id + 'Kotak'));
    try { if (kotak && kotak.offsetParent) kotak.focus(); } catch (e) { /* kotaknya sudah digambar ulang */ }
    if (batal && k.batal) k.batal();
  },
  _gambarKalender() {
    const k = Periode._kal;
    if (!k) return;
    const [th, bl] = k.bulan.split('-').map(Number);
    const maks = k.o.maksHari && k.pilih ? _tambahHariIso(k.awal, k.o.maksHari - 1) : '';
    const ada = !!(k.awal && k.akhir);
    let isi = KAL_HARI.map((n, i) => '<span class="rk-h' + (i === 6 ? ' min' : '') + '">' + n + '</span>').join('');
    const depan = (new Date(th, bl - 1, 1).getDay() + 6) % 7;
    for (let i = 0; i < depan; i++) isi += '<span class="rk-t luar" aria-hidden="true"></span>';
    const akhirBulan = new Date(th, bl, 0).getDate();
    for (let n = 1; n <= akhirBulan; n++) {
      const t = new Date(th, bl - 1, n), s = tanggalLokal(t), kls = ['rk-t'];
      if ((t.getDay() + 6) % 7 === 6) kls.push('min');
      const mati = s > k.kini || (maks && s > maks);
      if (s === k.kini) kls.push('hari-ini');
      if (s === k.awal) kls.push('awal');
      if (ada && s === k.awal && k.akhir !== k.awal) kls.push('ada-akhir');
      if (ada && s === k.akhir && k.akhir !== k.awal) kls.push('akhir');
      if (ada && s > k.awal && s < k.akhir) kls.push('dalam');
      isi += '<button type="button" class="' + kls.join(' ') + '" data-tgl-kal="' + s + '"' + (mati ? ' disabled' : '') +
        ' aria-label="' + tglTampil(s) + '"' + (s === k.awal || s === k.akhir ? ' aria-pressed="true"' : '') + '>' + n + '</button>';
    }
    const lanjut = k.bulan < k.kini.slice(0, 7);
    const kanan = k.o.satu ? '' : ada ? _lamaHariIso(k.awal, k.akhir) + ' hari' : (k.o.maksHari ? 'maks. ' + k.o.maksHari + ' hari' : '');
    const ringkas = k.o.satu ? '<span><i>Tanggal</i><b>' + (ada ? tglTampil(k.awal) : '<u>pilih</u>') + '</b></span>'
      : '<span><i>Awal</i><b>' + (k.awal ? tglTampil(k.awal) : '<u>pilih</u>') + '</b></span>' +
        '<span class="rk-panah">→</span><span><i>Akhir</i><b>' + (ada ? tglTampil(k.akhir) : '<u>pilih</u>') + '</b></span>';
    k.el.innerHTML = '<div class="rk-kepala"><button type="button" data-bulan-kal="-1" aria-label="Bulan sebelumnya">‹</button>' +
      '<b>' + KAL_BULAN[bl - 1] + ' ' + th + '</b>' +
      '<button type="button" data-bulan-kal="1" aria-label="Bulan berikutnya"' + (lanjut ? '' : ' disabled') + '>›</button></div>' +
      '<div class="rk-grid">' + isi + '</div>' +
      '<div class="rk-kaki"><div class="rk-ringkas">' + ringkas + '</div>' +
      '<span class="rk-lama">' + kanan + '</span></div>' +
      '<div class="rk-aksi"><button type="button" class="rk-batal" data-kal-batal>Batal</button>' +
      '<button type="button" class="rk-terap" data-kal-terapkan' + (k.pilih && k.akhir ? '' : ' disabled') + '>Terapkan</button></div>';
    Periode._posisiKalender();
  },
  _posisiKalender() {
    const k = Periode._kal;
    if (!k || !k.el) return;
    if (k.tirai) return;   // di tengah lewat CSS (.rk-tengah)
    const kotak = document.getElementById(k.o.jangkar || (k.o.id + 'Kotak'));
    const r = kotak ? kotak.getBoundingClientRect() : { left: 12, right: 12, top: 12, bottom: 12 };
    const w = k.el.offsetWidth, h = k.el.offsetHeight;
    k.el.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w)) + 'px';
    /* Di bawah kotaknya; tidak muat → di atasnya; tidak muat juga → setinggi layar yang tersisa. */
    const bawah = r.bottom + 6, atas = r.top - h - 6;
    k.el.style.top = (bawah + h <= window.innerHeight - 8 ? bawah : (atas >= 8 ? atas : Math.max(8, window.innerHeight - h - 8))) + 'px';
  },
  _klikKalender(e) {
    const k = Periode._kal;
    if (!k) return;
    const geser = e.target.closest('[data-bulan-kal]');
    if (geser && !geser.disabled) {
      const [th, bl] = k.bulan.split('-').map(Number);
      const d = new Date(th, bl - 1 + Number(geser.dataset.bulanKal), 1);
      k.bulan = tanggalLokal(d).slice(0, 7);
      Periode._gambarKalender();
      const t = k.el.querySelector('[data-bulan-kal="' + geser.dataset.bulanKal + '"]');
      if (t && !t.disabled) t.focus();
      return;
    }
    if (e.target.closest('[data-kal-batal]')) { Periode.tutupKalender(true); return; }
    const terap = e.target.closest('[data-kal-terapkan]');
    if (terap) {
      if (terap.disabled || !k.pilih || !k.akhir) return;
      /* Kedua nilai diisi BERSAMAAN, lalu memuat satu kali (ADR-0641). */
      const o = k.o, dari = document.getElementById(o.dari), sampai = document.getElementById(o.sampai);
      if (dari) dari.value = k.awal;
      if (sampai) sampai.value = k.akhir;
      Periode.segarkan(o);
      Periode.tutupKalender(false);
      const r = Periode._kustom[o.id];
      if (r && r.selesai) r.selesai();
      return;
    }
    const sel = e.target.closest('[data-tgl-kal]');
    if (!sel || sel.disabled) return;
    const s = sel.dataset.tglKal;
    /* Satu hari (PAKET 473): satu ketukan sudah lengkap; Terapkan tetap yang memuat. */
    if (k.o.satu) {
      k.pilih = true; k.awal = k.akhir = s;
      Periode._gambarKalender();
      const tp = k.el.querySelector('[data-kal-terapkan]');
      if (tp) tp.focus();
      return;
    }
    /* Ketukan pertama = awal (rentang lama dilupakan); yang lebih awal = awal baru; sesudah tanggal
       akhir terpilih, ketukan berikutnya memulai rentang baru. Tanggal akhir hanya MENYALAKAN Terapkan. */
    if (!k.pilih || k.akhir || s < k.awal) {
      k.pilih = true; k.awal = s; k.akhir = '';
      Periode._gambarKalender();
      const f = k.el.querySelector('[data-tgl-kal="' + s + '"]');
      if (f) f.focus();
      return;
    }
    k.akhir = s;
    Periode._gambarKalender();
    const t = k.el.querySelector('[data-kal-terapkan]');
    if (t) t.focus();
  },
  /** Pasang pendengar: dropdown memuat sendiri; Kustom… membuka kalender, rentangnya yang memuat. */
  pasang(o, muat) {
    const sel = document.getElementById(o.id);
    if (!sel || sel.dataset.periodeSiap) return;
    sel.dataset.periodeSiap = '1';
    /* Pilihan yang sedang DIMUAT: kalender yang ditutup tanpa rentang mengembalikan dropdown ke sini. */
    let dimuat = sel.value;
    Periode.saatKustom(o, () => { dimuat = 'kustom'; muat('kustom'); });
    sel.addEventListener('change', () => {
      if (sel.value === 'kustom' && !o.bulanan) {
        const kembali = dimuat;
        Periode.terapkan(o, 'kustom');
        Periode.bukaKalender(o, () => { if (kembali !== 'kustom') Periode.terapkan(o, kembali); });
        return;
      }
      if (Periode.terapkan(o, sel.value) && sel.value !== 'kustom') { dimuat = sel.value; muat(sel.value); }
    });
    /* Varian bulanan: kotak bulan tetap memuat sendiri saat diganti. */
    if (o.bulanan) {
      const el = document.getElementById(o.dari);
      if (el) el.addEventListener('change', () => { if (sel.value === 'kustom' && Periode.terapkan(o, 'kustom')) muat('kustom'); });
    }
  }
};
/* Kotak rentang membuka kalendernya — satu pendengar untuk semua layar (kotaknya bisa digambar ulang). */
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('click', (e) => {
    const kotak = e.target && e.target.closest && e.target.closest('[data-periode-kotak]');
    if (!kotak) return;
    if (Date.now() - (Periode._tutupDiKotak || 0) < 700) { Periode._tutupDiKotak = 0; return; }
    const r = Periode._kustom[kotak.dataset.periodeKotak];
    if (r) Periode.bukaKalender(r.o);
  });
}

var IKON_SUMBER = {
  /* --- Menu sidebar --- */
  dashboard : 'layout-dashboard',
  persetujuan: 'stamp',
  /* Bagian 306. Satu gambar untuk satu arti: shield-check sudah Audit,
     smartphone sudah Perangkat & Printer. */
  jurnal    : 'book-lock',
  peran     : 'shield-user',
  perangkat : 'tablet-smartphone',
  lonceng   : 'bell',
  /* pesan WhatsApp (bagian 344) */
  pesan     : 'message-circle',
  /* teks berjalan di bilah atas (bagian 511) — pesan sudah dipakai WhatsApp */
  megafon   : 'megaphone',
  /* Absen petugas (bagian 519): tombol header/login dan kelompok setelannya. */
  absen     : 'user-check',
  /* Tombol yang memotret saat ditekan: Absen masuk/keluar (Paket 5 butir 5.11).
     absen.html menyalin jalurnya (halaman itu tidak memuat pos.js); salinannya dijaga uji.js. */
  kamera    : 'camera',
  kasir     : 'shopping-cart',
  riwayat   : 'history',
  shift     : 'clock',
  kas       : 'banknote',
  /* PAKET 18.1 (ADR-0682): Kiriman Internal — barang grosir diangkut ke unit ecer. */
  kiriman   : 'forklift',
  retur     : 'undo-2',
  pembatalan: 'circle-slash-2',
  produk    : 'package',
  stok      : 'boxes',
  transfer  : 'arrow-left-right',
  permintaan: 'file-text',
  opname    : 'clipboard-list',
  /* Barang Rusak (PAKET 430.2): kotak barang dengan tanda kurang — stok yang dikeluarkan. */
  rusak     : 'package-minus',
  pembelian : 'truck',
  returbeli : 'package-x',
  pelanggan : 'contact',
  supplier  : 'handshake',
  petugas   : 'id-card-lanyard',
  piutang   : 'receipt-text',
  utang     : 'credit-card',
  laporan   : 'chart-column',
  poin      : 'star',
  keuangan  : 'wallet',
  diskon    : 'percent',
  pulsa: 'signal',
  /* Modul Produksi voucher/perdana (bagian 445). */
  produksi: 'factory',
  accurate: 'file-spreadsheet',
  konsolidasi: 'layers',
  aset      : 'armchair',
  gaji      : 'hand-coins',
  coa       : 'list-tree',
  pengguna  : 'users',
  cabang    : 'store',
  sistem    : 'settings',
  audit     : 'shield-check',
  arsip     : 'archive',
  akun      : 'circle-user',
  tentang   : 'info',
  /* pita hasil aksi (bagian 472); jenis info memakai `tentang` */
  hasilOk   : 'circle-check',
  hasilGalat: 'circle-alert',
  bantuan   : 'circle-help',
  pengaturan: 'smartphone',
  /* --- Tindakan: tombol dan bar alat --- */
  tambah    : 'plus',
  cari      : 'search',
  saring    : 'funnel',
  segarkan  : 'refresh-cw',
  kirim     : 'arrow-right',
  terima    : 'arrow-down-to-line',
  tampil    : 'eye',
  hapus     : 'trash-2',
  tahan     : 'pause',
  kosongkan : 'list-x',
  /* --- Tindakan baris perangkat (dulu kamus lokal kedua di admin.js) --- */
  setujui   : 'check',
  /* Redeem bonus poin aplikasi inject (bagian 542). */
  bonus     : 'gift',
  blokir    : 'ban',
  /* `meja` SENGAJA bukan `store`: `cabang` sudah memakai store, dan satu
     gambar untuk dua arti di aplikasi yang sama membuat keduanya berhenti
     berarti. "Tetapkan meja" itu menempatkan perangkat pada satu titik,
     jadi penunjuk tempat. Sebelumnya ia memakai `buka_menu` — chevron ke
     bawah, murni panah, yang tidak menyebut apa pun tentang meja. */
  meja      : 'map-pin',
  reset_pin : 'key-round',
  atur_akses: 'sliders-horizontal',
  /* PAKET 436.5: "Atur angka Dashboard" (⋮ bar Dashboard) — settings-2 belum dipakai arti lain. */
  atur_angka: 'settings-2',
  /* Suara laci saat nota tercetak di gambar toko Dashboard (⋮ Dashboard): nyala / mati. */
  suara     : 'volume-2',
  suara_mati: 'volume-x',
  /* --- Tindakan back office: baris tabel dan kaki dialog --- */
  ubah      : 'square-pen',
  simpan    : 'save',
  batal     : 'x',
  /* Barcode, bukan tag (pemilik 16 Okt 2026, bagian 418: "ikon labelnya kayak
     label baju, padahal label itu barcode"); lalu scan-barcode — barcode di
     dalam bingkai — dipilih pemilik dari tiga calon (bagian 423). */
  label     : 'scan-barcode',
  ekspor    : 'download',
  impor     : 'upload',
  jalankan  : 'play',
  cetak     : 'printer',
  /* PAKET 430.10: Hubungkan printer dan Kirim sekarang (antrean offline) di Akun › Perangkat & Printer. */
  bluetooth : 'bluetooth',
  kirim_antre: 'send',
  bayar     : 'banknote-arrow-up',
  nonaktif  : 'circle-slash',
  /* Aset yang dijual, dihibahkan, atau dibuang KELUAR dari buku — pintu
     dengan panah keluar, bukan `hapus`: datanya tetap ada, yang berakhir
     kepemilikannya. Tempat sampah di situ akan terbaca sebagai hapus
     baris, dan orang akan takut menekannya justru saat harus. */
  lepas     : 'log-out',
  balik     : 'rotate-ccw',
  /* --- Kendali antarmuka. Dulu digambar sebaris di admin.js dan index.html --- */
  titik_tiga: 'ellipsis-vertical',
  buka_menu : 'chevron-down',
  tutup_menu: 'chevron-up',
  peringatan: 'triangle-alert',
  /* --- Petak angka Dashboard. Dulu kamus kedua (IKON_KPI) di admin.js --- */
  omzet     : 'trending-up',
  nota      : 'receipt-text',
  rata      : 'circle-divide',
  laba      : 'coins',
  margin    : 'percent',
  nilai     : 'package',
  hari      : 'calendar-days',
  mati      : 'package-x',
  kritis    : 'triangle-alert',
  /* --- Kelompok layar Pengaturan. Dulu kamus ketiga (IKON_SETTING) --- */
  usaha     : 'store',
  pajak     : 'landmark',
  struk     : 'receipt-text',
  tampilan  : 'monitor',
  lain      : 'circle-help',
  gembok    : 'lock',
  terang    : 'sun',
  gelap     : 'moon',
  /* --- Layar Keuangan --- */
  neraca    : 'scale',
  /* PAKET 22.3: salin alamat absen (Absensi) — ikon polos, bukan tombol berteks. */
  salin     : 'copy',
  /* PAKET 22.1: panah baris tab yang tidak muat (perangkat ber-mouse). */
  tab_kiri  : 'chevron-left',
  tab_kanan : 'chevron-right',
  /* PAKET 435.4: tombol × "Hapus pencarian" di kolom cari. BUKAN `batal` (x polos = Batal/Tutup). */
  hapus_cari: 'circle-x'
};

var IKON = {
  /* --- Menu sidebar --- */
  dashboard : '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  jurnal    : '<path d="M18 6V4a2 2 0 1 0-4 0v2"/><path d="M20 15v6a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H10"/><rect x="12" y="6" width="8" height="5" rx="1"/>',
  peran     : '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M6.376 18.91a6 6 0 0 1 11.249.003"/><circle cx="12" cy="11" r="4"/>',
  perangkat : '<rect width="10" height="14" x="3" y="8" rx="2"/><path d="M5 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2h-2.4"/><path d="M8 18h.01"/>',
  persetujuan: '<path d="M14 13V8.5C14 7 15 7 15 5a3 3 0 0 0-6 0c0 2 1 2 1 3.5V13"/><path d="M20 15.5a2.5 2.5 0 0 0-2.5-2.5h-11A2.5 2.5 0 0 0 4 15.5V17a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1z"/><path d="M5 22h14"/>',
  lonceng   : '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
  pesan     : '<path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/>',
  megafon   : '<path d="M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"/><path d="M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14"/><path d="M8 6v8"/>',
  absen     : '<path d="m16 11 2 2 4-4"/><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
  kamera    : '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>',
  kasir     : '<path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18"/><path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25"/><circle cx="18" cy="20" r="2"/><circle cx="8" cy="20" r="2"/>',
  riwayat   : '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  /* Shift = jam kerja kasir. `history` di atas punya panah di luar
     lingkarannya; itu satu-satunya beda keduanya di 18px, dan ia cukup. */
  shift     : '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  /* Kas: lembar uang. SENGAJA bukan dompet (itu Keuangan) dan bukan
     kereta belanja (itu Kasir) — ini uang laci yang bergerak di luar
     penjualan, bukan laporan dan bukan transaksi jual. */
  kas       : '<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
  kiriman   : '<path d="M12 12H5a2 2 0 0 0-2 2v5"/><path d="M15 19h7"/><path d="M16 19V2"/><path d="M6 12V7a2 2 0 0 1 2-2h2.172a2 2 0 0 1 1.414.586l3.828 3.828A2 2 0 0 1 16 10.828"/><path d="M7 19h4"/><circle cx="13" cy="19" r="2"/><circle cx="5" cy="19" r="2"/>',
  retur     : '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  produk    : '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/>',
  stok      : '<path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z"/><path d="m7 16.5-4.74-2.85"/><path d="m7 16.5 5-3"/><path d="M7 16.5v5.17"/><path d="M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z"/><path d="m17 16.5-5-3"/><path d="m17 16.5 4.74-2.85"/><path d="M17 16.5v5.17"/><path d="M7.97 4.42A2 2 0 0 0 7 6.13v4.37l5 3 5-3V6.13a2 2 0 0 0-.97-1.71l-3-1.8a2 2 0 0 0-2.06 0l-3 1.8Z"/><path d="M12 8 7.26 5.15"/><path d="m12 8 4.74-2.85"/><path d="M12 13.5V8"/>',
  transfer  : '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
  /* Permintaan: lembar dokumen. SENGAJA bukan papan jepit (itu Opname)
     dan bukan panah (itu Transfer) — ketiganya duduk berurutan di grup
     Persediaan, dan di 18px ketiganya harus bisa dibedakan sekali lihat. */
  permintaan: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  rusak     : '<path d="M12 22V12"/><path d="M16 17h6"/><path d="M21 13V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.729l7 4a2 2 0 0 0 2 .001l1.675-.955"/><path d="M3.29 7 12 12l8.71-5"/><path d="m7.5 4.27 8.997 5.148"/>',
  opname    : '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
  /* Pembelian: truk — barang datang dari supplier. */
  pembelian : '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  /* Retur Beli: kotak bertanda silang. Kamus lama SENGAJA memakai truk
     berputar arah dengan alasan "dua kotak nyaris kembar di 18px".
     Alasan itu ditulis untuk dua kotak POLOS. Silang Lucide memakan
     separuh kanan kotaknya dan terbaca jelas di 18px — sudah diperiksa
     berdampingan dengan `produk` sebelum diganti. */
  returbeli : '<path d="M12 22V12"/><path d="m16.5 14.5 5 5"/><path d="m16.5 19.5 5-5"/><path d="M21 10.5V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.729l7 4a2 2 0 0 0 2 .001l.13-.074"/><path d="M3.29 7 12 12l8.71-5"/><path d="m7.5 4.27 8.997 5.148"/>',
  pelanggan : '<path d="M16 2v2" /><path d="M7 21v-2a2 2 0 012-2h6a2 2 0 012 2v2" /><path d="M8 2v2" /><circle cx="12" cy="10" r="3" /><rect x="3" y="3" width="18" height="18" rx="2" />',
  supplier  : '<path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/><path d="M3 4h8"/>',
  /* Petugas: kartu nama bertali. SENGAJA bukan ikon orang seperti
     Pengguna/Akun — di 18px ketiganya akan tampak kembar padahal
     artinya jauh berbeda: Pengguna itu akun yang bisa masuk,
     Petugas itu orang yang berjualan. */
  petugas   : '<path d="M13.5 8h-3"/><path d="m15 2-1 2h3a2 2 0 012 2v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6a2 2 0 012-2h3"/><path d="M16 22a4 4 0 00-8 0"/><path d="m9 2 3 6"/><circle cx="12" cy="15" r="3"/>',
  /* Piutang: nota bergaris. Dibedakan BENTUKNYA dari Utang (kartu),
     bukan cuma dibalik arah panahnya: dua ikon yang nyaris sama di
     grup yang sama justru membuat orang salah pilih.
     Bukan `receipt` polos — isi ikon itu lambang dolar. */
  piutang   : '<path d="M13 16H8"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z"/>',
  utang     : '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/><path d="M6 14h2"/>',
  laporan   : '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  /* Poin: bintang penghargaan, SENGAJA bukan koin — poin memang bukan uang. */
  poin      : '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
  keuangan  : '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  diskon    : '<line x1="19" x2="5" y1="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  /* Batang sinyal — sumber saldo pulsa. Sengaja BUKAN dompet: dompet sudah
     dipakai menu Keuangan, dan dua menu berikon sama di sidebar yang sama
     panjangnya membuat orang menghitung posisi, bukan mengenali gambar. */
  produksi: '<path d="M12 16h.01"/><path d="M16 16h.01"/><path d="M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a.5.5 0 0 0-.769-.422l-4.462 2.844A.5.5 0 0 1 15 10.5v-2a.5.5 0 0 0-.769-.422L9.77 10.922A.5.5 0 0 1 9 10.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z"/><path d="M8 16h.01"/>',
  pulsa: '<path d="M2 20h.01"/><path d="M7 20v-4"/><path d="M12 20v-8"/><path d="M17 20V8"/><path d="M22 4v16"/>',
  /* Tumpukan lapis — tiga sumber yang ditumpuk jadi satu angka. */
  accurate: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/>',
  konsolidasi: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/>',
  pengguna  : '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
  cabang    : '<path d="M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5"/><path d="M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244"/><path d="M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05"/>',
  sistem    : '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
  audit     : '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  arsip     : '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  akun      : '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662"/>',
  tentang   : '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  hasilOk   : '<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>',
  hasilGalat: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  /* Bantuan: tanda tanya dalam lingkaran — dibedakan dari Tentang
     (huruf "i") supaya dua menu berdekatan tidak terlihat sama sekilas. */
  bantuan   : '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  pengaturan: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  /* --- Tindakan: tombol dan bar alat --- */
  tambah    : '<path d="M5 12h14"/><path d="M12 5v14"/>',
  cari      : '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
  saring    : '<path d="M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z"/>',
  segarkan  : '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  kirim     : '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  terima    : '<path d="M12 17V3"/><path d="m6 11 6 6 6-6"/><path d="M19 21H5"/>',
  tampil    : '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  hapus     : '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  /* Tahan = jeda. Dua batang, bukan jam atau panah: tombol ini
     menghentikan sementara, bukan menunda ke waktu tertentu. */
  tahan     : '<rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/>',
  /* Kosongkan = seluruh daftar keranjang dicoret. SENGAJA beda dari
     `hapus` (tong sampah): hapus membuang satu baris, kosongkan
     mengosongkan semuanya. */
  kosongkan : '<path d="M16 5H3"/><path d="M11 12H3"/><path d="M16 19H3"/><path d="m15.5 9.5 5 5"/><path d="m20.5 9.5-5 5"/>',
  /* --- Tindakan baris perangkat (dulu kamus lokal kedua di admin.js) --- */
  setujui   : '<path d="M20 6 9 17l-5-5"/>',
  bonus     : '<path d="M12 7v14"/><path d="M20 11v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="M7.5 7a1 1 0 0 1 0-5A4.8 8 0 0 1 12 7a4.8 8 0 0 1 4.5-5 1 1 0 0 1 0 5"/><rect x="3" y="7" width="18" height="4" rx="1"/>',
  blokir    : '<circle cx="12" cy="12" r="10"/><path d="M4.929 4.929 19.07 19.071"/>',
  pembatalan: '<circle cx="12" cy="12" r="10"/><path d="M22 2 2 22"/>',
  /* --- Tindakan back office: baris tabel dan kaki dialog --- */
  ubah      : '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/>',
  simpan    : '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
  /* Batal dan Tutup memakai ikon yang SAMA. Keduanya menutup dialog
     tanpa menulis apa pun; dua gambar berbeda untuk satu akibat
     membuat orang mengira ada bedanya. */
  batal     : '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  label     : '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M8 7v10"/><path d="M12 7v10"/><path d="M17 7v10"/>',
  ekspor    : '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  impor     : '<path d="M12 3v12"/><path d="m17 8-5-5-5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>',
  jalankan  : '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
  /* Cetak. Dulu SENGAJA tidak ada di kamus, karena ikon printer sudah
     hidup di index.html dengan jalur yang BERBEDA — dua printer yang
     goresannya tidak sama di dua layar. Sekarang kamus ini yang jadi
     sumber keduanya, dan salinan di index.html dijaga uji. */
  bluetooth : '<path d="m7 7 10 10-5 5V2l5 5L7 17"/>',
  kirim_antre: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
  cetak     : '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  bayar     : '<path d="M12 18H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5"/><path d="M18 12h.01"/><path d="M19 22v-6"/><path d="m22 19-3-3-3 3"/><path d="M6 12h.01"/><circle cx="12" cy="12" r="2"/>',
  /* Nonaktifkan produk: lingkaran bergaris miring. SENGAJA bukan
     tong sampah — produknya TIDAK dihapus, riwayatnya utuh, dan
     ia bisa diaktifkan lagi. Ikon hapus di tombol yang tidak
     menghapus adalah janji yang salah. */
  nonaktif  : '<circle cx="12" cy="12" r="10"/><line x1="9" x2="15" y1="15" y2="9"/>',
  lepas     : '<path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>',
  /* Koreksi balik mutasi kas — bukan IKON.retur (undo-2): satu gambar satu arti. */
  balik     : '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  meja      : '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  reset_pin : '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/> <circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
  atur_akses: '<path d="M10 5H3"/> <path d="M12 19H3"/> <path d="M14 3v4"/> <path d="M16 17v4"/> <path d="M21 12h-9"/> <path d="M21 19h-5"/> <path d="M21 5h-7"/> <path d="M8 10v4"/> <path d="M8 12H3"/>',
  atur_angka: '<path d="M14 17H5"/><path d="M19 7h-9"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
  suara     : '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/> <path d="M16 9a5 5 0 0 1 0 6"/> <path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
  suara_mati: '<path d="M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z"/> <path d="m16.5 14.5 5-5"/> <path d="m16.5 9.5 5 5"/>',
  /* --- Kendali antarmuka. Dulu digambar sebaris di admin.js dan index.html --- */
  aset      : '<path d="M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3"/> <path d="M3 16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"/> <path d="M5 18v2"/> <path d="M19 18v2"/>',
  coa       : '<path d="M8 5h13"/><path d="M13 12h8"/><path d="M13 19h8"/><path d="M3 10a2 2 0 0 0 2 2h3"/><path d="M3 5v12a2 2 0 0 0 2 2h3"/>',
  gaji      : '<path d="M11 15h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 17"/><path d="m7 21 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.75-2.91l-4.2 3.9"/><path d="m2 16 6 6"/><circle cx="16" cy="9" r="2.9"/><circle cx="6" cy="5" r="3"/>',
  titik_tiga: '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',
  buka_menu : '<path d="m6 9 6 6 6-6"/>',
  tutup_menu: '<path d="m18 15-6-6-6 6"/>',
  peringatan: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  /* --- Petak angka Dashboard. Dulu kamus kedua (IKON_KPI) di admin.js --- */
  omzet     : '<path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/>',
  nota      : '<path d="M13 16H8"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z"/>',
  /* Rata-rata: tanda bagi dalam lingkaran. Yang lama dua titik dan
     satu garis yang di 18px nyaris tak terbaca sebagai apa pun. */
  rata      : '<circle cx="12" cy="12" r="10"/><line x1="8" x2="16" y1="12" y2="12"/><line x1="12" x2="12" y1="16" y2="16"/><line x1="12" x2="12" y1="8" y2="8"/>',
  laba      : '<path d="M13.744 17.736a6 6 0 1 1-7.48-7.48"/><path d="M15 6h1v4"/><path d="m6.134 14.768.866-.5 2 3.464"/><circle cx="16" cy="8" r="6"/>',
  margin    : '<line x1="19" x2="5" y1="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  nilai     : '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/>',
  /* Kalender, BUKAN jam: yang dihitung petak ini jumlah HARI,
     bukan jam berapa. */
  hari      : '<path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M8 13h.01"/><path d="M12 13h.01"/><path d="M16 13h.01"/><path d="M8 17h.01"/><path d="M12 17h.01"/><path d="M16 17h.01"/>',
  mati      : '<path d="M12 22V12"/><path d="m16.5 14.5 5 5"/><path d="m16.5 19.5 5-5"/><path d="M21 10.5V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.729l7 4a2 2 0 0 0 2 .001l.13-.074"/><path d="M3.29 7 12 12l8.71-5"/><path d="m7.5 4.27 8.997 5.148"/>',
  kritis    : '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  /* --- Kelompok layar Pengaturan. Dulu kamus ketiga (IKON_SETTING) --- */
  /* Enam ikon di bawah ini sekarang SAMA PERSIS dengan pasangannya
     di sidebar: usaha=Cabang, stok=Stok, lain=Bantuan, nilai=Produk,
     mati=Retur Beli, kritis=peringatan shift. Sebelumnya keenamnya
     digambar berbeda di dua tempat untuk arti yang sama — itu
     sebabnya kamus ini dipersatukan. */
  usaha     : '<path d="M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5"/><path d="M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244"/><path d="M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05"/>',
  pajak     : '<path d="M10 18v-7"/><path d="M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M3 22h18"/><path d="M6 18v-7"/>',
  struk     : '<path d="M13 16H8"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z"/>',
  tampilan  : '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
  lain      : '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  gembok    : '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  terang    : '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  gelap     : '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
  /* --- Layar Keuangan --- */
  neraca    : '<path d="M12 3v18"/><path d="m19 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1"/><path d="m5 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M7 21h10"/>',
  salin     : '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  tab_kiri  : '<path d="m15 18-6-6 6-6"/>',
  tab_kanan : '<path d="m9 18 6-6-6-6"/>',
  hapus_cari: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>'
};
/** SVG ikon. Kosong bila namanya tidak dikenal — bukan ikon acak. */
function ikonAksi(nama) {
  return IKON[nama]
    ? '<svg class="ikon-svg" viewBox="0 0 24 24" aria-hidden="true">' + IKON[nama] + '</svg>'
    : '';
}

/* ==================== TOMBOL × "HAPUS PENCARIAN" (PAKET 435.4) ====================
 * Permintaan kasir lewat pemilik 16 Des 2026: teks di kolom cari bersih sekali sentuh.
 * SATU penolong untuk semua kolom cari. Daftarnya HAPUS_CARI_SASARAN; uji-hapus-cari.mjs
 * menyisir daftar ini, jadi kolom cari baru cukup ditambahkan di sini (dan rutenya di ujinya).
 *
 * Tampak/hilangnya × diatur CSS (input:placeholder-shown ~ .hapus-cari), BUKAN listener:
 * #inpCari dikosongkan PROGRAM tanpa event sesudah barang masuk keranjang — listener tidak
 * akan tahu, dan × tertinggal di kolom kosong. Karena itu setiap kolom di daftar WAJIB
 * ber-placeholder; tanpa placeholder :placeholder-shown tidak pernah cocok.
 *
 * Kolom yang belum punya wadah dibungkus span.kotak-hapus saat digambar — satu pengamat
 * (MutationObserver) untuk seluruh dokumen, jadi templat layar tidak disunting satu per satu.
 * Lebar/flex/margin dari style sebaris kolom pindah ke pembungkus: kotaknya tidak bergeser. */
/**
 * JEDA KOTAK CARI BERTABEL (PAKET 452.3, ADR-0734) — satu penolong untuk semua layar.
 * Huruf selalu muncul seketika; tabelnya digambar SEKALI, 120 md sesudah huruf terakhir (angka yang sama dengan
 * kotak cari Kasir). Tanpa ini tiap huruf menggambar ulang seluruh tabel, dan di tabel ratusan baris huruf
 * berikutnya menunggu gambar huruf sebelumnya selesai — ketikan terasa tersendat.
 *   tundaCari(fn, e)  e = event input-nya. Tombol × (pasangHapusCari) menandai event-nya hapusCari: LANGSUNG digambar.
 *   batalCari()       membuang yang tertunda — dipanggil bukaLayar (pindah layar) dan saringan lain yang langsung.
 * fn membaca isi kotaknya SAAT dijalankan dan wajib tahan bila layarnya sudah berganti.
 */
var _jedaCari = null;
var JEDA_CARI_MD = 120;
function batalCari() { if (_jedaCari) clearTimeout(_jedaCari); _jedaCari = null; }
function tundaCari(fn, e) {
  batalCari();
  if (e && e.hapusCari) return fn();
  _jedaCari = setTimeout(function () { _jedaCari = null; fn(); }, JEDA_CARI_MD);
}

var HAPUS_CARI_SASARAN = [
  '#inpCariMenu', '#inpCari', '#cariNotaRiwayat', '#cariBantuan', '#cariPelanggan',
  '#lapProdukCari', '#lapNotaCari', '#cariTabelDash', '#cariProduk', '#labCari', '.cari-prd',
  '#cariStok', '#beliPindai', '#poCari', '#mitraCari', '#ajukanCari', '#opPindai', '#opCari',
  '#voidCari', '#returCari', '#rbCari', '#coaCari', '#nbCari', '#opCariKategori', '#opCariMerek'
];
/* Wadah yang sudah ada dan memeluk kolomnya pas (kotaknya = kotak kolom): tidak dibungkus lagi.
   .pilih-produk: isinya kolom, input tersembunyi, dan .hasil-prd ber-position fixed. */
var HAPUS_CARI_WADAH = '.kotak-cari, .sisi-cari-kotak, .pilih-produk';
/* Gaya sebaris yang menentukan LETAK kolom di barisnya — milik pembungkus sesudah dibungkus. */
var HAPUS_CARI_GAYA = ['width', 'max-width', 'min-width', 'flex-grow', 'flex-shrink', 'flex-basis',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left'];

function pasangHapusCari(inp) {
  if (!inp || inp.dataset.hapusCari || inp.type === 'hidden' || !inp.parentElement) return;
  inp.dataset.hapusCari = '1';
  if (!inp.parentElement.matches(HAPUS_CARI_WADAH)) {
    const w = document.createElement('span');
    w.className = 'kotak-hapus';
    HAPUS_CARI_GAYA.forEach((k) => {
      const v = inp.style.getPropertyValue(k);
      if (v) { w.style.setProperty(k, v); inp.style.removeProperty(k); }
    });
    /* Memindah kolom di DOM melepas fokusnya. Kolom yang menggambar ulang dirinya sambil
       diketik (#coaCari) dibungkus saat sedang fokus. moveBefore (Chromium 133+) memindah
       tanpa melepas fokus; peramban lain: fokus dan kursornya dikembalikan. */
    const fokus = document.activeElement === inp;
    let a = null, b = null;
    if (fokus) { try { a = inp.selectionStart; b = inp.selectionEnd; } catch (e) { /* jenis tanpa seleksi */ } }
    inp.before(w);
    let pindah = false;
    if (typeof w.moveBefore === 'function') { try { w.moveBefore(inp, null); pindah = true; } catch (e) { /* jatuh ke append */ } }
    if (!pindah) w.append(inp);
    if (fokus && document.activeElement !== inp) {
      inp.focus({ preventScroll: true });
      if (a != null) { try { inp.setSelectionRange(a, b); } catch (e) { /* jenis tanpa seleksi */ } }
    }
  }
  const t = document.createElement('button');
  t.type = 'button';
  t.className = 'hapus-cari';
  /* Tidak ikut urutan Tab: keyboard sudah punya cara mengosongkan (pilih semua + hapus). */
  t.tabIndex = -1;
  t.setAttribute('aria-label', 'Hapus pencarian');
  t.title = 'Hapus pencarian';
  /* body.tunggu mengunci semua button; × tetap hidup selama kolomnya hidup (Kasir & menu samping).
     Di back office ia ikut kunci kotak ketik (app.css, aturan MENYIMPAN bagian 433). */
  t.setAttribute('data-pita-ok', '');
  t.innerHTML = ikonAksi('hapus_cari');
  inp.after(t);
}

function pasangPengamatHapusCari() {
  const sel = HAPUS_CARI_SASARAN.join(',');
  const sisir = (n) => {
    if (n.nodeType !== 1) return;
    if (n.matches(sel)) pasangHapusCari(n);
    n.querySelectorAll(sel).forEach(pasangHapusCari);
  };
  sisir(document.body);
  new MutationObserver((catatan) => {
    for (const c of catatan) c.addedNodes.forEach(sisir);
  }).observe(document.body, { childList: true, subtree: true });
  /* Fokus TIDAK boleh pindah ke tombol: tanpa preventDefault kolom kehilangan fokus (blur
     terukur 1), keyboard HP menutup lalu membuka lagi, dan scanner mengetik ke tempat lain. */
  const tahan = (e) => { if (e.target.closest && e.target.closest('.hapus-cari')) e.preventDefault(); };
  document.addEventListener('pointerdown', tahan, true);
  document.addEventListener('mousedown', tahan, true);
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.hapus-cari');
    const inp = t && t.parentElement && t.parentElement.querySelector('input[data-hapus-cari]');
    if (!inp) return;
    inp.value = '';
    /* Penangan layar menggambar ulang daftarnya seperti kolom dikosongkan dengan tangan. */
    /* PAKET 452.3: ditandai, supaya kotak cari berjeda menggambar LANGSUNG — mengosongkan itu satu ketukan, bukan ketikan. */
    const ev = new Event('input', { bubbles: true });
    ev.hapusCari = true;
    inp.dispatchEvent(ev);
    /* #coaCari menggambar ulang kolomnya sendiri pada event itu: fokuskan kolom yang BARU. */
    const kini = inp.isConnected ? inp : (inp.id && document.getElementById(inp.id));
    if (kini && document.activeElement !== kini) kini.focus();
  });
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined' && document.body) pasangPengamatHapusCari();

/**
 * JENIS SHIFT SEBUAH AKUN — dibaca dari NAMANYA (bagian 284).
 *
 * Diukur 30 Sep 2026 dari log audit 16-29 Sep: sembilan shift pulsa dibuka
 * akun pagi pada jam malam. Empat di antaranya tanpa login baru sama sekali
 * (petugas pagi menutup shift tanpa keluar, petugas malam memakai sesinya),
 * lima sisanya login baru dengan akun pagi lalu ditutup lagi dalam 2-5 menit.
 *
 * Tidak ada kolom "jam kerja" di sheet user, dan tidak ditambah: ke-22 akun
 * petugas shift SUDAH memuat kata pagi/malam di nama atau username-nya
 * ("SK 01 Pagi", "sk03pulsamalam", "SK Grosir 01 - Malam"). Akun pribadi
 * (pemilik, admin, gudang) tidak memuat keduanya, jadi jawabannya kosong dan
 * aturan shift tidak berlaku bagi mereka. Nama yang memuat KEDUANYA juga
 * kosong: lebih baik tidak menjaga daripada menjaga dengan jenis yang salah.
 */
function jenisShiftAkun(user) {
  const t = String((user && user.nama) || '') + ' ' + String((user && user.username) || '');
  const pagi = /pagi/i.test(t), malam = /malam/i.test(t);
  if (pagi === malam) return '';
  return pagi ? 'PAGI' : 'MALAM';
}

/** Sapaan layar login (bagian 546), ikut jam PERANGKAT. Batas jam dan kapitalnya
 *  keputusan pemilik 25 Nov 2026. */
function sapaanJam(tgl) {
  const j = (tgl || new Date()).getHours();
  return 'Halo, Selamat ' + (j < 4 || j >= 18 ? 'Malam' : j < 11 ? 'Pagi' : j < 15 ? 'Siang' : 'Sore');
}

/**
 * Apakah jam ini wajar untuk membuka shift berjenis itu (bagian 284).
 * Batasnya keputusan pemilik 30 Sep 2026: pagi SEBELUM 15.00, malam MULAI
 * 14.00. Satu jam tumpang tindih (14.00-14.59) sengaja: malam sering datang
 * lebih awal, dan pagi yang tutup telat tetap sah. Diukur: shift malam dibuka
 * 14.xx-15.xx, pagi 07.xx-09.xx.
 * Jam dibaca dari jam PERANGKAT (Date lokal), sama dengan yang dilihat petugas.
 * Jenis kosong (bukan akun shift) selalu cocok.
 */
function jamShiftCocok(jenis, tgl) {
  const jam = (tgl || new Date()).getHours();
  if (jenis === 'PAGI') return jam < 15;
  if (jenis === 'MALAM') return jam >= 14;
  return true;
}

/**
 * PENCARIAN PELANGGAN (bagian 286) — nama, kode, atau nomor HP.
 *
 * Nomor dibandingkan ANGKANYA saja, dan awalan 62 disamakan dengan 0: kasir
 * mengetik "0852", "852", "62852", atau "+62 852-2288" untuk orang yang sama,
 * dan nomor di data pun kadang ditulis dengan spasi atau strip. Angka baru
 * dicocokkan mulai tiga digit — "08" saja cocok dengan hampir semua orang.
 */
function angkaTelepon(t) {
  let d = String(t == null ? '' : t).replace(/\D/g, '');
  if (d.startsWith('62')) d = '0' + d.slice(2);
  return d;
}
function cocokPelanggan(p, kata) {
  const q = String(kata == null ? '' : kata).trim().toLowerCase();
  if (!q) return true;
  /* PAKET 463.9f: nama dan kode per kata, urutan bebas — "cell maju" menemukan Toko Maju Cell. */
  if (cocokKata(String((p && p.nama) || '') + ' ' + String((p && p.kode) || ''), q)) return true;
  const qd = angkaTelepon(q);
  if (qd.length < 3) return false;
  const t = angkaTelepon(p && p.telepon);
  /* Tanpa nol depan juga: "852228" harus menemukan 085222888998. */
  return t.includes(qd) || t.replace(/^0/, '').includes(qd.replace(/^0/, ''));
}

/**
 * Kode pelanggan lama C### → G2609### (bagian 287) — kembaran
 * kodePelangganBaku() di 05_Master.gs. Dipakai saat nota yang DITAHAN sebelum
 * migrasi dilanjutkan: tanpa ini pelanggannya tidak ketemu dan nota itu
 * diam-diam kembali ke "Pelanggan umum".
 */
function kodePelangganBaku(k) {
  const s = String(k == null ? '' : k).trim();
  const m = /^C(\d{3})$/.exec(s);
  return m ? 'G2609' + m[1] : s;
}

/**
 * Nama pelanggan dari kodenya (PAKET 463.9b), dari daftar yang sudah ada di perangkat (APP_STATE.pelanggan,
 * app.js) — tanpa panggilan server. Kode lama C### dibakukan dulu. Tidak dikenal atau kosong = ''.
 */
let _petaNamaPelanggan = null;
function namaPelangganKode(kode) {
  const k = String(kode == null ? '' : kode).trim();
  if (!k) return '';
  const daftar = (typeof APP_STATE !== 'undefined' && APP_STATE.pelanggan) || [];
  if (!_petaNamaPelanggan || _petaNamaPelanggan.dari !== daftar) {
    const peta = new Map();
    daftar.forEach(p => { if (p && p.kode != null) peta.set(kodePelangganBaku(p.kode), String(p.nama || '')); });
    _petaNamaPelanggan = { dari: daftar, peta };
  }
  return _petaNamaPelanggan.peta.get(kodePelangganBaku(k)) || '';
}

/**
 * JENIS TOKO (bagian 286) — dari setelan "toko_grosir" (kode dipisah koma).
 * Pulang 'grosir' / 'eceran', atau '' bila setelannya KOSONG: tanpa daftar,
 * pemisahan tidak berlaku sama sekali. Menganggap semua toko "eceran" saat
 * setelannya belum terisi akan menyembunyikan seluruh pelanggan grosir di
 * toko grosir — daftar yang mendadak kosong tanpa satu kata pun.
 */
/**
 * PELANGGAN INTERNAL (PAKET 13.11) — setelan "pelanggan_internal" (kode dipisah koma). Nota Kasir atas
 * pelanggan ini = kiriman internal ke unit ecer. Kembaran pelangganInternal() di 07_Sales.gs; server
 * yang memutuskan, layar ini hanya menyesuaikan tampilannya.
 */
function pelangganInternal(kode, setting) {
  const k = kodePelangganBaku(kode);
  if (!k) return false;
  return String((setting && setting.pelanggan_internal) || '')
    .split(/[\s,;]+/).map(s => kodePelangganBaku(s.trim())).filter(Boolean).includes(k);
}
function daftarTokoGrosir(setting) {
  return String((setting && setting.toko_grosir) || '')
    .split(/[\s,;]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
}
function jenisToko(kode, setting) {
  const d = daftarTokoGrosir(setting);
  if (!d.length) return '';
  return d.includes(String(kode || '').trim().toUpperCase()) ? 'grosir' : 'eceran';
}

/**
 * REKENING BANK AKTIF (bagian 317) — cermin bankAktif() di 01_Util.gs, dari
 * setelan `bank_aktif` (kode akun dipisah koma). Pemilik, 4 Okt 2026: untuk
 * sementara hanya BCA dan BRI; BNI & Mandiri menyusul tinggal mengisi
 * setelannya. Kosong/salah tulis = BCA & BRI, sama seperti server.
 * Tiap baris: [kode akun, metode kasir, singkatan, nama akun].
 */
const BANK_SEMUA = [['1-1201', 'transfer_bca', 'BCA', 'Bank BCA'], ['1-1202', 'transfer_bni', 'BNI', 'Bank BNI'],
                    ['1-1203', 'transfer_bri', 'BRI', 'Bank BRI'], ['1-1204', 'transfer_mandiri', 'Mandiri', 'Bank Mandiri']];
function bankAktif(setting) {
  const minta = String((setting && setting.bank_aktif) || '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
  const aktif = BANK_SEMUA.filter(b => minta.includes(b[0]));
  return aktif.length ? aktif : BANK_SEMUA.filter(b => b[0] === '1-1201' || b[0] === '1-1203');
}
const akunBankAktif = (setting) => bankAktif(setting).map(b => b[0]);
const metodeBankAktif = (setting) => bankAktif(setting).map(b => b[1]);
/**
 * Kode cabang pusat (Back Office) dari setelan yang turun ke perangkat; ''
 * bila belum dipakai. Polanya sama dengan cabangPusat() di server.
 *
 * Di pos.js, bukan app.js (bagian 333): admin.js memakainya di form Aset,
 * Pembayaran, dan Ringkasan Kas, dan panggung uji yang hanya memuat pos.js +
 * admin.js akan melempar ReferenceError begitu form itu dibuka. Sempat
 * ditaruh di app.js pada v1.297.0 dan lolos hanya karena jalurnya kebetulan
 * tidak tersentuh panggung itu.
 */
function kodeCabangPusat() {
  const st = (typeof APP_STATE !== 'undefined' && APP_STATE && APP_STATE.setting) || {};
  const s = String(st.cabang_pusat || '').trim();
  return /^[A-Z][A-Z0-9]{1,9}$/.test(s) ? s : '';
}
/**
 * METODE PEMBAYARAN PER CABANG (bagian 351) — cermin _petaMetodeCabang() di
 * 11_Admin.gs, dari setelan `metode_cabang` (JSON { SK01: 'tunai,qris' }).
 * null = cabang itu belum diatur (Kasir memakai bawaan ecer/grosir). Tunai
 * selalu ikut. Bank yang tercantum tetap harus aktif — itu urusan pemanggil.
 */
function metodeCabang(setting, kode) {
  let peta = setting && setting.metode_cabang;
  if (!peta) return null;
  try { if (typeof peta === 'string') peta = JSON.parse(peta); } catch (e) { return null; }
  const isi = peta && typeof peta === 'object' ? peta[String(kode || '').trim().toUpperCase()] : '';
  if (!isi) return null;
  const d = String(isi).split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
  return d.includes('tunai') ? d : ['tunai'].concat(d);
}
/**
 * METODE YANG DITAWARKAN DI SATU CABANG (bagian 389) — untuk layar selain
 * Kasir (form tutup shift pulsa), yang perlu menanyakan cabang LAIN dari
 * cabang sesi. Aturannya SAMA dengan metodeKasirTersedia() di app.js dan
 * _metodeTersediaCabang() di 01_Util.gs; ketiganya dijaga satu uji
 * kesetaraan di uji.js. Kasir sendiri sengaja tidak disentuh.
 */
function metodeTersediaCabang(setting, kode) {
  const SEMUA = METODE_URUT.slice();
  const bank = metodeBankAktif(setting);
  const atur = metodeCabang(setting, kode);
  if (atur) return SEMUA.filter(m => atur.includes(m) && (!/^transfer_/.test(m) || bank.includes(m)));
  if (jenisToko(kode, setting) !== 'grosir') return ['tunai', 'qris'];
  return SEMUA.filter(m => !/^transfer_/.test(m) || bank.includes(m));
}
/* Akun bank yang BUKAN aktif disaring dari daftar kode akun apa pun; akun bukan-bank lolos. */
const saringBankAktif = (daftarKode, setting) => {
  const aktif = akunBankAktif(setting);
  return daftarKode.filter(k => !BANK_SEMUA.some(b => b[0] === k) || aktif.includes(k));
};

/* Lencana di TAB halaman (bagian 393): menu yang tugasnya ada di satu tab
   tertentu memajang angka yang sama di tab itu. Kunci = id menu → tab.
   Di pos.js, bukan app.js: admin.js ikut memakainya (lencanaTabHtml di
   templat tabnya), dan admin.js tidak boleh bergantung pada app.js. */
const TAB_LENCANA = { kas: 'setoran', audit: 'galat', gaji: 'gaji' };
/* Menu yang tugasnya di DUA tab (Paket 5 butir 5.9): tiap tab membaca kuncinya sendiri dari lencana_nav —
   menu Audit = Error aplikasi (audit_galat) + Harga janggal (audit_harga); lencana sidebar tetap `audit` (jumlahnya). */
const TAB_LENCANA_KUNCI = { 'audit|galat': 'audit_galat', 'audit|harga': 'audit_harga', 'audit|stok': 'audit_stok', 'audit|transaksi': 'audit_transaksi' };   /* + 7.5, 7.6 */
function isiLencanaTab(el, peta) {
  const n = Number((peta || (typeof APP_STATE !== 'undefined' && APP_STATE.lencanaNav) || {})[el.dataset.lencanaTab]) || 0;
  el.hidden = !n;
  /* Kosong saat nol: textContent tombol tab tetap sama dengan namanya. */
  el.textContent = n > 99 ? '99+' : (n ? String(n) : '');
  el.title = n + ' menunggu tindakan';
}
/** Sisipan untuk tombol tab: kosong bila tab ini bukan tab tugas menunya. */
function lencanaTabHtml(menu, tab) {
  const kunci = TAB_LENCANA_KUNCI[menu + '|' + tab] || (TAB_LENCANA[menu] === tab ? menu : '');
  if (!kunci) return '';
  const n = Number(((typeof APP_STATE !== 'undefined' && APP_STATE.lencanaNav) || {})[kunci]) || 0;
  return `<span class="sisi-lencana lencana-tab" data-lencana-tab="${kunci}" title="${n} menunggu tindakan"${n ? '' : ' hidden'}>${n > 99 ? '99+' : (n || '')}</span>`;
}

/* ==================== KECOCOKAN TG MULTI_FIT (PAKET 464) ====================
   Data TERUJI = kolom tipe_hp ("Samsung A02s / A03s / Oppo A17"; merek yang ditulis sekali berlaku untuk tipe
   sesudahnya). KANDIDAT = tipe yang belum tercatat di satu SKU, tetapi sudah teruji di jenis TG lain yang daftarnya
   mirip. Kandidat DIHITUNG di sini, tidak disimpan; dipakai Kasir dan Produk › Uji kecocokan. Ia TIDAK masuk
   pencarian biasa (_cari), ekspor, atau label. uraiTipeHp & rapatTipeHp kembar dengan 34_UjiKecocokan.gs —
   dijaga uji.js dengan menjalankan keduanya atas daftar yang sama. */
const MEREK_HP = /^(iphone|samsung|oppo|vivo|realme|redmi|xiaomi|poco|infinix|tecno|itel|huawei|honor|asus|nokia|advan|oneplus|lenovo|motorola|evercoss|iqoo|mi)\b/i;
const POLA_MULTI_FIT = /multi.?fit/i;
function uraiTipeHp(teks) {
  let merek = '';
  const ada = new Set(), out = [];
  String(teks || '').split('/').forEach((t) => {
    t = t.replace(/\s+/g, ' ').trim();
    if (!t) return;
    const x = t.match(MEREK_HP);
    if (x) merek = x[1];
    const penuh = x || !merek ? t : merek + ' ' + t, kunci = penuh.toLowerCase();
    if (ada.has(kunci)) return;
    ada.add(kunci);
    out.push({ penuh, kunci });
  });
  return out;
}
/** "Poco X 3" dan "poco x3" satu tipe; "7+" dan "7 Plus" juga. */
const rapatTipeHp = (t) => String(t || '').toLowerCase().replace(/\+/g, 'plus').replace(/[^a-z0-9]+/g, '');
/** "TG Privacy Multi_Fit" → "Privacy". */
const jenisTg = (nama) => String(nama || '').replace(POLA_MULTI_FIT, '').replace(/^\s*tg\s+/i, '').replace(/\s+/g, ' ').trim();

/**
 * Kandidat kecocokan dari satu katalog.
 *
 * Syarat (diukur atas 384 SKU, PAKET 464): daftar dua SKU berjenis BEDA beririsan paling sedikit 2 tipe dan setengah
 * daftar yang terpendek, dan tipenya didukung paling sedikit 2 jenis. Dibuang: tipe yang di SKU itu sudah ada dengan
 * beda akhiran 4G/5G, dan tipe yang sudah dilayani SKU lain sejenis.
 *
 * @param {Array} produk katalog; yang nonaktif dilewati
 * @param {Array} uji    catatan uji dari server ({ sku, tipe, status, hasil, sumber, catatan })
 * @return {{ daftar: Array, tipe: Map, teruji: Map, dukungan: function }} daftar = { sku, nama, tipe, kunci, jenis[],
 *   sumber: HITUNG|TANGAN, menunggu: hasil uji yang belum disahkan | '', catatan }; teruji = rapat tipe → SKU yang tercatat
 *   cocok; sah = 'sku|rapat tipe' → catatan pasangan yang SUDAH disahkan "Cocok dengan catatan" (PAKET 466).
 */
function kandidatKecocokan(produk, uji) {
  const aktif = (produk || []).filter((p) => p && p.aktif !== false);
  const teruji = new Map(), tipe = new Map();
  aktif.forEach((p) => {
    if (!POLA_MULTI_FIT.test(p.nama) && !/^tg/i.test(p.sku)) return;
    uraiTipeHp(p.tipe_hp).forEach((t) => {
      const r = rapatTipeHp(t.penuh);
      if (!teruji.has(r)) teruji.set(r, []);
      teruji.get(r).push(String(p.sku));
      if (!tipe.has(r)) tipe.set(r, t.penuh);
    });
  });
  const D = aktif.filter((p) => POLA_MULTI_FIT.test(p.nama)).map((p) => {
    const s = uraiTipeHp(p.tipe_hp);
    return { sku: String(p.sku), nama: p.nama, jenis: jenisTg(p.nama), s, k: new Set(s.map((x) => x.kunci)) };
  });
  const oleh = new Map(D.map((d) => [d.sku, d]));
  const dasar = (k) => k.replace(/ (4g|5g)$/, '');
  const mirip = (a, b) => {
    if (a.nama === b.nama) return false;
    let n = 0;
    b.k.forEach((x) => { if (a.k.has(x)) n++; });
    return n >= 2 && n / Math.min(a.k.size, b.k.size) >= 0.5;
  };
  const namaTipe = new Set();
  D.forEach((d) => d.k.forEach((k) => namaTipe.add(d.nama + '|' + k)));

  /* Catatan server per pasangan. Tidak cocok yang disahkan tidak diusulkan lagi. */
  const catatan = new Map(), sah = new Map();
  (uji || []).forEach((u) => {
    const p = String(u.sku) + '|' + rapatTipeHp(u.tipe), c = catatan.get(p) || {};
    if (u.status === 'DISAHKAN' && u.hasil === 'TIDAK') c.tidak = true;
    if (u.status === 'MENUNGGU' && u.sumber !== 'LAPORAN') { c.menunggu = u.hasil || 'COCOK'; c.catatan = u.hasil === 'CATATAN' ? String(u.catatan || '') : ''; }
    if (u.status === 'DISAHKAN') { if (u.hasil === 'CATATAN' && u.catatan) sah.set(p, String(u.catatan)); else sah.delete(p); }   // putusan terakhir menang
    if (u.status === 'BELUM') c.usul = u.tipe;
    catatan.set(p, c);
  });

  const daftar = [], masuk = new Set();
  const taruh = (a, penuh, jenis, sumber) => {
    const p = a.sku + '|' + rapatTipeHp(penuh), c = catatan.get(p) || {};
    if (c.tidak || masuk.has(p)) return;
    masuk.add(p);
    daftar.push({ sku: a.sku, nama: a.nama, tipe: penuh, kunci: rapatTipeHp(penuh), jenis: [...jenis].sort(urutNama),
                  sumber: c.usul ? 'TANGAN' : sumber, menunggu: c.menunggu || '', catatan: c.catatan || '' });
    if (!tipe.has(rapatTipeHp(penuh))) tipe.set(rapatTipeHp(penuh), penuh);
  };
  D.forEach((a) => {
    const dasarA = new Set([...a.k].map(dasar)), K = new Map();
    D.forEach((b) => {
      if (a === b || !mirip(a, b)) return;
      b.s.forEach((x) => {
        if (a.k.has(x.kunci)) return;
        if (!K.has(x.kunci)) K.set(x.kunci, { penuh: x.penuh, nama: new Set(), jenis: new Set() });
        K.get(x.kunci).nama.add(b.nama); K.get(x.kunci).jenis.add(b.jenis);
      });
    });
    K.forEach((v, k) => {
      if (v.nama.size < 2 || dasarA.has(dasar(k)) || namaTipe.has(a.nama + '|' + k)) return;
      taruh(a, v.penuh, v.jenis, 'HITUNG');
    });
  });
  /** Jenis lain yang mirip dan sudah mencatat tipe ini — untuk keterangan pasangan mana pun. */
  const dukungan = (sku, t) => {
    const a = oleh.get(String(sku)), r = rapatTipeHp(t), out = new Set();
    if (a) D.forEach((b) => { if (a !== b && mirip(a, b) && b.s.some((x) => rapatTipeHp(x.penuh) === r)) out.add(b.jenis); });
    return [...out].sort(urutNama);
  };
  catatan.forEach((c, p) => {
    if (!c.usul) return;
    const sku = p.slice(0, p.lastIndexOf('|')), a = oleh.get(sku);
    if (!a || a.s.some((x) => rapatTipeHp(x.penuh) === rapatTipeHp(c.usul))) return;   // barangnya tidak ada, atau sudah tercatat
    taruh(a, c.usul, dukungan(sku, c.usul), 'TANGAN');
  });
  return { daftar, tipe, teruji, dukungan, sah };
}

/**
 * Tipe HP yang disebut sebuah ketikan, atau null: { kunci, penuh, sisa: kata di luar tipenya }.
 * "tg og reno 8 pro" = Oppo Reno 8 Pro dengan sisa tg, og. Yang terpanjang menang ("reno 8 pro" bukan "reno 8").
 * Tanpa merek dan cocok dengan dua tipe = null: menebak HP pelanggan lebih buruk daripada diam.
 */
function tipeDalamKueri(tipe, kueri) {
  const kata = String(kueri || '').toLowerCase().replace(/\+/g, ' plus ').split(/[^a-z0-9]+/).filter(Boolean);
  if (!kata.length || !tipe || !tipe.size) return null;
  const alias = new Map(), merekTipe = new Map(), kosa = new Set();
  tipe.forEach((penuh, r) => {
    const m = (penuh.match(MEREK_HP) || [])[1] || '';
    merekTipe.set(r, m.toLowerCase());
    const pendek = rapatTipeHp(m ? penuh.slice(m.length) : '');
    [r, pendek].forEach((a) => {
      /* Angka saja tanpa merek ("14", "8+") bukan nama HP. */
      if (a.length < 2 || (a !== r && /^\d+(plus)?$/.test(a))) return;
      if (!alias.has(a)) alias.set(a, new Set());
      alias.get(a).add(r);
    });
    penuh.toLowerCase().replace(/\+/g, ' plus ').split(/[^a-z0-9]+/).forEach((k) => { if (k) kosa.add(k); });
  });
  let baik = null;
  for (let i = 0; i < kata.length; i++) {
    let s = '';
    for (let j = i; j < kata.length; j++) {
      s += kata[j];
      const kena = alias.get(s);
      if (kena && (!baik || s.length > baik.s.length)) baik = { s, kena, i, j };
    }
  }
  if (!baik) return null;
  const luar = kata.filter((k, n) => n < baik.i || n > baik.j);
  let calon = [...baik.kena];
  if (calon.length > 1) calon = calon.filter((r) => luar.includes(merekTipe.get(r)));
  if (calon.length !== 1) return null;
  const m = merekTipe.get(calon[0]);
  const sisa = luar.filter((k) => k !== m && !(k === 'xiaomi' && (m === 'redmi' || m === 'poco')));
  /* Sisa yang merupakan kata tipe HP ("5g", "pro", "max") berarti HP-nya bukan yang ini. */
  return { kunci: calon[0], penuh: tipe.get(calon[0]), sisa, kosa };
}
/** Sisa ketikan menyebut barang ini? Kata tipe HP harus utuh ("pro" bukan "Promo"); kata lain cukup awalnya. */
function sisaMenyebut(sisa, kosa, teks) {
  const kata = String(teks || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return sisa.every((s) => kata.some((k) => k === s || (!kosa.has(s) && k.indexOf(s) === 0)));
}

// Ekspor untuk pengujian di Node
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { Harga, tanggalLokal, tanggalTambahHari, tglTampil, tglCetak, keTanggalCetak, waktuTampil, jamTampil, umurKata,
                     angkaDari, ribuan, susunPeranNota, resolvePenjualPemasang,
                     urutNama, urutkanOleh, angkaUrut, desimalTampil, rangkaBaris,
                     tokenProduk, cocokProduk, cariProduk, teksProduk, temukanProduk, cocokKata, kataKueri,
                     timEfektifBaris, petugasUntukPeran, lencanaStok,
                     uraiTipeHp, rapatTipeHp, kandidatKecocokan, tipeDalamKueri, sisaMenyebut,
                     labelTimBaris, IKON, IKON_SUMBER, ikonAksi, HAPUS_CARI_SASARAN, jenisShiftAkun, jamShiftCocok, sapaanJam,
                     angkaTelepon, cocokPelanggan, daftarTokoGrosir, jenisToko, kodePelangganBaku,
                     JENIS_VOID, JENIS_RETUR, uraiAlasan, rakitAlasan,
                     BANK_SEMUA, bankAktif, akunBankAktif, metodeBankAktif, saringBankAktif, metodeCabang,
                     metodeTersediaCabang, TAB_LENCANA, TAB_LENCANA_KUNCI, isiLencanaTab, lencanaTabHtml };
}

/* ==================== LAPORAN: DATA TERAKHIR DULU (bagian 365; di pos.js sejak bagian 369) ====================
 * TEMPATNYA DI pos.js (bagian 369): admin.js ikut memakainya (menu
 * akuntansi), dan panggung rupa.html hanya memuat pos.js + grafik.js +
 * admin.js — penolong di app.js membuat layar itu berhenti di sana dengan
 * ReferenceError (penjaga "admin.js tidak menambah ketergantungan baru pada
 * app.js"). APP_STATE, esc, dan Admin dipakai saat DIJALANKAN, bukan saat
 * berkas dimuat.
 *
 * Pemilik 8 Okt 2026 (usulan D bagian 358): "kerjakan sekarang". Pola Dashboard
 * bagian 258 untuk Laporan Penjualan (semua tab) dan Laporan Keuangan (Laba
 * Rugi, Neraca, Buku besar, Kerugian): jawaban terakhir disimpan di PERANGKAT
 * per akun + laporan + parameter; membuka laporan menggambar simpanan
 * seketika bertanda jamnya, lalu menarik yang baru dan menggambar ulang.
 *
 * Selama angkanya angka LAMA, wadahnya ber-data-basi dan SEMUA klik di
 * dalamnya ditolak penjaga di bawah (tetikus & keyboard) — tidak ada yang
 * mencetak, mengekspor, membayar, atau membalik dari angka basi. Sejak bagian
 * 369 kuncinya di WADAH (bukan di tanda), jadi jalur yang mengganti isi wadah
 * TANPA penolong ini wajib melepasnya sendiri (`lepasBasi`) — Workflow
 * tinjau-rilis menemukan dua yang lupa (tab Kas & Bank, tab Laporan yang
 * sudah termuat). Penggambar yang menggambar ulang dari data yang SAMA
 * (cabang Gaji, cari Akun perkiraan) memulihkan tandanya (`pulihkanTandaBasi`).
 * Dipakai juga oleh menu akuntansi (admin.js muatTersimpan, bagian 369).
 * Simpanan ≤ 24 laporan (12 sampai bagian 500 — delapan layar daftar ikut
 * memakainya dan saling menggusur dengan laporan), ≤ 150.000 karakter per
 * laporan dan ≤ 900.000 seluruhnya
 * (peninjau-rilis: 20 × 400 KB melewati kuota localStorage, dan kuota penuh
 * ikut mematikan antrean galat klien & simpanan lain). Penulisan yang gagal
 * membuang kunci ini seluruhnya. Dibuang saat keluar akun.
 *
 * Kuncinya memuat nomor SKEMA_LAP (bagian 501 — BUKAN versi aplikasi, jadi
 * deploy TIDAK membuang simpanan) dan dua hak yang mengubah isi laporan
 * (lintas cabang, harga modal). Mengubah bentuk jawaban yang disimpan atau
 * penggambarnya WAJIB menaikkan SKEMA_LAP, supaya simpanan berbentuk lama
 * tidak digambar penggambar baru; hak yang dicabut di tengah sesi tidak
 * menampilkan angka yang kini tidak boleh dilihat. */
/* Rangka umum (rangkaLaporan milik app.js tidak terlihat dari sini). */
const RANGKA_LAP_UMUM = '<div class="kartu" aria-busy="true" aria-label="Memuat">' + rangkaBaris(4, ['92%', '78%', '86%', '70%']) + '</div>';
/* Kode data (status, aksi audit, tipe mutasi: HURUF_BESAR) ditampilkan sebagai kata rapi (bagian 505) —
   "DIKIRIM" → "Dikirim", "VOID_PENJUALAN" → "Void penjualan". Hanya untuk TAMPILAN: nilai datanya,
   saringan, dan perbandingan tetap memakai kodenya. Yang bukan kode huruf besar dipulangkan apa adanya. */
const KODE_RAPI = { OK: 'OK', VOID_JUAL: 'Void nota', POSTED: 'Posted', DRAFT: 'Draft', REVIEW: 'Review', OPNAME: 'Stok opname' };
/* Singkatan di dalam kode tetap huruf besar: "RESET_PIN" → "Reset PIN", bukan "Reset pin". */
const SINGKATAN_KODE = /\b(pin|hpp|coa|sku|qris|ppn|fifo|id)\b/g;
function kodeRapi(k) {
  const t = String(k == null ? '' : k);
  if (Object.prototype.hasOwnProperty.call(KODE_RAPI, t)) return KODE_RAPI[t];
  /* Tanpa angka: "SK01" atau "TG01030006" itu kode cabang/barang, bukan kata — jangan diubah. */
  if (!/^[A-Z]+(_[A-Z]+)*$/.test(t) || t.length < 3) return t;
  const s = t.toLowerCase().replace(/_/g, ' ').replace(SINGKATAN_KODE, (m) => m.toUpperCase());
  return s.charAt(0).toUpperCase() + s.slice(1);
}
/* PAKET 445.3: SATU penulis angka berkoma dan persen — "5.81" jadi "5,81", persenLR(5.81) jadi "5,81%".
   Dulu persenLR hidup di dalam Laba Rugi dan angkaKoma di Pengaturan; label di sebelahnya merangkai
   angka mentah sehingga satu layar memuat "5,78%" dan "5.81%" sekaligus. */
const angkaKoma = (v) => String(v == null ? '' : v).replace('.', ',');
const persenLR = (n) => angkaKoma(Number(n) || 0) + '%';
/* PAKET 445.1: jenis retur untuk kolom tabel — satu penulis untuk Riwayat retur dan Laporan Ringkasan. */
const labelJenisRetur = (j) => j === 'KEMBALI_KI' ? 'Kembali dari unit ecer' : kodeRapi(j);
const SIMPAN_LAP = 'possk_lap_v1', MAKS_LAP = 24, BATAS_LAP = 150000, TOTAL_LAP = 900000;
/* Nomor SKEMA, bukan versi aplikasi (bagian 501): dengan versi di kuncinya
   setiap deploy mengosongkan simpanan, padahal bentuk datanya hampir tidak
   pernah berubah. NAIKKAN angka ini bila bentuk jawaban yang disimpan atau
   penggambarnya berubah sehingga simpanan lama tidak boleh digambar lagi.
   Entri berkunci lain (skema lama, versi lama) dibersihkan saat menulis. */
const SKEMA_LAP = 4;   // 4: Ringkasan Gabungan, Laba Rugi, dan Neraca berbentuk baru (PAKET 476) — simpanan lama tidak boleh digambar
const kunciSkemaKini = (k) => { try { return JSON.parse(k)[1] === 'S' + SKEMA_LAP; } catch (e) { return false; } };
const kunciLap = (jenis, par) => {
  const f = APP_STATE.flag || {};
  return JSON.stringify([(APP_STATE.user || {}).id_user || '', 'S' + SKEMA_LAP,
    (f.akses_lintas_cabang ? 'L' : '') + (f.lihat_harga_modal ? 'M' : ''), jenis, par]);
};
function bacaSimpanLap(jenis, par) {
  try { return JSON.parse(localStorage.getItem(SIMPAN_LAP) || '{}')[kunciLap(jenis, par)] || null; }
  catch (e) { return null; }
}
function tulisSimpanLap(jenis, par, data) {
  try {
    /* Terlalu besar untuk disimpan: simpanan LAMANYA ikut dihapus (bagian
       500) — kalau tidak, daftar yang tumbuh melewati batas menampilkan
       simpanan terakhirnya yang kecil dulu, selamanya. */
    if (JSON.stringify(data).length > BATAS_LAP) { buangSimpanLap(jenis, par); return; }
    let s = {};
    try { s = JSON.parse(localStorage.getItem(SIMPAN_LAP) || '{}'); } catch (e) { s = {}; }
    Object.keys(s).forEach((k) => { if (!kunciSkemaKini(k)) delete s[k]; });
    s[kunciLap(jenis, par)] = { data, waktu: Date.now() };
    const urut = () => Object.keys(s).sort((a, b) => s[a].waktu - s[b].waktu);
    while (Object.keys(s).length > MAKS_LAP) delete s[urut()[0]];
    let teks = JSON.stringify(s);
    while (teks.length > TOTAL_LAP && Object.keys(s).length > 1) { delete s[urut()[0]]; teks = JSON.stringify(s); }
    localStorage.setItem(SIMPAN_LAP, teks);
  } catch (e) {
    /* Penuh/diblokir: buang kunci ini seluruhnya, supaya simpanan lain di
       perangkat (antrean galat, Dashboard, id perangkat) tidak ikut macet. */
    try { localStorage.removeItem(SIMPAN_LAP); } catch (e2) { /* diblokir */ }
  }
}
function buangSimpanLap(jenis, par) {
  try {
    const s = JSON.parse(localStorage.getItem(SIMPAN_LAP) || '{}');
    delete s[kunciLap(jenis, par)];
    localStorage.setItem(SIMPAN_LAP, JSON.stringify(s));
  } catch (e) { try { localStorage.removeItem(SIMPAN_LAP); } catch (e2) { /* diblokir */ } }
}
/** Simpanan layar DAFTAR (jenis berawalan daftar_, bagian 500) dibuang sesudah
 *  tulisan SENDIRI — dipanggil dari SATU pintu, panggil() di api.js, untuk
 *  setiap aksi yang bukan bacaan: muat ulang sesudah "Terima barang" tidak boleh
 *  sekilas menampilkan daftar sebelum tindakan itu. Semua daftar sekaligus —
 *  satu tulisan mengubah lebih dari satu daftar (permintaan disiapkan =
 *  transfer baru). Simpanan laporan tidak ikut. */
let _genDaftar = 0;   // naik tiap pembuangan: jawaban daftar yang dikirim sebelumnya tidak disimpan
function buangSimpanDaftar() {
  _genDaftar++;
  try {
    const s = JSON.parse(localStorage.getItem(SIMPAN_LAP) || '{}');
    let ubah = false;
    Object.keys(s).forEach((k) => {
      let jenis = '';
      try { jenis = String(JSON.parse(k)[3]); } catch (e) { /* kunci asing: biarkan */ }
      if (jenis.indexOf('daftar_') === 0) { delete s[k]; ubah = true; }
    });
    if (ubah) localStorage.setItem(SIMPAN_LAP, JSON.stringify(s));
  } catch (e) { try { localStorage.removeItem(SIMPAN_LAP); } catch (e2) { /* diblokir */ } }
}
function tandaLap(w, waktu, galat) {
  const tgl = new Date(waktu);
  /* Tanggal disebut bila bukan hari ini: kunci Keuangan per bulan bisa berumur
     berhari-hari, dan "pukul 10.15" saja terbaca seperti angka pagi ini. */
  const jam = (tanggalLokal(tgl) === tanggalLokal() ? '' : tglTampil(tanggalLokal(tgl)) + ' ') +
    tgl.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const ada = w.querySelector(':scope > .lap-basi-tanda');
  /* Gagal diperbarui (bagian 502): tandanya membawa tombol Coba lagi — dulu
     wadahnya terkunci sampai menunya dibuka ulang, dan kalimatnya menyebut
     "laporan" di layar daftar. Galatnya dicatat di wadah supaya tanda yang
     dipulihkan sesudah gambar ulang tetap tanda GAGAL, bukan "sedang diperbarui". */
  if (galat) w.dataset.basiGalat = String(galat); else delete w.dataset.basiGalat;
  const html = galat
    ? 'Angka tersimpan pukul ' + esc(jam) + ' — gagal diperbarui: ' + esc(galat) + '. ' +
      '<button type="button" class="tombol kecil" data-coba-lap="1">Coba lagi</button>'
    : 'Angka tersimpan pukul ' + esc(jam) + ' — sedang diperbarui…';
  if (ada) { ada.innerHTML = html; ada.classList.toggle('galat', !!galat); return; }
  w.insertAdjacentHTML('afterbegin', '<p class="petunjuk lap-basi-tanda" role="status">' + html + '</p>');
}
/**
 * gambar(data, segar): dari simpanan seketika (segar = false, bertanda jam,
 * terkunci), lalu ambil() dari server, simpan, gambar(data, true). masihSah()
 * false = layar/tab/periode sudah berganti: hasilnya disimpan, tidak digambar.
 * Tanpa simpanan dan server gagal: lempar, seperti dulu.
 * ringkas(data) (opsional, bagian 500): bentuk yang DISIMPAN bila jawaban utuhnya
 * terlalu besar; gambar() wajib bisa menggambar kedua bentuk. Yang digambar
 * dari server tetap jawaban utuh.
 */
async function denganSimpananLap(w, jenis, par, ambil, gambar, masihSah, ringkas) {
  /* Wadahnya DITANDAI selama angka lama tampil (bagian 369), bukan hanya
     tandanya: layar seperti Akun perkiraan menggambar ulang dari data yang
     sama (kotak cari) dan tanda di dalamnya ikut hilang, sedangkan angkanya
     tetap lama. Pemuatan baru selalu mulai bersih. */
  lepasBasi(w);
  let s = bacaSimpanLap(jenis, par);
  /* Simpanan yang TIDAK BISA digambar (bentuknya tidak dikenal penggambar
     ini) dibuang, dan laporannya dimuat dari server seperti tanpa simpanan —
     dulu galatnya menghentikan pemuatan dan simpanan rusak itu menetap. */
  if (s) {
    try { gambar(s.data, false); tandaLap(w, s.waktu); w.dataset.basi = '1'; w.dataset.basiWaktu = String(s.waktu); }
    catch (e) { buangSimpanLap(jenis, par); s = null; Rangka.pasang(w, RANGKA_LAP_UMUM); }
  }
  /* Satu jalan untuk tarikan pertama DAN Coba lagi (bagian 502). */
  const segarkan = async (ulang) => {
    const gen = _genDaftar;
    let d;
    try { d = await ambil(); }
    catch (e) {
      if (!s) throw e;
      if (masihSah()) {
        w._cobaLap = () => { if (!masihSah()) return; tandaLap(w, s.waktu);
          /* Penggambar yang melempar di jalur ini tidak boleh meninggalkan "sedang diperbarui" selamanya. */
          segarkan(true).catch((x) => { if (masihSah()) tandaLap(w, s.waktu, (x && x.message) || 'gagal menggambar'); }); };
        tandaLap(w, s.waktu, e.message);
      }
      return s.data;
    }
    /* Daftar yang dimintakan SEBELUM tulisan sendiri selesai bisa memuat keadaan
       pra-tulisan: tidak disimpan (bagian 500), supaya tidak tampil lagi nanti. */
    if (jenis.indexOf('daftar_') !== 0 || gen === _genDaftar) tulisSimpanLap(jenis, par, ringkas ? ringkas(d) : d);
    /* Argumen ketiga: ini jawaban Coba lagi — penggambar yang biasanya menyerahkan
       gambar segar ke pemanggilnya (tab Laporan Penjualan) wajib menggambar sendiri. */
    if (masihSah()) { gambar(d, true, ulang === true); lepasBasi(w); }
    return d;
  };
  return segarkan();
}

/** Lepas kunci angka lama dari wadah — wajib di jalur yang mengganti isinya
 *  dengan angka SEGAR tanpa lewat denganSimpananLap (bagian 369). */
function lepasBasi(w) { if (w) { delete w.dataset.basi; delete w.dataset.basiWaktu; delete w.dataset.basiGalat; w._cobaLap = null; } }
/** Penggambar ulang dari data yang sama selagi angkanya masih lama: tandanya
 *  ikut terhapus innerHTML, kuncinya tidak — pulihkan tandanya. */
function pulihkanTandaBasi(w) {
  if (w && w.dataset.basi && w.dataset.basiWaktu && !w.querySelector(':scope > .lap-basi-tanda')) tandaLap(w, +w.dataset.basiWaktu, w.dataset.basiGalat || '');
}

/* PENJAGA KLIK selama angka lama tampil (bagian 369). Di menu akuntansi hampir
   tiap baris punya tombol yang MENGIRIM angka dari data yang dimuat — koreksi
   balik kas, terima setoran, simpan rekon, simpan aset. Kunci CSS hanya
   menghentikan tetikus; Enter dari keyboard tetap memicu klik. Penjaga ini
   menolak SEMUA klik di dalam wadah ber-data-basi, di fase tangkap, sebelum
   penangan mana pun — termasuk Laporan bagian 365. */
/* Diperiksa dulu: pos.js juga dimuat Node (require) dan sandbox uji dengan
   `document` tiruan tanpa addEventListener. */
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('click', (e) => {
  /* Ekspor yang tinggal DI LUAR wadahnya (baris Periode/Cabang, ⋮ baris tab — ADR-0649) menandai wadah
     asalnya dengan data-basi-ikut, dan ikut ditolak selama wadah itu memajang angka tersimpan. */
  const ikut = e.target && e.target.closest && e.target.closest('[data-basi-ikut]');
  const asal = ikut ? document.querySelector(ikut.dataset.basiIkut) : null;
  const basi = (e.target && e.target.closest && e.target.closest('[data-basi]')) || (asal && asal.dataset.basi ? asal : null);
  if (!basi) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  /* Satu-satunya klik yang diloloskan: Coba lagi di tanda gagal (bagian 502). */
  if (e.target.closest('.lap-basi-tanda [data-coba-lap]') && typeof basi._cobaLap === 'function') { basi._cobaLap(); return; }
  try { Admin.toast('Tunggu angka terbaru — yang tampil masih angka tersimpan.', 'info'); } catch (x) { /* toast belum siap */ }
}, true);

/* TAB KARTU (bagian 432). Pemilik 18 Okt 2026: "menu mitra pelanggan dan
   suplier dibentuk menjadi tab" — lalu Cabang, Poin & Performa, Perangkat &
   Printer. Kartu yang ditandai data-tab-isi di dalam satu wadah dijadikan
   tab: bilah tab (.tab-modal, bentuk yang sama dengan Gaji/Kas & Bank)
   disisipkan sebelum kartu bertanda pertama, kartu lain disembunyikan.
   Tab terakhir per layar diingat selama halaman terbuka — menggambar ulang
   (mode nonaktif, saring) tidak melempar orang kembali ke tab pertama.
   Atributnya data-tab-layar supaya penyapu yang menekan semua data-tab…
   (uji-tanggal) ikut membuka setiap tab. Satu kartu saja (izin) = tanpa tab.
   `pembuka` = kalimat pembuka layar di bawah bilah tab (kartu pertama layar
   back office wajib punya — uji-petunjuk-layar), seperti tab Gaji.
   Bagian 436: bilah tab jadi KEPALA bingkai (bingkaiTab) yang membungkus
   seluruh isi `akar` — bawaannya wadah itu sendiri; Poin memberi #isiPoin
   supaya saringan & ringkasan bersamanya ikut di dalam bingkai (model A). */
const _tabKartuTerakhir = {};

/* JENDELA TAB (bagian 436). Pemilik 18 Okt 2026: tab "meniru tabs nya google
   chrome", dan Kas & Bank "letaknya terputus dengan isi layarnya". Bilah tab
   jadi KEPALA satu bingkai, dan SELURUH isi akar — saringan bersama,
   ringkasan, kartu hasil — dipindah ke badan bingkai yang warnanya sama
   dengan tab aktif: tab dan halamannya terbaca sebagai satu benda, seperti
   tab Chrome. Satu model untuk semua layar bertab (model A, pilihan pemilik).

   Idempoten: akar yang sudah berbingkai tidak dibungkus dua kali — bilah tab
   baru (layar yang menggambar ulang tabnya, mis. Pulsa) cukup menggantikan
   kepalanya. Elemen dipindah, bukan disalin: id, penyimak, dan isian tetap. */
function bingkaiTab(akar, tab) {
  if (!akar) return null;
  let j = akar.querySelector(':scope > .tab-jendela');
  if (!j) {
    j = document.createElement('div');
    j.className = 'tab-jendela';
    const badan = document.createElement('div');
    badan.className = 'tab-badan';
    while (akar.firstChild) badan.appendChild(akar.firstChild);
    j.appendChild(badan);
    akar.appendChild(j);
  }
  if (tab && tab.parentElement !== j) {
    const lama = j.querySelector(':scope > .tab-modal');
    if (lama) lama.remove();
    j.prepend(tab);
  }
  return j;
}

function pasangTabKartu(wadah, kunci, label, pembuka, akar) {
  if (!wadah) return;
  akar = akar || wadah;
  const kartu = [...wadah.querySelectorAll('[data-tab-isi]')];
  const ada = akar.querySelector(':scope > .tab-jendela');
  if (kartu.length < 2) {
    kartu.forEach((k) => { k.hidden = false; });
    /* Tanpa tab (izin tinggal satu kartu): bingkai lama dilepas, isinya kembali. */
    if (ada) {
      const badan = ada.querySelector(':scope > .tab-badan');
      while (badan && badan.firstChild) akar.insertBefore(badan.firstChild, ada);
      ada.remove();
    }
    return;
  }
  let aktif = _tabKartuTerakhir[kunci];
  if (!kartu.some((k) => k.dataset.tabIsi === aktif)) aktif = kartu[0].dataset.tabIsi;
  const bar = document.createElement('div');
  bar.className = 'tab-modal';
  bar.setAttribute('role', 'tablist');
  bar.innerHTML = kartu.map((k) =>
    '<button type="button" role="tab" data-tab-layar="' + esc(kunci + ':' + k.dataset.tabIsi) + '">' +
      esc(label[k.dataset.tabIsi] || k.dataset.tabIsi) + '</button>').join('');
  const j = bingkaiTab(akar, bar);
  const badan = j.querySelector(':scope > .tab-badan');
  const pLama = badan.querySelector(':scope > .pembuka-tab');
  if (pLama) pLama.remove();
  if (pembuka) badan.insertAdjacentHTML('afterbegin', '<p class="petunjuk pembuka-tab">' + esc(pembuka) + '</p>');
  const pilih = (id) => {
    _tabKartuTerakhir[kunci] = id;
    kartu.forEach((k) => { k.hidden = k.dataset.tabIsi !== id; });
    bar.querySelectorAll('[data-tab-layar]').forEach((b) => {
      const ya = b.dataset.tabLayar === kunci + ':' + id;
      b.classList.toggle('aktif', ya);
      b.setAttribute('aria-selected', String(ya));
    });
  };
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab-layar]');
    /* bar.inert (PAKET 450.2): bilah yang dikunci selama isinya dimuat ulang — inert menahan ketukan dan papan
       ketik, tetapi tidak klik dari kode. */
    if (!b || bar.inert || document.body.classList.contains('tunggu')) return;
    pilih(b.dataset.tabLayar.slice(kunci.length + 1));
  });
  pilih(aktif);
}

/* ==================== PAKET 13: ANIMASI RUPA ====================
   Enam animasi, disetujui pemilik 9 Des 2026 sesudah melihat demo (potret/paket-13/demo-animasi.mjs):
   rasa dan kecepatannya persis demo. Aturan bersamanya:
   - HANYA rupa. Keadaan logis (teks, kelas, urutan baris) berubah SEKETIKA (pola ADR-0650): textContent
     angka sudah nilai akhir sejak digambar, jadi tidak ada klik, test, atau pembacaan yang menunggu.
   - prefers-reduced-motion: reduce = semua padam (nilai akhir langsung tampil).
   - Hanya transform/opacity/teks — ukuran dan tata letak tidak berubah. Tanpa dependency: Web Animations API.
   - Kasir hanya ikut tekan tombol (13.6, CSS); lima lainnya tidak menyentuh #layarKasir.
   Satu mekanisme untuk semua layar: penggambaran dikenali lewat MutationObserver, bukan daftar layar —
   pemanggil rp() dan penggambar tabel tidak perlu tahu apa-apa. */
const Gerak = (() => {
  const redam = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const layarAktif = () => document.querySelector('.layar.aktif');
  const diKasir = (L) => !L || L.id === 'layarKasir';
  const ease = (x) => 1 - Math.pow(1 - x, 3);
  const tabAktif = (L) => (L ? Array.from(L.querySelectorAll('.tab-modal button.aktif')).map((b) => b.textContent.trim()).join('/') : '');

  /* KUNCI TEMPAT: layar + tab aktif + jalur dari leluhur ber-id terdekat (urutan anak). Sama untuk dua
     penggambaran yang bentuknya sama; berbeda begitu letaknya lain — jadi "angka yang sama" dan "tabel yang
     sama" dikenali tanpa pemanggilnya menyebut nama. */
  function kunciDom(el, tab) {
    const L = el.closest('.layar');
    const jalur = [];
    let n = el;
    while (n && n !== L && n !== document.body) {
      if (n.id) { jalur.push('#' + n.id); break; }
      const p = n.parentElement;
      jalur.push(n.tagName + ':' + (p ? Array.prototype.indexOf.call(p.children, n) : 0));
      n = p;
    }
    return (L ? L.id : '') + '|' + (tab == null ? tabAktif(L) : tab) + '|' + jalur.reverse().join('>');
  }

  /* ---- 13.3 Pindah layar/tab: isi pudar-masuk + naik 6 px, 0,18 dtk. Hanya MASUK. ----
     PAKET 429.5: ganti tab memberi `arah` ('kanan'/'kiri') — isi bergeser 16 px dari arah tab yang dipilih. */
  function masuk(el, arah) {
    if (!el || redam()) return;
    if (arah) el.dataset.arah = arah; else delete el.dataset.arah;
    el.classList.remove('gerak-masuk');
    void el.offsetWidth;
    el.classList.add('gerak-masuk');
    clearTimeout(el._gerakMasuk);
    /* Kelasnya dilepas sesudah animasinya: anak yang digambar ulang belakangan (refresh) tidak ikut bergerak. */
    el._gerakMasuk = setTimeout(() => { el.classList.remove('gerak-masuk'); delete el.dataset.arah; }, 300);
  }
  /* Dipanggil bukaLayar: ingatan angka & daftar milik layar sebelumnya dilupakan — layar yang dibuka lagi
     tampil PERTAMA kali (nilai akhir langsung, tanpa berhitung dan tanpa baris menyala). */
  function layar(el, id) {
    _angka.clear(); _daftar.clear();
    if (id !== 'kasir') masuk(el);
  }

  /* ---- 13.5 Sorting: FLIP — catat posisi, susun ulang, geser dari posisi lama 0,3 dtk. > 60 baris: seketika. ---- */
  function urutAwal(rows) {
    if (redam() || rows.length > 60) return null;
    return rows.map((r) => [r, r.getBoundingClientRect().top]);
  }
  function urutAkhir(catat) {
    if (!catat) return;
    catat.forEach(([r, atas]) => {
      const d = atas - r.getBoundingClientRect().top;
      if (Math.abs(d) < 0.5 || !r.animate) return;
      r.animate([{ transform: 'translateY(' + d + 'px)' }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
  }

  /* ---- 13.4 Grafik: garis digambar dari kiri 0,65 dtk, titik muncul di ujungnya; batang tumbuh dari panjang
     lama (pertama: dari nol) 0,45 dtk. Data SAMA = tidak bergerak (sidik garis + lebar batang per tempat). ---- */
  const _sidikGrafik = new Map();
  function grafik(wadah) {
    if (!wadah || !wadah.isConnected) return;
    const garis = Array.from(wadah.querySelectorAll('[data-garis]'));
    const batang = Array.from(wadah.querySelectorAll('.bb-isi'));
    const lebar = {};
    batang.forEach((b, i) => {
      const l = b.closest('.bb') && b.closest('.bb').querySelector('.bb-label');
      lebar[(l ? l.textContent : '') + '#' + i] = parseFloat(b.style.width) || 0;
    });
    const sidik = garis.map((g) => g.getAttribute('d') || g.getAttribute('points')).join('|') + '#' + JSON.stringify(lebar);
    const k = kunciDom(wadah);
    const lama = _sidikGrafik.get(k);
    _sidikGrafik.set(k, { sidik, lebar });
    if ((lama && lama.sidik === sidik) || redam()) return;
    garis.forEach((g) => {
      if (!g.animate) return;
      /* Garis berpola putus (seri kedua dst.): dasharray-nya identitas seri, tidak ditimpa — cukup pudar-masuk. */
      if (g.getAttribute('stroke-dasharray') || !g.getTotalLength) { g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 650 }); return; }
      const n = g.getTotalLength();
      if (!(n > 0)) return;
      g.animate([{ strokeDasharray: n + ' ' + n, strokeDashoffset: n }, { strokeDasharray: n + ' ' + n, strokeDashoffset: 0 }],
        { duration: 650, easing: 'cubic-bezier(.3,.6,.2,1)' });
    });
    /* Titik & isian bawah garis muncul di ujungnya — berakhir di opacity-nya sendiri (lingkar halo .2). */
    wadah.querySelectorAll('svg circle, [data-titik], svg path[fill^="url"]').forEach((t) => {
      if (!t.animate || t.hasAttribute('data-garis')) return;
      const o = getComputedStyle(t).opacity;
      t.animate([{ opacity: 0 }, { opacity: 0, offset: .7 }, { opacity: o }], { duration: 750 });
    });
    batang.forEach((b, i) => {
      const l = b.closest('.bb') && b.closest('.bb').querySelector('.bb-label');
      const kb = (l ? l.textContent : '') + '#' + i;
      const ke = lebar[kb], dari = lama && lama.lebar[kb] != null ? lama.lebar[kb] : 0;
      if (!(ke > 0) || dari === ke || !b.animate) return;
      b.animate([{ transform: 'scaleX(' + (dari / ke) + ')' }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
  }

  /* ---- 13.1 Number counter: angka RINGKASAN (.angka-uang di luar tabel dan pop-up) yang digambar ulang dengan
     nilai berbeda berhitung dari nilai lama 600 ms, ease-out. Pertama tampil = nilai akhir langsung.
     textContent sudah nilai akhir sejak awal: digitnya dibungkus span.hitung-akhir (textContent tidak berubah)
     yang teksnya dibuat tak berwarna, dan angka yang sedang berhitung digambar di ::after di atasnya.
     "Rp", minus, dan warna tidak tersentuh. Refresh di tengah hitungan melanjutkan dari angka yang tampil. ---- */
  const _angka = new Map();
  const _jalan = new Set();
  const nilaiKini = (s, t) => (s.t0 == null ? s.akhir : s.dari + (s.akhir - s.dari) * ease(Math.min(1, (t - s.t0) / (s.ms || 600))));
  const fmt = (n) => new Intl.NumberFormat(CONFIG.LOCALE).format(Math.round(n));
  function selesai(s) {
    _jalan.delete(s);
    if (s.sp && s.sp.parentNode) s.sp.parentNode.replaceChild(s.simpul, s.sp);
    s.sp = null;
  }
  function langkah(t) {
    _jalan.forEach((s) => {
      if (!s.sp || !s.sp.isConnected) { _jalan.delete(s); return; }
      if (t - s.t0 >= (s.ms || 600)) { selesai(s); return; }
      s.sp.setAttribute('data-hitung', fmt(nilaiKini(s, t)));
    });
    if (_jalan.size) requestAnimationFrame(langkah);
  }
  function hitungSatu(el, k, t, ms) {
      const simpul = el.lastChild;
      if (!simpul || simpul.nodeType !== 3 || !/\d/.test(simpul.nodeValue)) return;
      const akhir = Number(simpul.nodeValue.replace(/\D/g, ''));
      const s = _angka.get(k);
      if (s && s.el === el) return;                       // elemen yang sama: belum digambar ulang
      const baru = { el, simpul, akhir, t0: null, sp: null, ms };
      _angka.set(k, baru);
      if (!s || redam()) return;                          // tampil pertama: nilai akhir langsung
      const berjalan = s.t0 != null && t - s.t0 < (s.ms || 600);
      if (berjalan && s.akhir === akhir) { baru.dari = s.dari; baru.t0 = s.t0; }
      else { baru.dari = nilaiKini(s, t); baru.t0 = t; }
      if (Math.round(baru.dari) === akhir) { baru.t0 = null; return; }   // nilai sama / sudah sampai: tidak bergerak
      const sp = document.createElement('span');
      sp.className = 'hitung-akhir';
      sp.setAttribute('data-hitung', fmt(nilaiKini(baru, t)));
      el.replaceChild(sp, simpul);
      sp.appendChild(simpul);
      baru.sp = sp;
      _jalan.add(baru);
      if (_jalan.size === 1) requestAnimationFrame(langkah);
  }
  function sapuAngka(L, tab, t) {
    L.querySelectorAll('.angka-uang').forEach((el) => {
      if (el.closest('table, .tirai')) return;
      hitungSatu(el, kunciDom(el, tab), t, 600);
    });
  }
  /* Kasir (13.10): total berhitung versi cepat 0,25 dtk — dipanggil gambarKeranjang, bukan lewat penyapu
     (penyapu tidak menyentuh #layarKasir). Kuncinya id wadahnya. */
  function angka(wadah, ms) {
    if (!wadah) return;
    const t = performance.now();
    wadah.querySelectorAll('.angka-uang').forEach((el, i) => hitungSatu(el, 'id|' + wadah.id + '|' + i, t, ms || 600));
  }
  /* Kasir (13.10): lencana jumlah di kartu produk membesar sekejap saat bertambah. */
  function denyut(el) {
    if (!el || !el.animate || redam()) return;
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
  }

  /* ---- 13.2 Baris baru: baris yang BARU ada sesudah refresh daftar yang SAMA masuk (pudar + turun 8 px,
     0,26 dtk) dan menyala warna utama 22 % yang pudar 1,6 dtk. Kunci baris = atribut data-* baris, atau nomor
     dokumen di sel pertama; tabel yang barisnya tidak berkunci unik tidak ikut. "Daftar yang sama" = tempat
     tabel + nilai semua kendali layar (saringan, periode, cari): ganti saringan = daftar lain, tidak menyala.
     Ganti halaman (tak satu pun baris lama tersisa) dan > 20 baris baru = ganti data, tidak menyala. ---- */
  const _daftar = new Map();
  const NO_DOK = /^[A-Z]{2,6}[\/-][A-Z0-9\/-]*\d/;
  function kunciBaris(tr) {
    const a = Array.from(tr.attributes).filter((x) => /^data-/.test(x.name) && x.value !== '').map((x) => x.name + '=' + x.value);
    if (a.length) return a.join('&');
    const t = tr.cells[0] ? tr.cells[0].textContent.trim() : '';
    return NO_DOK.test(t) ? 'no=' + t : null;
  }
  function sapuBaris(L, tab) {
    const kendali = Array.from(L.querySelectorAll('select, input'))
      .map((i) => (i.type === 'checkbox' || i.type === 'radio' ? String(i.checked) : i.value)).join('\u0001');
    L.querySelectorAll('table').forEach((tbl) => {
      const tb = tbl.tBodies[0];
      if (!tb || tbl.closest('.tirai')) return;
      const rows = Array.from(tb.rows).filter((r) => !r.querySelector('td[colspan]'));
      const kunci = rows.map(kunciBaris);
      const kt = kunciDom(tbl, tab) + '|' + kendali;
      if (!rows.length || kunci.some((x) => !x) || new Set(kunci).size !== kunci.length) { _daftar.delete(kt); return; }
      const lama = _daftar.get(kt);
      _daftar.set(kt, new Set(kunci));
      if (!lama || redam()) return;
      const baru = rows.filter((r, i) => !lama.has(kunci[i]));
      if (!baru.length || baru.length > 20 || baru.length === rows.length) return;
      baru.forEach((r) => {
        r.classList.add('baris-baru');
        setTimeout(() => r.classList.remove('baris-baru'), 1700);
      });
    });
  }

  /* ---- 429.5 Garis hijau tab MELUNCUR dari tab lama ke tab yang diklik, 0,3 dtk. ----
     Dipanggil SAAT KLIK (fase tangkap, sebelum penangan tab menggambar isi) — garis sudah berangkat walau thread
     utama lalu sibuk menggambar. Batang 1 px digeser (translateX) & direntang (scaleX): transform dijalankan
     compositor; left/width akan melompat. Batangnya dibuang sesudah tiba — garis diam = ::after tab aktif (429.4). */
  function garisTab(b) {
    const tm = b.parentElement, lama = tm && tm.querySelector(':scope > button.aktif');
    if (!lama || redam()) return;
    const pad = (x) => { const s = getComputedStyle(x); return [parseFloat(s.paddingLeft) || 0, parseFloat(s.paddingRight) || 0]; };
    const T = (x) => { const [pk, pn] = pad(x);
      return 'translateX(' + (x.offsetLeft + pk) + 'px) scaleX(' + Math.max(0, x.offsetWidth - pk - pn) + ')'; };
    let g = tm.querySelector(':scope > .tab-garis');
    const dariTengah = g && getComputedStyle(g).transform;
    if (!g) { g = document.createElement('i'); g.className = 'tab-garis'; g.setAttribute('aria-hidden', 'true'); tm.append(g); }
    g.style.top = (lama.offsetTop + lama.offsetHeight - 6) + 'px';
    g.style.transition = 'none';
    g.style.transform = dariTengah && dariTengah !== 'none' ? dariTengah : T(lama);
    tm.classList.add('garis-jalan');
    void g.offsetWidth;
    g.style.transition = '';
    g.style.transform = T(b);
    clearTimeout(tm._garisTab);
    tm._garisTab = setTimeout(() => { tm.classList.remove('garis-jalan'); g.remove(); }, 340);
  }

  function sapu() {
    const L = layarAktif();
    if (diKasir(L)) return;
    const tab = tabAktif(L), t = performance.now();
    sapuAngka(L, tab, t);
    sapuBaris(L, tab);
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    /* Pindah TAB: bilah .tab-modal di dalam .tab-jendela (index.html & bingkaiTab) — satu pendengar untuk
       semua layar. Fase tangkap: dibaca sebelum penangan tab memindahkan kelas 'aktif'. Garis meluncur di
       SEMUA bingkai tab (juga pop-up Ubah produk & panel geser); isi bergeser hanya di layar (seperti 13.3). */
    document.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('.tab-modal button') : null;
      if (!b || b.disabled || b.classList.contains('aktif') || document.body.classList.contains('tunggu')) return;
      const j = b.closest('.tab-jendela');
      if (!j || b.closest('#layarKasir')) return;
      const tombol = Array.from(b.parentElement.querySelectorAll(':scope > button'));
      const lama = tombol.findIndex((x) => x.classList.contains('aktif')), baru = tombol.indexOf(b);
      garisTab(b);
      if (j.classList.contains('di-modal') || diKasir(b.closest('.layar.aktif'))) return;
      masuk(j.querySelector(':scope > .tab-badan'), lama < 0 ? '' : baru > lama ? 'kanan' : 'kiri');
    }, true);
    if (typeof MutationObserver !== 'undefined' && document.body) {
      new MutationObserver(sapu).observe(document.body, { childList: true, subtree: true });
    }
  }

  return { masuk, layar, urutAwal, urutAkhir, grafik, kunciDom, sapu, angka, denyut };
})();

/* KURVA MONOTON (bagian 437) — jalur SVG halus lewat titik-titik [x, y]
   dengan interpolasi kubik Fritsch–Carlson: kurvanya TIDAK PERNAH melewati
   titik tertinggi/terendah di antara dua titik bersebelahan. Kurva halus biasa
   (Catmull-Rom) menukik di bawah garis nol di antara hari sepi dan hari ramai —
   grafik omzet yang menggambar angka minus yang tidak pernah ada. */
function kurvaMonoton(p) {
  const n = p.length;
  if (!n) return '';
  const f = (v) => v.toFixed(1);
  if (n < 3) return 'M' + p.map((q) => f(q[0]) + ' ' + f(q[1])).join(' L');
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    t[i] = m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  }
  let d = 'M' + f(p[0][0]) + ' ' + f(p[0][1]);
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ' C' + f(p[i][0] + h) + ' ' + f(p[i][1] + h * t[i]) + ' ' + f(p[i + 1][0] - h) + ' ' +
         f(p[i + 1][1] - h * t[i + 1]) + ' ' + f(p[i + 1][0]) + ' ' + f(p[i + 1][1]);
  }
  return d;
}

/**
 * NOMOR PERINGKAT (ADR-0647, PAKET 11.1). Satu penolong untuk semua daftar peringkat — pembuat tabel
 * (tabelPolos/tabel, lapTabel, tabelCetakLaporan, barisDash) memakainya lewat satu pilihan, bukan dirakit
 * per pemanggil. Nomor = peringkat ASLI dari urutan data (indeks + 1 SEBELUM disaring), disimpan di baris
 * (`_peringkat`): mencari, menyaring, dan mengurut ulang lewat kepala kolom tidak menghitung ulang.
 * Seri (nilai sama) tetap 1, 2, 3 menurut urutan server. Baris total (`_total`) tidak bernomor.
 */
const Peringkat = {
  /** Beri nomor menurut urutan `rows`. `ulang` = timpa nomor lama (urutan sumbernya berubah). */
  nomori(rows, ulang) {
    let n = 0;
    (rows || []).forEach((r) => {
      if (!r || typeof r !== 'object' || r._total) return;
      n++;
      if (ulang || r._peringkat === undefined || r._peringkat === null) r._peringkat = n;
    });
    return rows;
  },
  /** Kolom `#` paling kiri: rata kanan, sempit, angka tebal (bentuk Poin). `ambil` = pengganti `_peringkat`. */
  kolom(ambil) {
    const no = ambil || ((r) => r && r._peringkat);
    return { judul: '#', angka: true, kelas: 'sempit', peringkat: true, nilai: (r) => no(r),
      render: (r) => { const v = no(r); return v === undefined || v === null || v === '' ? '' : '<strong>' + v + '</strong>'; } };
  },
};
