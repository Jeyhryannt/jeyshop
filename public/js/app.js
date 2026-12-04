/* ===== Data (produk diambil dari database lewat API) ===== */
let PRODUCTS = [];
const KAT = {gelang:"Gelang", anting:"Anting", hiasan:"Hiasan rumah"};
const KURIR = {jne:{nama:"JNE Reguler", tarif:15000, est:"2-3 hari"}, jnt:{nama:"J&T Express", tarif:17000, est:"2-3 hari"}};
const BAYAR = {transfer:"Transfer bank", ewallet:"E-wallet (DANA, OVO, GoPay)", cod:"Bayar di tempat (COD)"};
const WA_PENJUAL = "6281234567890"; /* ganti dengan nomor WhatsApp kamu (awali 62) */

/* ===== Helper ===== */
const ready = Promise.all([
  fetch("/api/produk").then(r => { if (!r.ok) throw 0; return r.json(); }).then(d => { PRODUCTS = d; }).catch(() => { window.dbError = true; }),
  fetch("/api/saya").then(r => r.ok ? r.json() : null).catch(() => null).then(u => { window.user = u; })
]);
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const halamanIni = () => location.pathname.split("/").pop() + location.search;
/* Halaman yang butuh login: kalau belum masuk, arahkan ke halaman masuk lalu kembali ke sini */
function wajibLogin(pesan){
  if (window.user) return true;
  location.replace("masuk.html?kembali=" + encodeURIComponent(halamanIni()) + (pesan ? "&pesan=" + encodeURIComponent(pesan) : ""));
  return false;
}
function onReady(fn){
  ready.then(() => {
    if (window.dbError) {
      const m = document.querySelector("main") || document.body;
      m.insertAdjacentHTML("afterbegin", '<p class="kosong">Tidak bisa terhubung ke server database. Pastikan PostgreSQL aktif dan server dijalankan dengan <b>npm start</b>.</p>');
      return;
    }
    fn();
  });
}
const rp = n => "Rp " + n.toLocaleString("id-ID");
const cari = id => PRODUCTS.find(p => p.id === id);
const store = {
  get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
  set(k,v){ try { localStorage.setItem(k,v); } catch(e){} },
  del(k){ try { localStorage.removeItem(k); } catch(e){} }
};
const Cart = {
  kunci(){ return "jeyshop_keranjang_" + (window.user ? window.user.id : "tamu"); }, /* keranjang terpisah untuk tiap akun */
  get(){ try { return JSON.parse(store.get(Cart.kunci())) || []; } catch(e){ return []; } },
  save(items){ store.set(Cart.kunci(), JSON.stringify(items)); Cart.badge(); },
  count(){ return Cart.get().reduce((a,i) => a + i.qty, 0); },
  add(id, qty = 1, warna = ""){
    const items = Cart.get();
    const ada = items.find(i => i.id === id && i.warna === warna);
    if (ada) ada.qty += qty; else items.push({id, qty, warna});
    Cart.save(items);
  },
  badge(){
    const n = Cart.count();
    document.querySelectorAll("[data-cart-count]").forEach(el => {
      el.textContent = n;
      if (Cart._n !== undefined && Cart._n !== n) denyut(el.closest(".btn") || el);
    });
    Cart._n = n;
  }
};
function voucherAktif(){ try { return JSON.parse(store.get("jeyshop_voucher")); } catch(e){ return null; } }
/* Hitung ringkasan belanja: gratis ongkir untuk subtotal >= Rp 100.000, voucher dari database */
function ringkas(kurir = "jne"){
  const items = Cart.get().map((i, idx) => ({...i, idx, p: cari(i.id)})).filter(i => i.p);
  const sub = items.reduce((a, i) => a + i.p.harga * i.qty, 0);
  const v = voucherAktif();
  const diskon = v ? Math.round(sub * v.persen / 100) : 0;
  const ongkir = sub && sub < 100000 ? KURIR[kurir].tarif : 0;
  return {items, sub, diskon, ongkir, total: sub - diskon + ongkir};
}
function barisRingkas(r){
  return `<div class="baris"><span class="abu">Subtotal</span><b class="m">${rp(r.sub)}</b></div>` +
    (r.diskon ? `<div class="baris"><span class="abu">Diskon voucher</span><b class="m">- ${rp(r.diskon)}</b></div>` : "") +
    `<div class="baris"><span class="abu">Ongkos kirim</span><b class="m">${r.ongkir ? rp(r.ongkir) : "Gratis"}</b></div>
     <div class="garis-h"></div>
     <div class="baris total"><span>Total</span><b>${rp(r.total)}</b></div>`;
}
/* Efek membesar sebentar (dipakai saat jumlah atau harga berubah) */
function denyut(el){ if (!el) return; el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); }
function toast(msg){
  let t = document.getElementById("toast");
  if (!t){ t = document.createElement("div"); t.id = "toast"; t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2200);
}
function productCard(p){
  return `<a class="kartu" href="produk.html?id=${p.id}">
    <div class="foto"><img src="${p.gambar}" alt="${p.nama}" loading="lazy"></div>
    <div class="isi"><span class="nama">${p.nama}</span><span class="harga">${rp(p.harga)}</span>
    <span class="meta">${p.rating} &nbsp;|&nbsp; Terjual ${p.terjual}</span></div></a>`;
}
/* Sembunyikan ikon gambar rusak kalau file foto belum ditaruh di folder images */
document.addEventListener("error", e => { if (e.target.tagName === "IMG") e.target.style.visibility = "hidden"; }, true);

/* ===== Navbar dan footer dipakai semua halaman ===== */
function renderLayout(){
  const nav = document.getElementById("navbar");
  const hal = location.pathname.split("/").pop() || "index.html";
  const aktif = {"index.html":"index.html", "katalog.html":"katalog.html", "produk.html":"katalog.html", "keranjang.html":"keranjang.html", "checkout.html":"checkout.html"}[hal];
  const link = (h, t) => `<a href="${h}"${h === aktif ? ' aria-current="page"' : ""}>${t}</a>`;
  if (nav) nav.innerHTML = `
    <div class="bar">
      <a class="logo" href="index.html">jeyshop</a>
      <nav class="menu">${link("index.html", "Beranda")}${link("katalog.html", "Produk")}${link("keranjang.html", "Keranjang")}${link("checkout.html", "Checkout")}</nav>
      <form class="form-cari" action="katalog.html" method="get"><input class="cari" name="q" type="search" placeholder="Cari gelang, anting, hiasan rumah" aria-label="Cari produk"></form>
      <div class="aksi"><span id="akun"></span>
      <a class="btn" href="keranjang.html">Keranjang (<span data-cart-count>0</span>)</a></div>
      <button class="burger" type="button" aria-label="Buka menu" aria-expanded="false"><span></span><span></span><span></span></button>
    </div>
    <div class="info"><span>Gratis ongkir min. Rp 100.000</span><span>Dibuat dengan tangan, satu per satu</span><span>Bantuan via WhatsApp</span></div>`;
  const kaki = document.getElementById("footer");
  if (kaki) kaki.innerHTML = `<div class="kaki"><b>jeyshop</b><p>Aksesoris dan kerajinan tangan handmade, dibuat dengan sepenuh hati.</p><small>2026 jeyshop. Semua hak dilindungi.</small></div>`;
  const bar = nav && nav.querySelector(".bar"), bg = nav && nav.querySelector(".burger");
  if (bg) bg.addEventListener("click", () => {
    const b = bar.classList.toggle("buka");
    bg.setAttribute("aria-expanded", b); bg.setAttribute("aria-label", b ? "Tutup menu" : "Buka menu");
  });
  Cart.badge();
  ready.then(tampilAkun);
}
/* Tampilkan nama pengguna dan tombol Keluar, atau tautan Masuk */
function tampilAkun(){
  const el = document.getElementById("akun"); if (!el) return;
  const u = window.user;
  if (u) {
    el.innerHTML = `<span class="sapa">Halo, ${esc(u.nama.split(" ")[0])}</span> <button type="button" class="keluar">Keluar</button>`;
    const menu = document.querySelector(".menu");
    if (menu && !menu.querySelector(".m-pesanan")) {
      const t = document.createElement("a");
      t.className = "m-pesanan"; t.href = "pesanan-saya.html"; t.textContent = "Pesanan saya";
      if (/pesanan(-saya)?\.html$/.test(location.pathname)) t.setAttribute("aria-current", "page");
      menu.appendChild(t);
    }
    el.querySelector(".keluar").addEventListener("click", async () => {
      try { await fetch("/api/keluar", {method: "POST"}); } catch(e){}
      window.user = null; location.href = "index.html";
    });
  } else {
    el.innerHTML = `<a class="link-akun" href="masuk.html?kembali=${encodeURIComponent(halamanIni())}">Masuk</a>`;
  }
  Cart._n = undefined; Cart.badge(); /* jumlah keranjang milik akun ini, tanpa efek denyut saat halaman dibuka */
}
document.addEventListener("DOMContentLoaded", renderLayout);

/* ===== Animasi muncul saat di-scroll ===== */
const REVEAL = ".kat,.kartu,.untung>div,.ul,.bagian>h2,.judul,.banner,.filter,.remah,.judul-h,.sukses,.auth>*,.daftar-pesanan>*,.dua>.kolom,.dua>aside,.detail>*";
const pengamat = "IntersectionObserver" in window ? new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  const el = e.target; pengamat.unobserve(el); el.classList.add("in");
  /* setelah selesai, kembalikan ke gaya biasa supaya efek hover tidak terganggu */
  setTimeout(() => el.classList.remove("reveal", "in"), (parseFloat(el.style.getPropertyValue("--d")) || 0) * 1000 + 800);
}), {threshold: 0.12, rootMargin: "0px 0px -30px 0px"}) : null;
function pasangAnimasi(){
  if (!pengamat || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.querySelectorAll(REVEAL).forEach(el => {
    if (el.dataset.rv) return;
    el.dataset.rv = "1";
    const kakak = [...el.parentElement.children].filter(c => c.matches(REVEAL));
    el.style.setProperty("--d", (Math.min(kakak.indexOf(el), 5) * 0.08).toFixed(2) + "s");
    el.classList.add("reveal"); pengamat.observe(el);
  });
}
/* Elemen yang dibuat belakangan (kartu produk dari database, hasil filter) ikut dianimasikan */
new MutationObserver(pasangAnimasi).observe(document.documentElement, {childList: true, subtree: true});
document.addEventListener("DOMContentLoaded", pasangAnimasi);
