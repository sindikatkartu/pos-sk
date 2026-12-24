/**
 * toko.js — GAMBAR TOKO di kartu cabang Dashboard (ADR-0735, Paket 451.2–451.3).
 *
 * Satu toko per cabang, sama besar, dibedakan warna cabang dan papan namanya; petugas di depan toko,
 * pohon, lampu, kota, awan, kendaraan, kucing; langit mengikuti jam. Printer kecil menempel di atap.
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
  const sempit = () => W < 620, uk = () => (sempit() ? 0.84 : 1), lantai = () => H - 37;
  const tx = (s) => (s + 0.5) * W / N, tl = () => 122 * sk, pw = () => 30 * Math.max(sk, 0.75);
  const pintu = (s) => tx(s) + tl() / 2 - pw() / 2 - 8, atap = () => H - 48 - 92 * Math.max(sk, 0.82);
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

  const KD = [
    (c) => [66, 30, '<path d="M4 22v-8l10-3 7-8h20l9 8 10 3v8z" fill="' + c + '"/><path d="M23 5h8v6H18zM34 5h6l6 6H34z" fill="#dff1f7"/><path d="M58 15h3v3h-3z" fill="#ffe08a"/>', [15, 48], 24],
    (c) => [76, 36, '<rect x="3" y="4" width="66" height="25" rx="5" fill="' + c + '"/><path d="M8 8h11v8H8zM22 8h11v8H22zM36 8h11v8H36zM51 8h10l5 8H51z" fill="#dff1f7"/><path d="M3 20h66" stroke="#fff" stroke-width="2"/><path d="M66 21h3v4h-3z" fill="#ffe08a"/>', [17, 54], 30],
    (c) => [46, 40, '<rect x="1" y="12" width="14" height="13" rx="2" fill="#c6f432"/><path d="M4 27h20l6 5h8l-5-17h-4" stroke="' + c + '" stroke-width="5" fill="none" stroke-linejoin="round" stroke-linecap="round"/><path d="M19 25l2-11 9 6" stroke="#2b3136" stroke-width="5.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="22" cy="7" r="6" fill="' + c + '"/><path d="M23 6h5v3h-5z" fill="#dff1f7"/>', [9, 38], 34]];
  function kendaraan() {
    const f = pilih(KD), b = f(pilih(['#e4643c', '#2f7fd0', '#f0b429', '#e9ecef', '#2a9d8f'])), w = b[0], h = b[1], isi = b[2], rd = b[3], ry = b[4];
    const e = document.createElement('div'), a = acak() < 0.5 ? 1 : -1, z = sempit() ? 0.8 : 1, tL = t + (BUKA - 7) * 60;
    e.className = 'tk-kd'; e.style.cssText = 'width:' + w * z + 'px;height:' + h * z + 'px;z-index:6';
    e.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '"><path d="M' + (w - 4) + ' ' + (ry - 7) + 'l46 -5v17z" fill="#ffe9a8" opacity="' + (tL > 640 ? 0.4 : 0) + '"/><g class="tk-isi">' + isi + '</g>'
      + rd.map((x) => '<g class="tk-roda"><circle cx="' + x + '" cy="' + ry + '" r="5.5" fill="#1b1e21"/><path d="M' + (x - 3) + ' ' + ry + 'h6M' + x + ' ' + (ry - 3) + 'v6" stroke="#aab1b7" stroke-width="1.5"/></g>').join('') + '</svg>';
    ad.append(e); mobil.push({ e, a, x: a > 0 ? -w : W + w, y: H - (a > 0 ? 4 : 9) - h * z, v: 95 + acak() * 60, w: w * z });
  }

  function warnai() {
    const tL = t + (BUKA - 7) * 60;
    let i = 0; while (i < LANGIT.length - 2 && tL > LANGIT[i + 1][0]) i++;
    const a = LANGIT[i], b = LANGIT[i + 1], f = Math.min(1, Math.max(0, (tL - a[0]) / (b[0] - a[0])));
    ad.querySelector('.tk-langit').style.background = 'linear-gradient(' + rgb(mix(a[1], b[1], f)) + ',' + rgb(mix(a[2], b[2], f)) + ' 78%)';
    q('kota').setAttribute('fill', rgb(mix(a[3], b[3], f)));
    const mlm = Math.min(1, Math.max(0, (tL - 590) / 70)), bulan = tL > 690, p = Math.max(0, bulan ? (tL - 690) / 210 : tL / 690), mt = q('mt');
    mt.setAttribute('transform', 'translate(' + W * (0.12 + 0.8 * Math.min(1, p)) + ' ' + (H - 62 - Math.sin(Math.min(1, p) * Math.PI * 0.9 + 0.18) * (H - 92)) + ')');
    mt.firstChild.setAttribute('fill', bulan ? '#f1f3fa' : tL > 560 ? '#ffb14d' : '#ffd65c'); mt.lastChild.setAttribute('opacity', bulan ? 0.12 : 0.28);
    q('malam').setAttribute('opacity', mlm); if (q('jendela')) q('jendela').setAttribute('opacity', mlm * 0.9);
    q('bintang').setAttribute('opacity', Math.max(0, (tL - 650) / 70));
    ad.querySelectorAll('.tk-jd').forEach((e) => e.setAttribute('fill', mlm > 0.35 ? '#ffe08a' : '#dcebf0'));
    ad.querySelectorAll('.tk-awan').forEach((e) => { e.style.opacity = 0.9 - mlm * 0.6; });
  }

  function letak(o) { o.e.style.transform = 'translate3d(' + (o.x - 13) + 'px,' + (o.y - 42) + 'px,0) scale(' + uk() * o.a + ',' + uk() + ')'; }
  function orang(o) {
    const e = document.createElement('div');
    e.className = 'tk-or tk-jalan' + (o.santai ? ' tk-santai' : ''); e.style.zIndex = o.y > lantai() + 1 ? 5 : 4;
    e.innerHTML = badan(o.i, o.b, o.c, o.bawa); ad.append(e); o.e = e; hidup.push(o); letak(o); return o;
  }

  function gambar() {
    bersih();
    W = ad.clientWidth; H = ad.clientHeight; sk = Math.min(1, W / N / 170);
    ad.querySelectorAll('.tk-awan,.tk-or,.tk-kd,.tk-plus,.tk-hati,.tk-kft,.tk-ramai,.tk-ptr,.tk-lbg').forEach((e) => e.remove());
    hidup = []; mobil = []; bibit = 11;
    const y = H - 48;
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
    g += '<rect y="' + y + '" width="' + W + '" height="18" fill="#d3d8da"/><path d="M0 ' + (y + 16.5) + 'H' + W + '" stroke="#a9b0b4" stroke-width="3"/><rect y="' + (y + 18) + '" width="' + W + '" height="40" fill="#454c52"/><path d="M0 ' + (y + 34) + 'H' + W + '" stroke="#fff" stroke-opacity=".5" stroke-width="2" stroke-dasharray="18 14"/>';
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
      for (let r = 0; r < 2; r++) {
        for (let i = 0; i < Math.max(2, Math.floor(gw / 13)); i++) {
          g += tk.grosir
            ? '<rect x="' + (X + 11 + i * 13) + '" y="' + (Y + 52 + r * 17) + '" width="11" height="10" rx="1" fill="#c99555"/><path d="M' + (X + 16.5 + i * 13) + ' ' + (Y + 52 + r * 17) + 'v10" stroke="#a87439"/>'
            : '<rect x="' + (X + 11 + i * 13) + '" y="' + (Y + 47 + r * 17) + '" width="7.5" height="13" rx="1.5" fill="#23282c"/><rect x="' + (X + 12 + i * 13) + '" y="' + (Y + 48.5 + r * 17) + '" width="5.5" height="9" fill="' + ((i + r) % 3 ? c : d) + '"/>';
        }
      }
      g += '<rect x="' + (X + w - P - 8) + '" y="' + (Y + 41) + '" width="' + P + '" height="' + (h - 39) + '" rx="3" fill="#2b2f33"/><g class="tk-daunpintu" id="tkd-pt' + s + '"><rect x="' + (X + w - P - 8) + '" y="' + (Y + 41) + '" width="' + P + '" height="' + (h - 39) + '" rx="3" fill="' + d + '"/><rect class="tk-jd" x="' + (X + w - P - 4) + '" y="' + (Y + 46) + '" width="' + (P - 8) + '" height="' + (h - 51) + '" rx="2"/><circle cx="' + (X + w - P - 1) + '" cy="' + (Y + 41 + (h - 39) * 0.55) + '" r="1.6" fill="#fff"/></g>';
      for (let i = 0; i < 7; i++) g += '<path d="M' + (X + i * w / 7) + ' ' + (Y + 20) + 'h' + w / 7 + 'v12a' + w / 14 + ' 6 0 0 1 -' + w / 7 + ' 0z" fill="' + (i % 2 ? '#fff' : c) + '"/>';
      g += '<rect x="' + (X - 3) + '" y="' + Y + '" width="' + (w + 6) + '" height="21" rx="4" fill="' + d + '"/><text x="' + tx(s) + '" y="' + (Y + 15) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#fff" font-family="inherit"></text></g>';
    });
    g += '<g id="tkd-malam" opacity="0">' + lampu + '</g>';
    const latar = ad.querySelector('.tk-latar');
    latar.innerHTML = g; latar.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    /* Kode cabang lewat textContent — bukan dirakit ke dalam HTML. */
    O.toko.forEach((tk, s) => { const tks = q('tk' + s).querySelector('text'); if (tks) tks.textContent = String(tk.kode); });
    [[16, 74, -8], [34, 98, -52], [8, 120, -86]].forEach((a, i) => {
      if (sempit() && i === 2) return;
      const e = document.createElement('div'), z = Math.max(0.5, W / 1000);
      e.className = 'tk-awan'; e.style.cssText = 'top:' + a[0] + 'px;--w:' + (W + 40) + 'px;animation-duration:' + a[1] * z + 's;animation-delay:' + a[2] * z + 's';
      e.innerHTML = '<svg viewBox="0 0 64 22"><path d="M10 22a8 8 0 0 1 1-16 12 12 0 0 1 22-1 10 10 0 0 1 17 5 6.5 6.5 0 0 1 3 12z" fill="#fff"/></svg>';
      latar.before(e);
    });
    staf = O.toko.map((tk, s) => {
      const e = document.createElement('div');
      e.className = 'tk-or tk-staf'; e.style.zIndex = 3; e.innerHTML = badan(KARAKTER_STAF[s % KARAKTER_STAF.length], warna(s), '#2b3136'); ad.append(e);
      const o = { e, x: tx(s) - tl() / 2 + (sempit() ? 9 : 14), y: lantai() - 3, a: 1 }; letak(o); return o;
    });
    O.toko.forEach((tk, s) => {
      const e = document.createElement('div');
      e.className = 'tk-ptr'; e.dataset.s = s; ad.append(e);
      e.style.transform = 'translate(' + (tx(s) - e.offsetWidth / 2) + 'px,' + (atap() - 13) + 'px)';
    });
    warnai();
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
    const a = acak() < 0.5 ? 1 : -1, px = pintu(n.s), j = 60 + acak() * Math.min(150, W / 5);
    orang({ m: 'masuk', s: n.s, x: px - a * j, y: lantai() - 1 + acak() * 5, a, v: (70 + acak() * 25) * (laju > 2 ? 1.7 : 1.2), i: Math.floor(acak() * 8), b: pilih(BAJU), c: acak() < 0.5 ? '#2b3136' : '#4b5a78', u: 0 });
  }
  const bawaan = (s) => (O.toko[s].grosir ? 'dus' : warna(s));
  function laku(s, o) {
    if (o && o.nota) {
      main(q('pt' + s), 'tk-buka', 420); cetak(o.nota);
      tunda(() => {
        if (hidup.length < batas() + 2) orang({ m: 'keluar', x: pintu(s), y: lantai() - 6, yt: lantai() + 3, a: o.a, v: 46, i: o.i, b: o.b, c: o.c, bawa: bawaan(s), u: 0, sisa: 150 });
        main(q('pt' + s), 'tk-buka', 300);
      }, 1900);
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
    if (!o || hidup.length >= batas() + 2 || acak() < 0.35) return;
    tunda(() => {
      if (hidup.length > batas() + 2) return;
      const h = acak() < 0.22;
      orang({ m: 'keluar', x: pintu(s), y: lantai() - 6, yt: lantai() + acak() * 5, a: acak() < 0.7 ? o.a : -o.a, v: o.v * 0.85, i: o.i, b: o.b, c: o.c, bawa: bawaan(s), u: 0, sisa: 90 + acak() * 110 });
      main(q('pt' + s), 'tk-buka', 300); if (h) hati(pintu(s), atap() + 46);
    }, 260);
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
    const baris = (kelas, teks, tebal) => { const p = document.createElement(kelas === 'tk-nb' ? 'span' : 'p'); if (kelas) p.className = kelas;
      if (tebal) { const bb = document.createElement('b'); bb.textContent = teks; p.append(bb); } else p.textContent = teks; k.append(p); };
    baris('tk-cara', String(n.cara || ''), true);
    baris('tk-nb', String(n.brg || '') + (n.lain ? ' +' + n.lain : ''));
    baris('tk-tt', rib(n.total));
    e.append(k); ad.append(e);
    e.style.transform = 'translate(' + (tx(n.s) - e.offsetWidth / 2) + 'px,' + (atap() - 12 - 58 + 3) + 'px)';
    main(pr, 'tk-nyala', 1500);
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
    hidup.forEach((o) => o.e.remove()); hidup = [];
    ad.querySelectorAll('.tk-plus,.tk-hati,.tk-kft,.tk-ramai').forEach((e) => e.remove());
    Array.from(gantung).forEach(kolom);
  }
  function lompat(m) { bersih(); t = m; idx = NOTA.findIndex((n) => n.m >= t); if (idx < 0) idx = NOTA.length; warnai(); angka(); }
  function selesaiPutar() {
    jalan = false; warnai(); angka();
    staf.forEach((o, i) => tunda(() => main(o.e, 'tk-dada', 1500), i * 140));
    if (O.saatJam) O.saatJam(null);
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
      if ((nJam -= dt) < 0) { nJam = 30; const k = menitKini(); if (k !== t) { t = k; warnai(); } }
      if ((nSantai -= dt) < 0) {
        nSantai = 2.4 + acak() * 3;
        if (hidup.length < (sempit() ? 2 : 4)) {
          const a = acak() < 0.5 ? 1 : -1;
          if (acak() < 0.18) kucing(a);
          else orang({ m: 'lewat', santai: 1, x: a > 0 ? -14 : W + 14, y: lantai() + acak() * 5, a, v: 30 + acak() * 16, i: Math.floor(acak() * 8), b: pilih(BAJU), c: pilih(['#2b3136', '#4b5a78']) });
        }
      }
      if ((nDada -= dt) < 0) { nDada = 3 + acak() * 4; main(pilih(staf).e, 'tk-dada', 1500); }
    }
    if ((nKd -= dt) < 0) { nKd = (jalan ? 2.2 : 4) + acak() * 4; if (mobil.length < 2) kendaraan(); }
    mobil = mobil.filter((o) => {
      o.x += o.a * o.v * dt;
      if (o.x < -110 || o.x > W + 110) { o.e.remove(); return false; }
      o.e.style.transform = 'translate3d(' + (o.x - o.w / 2) + 'px,' + o.y + 'px,0) scaleX(' + o.a + ')'; return true;
    });
    const masuk = [];
    hidup = hidup.filter((o) => {
      if (o.m === 'masuk') {
        if (!o.u) { o.x += o.a * o.v * dt; if ((pintu(o.s) - o.x) * o.a <= 0) { o.u = 0.001; o.y0 = o.y; main(q('pt' + o.s), 'tk-buka', 420); } }
        else {
          o.u += dt * (laju > 2 ? 5 : 3.4); o.y = o.y0 + (lantai() - 8 - o.y0) * Math.min(1, o.u);
          o.e.style.opacity = o.u > 0.55 ? Math.max(0, 1 - (o.u - 0.55) * 2.4) : 1;
          if (o.u >= 1) { o.e.remove(); masuk.push(o); return false; }
        }
      } else if (o.m === 'keluar') {
        o.u += dt; o.y += (o.yt - o.y) * Math.min(1, dt * 8);
        const d = o.v * dt; o.x += o.a * d; o.sisa -= d;
        o.e.style.opacity = Math.min(1, o.u * 6, Math.max(0, o.sisa / 28));
        if (o.sisa <= 0) { o.e.remove(); return false; }
      } else { o.x += o.a * o.v * dt; if (o.x < -30 || o.x > W + 30) { o.e.remove(); return false; } }
      letak(o); return true;
    });
    masuk.forEach((o) => laku(o.s, o));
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
   */
  function pasang(akar, opsi) {
    lepas();
    if (!akar || !opsi || !Array.isArray(opsi.toko) || !opsi.toko.length) return false;
    ke++; ad = akar; O = opsi; N = opsi.toko.length; BUKA = Number(opsi.buka) >= 0 ? Number(opsi.buka) : 8;
    diam = opsi.mode === 'diam'; tenang = tenangKini(); terlihat = true; jalan = false; laju = 4; jamLalu = ''; lw = 0;
    hidup = []; mobil = []; staf = []; antri = []; sedang = 0; gantung = new Set(); nKd = 1.5; nSantai = 1; nDada = 2; nJam = 30;
    ad.classList.add('tk-adegan'); ad.classList.toggle('tk-beku', diam || tenang);
    ad.innerHTML = '<div class="tk-langit"></div><svg class="tk-latar" aria-hidden="true"></svg><div class="tk-jam tk-sembunyi" aria-hidden="true"></div><div class="tk-hidup' + (diam ? ' tk-lewat' : '') + '" aria-hidden="true"></div>';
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
    mulai();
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
    ad = null; O = null; gantung = new Set(); antri = []; hidup = []; mobil = []; staf = []; jalan = false;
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
    const a = acak() < 0.5 ? 1 : -1;
    orang({ m: 'masuk', s: n.s, x: pintu(n.s) - a * (70 + acak() * 60), y: lantai() - 1 + acak() * 5, a, v: 58, i: Math.floor(acak() * 8), b: pilih(BAJU), c: '#2b3136', u: 0, nota: n });
    return true;
  }
  /** Putar ulang hari ini mulai jam ke-h sumbu (ketukan pada batang jam). */
  function putarDari(h) {
    if (!ad || diam || tenang) return false;
    KINI = menitKini(); susunNota();
    if (!(h >= 0) || h * 60 >= KINI) return false;
    laju = 2; lompat(h * 60); jalan = true; angka(); mulai();
    return true;
  }

  return { pasang, lepas, nota, putarDari, periksa,
    /** Untuk uji: keadaan adegan tanpa menyentuh isinya. */
    keadaan: () => ({ ada: !!ad, jalan, diam, tenang, bergerak: !!raf, antre: antri.length, gantung: gantung.size, toko: N, pembeli: hidup.filter((o) => o.m === 'masuk').length }) };
})();
