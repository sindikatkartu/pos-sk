/**
 * toko.js — GAMBAR TOKO di kartu cabang Dashboard (ADR-0735, Paket 451.2–451.3).
 *
 * Satu toko per cabang, sama besar, dibedakan warna cabang dan papan namanya; petugas di depan toko,
 * pohon, lampu, kota, awan, kendaraan, kucing; langit mengikuti jam. Printer kecil menempel di atap.
 *
 * PAKET 456: jalan dua lajur (lalu lintas kiri), kendaraan 26 px = 1 meter, pembeli berkendara (satu nota =
 * satu pembeli; tanpa pembeli tidak ada kendaraan parkir), pejalan kaki dan hewan, cuaca MET Norway, dan tamu
 * tiap jam. Kalimat tamu TIDAK ada di berkas ini: dikirim server (opsi `tamu`) dan ditulis sebagai teks.
 * Putar ulang: tanpa cuaca, tamu, dan tunggangan. Suara laci saat struk nota langsung tercetak (opsi `suara`).
 *
 * PENGUNJUNG = NOTA (orang yang membayar), bukan orang yang masuk toko. Pejalan kaki dan kendaraan
 * hanya hiasan. Berkas ini HANYA menggambar: angka omzet, nota, dan kas masuk milik admin.js —
 * tiap nota dipulangkan lewat `saatTiba` tepat saat struknya sampai di kolom cabangnya.
 *
 * Hemat: berhenti total (tanpa requestAnimationFrame) bila gambarnya di luar layar, tab tersembunyi,
 * atau pemanggil bilang berhenti (layar terkunci, Dashboard ditutup). prefers-reduced-motion: gambar
 * diam, nota langsung dihitung. Karakter orangnya KARAKTER_PETUGAS milik pos.js, bukan salinan.
 * (Tanpa petik-balik di dalam berkas ini: seluruh HTML dirakit dengan petik tunggal.)
 */
const TokoDash = (() => {
  const BAJU = ['#e4643c', '#3c6fd1', '#f0b429', '#5b6b78', '#c2477f', '#2a9d8f', '#7a5cc9'];
  const KARAKTER_STAF = [1, 2, 4, 7, 0, 3, 5, 6];
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16));
  const mix = (a, b, f) => a.map((x, i) => Math.round(x + (b[i] - x) * f));
  const rgb = (c) => 'rgb(' + c + ')';
  /* Langit per menit sejak pukul 07:00: [menit, atas, bawah, kota]. */
  const LANGIT = [[0, '#8fc9ea', '#ffe6c2', '#a9c3cf'], [90, '#7cc4ee', '#dff3fb', '#a5c6d3'], [480, '#7fc3ea', '#e6f3f6', '#a3c0cb'],
    [570, '#6fa6d8', '#ffd9a3', '#b3a6a6'], [640, '#6a6fb8', '#ffa06b', '#8d6f8c'], [690, '#343c78', '#b8688a', '#4c4a72'],
    [780, '#141b3a', '#2f3a68', '#222a4a'], [900, '#10162f', '#28325c', '#1c2340']].map((x) => [x[0], hex(x[1]), hex(x[2]), hex(x[3])]);
  /* Warna gelap papan nama dan pintu: pasangan tetap keluarga warna cabang (sama dengan WARNA_AVATAR pos.js);
     warna di luar itu digelapkan 38 %. */
  const GELAP_TETAP = { '#8db600': '#567000', '#22b8f0': '#0b5f8a', '#8a6cf0': '#5a3fc0', '#e0609f': '#a8326a', '#8f959c': '#5b636b' };
  const gelapkan = (w) => {
    const k = String(w || '').toLowerCase();
    if (GELAP_TETAP[k]) return GELAP_TETAP[k];
    if (!/^#[0-9a-f]{6}$/.test(k)) return '#5b636b';
    return '#' + mix(hex(k), [0, 0, 0], 0.38).map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  /* Rumbai kanopi: warna cabang berselang versi MUDANYA (62 % ke putih), bukan putih polos — pemilik 25 Des 2026
     memilih usulan A ("warna kurang serasi"). Warna yang bukan #rrggbb memakai abu muda. */
  const mudakan = (w) => { const k = String(w || '').toLowerCase(); return /^#[0-9a-f]{6}$/.test(k) ? rgb(mix(hex(k), [255, 255, 255], 0.62)) : '#d9dcdf'; };
  const rib = (n) => Math.round(Number(n) || 0).toLocaleString('id-ID');
  const tenangKini = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  let ad = null, O = null, N = 0, BUKA = 8, KINI = 0, ke = 0;
  let W = 0, H = 0, sk = 1, t = 0, idx = 0, jalan = false, laju = 4, lalu = 0, terlihat = true, diam = false, tenang = false;
  let hidup = [], mobil = [], staf = [], NOTA = [], PUNCAK = [], antri = [], sedang = 0, putaran = 0, bibit = 7;
  let nLangit = 0, nKd = 1.5, nSantai = 1, nDada = 2, nJam = 30, raf = 0, jamLalu = '', lw = 0;
  let pengamat = null, ukur = null, gantung = new Set();

  const acak = () => (bibit = (bibit * 16807) % 2147483647) / 2147483647;
  const pilih = (a) => a[Math.floor(acak() * a.length)];
  const q = (id) => ad.querySelector('#tkd-' + id);
  const sempit = () => W < 620, uk = () => (sempit() ? 0.84 : 1), lantai = () => H - 57;
  /* Yang berada DI DALAM toko (petugas, pembeli yang dilayani) terlihat di balik kaca jendela: kakinya dipotong di
     ambang jendela (.tk-dlm) — pemilik 25 Des 2026: "petugas standby didalam toko", "didalam toko bukan diluar". */
  const dalamY = () => H - 59 - 8 * uk();
  const tx = (s) => (s + 0.5) * W / N, tl = () => 122 * sk, pw = () => 30 * Math.max(sk, 0.75);
  const pintu = (s) => tx(s) + tl() / 2 - pw() / 2 - 8, atap = () => H - 68 - 92 * Math.max(sk, 0.82);
  const batas = () => (sempit() ? 9 : 20);
  const warna = (s) => O.toko[s].warna, gelap = (s) => O.toko[s].gelap || gelapkan(O.toko[s].warna);
  const menitKini = () => { const d = new Date(); return Math.max(0, d.getHours() * 60 + d.getMinutes() - BUKA * 60); };
  /** Tunda yang gugur sendiri bila adegannya sudah diganti atau dilepas. */
  const tunda = (f, ms) => { const k = ke; return setTimeout(() => { if (k === ke && ad) f(); }, ms); };
  const main = (el, c, ms) => {
    if (!el) return;
    el.classList.remove(c); void el.getBoundingClientRect(); el.classList.add(c);
    clearTimeout(el['w' + c]); el['w' + c] = setTimeout(() => el.classList.remove(c), ms);
  };
  const aktif = () => !!ad && terlihat && !document.hidden && !(O && O.berhenti && O.berhenti());

  function badan(i, baju, celana, bawa) {
    const asal = typeof KARAKTER_PETUGAS !== 'undefined' ? KARAKTER_PETUGAS[i % KARAKTER_PETUGAS.length] : '';
    const kepala = String(asal || '').replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(/<rect width="24" height="24"[^>]*\/>/, '')
      .split('{W}').join(baju).split('{G}').join(baju);
    const kaki = (x, c) => '<g class="tk-kl ' + c + '"><path d="M' + x + ' 28v10h2.5" stroke="' + celana + '" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></g>';
    const tgn = (x, c) => '<g class="tk-lg ' + c + '"><path d="M' + x + ' 22v7.5" stroke="' + baju + '" stroke-width="3" stroke-linecap="round"/><circle cx="' + x + '" cy="31" r="1.7" fill="#e8b48f"/>';
    const barang = !bawa || bawa === 'dus' ? '' : '<path d="M17.5 33a2 2.6 0 0 1 4 0" stroke="#fff" fill="none"/><rect x="15.8" y="33" width="7.4" height="7" rx="1" fill="' + bawa + '"/>';
    return '<svg viewBox="0 0 24 42"><ellipse cx="12" cy="40.5" rx="8" ry="1.6" fill="#000" opacity=".16"/>' + kaki(9, '') + kaki(14.5, 'tk-kr')
      + '<g class="tk-bdn">' + tgn(4.6, '') + '</g><rect x="4.7" y="20" width="14.6" height="12" rx="4.5" fill="' + baju + '"/>' + kepala + tgn(19.4, 'tk-kn') + barang + '</g>'
      + (bawa === 'dus' ? '<g><rect x="6" y="22" width="14" height="11" rx="1" fill="#c99555"/><path d="M13 22v11M6 26h14" stroke="#a87439"/></g>' : '') + '</g></svg>';
  }


  /* [lebar, tinggi, badan, sumbu roda, tinggi sumbu, jari-jari roda]; 26 px = 1 meter, menghadap kanan */
  const KACA = '#cfe6ee';
  const KD = {
    mpv: (c) => [110, 51, '<path d="M4 43V17q0-3 2-6l3-5q2-3 6-3h47q6 0 10 4l15 14 14 4q6 2 6 8v10z" fill="' + c + '"/><path d="M10 19l3-10q1-2 3-2h12v13H10zM32 7h20v13H32zM56 7h6q4 0 7 3l11 10H56z" fill="' + KACA + '"/><path d="M30 7v34M54 20v21" stroke="#000" stroke-opacity=".28" fill="none"/><path d="M6 35q50-5 98 0" stroke="#000" stroke-opacity=".16" fill="none"/><path d="M35 25h7M58 25h7" stroke="#000" stroke-opacity=".45" stroke-width="1.600"/><path d="M92 26l11 3v5l-9-2z" fill="#fff4c2"/><path d="M4 18h4v11H4z" fill="#d8352f"/><path d="M4 41h103v4H4z" fill="#2b3136"/><path d="M11 43a11 11 0 0 1 22 0zM76 43a11 11 0 0 1 22 0z" fill="#23282c"/><circle cx="66" cy="15" r="4" fill="#4a3a31"/>', [22, 87], 42, 8.5],
    sedan: (c) => [116, 43, '<path d="M3 36V24q0-4 4-5l16-3 11-11q2-2 6-2h26q5 0 8 3l13 11 19 4q7 1 7 7v8z" fill="' + c + '"/><path d="M30 16l8-8q1-1 3-1h11v10H29zM56 7h10q3 0 5 2l9 9H56z" fill="' + KACA + '"/><path d="M54 6v29M80 18v16M29 17v17" stroke="#000" stroke-opacity=".25" fill="none"/><path d="M4 27h108" stroke="#000" stroke-opacity=".14"/><path d="M58 22h7M34 22h7" stroke="#000" stroke-opacity=".45" stroke-width="1.600"/><path d="M103 22l8 2q1 2 1 4l-8-1z" fill="#fff4c2"/><path d="M3 21h6v5H3z" fill="#d8352f"/><path d="M4 34h109v4H4z" fill="#2b3136"/><path d="M12 36a11 11 0 0 1 22 0zM81 36a11 11 0 0 1 22 0z" fill="#23282c"/><circle cx="68" cy="13" r="3.600" fill="#4a3a31"/>', [23, 92], 35, 8.5],
    bus: (c) => [212, 82, '<path d="M3 68V12q0-7 7-7h186q8 0 10 8l5 30v25z" fill="#f6f7f8"/><path d="M3 42q60-4 110 6t97 2v18H3z" fill="' + c + '"/><path d="M3 34q70 0 120 8t86 2l1 6q-60 6-105-3T3 42z" fill="' + c + '" opacity=".45"/><path d="M10 13h26v20H10zM39 13h26v20H39zM68 13h26v20H68zM97 13h26v20H97zM126 13h26v20h-26z" fill="#41525d"/><path d="M157 13h16v51h-16z" fill="#41525d"/><path d="M165 13v51" stroke="#f6f7f8" stroke-width="1.500"/><path d="M178 13h18q3 0 4 3l5 25h-27z" fill="' + KACA + '"/><circle cx="190" cy="34" r="5" fill="#4a3a31"/><path d="M204 52h7v8h-7z" fill="#fff4c2"/><path d="M3 48h4v10H3z" fill="#d8352f"/><path d="M40 3h50v3H40z" fill="#c9ced2"/><path d="M3 66h208v5H3z" fill="#2b3136"/><path d="M28 70a14 14 0 0 1 28 0zM160 70a14 14 0 0 1 28 0z" fill="#23282c"/>', [42, 174], 69, 11.5],
    /* Mobil petugas pajak: petugasnya meneropong kiri-kanan dari atap. Tulisannya dibalik ulang saat mobil ke kiri. */
    pajak: (a) => [110, 77, '<g class="tk-trp"><path d="M33 32V22q0-5 6-6h7q6 1 6 6v10z" fill="#eef1f4"/><path d="M41 16.500l1.700 2.500-1.700 9 1.700 2 1.700-2-1.700-9 1.700-2.500z" fill="#1f3f7a"/><path d="M40 13h5v4h-5z" fill="#c98e63"/><ellipse cx="42.500" cy="9" rx="6" ry="6.600" fill="#d9a67c"/><path d="M36.400 9.500Q35.500 1.500 42.500 1.500t6.200 5q-4-.5-6-2-2 2.500-4.800 2.500z" fill="#2b2420"/><path d="M46 7h7.500v5H46z" fill="#23282c"/><path d="M53 6h3v7h-3z" fill="#3a4147"/><circle cx="56" cy="9.500" r="2" fill="#8fd0ea"/><path d="M37 20q3 5 12-7" stroke="#eef1f4" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="49.500" cy="12.500" r="2.300" fill="#d9a67c"/></g><g transform="translate(0 26)">'
      + KD.mpv('#f3f4f5')[2] + '<path d="M29 2.500h27v2.500H29z" fill="#23282c"/><path d="M8 28.500h95v8H8z" fill="#1f3f7a"/><path d="M8 36.500h97v2H8z" fill="#f0b429"/><g transform="translate(56 0) scale(' + a + ' 1)"><text x="0" y="35.200" text-anchor="middle" font-size="7.500" font-weight="800" letter-spacing=".5" fill="#fff">PAJAK DJP</text></g></g>', [22, 87], 68, 8.5],
    /* Maung putih; penumpangnya berdiri lewat atap dan melambai */
    maung: () => [128, 86, '<g class="tk-lmb"><path d="M66 22Q74 18 76 8" stroke="#d9c9a3" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="76.500" cy="5.500" r="3" fill="#d9a67c"/></g><path d="M47 40V27q0-6 6-7h9q6 1 6 7v13z" fill="#d9c9a3"/><path d="M49 24q-5 6-3 13" stroke="#cbb98f" stroke-width="4.600" fill="none" stroke-linecap="round"/><path d="M54 20l3.500 4 3.500-4z" fill="#f3f4f5"/><path d="M57.500 24v14" stroke="#b7a57c" stroke-width="1"/><path d="M61 28h4M50 28h4" stroke="#b7a57c" stroke-width="1.400"/><path d="M55 16h5v5h-5z" fill="#d9a67c"/><ellipse cx="57.500" cy="12" rx="6.600" ry="7" fill="#d9a67c"/><path d="M50.800 11q-.4-4 1.200-5h11q1.600 1 1.200 5l-1.500-2.500H52.300z" fill="#b9bdc1"/><path d="M50.600 7.500L52 .8q5.500-1.600 11 0l1.400 6.700q-7-1.800-13.800 0z" fill="#17191b"/><circle cx="56.500" cy="11.500" r=".9" fill="#15181a"/><circle cx="61.300" cy="11.500" r=".9" fill="#15181a"/><path d="M56 15q3 2.200 5.500 0" stroke="#7a3b2a" stroke-width="1.100" fill="none" stroke-linecap="round"/>'
      + '<rect x="0" y="47" width="6" height="18" rx="2" fill="#1b1e21"/><path d="M5 72V39q0-4 4-4h65q4 0 6 3l8 13 32 3q5 1 5 6v12z" fill="#f3f4f5"/><path d="M42 36.500v-3h31v3z" fill="#23282c"/><path d="M11 40h16v12H11zM31 40h20v12H31zM55 40h17q2 0 3 2l6 10H55z" fill="' + KACA + '"/><path d="M29 38v31M53 38v31M83 53v16" stroke="#000" stroke-opacity=".28"/><path d="M57 57h7M33 57h7" stroke="#000" stroke-opacity=".5" stroke-width="1.800"/><path d="M88 56h28" stroke="#000" stroke-opacity=".16"/><path d="M114 57h11v7h-11z" fill="#23282c"/><circle cx="120" cy="60.500" r="2.900" fill="#fff4c2"/><path d="M5 55h4v8H5z" fill="#d8352f"/><path d="M3 68h124v6H3z" fill="#2b3136"/><path d="M13 73a14.500 14.500 0 0 1 29 0zM86 73a14.500 14.500 0 0 1 29 0z" fill="#23282c"/><circle cx="67" cy="47" r="4" fill="#4a3a31"/><path d="M106 55V37" stroke="#8b9298" stroke-width="1.200"/><path d="M105.500 37h-13v4.500h13z" fill="#d8352f"/><path d="M105.500 41.500h-13V46h13z" fill="#fff"/>', [27.5, 100.5], 72, 11.5],
    suv: (c) => [120, 52, '<path d="M0 17h5v15H0z" fill="#1b1e21"/><path d="M5 43V21q0-3 2-6l5-9q2-3 6-3h50q5 0 8 3l13 14 22 3q6 1 6 7v13z" fill="' + c + '"/><path d="M14 19l5-11q1-2 3-2h17v13zM42 6h19v13H42zM64 6h4q4 0 6 2l10 11H64z" fill="' + KACA + '"/><path d="M18 2h46" stroke="#2b3136" stroke-width="2"/><path d="M40.500 6v35M62.500 19v22" stroke="#000" stroke-opacity=".3"/><path d="M46 24h7M66 24h7" stroke="#000" stroke-opacity=".45" stroke-width="1.8"/><path d="M106 25l10 2v5l-9-1z" fill="#fff4c2"/><path d="M5 24h4v8H5z" fill="#d8352f"/><path d="M5 40h112v5H5z" fill="#2b3136"/><path d="M12 45a13 13 0 0 1 26 0zM82 45a13 13 0 0 1 26 0z" fill="#2b3136"/><circle cx="73" cy="14" r="4" fill="#4a3a31"/>', [25, 95], 42, 10],
    pickup: (c, m) => [112, 52, (m === 1
        ? '<path d="M8 13h56M8 9h52M12 17h54" stroke="#b98348" stroke-width="3.500"/><path d="M10 22V4h3v11h12V4h3v18M36 22V3h3v10h12v9M36 13h12" stroke="#7a4a22" stroke-width="2.500" fill="none"/>'
        : m === 2 ? '<path d="M7 11h16v12H7zM25 6h18v17H25zM45 12h17v11H45z" fill="#c99555"/><path d="M15 11v12M34 6v17M53 12v11" stroke="#a87439" stroke-width="2"/>' : '')
      + '<path d="M3 22h65v18H3z" fill="' + c + '"/><path d="M3 22h65v3H3z" fill="#000" opacity=".22"/><path d="M14 26v13M25 26v13M36 26v13M47 26v13M58 26v13" stroke="#000" stroke-opacity=".18" stroke-width="2"/><path d="M71 42V9q0-5 5-5h15q4 0 6 4l8 16 3 5v13z" fill="' + c + '"/><path d="M76 9h9v13h-9zM88 9h3q2 0 3 2l6 11H88z" fill="' + KACA + '"/><circle cx="87" cy="17" r="4" fill="#4a3a31"/><path d="M103 28l5 1v6h-5z" fill="#fff4c2"/><path d="M3 27h3v7H3z" fill="#d8352f"/><path d="M78 27h6" stroke="#000" stroke-opacity=".45" stroke-width="1.600"/><path d="M4 40h104v4H4z" fill="#2b3136"/>', [22, 88], 43, 8.5],
    truk: (c, m) => [166, 78, (m
        ? '<path d="M3 4h104v52H3z" fill="#eef1f2"/><path d="M3 4h104v4H3zM3 52h104v4H3z" fill="#b9c0c4"/><path d="M29 8v44M55 8v44M81 8v44" stroke="#000" stroke-opacity=".1" stroke-width="2"/><path d="M3 24h104v7H3z" fill="' + c + '"/>'
        : '<path d="M5 14Q30 1 55 8t50 4v8H5z" fill="#3d6b8f"/><path d="M3 18h104v38H3z" fill="#a9713c"/><path d="M3 27h104M3 37h104M3 47h104" stroke="#6f451f" stroke-width="2"/><path d="M3 18v38M28 18v38M54 18v38M80 18v38M106 18v38" stroke="' + c + '" stroke-width="4"/>')
      + '<path d="M112 64V18q0-6 6-6h24q5 0 7 5l8 20q3 2 3 6v21z" fill="' + c + '"/><path d="M118 18h13v20h-13zM135 18h6q2 0 3 2l7 18h-16z" fill="' + KACA + '"/><circle cx="135" cy="32" r="5" fill="#4a3a31"/><path d="M154 46h6v8h-6z" fill="#fff4c2"/><path d="M121 45h8" stroke="#000" stroke-opacity=".5" stroke-width="2"/><path d="M3 57h158v8H3z" fill="#2b3136"/><path d="M3 57h4v6H3z" fill="#d8352f"/>', [27, 134], 65, 11.5]
  };
  const CAT = ['#f3f4f5', '#c9ced2', '#8b9298', '#3a4147', '#23282c', '#8a1f2b', '#d8352f', '#2f5f8f', '#3a78b5', '#7fb3d5', '#2f7a52', '#8fae4a', '#e3a91f', '#d97a2b', '#6b5a45', '#c9b58f', '#5d4a8a'];
  const MOTOR = ['#d8352f', '#23282c', '#2f6fd0', '#e9ecef', '#8a1f2b', '#3d8f6e', '#f0b429', '#e07a2f', '#7a5cc9', '#d96a9a', '#8fae4a', '#7fb3d5'];
  /* Matic: ban, dek, jok, setang. "w" = warna, "naik" = { b: baju, h: helm } atau kosong (diparkir). */
  function motorSvg(w, naik, bonceng) {
    const hujan = basah();
    const org = (x, b, h) => '<path d="M' + (x - 1) + ' 25l1-13q1-3 5-3t5 4l1 9z" fill="' + (hujan ? '#e8b92f' : b) + '"/><circle cx="' + (x + 5) + '" cy="4.500" r="5" fill="' + h + '"/><path d="M' + (x + 6) + ' 3h5v4h-4z" fill="#bcd7e2"/>';
    return '<svg viewBox="0 0 54 46"><ellipse cx="27" cy="44.500" rx="24" ry="1.500" fill="#000" opacity=".2"/>'
      + (bonceng && naik ? org(9, bonceng.b, bonceng.h) : '')
      + [10, 44].map((x) => '<g class="' + (naik ? 'tk-roda' : '') + '"><circle cx="' + x + '" cy="37.500" r="7" fill="#1b1e21"/><circle cx="' + x + '" cy="37.500" r="3.200" fill="#9aa2a8"/><path d="M' + (x - 5) + ' 37.500h10" stroke="#5b636b"/></g>').join('')
      + '<path d="M44 37l-5-18" stroke="#6b737a" stroke-width="2.500"/><path d="M4 28q1-5 7-5h15q2 0 2 3l2 7h6l3-13q1-3 3-1l4 12q1 3-1 5l-6 3H14q-8 0-10-11z" fill="' + w + '"/><path d="M8 23q0-3 4-3h13q3 0 3 3z" fill="#1b1e21"/><path d="M37 17l5-2" stroke="#23282c" stroke-width="2.500" stroke-linecap="round"/><path d="M43 23l4 1-1 4-3-1z" fill="#fff4c2"/><path d="M3 26h3v4H3z" fill="#d8352f"/>'
      + (naik ? '<path d="M21 23l10 1 1 9h4" stroke="' + (hujan ? '#c99a1c' : '#39424a') + '" stroke-width="4.500" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' + org(17, naik.b, naik.h) + '<path d="M24 13l7 6 7-2" stroke="' + (hujan ? '#e8b92f' : naik.b) + '" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
        : '<path d="M33 15a5 5 0 0 1 10 0z" fill="#23282c"/>') + '</svg>';
  }
  function mobilSvg(j, nyala) {
    return '<svg viewBox="0 0 ' + j[0] + ' ' + j[1] + '"><ellipse cx="' + j[0] / 2 + '" cy="' + (j[4] + j[5]) + '" rx="' + j[0] / 2 + '" ry="2" fill="#000" opacity=".25"/><path d="M' + (j[0] - 4) + ' ' + (j[4] - 13) + 'l70 -4v24z" fill="#ffe9a8" opacity="' + (nyala && t + (BUKA - 7) * 60 > 640 ? 0.4 : 0) + '"/><g class="' + (nyala ? 'tk-isi' : '') + '">' + (nyala ? j[2] : j[2].replace(/<circle [^>]*#4a3a31"\/>/, '')) + '</g>'
        + j[3].map((x) => '<g class="' + (nyala ? 'tk-roda' : '') + '"><circle cx="' + x + '" cy="' + j[4] + '" r="' + j[5] + '" fill="#1b1e21"/><circle cx="' + x + '" cy="' + j[4] + '" r="' + j[5] * 0.55 + '" fill="#b4bbc0"/><path d="M' + (x - j[5] * 0.5) + ' ' + j[4] + 'h' + j[5] + 'M' + x + ' ' + (j[4] - j[5] * 0.5) + 'v' + j[5] + '" stroke="#5b636b" stroke-width="1.500"/></g>').join('') + '</svg>';
  }
  const HELM = ['#23282c', '#d8352f', '#f3f4f5', '#2f6fd0', '#f0b429', '#e07a2f', '#d96a9a', '#3d8f6e'];
  const wajah = () => ({ b: pilih(BAJU), h: pilih(HELM) });
  const zk = () => (sempit() ? 0.72 : W / N < 230 ? 0.82 : 1);
  /* Lajur jauh (menempel trotoar) ke kanan, lajur dekat ke kiri: lalu lintas kiri. */
  /** Kalimat tamu dari server: daftar baris. Tidak dikirim = tamunya tidak lewat. */
  const kataTamu = (k) => {
    const x = O && O.tamu && O.tamu[k], b = (Array.isArray(x) ? x : []).map((s) => String(s == null ? '' : s).trim()).filter(Boolean).slice(0, 3);
    return b.length ? b : null;
  };
  /** Satu kendaraan lewat. tamu = 'maung' | 'pajak' (tamu tiap jam), kosong = lalu lintas biasa. */
  function kendaraan(tamu) {
    const kata = tamu ? kataTamu(tamu) : null;
    if (tamu && (!kata || jalan || diam || basah())) return;
    const a = acak() < 0.55 ? 1 : -1, dasar = H - (a > 0 ? 25 : 4), z = zk() * 1.12;
    /* Satu tamu sekaligus; selama tamu lewat tidak ada kendaraan lain masuk di lajurnya. */
    if (tamu && !raf) return;   /* gambar sedang berhenti total: tamu jam ini batal, tidak dicoba terus (456.11) */
    if (tamu && mobil.some((o) => o.pelan)) return void tunda(() => kendaraan(tamu), 1000);
    if (mobil.some((o) => o.a === a && (o.pelan || (a > 0 ? o.x < o.w + 70 : o.x > W - o.w - 70)))) return tamu ? void tunda(() => kendaraan(tamu), 350) : undefined;
    const mng = tamu === 'maung', pjk = tamu === 'pajak', e = document.createElement('div');
    e.className = 'tk-kd'; e.style.zIndex = a > 0 ? 6 : 7;
    let w, h;
    if (!tamu && acak() < 0.4) {
      w = 54; h = 46;
      /* Wheelie: 1 dari 14 motor yang lewat; tidak saat hujan, tidak pernah pembeli (pembeli lewat motorDatang). */
      const wh = !basah() && acak() < 1 / 14;
      e.innerHTML = (wh ? '<div class="tk-whl">' : '') + motorSvg(pilih(MOTOR), wajah(), !wh && acak() < 0.35 ? wajah() : null) + (wh ? '</div>' : '');
    } else {
      /* Mobil yang lewat: MPV dan sedan terbanyak, lalu pickup; SUV sesekali; truk dan bus jarang. */
      const k = acak(), j = mng ? KD.maung() : pjk ? KD.pajak(a) : k < 0.36 ? KD.mpv(pilih(CAT)) : k < 0.63 ? KD.sedan(pilih(CAT)) : k < 0.83 ? KD.pickup(pilih(CAT), Math.floor(acak() * 3))
        : k < 0.92 ? KD.suv(pilih(CAT)) : k < 0.96 ? KD.truk(pilih(['#e3a91f', '#2f7a52', '#c23b2e', '#3a78b5', '#d97a2b']), acak() < 0.4 ? 1 : 0) : KD.bus(pilih(['#c23b2e', '#2f6fd0', '#2f7a52', '#d97a2b', '#7a5cc9']));
      w = j[0]; h = j[1];
      e.innerHTML = mobilSvg(j, true);
      if (kata) {
        /* Gelembung dibalik ulang (scaleX) supaya tidak terbaca terbalik saat mobilnya ke kiri. Kalimatnya TEKS:
           baris baru dibuat di sini dari daftar barisnya, bukan HTML kiriman server. */
        const g = document.createElement('div');
        g.className = 'tk-kata'; g.style.transform = 'translateX(-50%) scaleX(' + a + ')'; if (pjk) g.style.left = '38.6%';
        kata.forEach((b, i) => { if (i) g.append(document.createElement('br')); g.append(document.createTextNode(b)); });
        e.append(g);
      }
    }
    e.style.width = w * z + 'px'; e.style.height = h * z + 'px';
    ad.append(e); mobil.push({ e, a, x: a > 0 ? -w * z / 2 : W + w * z / 2, y: dasar - h * z, v: mng ? 52 : pjk ? 44 : a > 0 ? 92 : 104, w: w * z, pelan: mng || pjk });
  }
  /* Tamu tiap jam, hanya saat Langsung: Maung di menit 0–4, mobil pajak di menit 30–34. Sekali per jam per layar
     (penandanya bertahan selama halaman terbuka), sampai pukul 17.40; jam yang hujan dilewati. */
  function jadwalTamu() {
    if (jalan || diam || mobil.some((o) => o.pelan)) return;
    const d = new Date(), j = d.getHours(), m = d.getMinutes(), boleh = j * 60 + m <= 17 * 60 + 40;   /* hujan ditolak di kendaraan(): satu penolak, juga untuk percobaan ulang */
    if (m < 5 && j !== jamMaung) { jamMaung = j; if (boleh) kendaraan('maung'); }
    else if (m >= 30 && m < 35 && j !== jamPajak) { jamPajak = j; if (boleh) kendaraan('pajak'); }
  }

  /* ---------- pembeli bermotor: datang, parkir di depan toko, masuk, keluar, naik lagi, pergi ---------- */
  let motor = [], hewan = [], nHewan = 3, cuaca = null, jamMaung = -1, jamPajak = -1;
  const slotX = (s, i) => (i ? tx(s) + tl() / 2 + 27 : tx(s) - tl() / 2 + tl() * 0.42);
  const parkirY = (m) => H - (m && m.mobil ? 42 : 51), turun = (m) => (m.mobil ? 13 : 17);
  function slotKosong(s) {
    for (let i = 0; i < (sempit() ? 1 : 2); i++) if (!motor.some((m) => m.s === s && m.slot === i)) return i;
    return -1;
  }
  function letakMotor(m) { const z = zk(); m.e.style.transform = 'translate3d(' + (m.x - (m.mobil ? m.mobil[0] * 0.56 : 27) * z) + 'px,' + (m.y - (m.mobil ? (m.mobil[4] + m.mobil[5]) * 1.12 : 45) * z) + 'px,0) scaleX(' + m.a + ')'; }
  function motorDatang(d) {
    /* Bermobil: grosir lebih sering. Satu mobil per toko, di tepi jalan sebelah kanan toko (HP: satu di seluruh gambar). */
    const bolehMobil = !motor.some((x) => x.mobil && (sempit() || x.s === d.s)), mbl = bolehMobil && acak() < (O.toko[d.s].grosir ? 0.45 : 0.16);
    const i = mbl ? 9 : slotKosong(d.s);
    if (i < 0 || (!mbl && acak() > 0.85)) return false;
    const j = !mbl ? null : acak() < (O.toko[d.s].grosir ? 0.6 : 0.15) ? KD.pickup(pilih(['#f3f4f5', '#2f5f8f', '#8b9298']), 0)
      : acak() < 0.7 ? (acak() < 0.6 ? KD.mpv : KD.sedan)(pilih(CAT)) : KD.suv(pilih(['#4a5560', '#f3f4f5', '#6b5a45']));
    const e = document.createElement('div'), z = zk(), w = pilih(MOTOR), org = { b: d.b, h: pilih(HELM) };
    e.className = 'tk-kd'; e.style.cssText = 'width:' + 54 * z + 'px;height:' + 46 * z + 'px;z-index:5';
    if (j) { e.style.width = j[0] * 1.12 * z + 'px'; e.style.height = j[1] * 1.12 * z + 'px'; }
    const gbr = (naik) => (j ? mobilSvg(j, naik) : motorSvg(w, naik ? org : null)); e.innerHTML = gbr(true); ad.append(e);
    const X = j ? (sempit() ? tx(d.s) : Math.min(W - 70, tx(d.s) + tl() / 2 + 66)) : slotX(d.s, i), m = { mobil: j, gbr, e, s: d.s, slot: i, st: 'datang', a: 1, w, org, X, x: -70, y: H - 34, v: Math.max(jalan ? 230 : 120, (X + 70) / (jalan ? 1.2 : 3.5)), d };
    motor.push(m); letakMotor(m); return true;
  }
  function gerakMotor(dt) {
    motor = motor.filter((m) => {
      if (m.st === 'datang') {
        const sisa = m.X - m.x, f = Math.min(1, sisa / 70);
        m.x += Math.max(16, m.v * (0.25 + 0.75 * f)) * dt; m.y = parkirY(m) + turun(m) * f;
        if (m.x >= m.X) {
          m.x = m.X; m.y = parkirY(m); m.st = 'parkir'; m.e.innerHTML = m.gbr(false);
          const d = m.d; orang(Object.assign(d, { m: 'masuk', x: m.x, y: lantai() + 2, a: pintu(d.s) > m.x ? 1 : -1, u: 0, mt: m }));
        }
      } else if (m.st === 'pergi') {
        m.jalan += dt; m.v = Math.min(130, m.v + 90 * dt); m.x += m.v * dt; m.y = parkirY(m) + turun(m) * Math.min(1, m.jalan * 1.4);
        if (m.x > W + 100) { m.e.remove(); return false; }
      }
      letakMotor(m); return true;
    });
  }
  function pulangNaik(o) {
    const m = o.mt;
    if (motor.indexOf(m) < 0) return;
    const j = m.x - pintu(m.s);
    orang({ m: 'keluar', x: pintu(m.s), y: lantai() - 6, yt: lantai() + 2, a: j > 0 ? 1 : -1, v: jalan ? 90 : 46, i: o.i, b: o.b, c: o.c, bawa: bawaan(m.s), u: 0, sisa: Math.abs(j),
      tiba: () => { m.st = 'pergi'; m.slot = -1; m.jalan = 0; m.v = 20; m.e.innerHTML = m.gbr(true); } });
  }

  /* ---------- burung, kupu-kupu ---------- */
  /* Cuaca yang DITAMPILKAN: putar ulang dan periode lewat tanpa cuaca (PAKET 456.9). */
  const cuacaTampil = () => (jalan || diam ? null : cuaca);
  const basah = () => { const c = cuacaTampil(); return !!c && (c.jenis === 'hujan' || c.jenis === 'petir'); };
  function burung() {
    const n = 3 + Math.floor(acak() * 4), a = acak() < 0.5 ? 1 : -1, y0 = 22 + acak() * 34, v = 42 + acak() * 22;
    for (let i = 0; i < n; i++) {
      const e = document.createElement('div');
      e.className = 'tk-brg'; e.innerHTML = '<svg viewBox="0 0 22 14"><path class="tk-syp" d="M11 8Q7 0 1 3q6 0 10 7 4-7 10-7-6-3-10 5z" fill="#2b3440" style="animation-delay:-' + acak() * 0.5 + 's"/></svg>'; ad.append(e);
      hewan.push({ e, a, x: (a > 0 ? -20 : W + 20) - a * i * 17, y: y0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 7, v, f: acak() * 6, r: 3, k: 0 });
    }
  }
  function kupu() {
    const e = document.createElement('div'), a = acak() < 0.5 ? 1 : -1, b = Math.floor(acak() * (N + 1)) * W / N, c = pilih(['#f08a24', '#f4d03f', '#7fb8f0', '#ffffff']);
    e.className = 'tk-kpu'; e.innerHTML = '<svg viewBox="0 0 16 14"><g class="tk-kbs"><path d="M8 7Q3-1 1 3t6 5q-6 0-4 4t5-4z" fill="' + c + '" stroke="#3a2a1a" stroke-width=".7"/></g><g class="tk-kbs tk-knn"><path d="M8 7q5-8 7-4t-6 5q6 0 4 4T8 8z" fill="' + c + '" stroke="#3a2a1a" stroke-width=".7"/></g><path d="M8 4v7" stroke="#3a2a1a" stroke-width="1.300" stroke-linecap="round"/></svg>';
    ad.append(e); hewan.push({ e, a, x: Math.min(W - 30, Math.max(30, b - 16)) - a * 20, y: H - 104, v: 13, f: acak() * 6, r: 13, k: 1, umur: 13 });
  }
  function gerakHewan(dt) {
    hewan = hewan.filter((o) => {
      o.f += dt * (o.k ? 3.2 : 1.4); o.x += o.a * o.v * dt * (o.k ? 1 + Math.sin(o.f * 0.7) : 1);
      if (o.k) { o.umur -= dt; o.e.style.opacity = Math.max(0, Math.min(1, o.umur, 13 - o.umur)); }
      if (o.x < -140 || o.x > W + 140 || (o.k && o.umur <= 0)) { o.e.remove(); return false; }
      o.e.style.transform = 'translate3d(' + (o.x - 9) + 'px,' + (o.y + Math.sin(o.f) * o.r + (o.k ? Math.sin(o.f * 2.3) * 5 : 0)) + 'px,0)'; return true;
    });
    if ((nHewan -= dt) < 0) {
      nHewan = 9 + acak() * 12;
      const tL = t + (BUKA - 7) * 60;
      if (!basah() && tL < 660 && hewan.length < 8) (acak() < 0.5 ? burung : kupu)();
    }
  }

  /* ---------- cuaca: MET Norway (api.met.no), diambil klien; titik tengah kota, bukan alamat toko ----------
     Diminta hanya saat gambarnya aktif, paling sering sejam sekali per perangkat dan tidak sebelum waktu Expires;
     hasilnya disimpan di perangkat. Gagal, lama, atau diambil lebih dari 3 jam lalu: gambar jalan tanpa label dan
     tanpa pesan. TANPA header buatan — If-Modified-Since tidak diizinkan CORS mereka. */
  const MET = 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=-6.59&lon=110.67', KUNCI_CUACA = 'possk_cuaca', SEJAM = 3600000;
  const NAMA_CUACA = { cerah: 'Cerah', berawan: 'Berawan', mendung: 'Mendung', kabut: 'Kabut', petir: 'Hujan petir', hujan: 'Hujan' };
  /** symbol_code MET → jenis cuaca di gambar; kode yang tidak dikenal = '' (tanpa cuaca). */
  function jenisCuaca(kode) {
    const k = String(kode || '').replace(/_(day|night|polartwilight)$/, '');
    if (k.indexOf('thunder') >= 0) return 'petir';
    if (/rain|sleet|snow/.test(k)) return 'hujan';
    return { clearsky: 'cerah', fair: 'cerah', partlycloudy: 'berawan', cloudy: 'mendung', fog: 'kabut' }[k] || '';
  }
  /** Jawaban MET → [[ms, symbol_code, suhu bulat], …] dari jam berjalan sampai 12 jam ke depan. Bentuk lain = []. */
  function ringkasMet(j, kini) {
    const ts = j && j.properties && Array.isArray(j.properties.timeseries) ? j.properties.timeseries : [], out = [];
    ts.forEach((x) => {
      const ms = Date.parse(x && x.time), d = x && x.data;
      if (!d || !(ms > kini - SEJAM) || ms > kini + 12 * SEJAM) return;
      const s = (d.next_1_hours || d.next_6_hours || {}).summary, suhu = d.instant && d.instant.details ? Number(d.instant.details.air_temperature) : NaN;
      out.push([ms, String((s && s.symbol_code) || ''), isFinite(suhu) ? Math.round(suhu) : null]);
    });
    return out;
  }
  /** Cuaca JAM BERJALAN dari simpanan perangkat; simpanan yang diambil lebih dari 3 jam lalu tidak dipakai. */
  function cuacaDari(sp, kini) {
    if (!sp || !Array.isArray(sp.jam) || !(sp.ambil > 0) || kini - sp.ambil > 3 * SEJAM || kini < sp.ambil - 60000) return null;
    let p = null;
    sp.jam.forEach((x) => { if (Array.isArray(x) && x[0] <= kini && (!p || x[0] > p[0])) p = x; });
    if (!p || kini - p[0] >= SEJAM) return null;
    const jenis = jenisCuaca(p[1]);
    return jenis ? { jenis, teks: NAMA_CUACA[jenis], suhu: p[2] } : null;
  }
  /* Simpanan juga dipegang di INGATAN: bila localStorage penuh atau diblokir, batas "sejam sekali" tetap berlaku —
     tanpa ini permintaan yang selesai langsung meminta lagi, terus-menerus. */
  let ingatCuaca = null;
  const simpananCuaca = () => { let d = null; try { d = JSON.parse(localStorage.getItem(KUNCI_CUACA) || 'null'); } catch (e) { d = null; }
    return ingatCuaca || d || {}; };
  const tulisCuaca = (o) => { try { localStorage.setItem(KUNCI_CUACA, JSON.stringify(o)); ingatCuaca = null; } catch (e) { ingatCuaca = o; /* penyimpanan penuh atau ditolak: dipegang di ingatan */ } };
  let cuacaSibuk = false;
  function segarCuaca() {
    if (!ad || diam) return;
    const kini = Date.now(), sp = simpananCuaca(), c = cuacaDari(sp, kini), tanda = (x) => (x ? x.jenis + '|' + x.suhu : '');
    if (tanda(c) !== tanda(cuaca)) { cuaca = c; terapCuaca(); }
    if (cuacaSibuk || !aktif() || typeof fetch !== 'function') return;
    /* "coba" dicatat SEBELUM meminta dan ikut tersimpan: permintaan yang gagal pun tidak diulang sebelum sejam. */
    if (kini - (Number(sp.coba) || 0) < SEJAM || kini < (Number(sp.habis) || 0)) return;
    cuacaSibuk = true; tulisCuaca(Object.assign({}, sp, { coba: kini }));
    const pg = typeof AbortController !== 'undefined' ? new AbortController() : null, batasWaktu = setTimeout(() => { if (pg) pg.abort(); }, 8000);
    fetch(MET, { credentials: 'omit', signal: pg ? pg.signal : undefined })
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); const habis = Date.parse(r.headers.get('Expires') || ''); return r.json().then((j) => ({ j, habis })); })
      .then((x) => { const jam = ringkasMet(x.j, Date.now()); if (jam.length) tulisCuaca({ coba: kini, ambil: Date.now(), habis: x.habis > 0 ? x.habis : 0, jam }); })
      .catch(() => { /* gagal atau lama: tanpa label, tanpa pesan */ })
      .then(() => { clearTimeout(batasWaktu); cuacaSibuk = false; if (ad) segarCuaca(); });
  }
  /** Pasang cuaca yang berlaku ke gambar: label kiri bawah, lapisan hujan/kilat/kabut, warna langit. */
  function terapCuaca() {
    if (!ad) return;
    const c = cuacaTampil(), lb = ad.querySelector('.tk-cuaca');
    ad.querySelectorAll('.tk-hjn,.tk-kbt,.tk-klt').forEach((e) => e.remove());
    ad.dataset.cuaca = c ? c.jenis : '';
    if (lb) { lb.textContent = c ? c.teks + (c.suhu === null || c.suhu === undefined ? '' : ' ' + c.suhu + '°') : ''; lb.hidden = !c; }
    const tambah = (k, z) => { const e = document.createElement('div'); e.className = k; e.style.zIndex = z; ad.append(e); return e; };
    /* prefers-reduced-motion: tanpa hujan bergerak dan kilat — gambarnya diam. */
    if (basah() && !tenang) { tambah('tk-hjn', 2); tambah('tk-hjn tk-dpn', 8); }
    if (c && c.jenis === 'petir' && !tenang) tambah('tk-klt', 1);
    if (c && c.jenis === 'kabut') tambah('tk-kbt', 3);
    if (basah()) { hewan.forEach((o) => o.e.remove()); hewan = []; }
    motor.forEach((m) => { if (m.st !== 'parkir') m.e.innerHTML = m.gbr(true); });
    warnai();
  }
  function warnai() {
    const tL = t + (BUKA - 7) * 60;
    let i = 0; while (i < LANGIT.length - 2 && tL > LANGIT[i + 1][0]) i++;
    const a = LANGIT[i], b = LANGIT[i + 1], f = Math.min(1, Math.max(0, (tL - a[0]) / (b[0] - a[0])));
    const cw = cuacaTampil(), K = { berawan: 0.3, mendung: 0.72, hujan: 0.85, petir: 0.95, kabut: 0.6 }[cw && cw.jenis] || 0, gelapM = Math.min(1, Math.max(0, (tL - 600) / 120));
    const abu = mix(hex(K > 0.8 ? '#6f7d88' : '#9aa8b1'), hex('#1b2230'), gelapM), abu2 = mix(hex(K > 0.8 ? '#a4afb6' : '#cfd6d9'), hex('#2a3142'), gelapM);
    ad.querySelector('.tk-langit').style.background = 'linear-gradient(' + rgb(mix(mix(a[1], b[1], f), abu, K)) + ',' + rgb(mix(mix(a[2], b[2], f), abu2, K)) + ' 78%)';
    q('mt').style.opacity = K > 0.5 ? 0 : 1;
    q('kota').setAttribute('fill', rgb(mix(a[3], b[3], f)));
    const mlm = Math.min(1, Math.max(0, (tL - 590) / 70)), bulan = tL > 690, p = Math.max(0, bulan ? (tL - 690) / 210 : tL / 690), mt = q('mt');
    mt.setAttribute('transform', 'translate(' + W * (0.12 + 0.8 * Math.min(1, p)) + ' ' + (H - 82 - Math.sin(Math.min(1, p) * Math.PI * 0.9 + 0.18) * (H - 112)) + ')');
    mt.firstChild.setAttribute('fill', bulan ? '#f1f3fa' : tL > 560 ? '#ffb14d' : '#ffd65c'); mt.lastChild.setAttribute('opacity', bulan ? 0.12 : 0.28);
    q('malam').setAttribute('opacity', mlm); if (q('jendela')) q('jendela').setAttribute('opacity', mlm * 0.9);
    q('bintang').setAttribute('opacity', K > 0.5 ? 0 : Math.max(0, (tL - 650) / 70));
    ad.querySelectorAll('.tk-jd').forEach((e) => e.setAttribute('fill', mlm > 0.35 ? '#ffe08a' : '#dcebf0'));
    ad.querySelectorAll('.tk-awan').forEach((e) => { e.style.opacity = (cw && cw.jenis === 'cerah' ? 0.5 : 0.95) - mlm * 0.6; e.style.filter = K > 0.7 ? 'brightness(.72)' : K > 0.2 ? 'brightness(.93)' : ''; });
  }

  function letak(o) {
    o.e.style.transform = 'translate3d(' + (o.x - 13) + 'px,' + (o.y - 42) + 'px,0) scale(' + uk() * o.a + ',' + uk() + ')';
    if (o.s === undefined || !o.e.classList.contains('tk-dlm')) return;
    /* Di dalam toko orang hanya terlihat di BIDANG JENDELA: yang berjalan antara jendela dan pintu terhalang dinding,
       bukan badan tanpa kaki di depan dinding dan daun pintu. (HP: jendelanya sempit — batasnya tepi kiri pintu.) */
    const X = tx(o.s) - tl() / 2, kiri = X + (sempit() ? 2 : 7), kanan = X + tl() - pw() - (sempit() ? 8 : 15), z = uk();
    const l = Math.max(0, Math.min(26, (kiri - (o.x - 13 * z)) / z)), r = Math.max(0, Math.min(26, (o.x + 13 * z - kanan) / z));
    o.e.style.clipPath = 'inset(0 ' + (o.a < 0 ? l : r) + 'px 13px ' + (o.a < 0 ? r : l) + 'px)';
  }
  function orang(o) {
    const e = document.createElement('div');
    e.className = 'tk-or tk-jalan' + (o.santai ? ' tk-santai' : ''); e.style.zIndex = o.y > lantai() + 1 ? 5 : 4;
    e.innerHTML = badan(o.i, o.b, o.c, o.bawa) + ikutan(o.ikut) + (basah() && o.m === 'lewat' ? '<svg class="tk-pyg" viewBox="0 0 34 26"><path d="M17 5v20" stroke="#3a4147" stroke-width="1.500"/><path d="M1 13Q3 2 17 2t16 11q-4-3-8 0-4-3-8 0-4-3-8 0-4-3-8 0z" fill="' + pilih(['#d8352f', '#2f6fd0', '#f0b429', '#7a5cc9']) + '"/></svg>' : ''); ad.append(e); o.e = e; hidup.push(o); letak(o); return o;
  }

  function gambar() {
    bersih();
    W = ad.clientWidth; H = ad.clientHeight; sk = Math.min(1, W / N / 170);
    motor = []; hewan = []; ad.querySelectorAll('.tk-awan,.tk-brg,.tk-kpu,.tk-hjn,.tk-kbt,.tk-klt,.tk-or,.tk-kd,.tk-plus,.tk-hati,.tk-kft,.tk-ramai,.tk-ptr,.tk-lbg').forEach((e) => e.remove());
    hidup = []; mobil = []; bibit = 11;
    const y = H - 68;
    let g = '<g id="tkd-bintang">', b = '';
    for (let i = 0; i < 26; i++) b += '<circle cx="' + acak() * W + '" cy="' + acak() * 80 + '" r="' + (0.7 + acak()) + '" fill="#fff"/>';
    g += '<g class="tk-bintang">' + b + '</g></g><g id="tkd-mt"><circle r="14"/><circle r="24" fill="#ffd65c" opacity=".25"/></g>';
    let x = -10, p = '', jn = '';
    while (x < W + 20) {
      const w = 26 + acak() * 44, h = 30 + acak() * 58;
      p += 'M' + x + ' ' + y + 'v-' + h + 'h' + w + 'v' + h + 'z';
      for (let a = 6; a < w - 7; a += 10) for (let c = 8; c < h - 8; c += 12) if (acak() < 0.4) jn += '<rect x="' + (x + a) + '" y="' + (y - h + c) + '" width="4" height="5"/>';
      x += w + 3;
    }
    g += '<path id="tkd-kota" d="' + p + '" opacity=".62"/><g id="tkd-jendela" fill="#ffd98a">' + jn + '</g>';
    let lampu = '';
    g += '<rect y="' + y + '" width="' + W + '" height="18" fill="#d3d8da"/><path d="M0 ' + (y + 16.5) + 'H' + W + '" stroke="#a9b0b4" stroke-width="3"/><rect y="' + (y + 18) + '" width="' + W + '" height="52" fill="#454c52"/><path d="M0 ' + (y + 43) + 'H' + W + '" stroke="#fff" stroke-opacity=".5" stroke-width="2" stroke-dasharray="18 14"/>';
    for (let i = 0; i <= N; i++) {
      const X = i * W / N;
      if (!sempit() || i === 0 || i === N) {
        g += '<g><rect x="' + (X - 18) + '" y="' + (y - 16) + '" width="4" height="20" fill="#7a5a3c"/><g class="tk-daun ' + (i % 2 ? 'tk-b' : '') + '"><circle cx="' + (X - 16) + '" cy="' + (y - 26) + '" r="13" fill="#5da04a"/><circle cx="' + (X - 23) + '" cy="' + (y - 19) + '" r="9" fill="#4f9140"/><circle cx="' + (X - 9) + '" cy="' + (y - 19) + '" r="9" fill="#6bb057"/></g></g>';
      }
      if (i && i < N) {
        const L = X + (sempit() ? 0 : 12);
        g += '<path d="M' + L + ' ' + (y + 4) + 'v-58h9" stroke="#3a4147" stroke-width="3" fill="none"/>';
        lampu += '<path d="M' + (L + 9) + ' ' + (y - 54) + 'l-15 62h32z" fill="#ffe08a" opacity=".22"/><circle cx="' + (L + 9) + '" cy="' + (y - 53) + '" r="4" fill="#fff1b8"/>';
      }
    }
    O.toko.forEach((tk, s) => {
      const w = tl(), Y = atap(), h = y - Y, X = tx(s) - w / 2, c = warna(s), d = gelap(s), P = pw();
      g += '<g class="tk-toko" id="tkd-tk' + s + '"><rect x="' + X + '" y="' + Y + '" width="' + w + '" height="' + (h + 3) + '" rx="5" fill="#f7f8f8"/>';
      g += '<rect class="tk-jd" x="' + (X + 7) + '" y="' + (Y + 43) + '" width="' + (w - P - 22) + '" height="' + (h - 55) + '" rx="3"/>';
      const gw = w - P - 30;
      for (let r = 0; r < 2 && 62 + r * 17 <= h - 12; r++) {   /* baris yang tidak muat di jendela (HP) tidak digambar */
        for (let i = 0; i < Math.max(2, Math.floor(gw / 13)); i++) {
          g += tk.grosir
            ? '<rect x="' + (X + 11 + i * 13) + '" y="' + (Y + 52 + r * 17) + '" width="11" height="10" rx="1" fill="#c99555"/><path d="M' + (X + 16.5 + i * 13) + ' ' + (Y + 52 + r * 17) + 'v10" stroke="#a87439"/>'
            : '';   /* Jendela toko ecer KOSONG (pemilik 25 Des 2026): gambar HP di kaca membuat petugas terbaca berdiri di luar toko. */
        }
      }
      g += '<rect x="' + (X + w - P - 8) + '" y="' + (Y + 41) + '" width="' + P + '" height="' + (h - 39) + '" rx="3" fill="#2b2f33"/><g class="tk-daunpintu" id="tkd-pt' + s + '"><rect x="' + (X + w - P - 8) + '" y="' + (Y + 41) + '" width="' + P + '" height="' + (h - 39) + '" rx="3" fill="' + d + '"/><rect class="tk-jd" x="' + (X + w - P - 4) + '" y="' + (Y + 46) + '" width="' + (P - 8) + '" height="' + (h - 51) + '" rx="2"/><circle cx="' + (X + w - P - 1) + '" cy="' + (Y + 41 + (h - 39) * 0.55) + '" r="1.6" fill="#fff"/></g>';
      for (let i = 0; i < 7; i++) g += '<path d="M' + (X + i * w / 7) + ' ' + (Y + 20) + 'h' + w / 7 + 'v12a' + w / 14 + ' 6 0 0 1 -' + w / 7 + ' 0z" class="tk-rmb" fill="' + (i % 2 ? mudakan(c) : c) + '"/>';
      g += '<rect x="' + (X - 3) + '" y="' + Y + '" width="' + (w + 6) + '" height="21" rx="4" fill="' + d + '"/><text x="' + tx(s) + '" y="' + (Y + 15) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#fff" font-family="inherit"></text></g>';
    });
    g += '<g id="tkd-malam" opacity="0">' + lampu + '</g>';
    const latar = ad.querySelector('.tk-latar');
    latar.innerHTML = g; latar.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    /* Kode cabang lewat textContent — bukan dirakit ke dalam HTML. */
    O.toko.forEach((tk, s) => { const tks = q('tk' + s).querySelector('text'); if (tks) tks.textContent = String(tk.kode); });
    [[16, 74, -8], [34, 98, -52], [8, 120, -86], [4, 88, -30], [22, 110, -100], [12, 95, -68]].forEach((a, i) => {
      if (sempit() && (i === 2 || i === 5)) return;
      const e = document.createElement('div'), z = Math.max(0.5, W / 1000);
      e.className = 'tk-awan' + (i > 2 ? ' tk-lbh' : ''); e.style.cssText = 'top:' + a[0] + 'px;--w:' + (W + 40) + 'px;animation-duration:' + a[1] * z + 's;animation-delay:' + a[2] * z + 's';
      e.innerHTML = '<svg viewBox="0 0 64 22"><path d="M10 22a8 8 0 0 1 1-16 12 12 0 0 1 22-1 10 10 0 0 1 17 5 6.5 6.5 0 0 1 3 12z" fill="#fff"/></svg>';
      latar.before(e);
    });
    staf = O.toko.map((tk, s) => {
      const e = document.createElement('div');
      e.className = 'tk-or tk-staf tk-dlm'; e.style.zIndex = 3; e.innerHTML = badan(KARAKTER_STAF[s % KARAKTER_STAF.length], warna(s), '#2b3136'); ad.append(e);
      const o = { e, s, x: tx(s) - tl() / 2 + (sempit() ? 13 : 22), y: dalamY(), a: 1 }; letak(o); return o;
    });
    O.toko.forEach((tk, s) => {
      const e = document.createElement('div');
      e.className = 'tk-ptr'; e.dataset.s = s; ad.append(e);
      e.style.transform = 'translate(' + (tx(s) - e.offsetWidth / 2) + 'px,' + (atap() - 13) + 'px)';
    });
    terapCuaca();
  }

  /** Nota hari ini dari jumlah per jam: disebar merata di dalam jamnya; jam berjalan hanya sampai menit ini. */
  function susunNota() {
    NOTA = []; bibit = 7;
    O.toko.forEach((tk, s) => (tk.jam || []).forEach((n, h) => {
      const sisa = KINI - h * 60, p = Math.min(60, sisa);
      if (p <= 0) return;
      for (let i = 0; i < n; i++) NOTA.push({ m: h * 60 + (i + acak()) * p / n, s });
    }));
    NOTA.sort((a, b) => a.m - b.m);
    PUNCAK = O.toko.map((tk) => { const j = tk.jam || [], mx = Math.max(0, ...j); return mx > 0 ? j.indexOf(mx) * 60 + 22 : -1; });
  }

  function datang(n) {
    if (hidup.length >= batas()) return laku(n.s);
    /* Putar ulang: pembeli berjalan kaki — tunggangan membuat notanya terlambat dihitung (PAKET 456.9). */
    /* Tidak ada yang muncul di tengah gambar (pemilik 25 Des 2026: "tidak menghilang seperti hantu"): pembeli
       berjalan dari TEPI terdekat, dan yang keluar berjalan sampai lewat tepi. */
    const px = pintu(n.s), a = px < W / 2 ? 1 : -1, j = dariTepi(px, a);
    orang({ m: 'masuk', s: n.s, x: px - a * j, y: lantai() - 1 + acak() * 5, a, v: Math.max((70 + acak() * 25) * (laju > 2 ? 1.7 : 1.2), j / 1.2), i: Math.floor(acak() * 8), b: pilih(BAJU), c: acak() < 0.5 ? '#2b3136' : '#4b5a78', u: 0 });
  }
  const bawaan = (s) => (O.toko[s].grosir ? 'dus' : warna(s));
  /* Jarak pintu ↔ tepi gambar: dariTepi untuk yang datang ke arah a, keTepi untuk yang pergi ke arah a. */
  const dariTepi = (x, a) => (a > 0 ? x : W - x) + 24, keTepi = (x, a) => (a > 0 ? W - x : x) + 30;
  /** Pembeli yang berdiri di dalam toko berjalan ke pintu dulu; f() (orang yang keluar) dijalankan begitu ia sampai. */
  function antarKeluar(o, f) { if (o && o.m === 'dalam' && hidup.indexOf(o) >= 0) { o.plg = true; o.lanjut = f; } else if (f) f(); }
  function laku(s, o) {
    if (o && o.nota) {
      main(q('pt' + s), 'tk-buka', 420); cetak(o.nota);
      tunda(() => antarKeluar(o, () => {
        if (o.mt) pulangNaik(o); else orang({ m: 'keluar', x: pintu(s), y: lantai() - 6, yt: lantai() + 3, a: o.a0, v: 64, i: o.i, b: o.b, c: o.c, bawa: bawaan(s), u: 0, sisa: keTepi(pintu(s), o.a0) });
        main(q('pt' + s), 'tk-buka', 300);
      }), 1900);
      return;
    }
    main(q('pt' + s), 'tk-buka', 420); main(q('tk' + s), 'tk-hop', 340);
    if (acak() < 0.5) main(staf[s].e, 'tk-senang', 420);
    let l = ad.querySelector('.tk-plus[data-s="' + s + '"]');
    if (l && performance.now() - l.lahir < 650) { l.n++; l.firstChild.textContent = '+' + l.n; return keluar(s, o); }
    if (l) l.remove();
    l = document.createElement('div'); l.className = 'tk-plus'; l.dataset.s = s; l.lahir = performance.now(); l.n = 1; l.innerHTML = '<b>+1</b>'; ad.append(l);
    l.style.transform = 'translate(' + Math.min(W - 34, pintu(s) - l.offsetWidth / 2) + 'px,' + (atap() - 25) + 'px)';
    const buang = l; tunda(() => buang.remove(), 1100); keluar(s, o);
  }
  function keluar(s, o) {
    if (!o) return;
    /* Yang masuk SELALU keluar lagi lewat pintu dan berjalan sampai tepi — tidak ada yang lenyap di dalam toko. */
    tunda(() => antarKeluar(o, () => {
      if (o.mt) { pulangNaik(o); return void main(q('pt' + s), 'tk-buka', 300); }
      const h = acak() < 0.22, ar = acak() < 0.7 ? o.a0 : -o.a0;
      orang({ m: 'keluar', x: pintu(s), y: lantai() - 6, yt: lantai() + acak() * 5, a: ar, v: Math.max(o.v * 0.85, keTepi(pintu(s), ar) / 2.5), i: o.i, b: o.b, c: o.c, bawa: bawaan(s), u: 0, sisa: keTepi(pintu(s), ar) });
      main(q('pt' + s), 'tk-buka', 300); if (h) hati(pintu(s), atap() + 46);
    }), 260);
  }
  function hati(x, y) {
    const e = document.createElement('div');
    e.className = 'tk-hati'; e.style.transform = 'translate(' + (x - 6) + 'px,' + y + 'px)';
    e.innerHTML = '<svg viewBox="0 0 12 12"><path d="M6 11C-3 5 2-1 6 3c4-4 9 2 0 8z" fill="#ff5d7a"/></svg>'; ad.append(e); tunda(() => e.remove(), 1000);
  }
  function ramai(s) {
    const c = [warna(s), '#c6f432', '#ffd65c', '#ff7a59', '#fff'];
    for (let i = 0; i < (sempit() ? 10 : 18); i++) {
      const e = document.createElement('i');
      e.className = 'tk-kft'; e.style.cssText = 'background:' + c[i % 5] + ';--x:' + tx(s) + 'px;--y:' + (atap() + 4) + 'px;--dx:' + (acak() * 2 - 1) * tl() * 0.75 + 'px;--dy:' + (14 + acak() * 34) + 'px;animation-delay:' + acak() * 0.18 + 's';
      ad.append(e); tunda(() => e.remove(), 1600);
    }
    const l = document.createElement('div');
    l.className = 'tk-ramai'; l.innerHTML = '<b>Ramai!</b>'; ad.append(l);
    l.style.transform = 'translate(' + (tx(s) - tl() / 2 - 2) + 'px,' + (atap() - (sempit() ? 46 : 25)) + 'px)';
    tunda(() => l.remove(), 2000); main(staf[s].e, 'tk-dada', 1500);
  }

  /* ---------- struk: satu pada satu waktu; yang antre lebih dari tiga langsung dihitung tanpa dicetak ---------- */
  function kolom(n) {
    if (!gantung.has(n)) return;
    gantung.delete(n);
    try { if (O && O.saatTiba) O.saatTiba(n); } catch (e) { /* kolomnya sudah diganti: admin.js yang menghitungnya */ }
  }
  function cetak(n) { if (antri.length >= 3) return kolom(n); antri.push(n); giliran(); }
  function giliran() {
    if (sedang || !antri.length) return;
    sedang = 1;
    const n = antri.shift(), u = putaran, sah = (f) => () => { if (u === putaran) f(); };
    const pr = ad.querySelector('.tk-ptr[data-s="' + n.s + '"]'), e = document.createElement('div'), k = document.createElement('div');
    e.className = 'tk-lbg'; k.className = 'tk-krt';
    const baris = (kelas, teks, tebal) => { const p = document.createElement('p'); if (kelas) p.className = kelas;
      if (tebal) { const bb = document.createElement('b'); bb.textContent = teks; p.append(bb); } else p.textContent = teks; k.append(p); };
    baris('tk-cara', String(n.cara || ''), true);
    /* Nama dan "+n" dua potong: yang dipotong "…" hanya namanya, "+n" selalu tampil (PAKET 453.4). */
    { const nb = document.createElement('span'), nm = document.createElement('span'); nb.className = 'tk-nb'; nm.className = 'tk-nm';
      nm.textContent = String(n.brg || ''); nb.append(nm);
      if (n.lain) { const ln = document.createElement('span'); ln.textContent = ' +' + n.lain; nb.append(ln); }
      k.append(nb); }
    baris('tk-tt', rib(n.total));
    e.append(k); ad.append(e);
    e.style.transform = 'translate(' + (tx(n.s) - e.offsetWidth / 2) + 'px,' + (atap() - 12 - 58 + 3) + 'px)';
    main(pr, 'tk-nyala', 1500);
    /* Hanya nota LANGSUNG yang sampai ke sini: putar ulang dan nota tanpaStruk tidak mencetak struk. */
    if (O.suara && O.suara()) bunyiLaci();
    tunda(sah(() => terbang(n, e)), 3300); tunda(sah(() => { sedang = 0; giliran(); }), 4300);
  }
  /* disobek, lalu turun ke angka omzet cabangnya; angkanya bertambah saat struk sampai */
  function terbang(n, e) {
    const kartu = O.kartu, sasaran = O.sasaran && O.sasaran(n.s);
    if (!kartu || !sasaran || !e.firstChild || !e.firstChild.animate) { e.remove(); return kolom(n); }
    const r = e.firstChild.getBoundingClientRect(), K = kartu.getBoundingClientRect(), o = sasaran.getBoundingClientRect(), f = document.createElement('div');
    f.className = 'tk-trb'; f.append(e.firstChild.cloneNode(true)); f.firstChild.style.cssText = 'animation:none;transform:none'; e.remove(); kartu.append(f);
    const x = r.left - K.left, y = r.top - K.top, X = o.left - K.left + 40 - r.width / 2, Y = o.top - K.top + o.height / 2 - r.height / 2;
    const T = (a, b, d, s) => 'translate(' + a + 'px,' + b + 'px) rotate(' + d + 'deg) scale(' + s + ')';
    const an = f.animate([{ transform: T(x, y, 0, 1), opacity: 1, easing: 'ease-out' }, { transform: T(x + 4, y - 9, 5, 1.04), opacity: 1, offset: 0.22, easing: 'ease-in' },
      { transform: T((x + X) / 2 + 10, (y + Y) / 2, -9, 0.72), opacity: 1, offset: 0.68 }, { transform: T(X, Y, 0, 0.22), opacity: 0.2 }], { duration: 950, fill: 'forwards' });
    const tiba = () => { f.remove(); kolom(n); };
    an.onfinish = tiba; an.oncancel = tiba;
  }

  function angka() {
    const h = Math.floor(t / 60), m = Math.floor(t % 60), j = String((BUKA + h) % 24).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    const jam = ad.querySelector('.tk-jam'), lv = ad.querySelector('.tk-hidup');
    if (j !== jamLalu) { jamLalu = j; jam.textContent = j; if (jalan && O.saatJam) O.saatJam(h); }
    jam.classList.toggle('tk-sembunyi', !jalan || diam);
    lv.classList.toggle('tk-ada', !jalan);
  }
  /** Semua yang belum sampai (antre, sedang dicetak, melayang, masih dibawa pembeli) dihitung sekarang. */
  function bersih() {
    antri = []; sedang = 0; putaran++;
    if (!ad) return;
    ad.querySelectorAll('.tk-lbg').forEach((e) => e.remove());
    if (O && O.kartu) O.kartu.querySelectorAll('.tk-trb').forEach((e) => e.remove());
    hidup.forEach((o) => o.e.remove()); hidup = []; motor.forEach((m) => m.e.remove()); motor = [];
    ad.querySelectorAll('.tk-plus,.tk-hati,.tk-kft,.tk-ramai').forEach((e) => e.remove());
    Array.from(gantung).forEach(kolom);
  }
  function lompat(m) { bersih(); t = m; idx = NOTA.findIndex((n) => n.m >= t); if (idx < 0) idx = NOTA.length; terapCuaca(); angka(); }
  function selesaiPutar() {
    jalan = false; terapCuaca(); angka();
    staf.forEach((o, i) => tunda(() => main(o.e, 'tk-dada', 1500), i * 140));
    if (O.saatJam) O.saatJam(null);
  }

  const ANJING = ['#c98a4b', '#f1ece2', '#3a322c', '#a9651f'];
  function ikutan(k) {
    if (k === 'anak') return '<div class="tk-anak">' + badan(pilih([0, 1, 3, 6]), pilih(BAJU), '#4b5a78') + '</div><svg class="tk-gdg" viewBox="0 0 26 42"><path d="M4.6 29L-1.500 33" stroke="#e8b48f" stroke-width="2.600" stroke-linecap="round"/></svg>';
    if (k !== 'anjing') return '';
    const w = pilih(ANJING);
    return '<svg class="tk-ajg" viewBox="0 0 34 24"><path d="M-8 9Q4 17 21 10" stroke="#d8352f" stroke-width="1.200" fill="none"/><path d="M6 11Q1 8 2 3" stroke="' + w + '" stroke-width="2.600" fill="none" stroke-linecap="round" class="tk-ekr"/>'
      + [8, 20].map((x, i) => '<path class="tk-ak' + (i ? ' tk-b' : '') + '" d="M' + x + ' 15v7.500" stroke="' + w + '" stroke-width="2.800" stroke-linecap="round"/><path class="tk-ak' + (i ? '' : ' tk-b') + '" d="M' + (x + 3) + ' 15v7.500" stroke="' + w + '" stroke-width="2.800" stroke-linecap="round"/>').join('')
      + '<rect x="4.500" y="9" width="20" height="8.500" rx="4.200" fill="' + w + '"/><path d="M20 12l2-8q1-2 4-2h2l5 4q1 3-2 3h-4l-2 6z" fill="' + w + '"/><path d="M23 3l-3 6 4-1z" fill="#000" opacity=".35"/><circle cx="27.500" cy="4.800" r=".9" fill="#15181a"/><circle cx="33" cy="6.300" r="1.100" fill="#15181a"/><path d="M20.500 9.500l5 2" stroke="#d8352f" stroke-width="1.800"/></svg>';
  }
  function lewatBersama(k, a) {
    orang({ m: 'lewat', santai: 1, ikut: k, x: a > 0 ? -26 : W + 26, y: lantai() + acak() * 4, a, v: k === 'anak' ? 24 : 30, i: pilih(k === 'anak' ? [0, 2, 4, 6] : [0, 1, 3, 5]), b: pilih(BAJU), c: pilih(['#2b3136', '#4b5a78']) });
  }
  /* Kucing mengejar tikus: satu rombongan, tikus di depan. */
  function kejar(a) {
    const e = document.createElement('div');
    e.className = 'tk-or tk-kjr'; e.style.cssText = 'width:24px;height:42px;z-index:4';
    e.innerHTML = '<svg class="tk-kc" viewBox="0 0 34 24"><path d="M6 11Q1 10-3 5" stroke="#e08a3c" stroke-width="2.400" fill="none" stroke-linecap="round" class="tk-ekr"/><path class="tk-ak" d="M8 15v6.5" stroke="#c9732a" stroke-width="2.2" stroke-linecap="round"/><path class="tk-ak tk-b" d="M11 15v6.5" stroke="#c9732a" stroke-width="2.2" stroke-linecap="round"/><path class="tk-ak tk-b" d="M22 15v6.5" stroke="#c9732a" stroke-width="2.2" stroke-linecap="round"/><path class="tk-ak" d="M25 15v6.5" stroke="#c9732a" stroke-width="2.2" stroke-linecap="round"/><rect x="5" y="9" width="22" height="7.500" rx="3.700" fill="#e08a3c"/><path d="M11 9.300v3M15 9.300v3M19 9.300v3" stroke="#b8621f" stroke-width="1.400"/><path d="M24 9l.5-6.500 3 2h2.500l3-2 .5 5.500a4.800 4.800 0 0 1-9.500 2z" fill="#e08a3c"/><circle cx="28" cy="8" r=".9" fill="#15181a"/><circle cx="32" cy="8" r=".9" fill="#15181a"/></svg>'
      + '<svg class="tk-tks" viewBox="0 0 24 12"><path d="M6 8Q1 9-4 5" stroke="#c98f8f" stroke-width="1.200" fill="none" stroke-linecap="round"/><path class="tk-ak" d="M9 9v2.5" stroke="#5c6167" stroke-width="1.4" stroke-linecap="round"/><path class="tk-ak tk-b" d="M15 9v2.5" stroke="#5c6167" stroke-width="1.4" stroke-linecap="round"/><path d="M5 9q0-6 7-6 6 0 11 5 0 2-3 2H7q-2 0-2-1z" fill="#7b8188"/><circle cx="15" cy="3.500" r="2.300" fill="#a5abb1"/><circle cx="19" cy="6.300" r=".8" fill="#15181a"/><circle cx="23" cy="8" r=".8" fill="#d98a94"/></svg>';
    ad.append(e); hidup.push({ e, m: 'lewat', x: a > 0 ? -44 : W + 44, y: lantai() + 5, a, v: 96 });
  }
  function kucing(a) {
    const e = document.createElement('div');
    e.className = 'tk-or tk-jalan tk-santai'; e.style.cssText = 'width:24px;height:42px;z-index:4';
    e.innerHTML = '<svg viewBox="0 0 24 42"><g class="tk-bdn"><path d="M4 33q-4-2-3-8" stroke="#e08a3c" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M6 36v4M9 36v4M15 36v4M18 36v4" stroke="#c9732a" stroke-width="2" stroke-linecap="round"/><rect x="3.5" y="30" width="16" height="7" rx="3.5" fill="#e08a3c"/><path d="M16 27l1-4 2.5 2h2l2.5-2 .5 4a4.5 4.5 0 0 1-8.5 3z" fill="#e08a3c"/><circle cx="19" cy="28" r=".8"/><circle cx="22.5" cy="28" r=".8"/></g></svg>';
    ad.append(e); hidup.push({ e, m: 'lewat', x: a > 0 ? -14 : W + 14, y: lantai() + 3, a, v: 34 });
  }

  function detak(s) {
    raf = 0;
    if (!ad) return;
    if (!ad.isConnected) return lepas();
    if (!aktif()) { ad.classList.add('tk-beku'); return; }          // berhenti total; dibangunkan periksa()
    raf = requestAnimationFrame(detak);
    const dt = Math.min(0.05, (s - lalu) / 1000 || 0); lalu = s;
    if (jalan) {
      const l = t; t = Math.min(KINI, t + dt * 7 * laju);
      while (idx < NOTA.length && NOTA[idx].m <= t) datang(NOTA[idx++]);
      PUNCAK.forEach((p, i) => { if (p >= 0 && l < p && t >= p) tunda(() => ramai(i), i * 160); });
      if (++nLangit % 5 === 0) warnai();
      if (t >= KINI && !hidup.some((o) => o.m === 'masuk')) selesaiPutar(); else angka();
    } else {
      /* Langsung: langit mengikuti jam sungguhan; pejalan kaki, kucing, dan lambaian petugas hanya hiasan. */
      if ((nJam -= dt) < 0) { nJam = 30; const k = menitKini(); if (k !== t) { t = k; warnai(); } segarCuaca(); }
      if ((nSantai -= dt) < 0) {
        nSantai = 8 + acak() * 9;
        if (hidup.filter((o) => o.m === 'lewat').length < 2) {
          const a = acak() < 0.5 ? 1 : -1;
          const r = acak();
          if (r < 0.05 && !basah()) kejar(a);
          else if (r < 0.12) kucing(a);
          else if (r < 0.475) lewatBersama(r < 0.44 || basah() ? 'anak' : 'anjing', a);
          else orang({ m: 'lewat', santai: 1, x: a > 0 ? -14 : W + 14, y: lantai() + acak() * 5, a, v: 30 + acak() * 16, i: Math.floor(acak() * 8), b: pilih(BAJU), c: pilih(['#2b3136', '#4b5a78']) });
        }
      }
      if ((nDada -= dt) < 0) { nDada = 3 + acak() * 4; main(pilih(staf).e, 'tk-dada', 1500); }
    }
    jadwalTamu();
    if ((nKd -= dt) < 0) { nKd = 1.2 + acak() * 2.6; if (mobil.length < (sempit() ? 2 : 4)) kendaraan(); }
    gerakMotor(dt); gerakHewan(dt);
    mobil = mobil.filter((o) => {
      o.x += o.a * o.v * dt;
      if (o.x < -170 || o.x > W + 170) { o.e.remove(); return false; }
      o.e.style.transform = 'translate3d(' + (o.x - o.w / 2) + 'px,' + o.y + 'px,0) scaleX(' + o.a + ')'; return true;
    });
    const masuk = [], lanjut = [];
    hidup = hidup.filter((o) => {
      if (o.m === 'masuk') {
        if (!o.u) { o.x += o.a * o.v * dt; if ((pintu(o.s) - o.x) * o.a <= 0) { o.u = 0.001; o.y0 = o.y; main(q('pt' + o.s), 'tk-buka', 420); } }
        else {
          o.u += dt * (laju > 2 ? 5 : 3.4); o.y = o.y0 + (lantai() - 8 - o.y0) * Math.min(1, o.u);
          /* Pembeli TIDAK menghilang di pintu (pemilik 25 Des 2026: "jika ada pelanggan masuk toko kedua orang
             terlihat"): ia berdiri berhadapan dengan petugas sampai urusannya selesai, lalu berjalan ke pintu lagi. */
          if (o.u >= 1) { o.m = 'dalam'; o.a0 = o.a; o.e.style.zIndex = 3; o.e.classList.add('tk-dlm'); masuk.push(o); }
        }
      } else if (o.m === 'dalam') {
        const X = o.plg ? pintu(o.s) : staf[o.s].x + (sempit() ? 11 : 22), j = X - o.x;
        o.y += (dalamY() - o.y) * Math.min(1, dt * 8);
        if (Math.abs(j) > 1.5) { o.a = j > 0 ? 1 : -1; o.x += o.a * Math.min(Math.abs(j), (laju > 2 ? 170 : 72) * dt); o.e.classList.add('tk-jalan'); }
        else if (o.plg) { o.e.remove(); if (o.lanjut) lanjut.push(o.lanjut); return false; }
        else { o.a = -1; o.e.classList.remove('tk-jalan'); }
      } else if (o.m === 'keluar') {
        o.u += dt; o.y += (o.yt - o.y) * Math.min(1, dt * 8);
        const d = o.v * dt; o.x += o.a * d; o.sisa -= d;
        o.e.style.opacity = Math.min(1, o.u * 6);
        if (o.sisa <= 0) { o.e.remove(); if (o.tiba) o.tiba(); return false; }
      } else { o.x += o.a * o.v * dt; if (o.x < -45 || o.x > W + 45) { o.e.remove(); return false; } }
      letak(o); return true;
    });
    masuk.forEach((o) => laku(o.s, o)); lanjut.forEach((f) => f());
  }
  function mulai() {
    if (raf || !ad || diam || tenang || !aktif()) return;
    ad.classList.remove('tk-beku'); lalu = 0; raf = requestAnimationFrame((s) => { lalu = s; detak(s); });
  }

  /* ---------- pintu luar ---------- */

  /**
   * Pasang adegan di `akar`. opsi:
   *   toko     [{ kode, warna, gelap?, grosir, jam: [nota per jam, indeks 0 = jam `buka`] }]
   *   buka     jam pertama sumbu (bawaan 8)
   *   mode     'putar' (hari ini diputar cepat sekali, lalu Langsung) · 'langsung' · 'diam' (periode lewat)
   *   label    teks penanda kiri bawah untuk mode diam
   *   kartu    elemen kartu (position: relative) tempat struk melayang
   *   sasaran  (s) => elemen angka omzet kolom ke-s
   *   saatTiba (nota) => void · saatJam (jam ke-n atau null) => void · berhenti () => boolean
   *   tamu     { maung: [baris, …], pajak: [baris, …] } kalimat tamu tiap jam dari server; kosong = tamunya tidak lewat
   *   suara    () => boolean — suara laci saat struk nota langsung tercetak
   */
  function pasang(akar, opsi) {
    lepas();
    if (!akar || !opsi || !Array.isArray(opsi.toko) || !opsi.toko.length) return false;
    ke++; ad = akar; O = opsi; N = opsi.toko.length; BUKA = Number(opsi.buka) >= 0 ? Number(opsi.buka) : 8;
    diam = opsi.mode === 'diam'; tenang = tenangKini(); terlihat = true; jalan = false; laju = 4; jamLalu = ''; lw = 0;
    hidup = []; mobil = []; staf = []; antri = []; sedang = 0; gantung = new Set(); nKd = 1.5; nSantai = 1; nDada = 2; nJam = 30;
    ad.classList.add('tk-adegan'); ad.classList.toggle('tk-beku', diam || tenang);
    ad.innerHTML = '<div class="tk-langit"></div><svg class="tk-latar" aria-hidden="true"></svg><div class="tk-jam tk-sembunyi" aria-hidden="true"></div><div class="tk-hidup' + (diam ? ' tk-lewat' : '') + '" aria-hidden="true"></div><div class="tk-cuaca" hidden></div>';
    ad.querySelector('.tk-hidup').textContent = diam ? String(opsi.label || '') : 'Langsung';
    KINI = menitKini(); susunNota();
    /* Periode lewat: suasana siang (12:00), diam. */
    t = diam ? 300 - (BUKA - 7) * 60 : KINI;
    const atur = () => {
      if (!ad || ad.clientWidth === lw || !ad.clientWidth) return;
      lw = ad.clientWidth; gambar(); angka();
    };
    atur();
    if (typeof ResizeObserver !== 'undefined') { ukur = new ResizeObserver(atur); ukur.observe(ad); }
    if (typeof IntersectionObserver !== 'undefined') {
      pengamat = new IntersectionObserver((e) => { terlihat = e[e.length - 1].isIntersecting; periksa(); });
      pengamat.observe(ad);
    }
    document.addEventListener('visibilitychange', periksa);
    if (opsi.mode === 'putar' && !diam && !tenang && KINI > 0 && NOTA.length) { jalan = true; lompat(0); }
    else if (lw) angka();
    mulai(); segarCuaca();
    return true;
  }
  /** Dipanggil saat syarat hidupnya mungkin berubah (terlihat lagi, tab kembali, kunci layar dibuka). */
  function periksa() {
    if (!ad) return;
    if (!ad.isConnected) return lepas();
    if (aktif()) mulai(); else ad.classList.add('tk-beku');
  }
  function lepas() {
    ke++;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (pengamat) pengamat.disconnect();
    if (ukur) ukur.disconnect();
    pengamat = ukur = null;
    document.removeEventListener('visibilitychange', periksa);
    if (O && O.kartu) O.kartu.querySelectorAll('.tk-trb').forEach((e) => e.remove());
    ad = null; O = null; gantung = new Set(); antri = []; hidup = []; mobil = []; staf = []; motor = []; hewan = []; jalan = false;
  }
  /**
   * Nota baru: { s (urutan toko), cara, brg, lain, total, tanpaStruk }. Pembeli datang, struk tercetak, lalu
   * `saatTiba(nota)`. Gambar yang diam, berhenti, atau sedang memutar ulang: langsung `saatTiba`.
   * Memulangkan false bila tidak ada adegan — pemanggil menghitungnya sendiri.
   */
  function nota(n) {
    if (!ad || !n || !(n.s >= 0 && n.s < N)) return false;
    gantung.add(n);
    if (diam || tenang || jalan || n.tanpaStruk || !raf || !aktif()) { kolom(n); return true; }
    if (hidup.length >= batas()) { cetak(n); return true; }
    if (motorDatang({ s: n.s, v: 52, i: Math.floor(acak() * 8), b: pilih(BAJU), c: '#2b3136', nota: n })) return true;
    const px = pintu(n.s), a = px < W / 2 ? 1 : -1, j = dariTepi(px, a);
    orang({ m: 'masuk', s: n.s, x: px - a * j, y: lantai() - 1 + acak() * 5, a, v: Math.max(58, j / 4), i: Math.floor(acak() * 8), b: pilih(BAJU), c: '#2b3136', u: 0, nota: n });
    return true;
  }
  /** Putar ulang hari ini mulai jam ke-h sumbu (ketukan pada batang jam). */
  function putarDari(h) {
    if (!ad || diam || tenang) return false;
    KINI = menitKini(); susunNota();
    if (!(h >= 0) || h * 60 >= KINI) return false;
    laju = 2; jalan = true; lompat(h * 60); angka(); mulai();
    return true;
  }

  /* ---------- suara laci kasir: Web Audio, tanpa berkas suara ----------
     Peramban membisu sampai layarnya disentuh sekali; bunyi yang tertahan lebih dari setengah detik dibuang,
     tidak ditumpuk untuk dibunyikan belakangan. */
  let audio = null;
  function bunyiLaci() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audio = audio || new AC();
      const minta = performance.now(), siap = audio.state === 'running' ? Promise.resolve() : audio.resume();
      Promise.resolve(siap).then(() => {
        if (performance.now() - minta > 500 || audio.state !== 'running') return;
        const w = audio.currentTime, kel = audio.createGain();
        kel.gain.value = 0.5; kel.connect(audio.destination);
        /* "krek" laci: desis pendek */
        const n = Math.floor(audio.sampleRate * 0.07), bf = audio.createBuffer(1, n, audio.sampleRate), dt = bf.getChannelData(0);
        for (let i = 0; i < n; i++) dt[i] = (Math.random() * 2 - 1) * (1 - i / n);
        const ds = audio.createBufferSource(), sr = audio.createBiquadFilter(), gd = audio.createGain();
        ds.buffer = bf; sr.type = 'bandpass'; sr.frequency.value = 1900; gd.gain.value = 0.5;
        ds.connect(sr); sr.connect(gd); gd.connect(kel); ds.start(w);
        /* "cring" lonceng: dua nada yang meluruh */
        [[2093, 0.07, 0.32], [3136, 0.11, 0.2]].forEach((x) => {
          const o = audio.createOscillator(), g = audio.createGain();
          o.type = 'triangle'; o.frequency.value = x[0];
          g.gain.setValueAtTime(0.0001, w + x[1]); g.gain.exponentialRampToValueAtTime(x[2], w + x[1] + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, w + x[1] + 0.6);
          o.connect(g); g.connect(kel); o.start(w + x[1]); o.stop(w + x[1] + 0.65);
        });
      }).catch(() => { /* belum ada sentuhan: diam */ });
    } catch (e) { /* tanpa Web Audio: diam */ }
  }

  return { pasang, lepas, nota, putarDari, periksa, cobaSuara: bunyiLaci,
    /** Untuk uji: keadaan adegan tanpa menyentuh isinya. */
    keadaan: () => ({ ada: !!ad, jalan, diam, tenang, bergerak: !!raf, antre: antri.length, gantung: gantung.size, toko: N, pembeli: hidup.filter((o) => o.m === 'masuk').length, dalam: hidup.filter((o) => o.m === 'dalam').length,
      kendaraan: mobil.length, tamu: mobil.filter((o) => o.pelan).length, tunggangan: motor.length, parkir: motor.filter((m) => m.st === 'parkir').length, hewan: hewan.length,
      cuaca: cuacaTampil() ? cuacaTampil().jenis : '' }) };
})();
