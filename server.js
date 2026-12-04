require("dotenv").config();
const fs = require("fs");
const path = require("path");
const express = require("express");
const crypto = require("crypto");
const util = require("util");
const { Pool } = require("pg");

const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("DATABASE_URL belum diisi. Salin .env.example menjadi .env lalu isi koneksi PostgreSQL kamu.");
  process.exit(1);
}
const lokal = /@(localhost|127\.0\.0\.1)/.test(DATABASE_URL);
const pool = new Pool({ connectionString: DATABASE_URL, ssl: lokal ? false : { rejectUnauthorized: false } });

/* Aturan toko (dihitung di server, bukan di browser) */
const KURIR = { jne: { nama: "JNE Reguler", tarif: 15000 }, jnt: { nama: "J&T Express", tarif: 17000 } };
const BAYAR = { transfer: "Transfer bank", ewallet: "E-wallet (DANA, OVO, GoPay)", cod: "Bayar di tempat (COD)" };
const GRATIS_ONGKIR_MIN = 100000;

const app = express();
app.set("trust proxy", 1); /* agar cookie aman bekerja di belakang proxy hosting */
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const aman = fn => (req, res) => fn(req, res).catch(err => {
  console.error(err);
  res.status(500).json({ error: "Terjadi kesalahan di server." });
});

/* ===== Akun dan login ===== */
const scrypt = util.promisify(crypto.scrypt);
let HASH_PALSU = null; /* dipakai agar waktu respons sama untuk email yang tidak terdaftar */
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(pw, salt, 64);
  return salt.toString("hex") + ":" + h.toString("hex");
}
async function cekPassword(pw, simpan) {
  const [s, h] = simpan.split(":");
  const hh = await scrypt(pw, Buffer.from(s, "hex"), 64);
  const a = Buffer.from(h, "hex");
  return a.length === hh.length && crypto.timingSafeEqual(a, hh);
}

let siap = null;
function siapkanServer() {
  if (!siap) {
    siap = (async () => {
      await pool.query(fs.readFileSync(path.join(__dirname, "db", "schema.sql"), "utf8"));
      await pool.query(fs.readFileSync(path.join(__dirname, "db", "seed.sql"), "utf8"));
      HASH_PALSU = await hashPassword("password-palsu");
    })().catch(err => {
      siap = null;
      throw err;
    });
  }
  return siap;
}

app.use(async (req, res, next) => {
  try {
    await siapkanServer();
    next();
  } catch (err) {
    console.error("Gagal menyiapkan database:", err.message);
    res.status(500).json({ error: "Database belum siap." });
  }
});

const sha = t => crypto.createHash("sha256").update(t).digest("hex");
function ambilCookie(req, nama) {
  for (const p of (req.headers.cookie || "").split(";")) {
    const [k, ...v] = p.trim().split("=");
    if (k === nama) return decodeURIComponent(v.join("="));
  }
  return null;
}
async function buatSesi(req, res, penggunaId) {
  const token = crypto.randomBytes(32).toString("hex");
  await pool.query("INSERT INTO sesi (token_hash, pengguna_id, kedaluwarsa) VALUES ($1, $2, NOW() + INTERVAL '7 days')", [sha(token), penggunaId]);
  pool.query("DELETE FROM sesi WHERE kedaluwarsa < NOW()").catch(() => {});
  res.cookie("sid", token, { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge: 7 * 24 * 3600 * 1000, path: "/" });
}
async function penggunaDariRequest(req) {
  const t = ambilCookie(req, "sid");
  if (!t) return null;
  const { rows } = await pool.query(
    "SELECT p.id, p.nama, p.email FROM sesi s JOIN pengguna p ON p.id = s.pengguna_id WHERE s.token_hash = $1 AND s.kedaluwarsa > NOW()", [sha(t)]);
  return rows[0] || null;
}
const wajibMasuk = fn => aman(async (req, res) => {
  const u = await penggunaDariRequest(req);
  if (!u) return res.status(401).json({ error: "Silakan masuk dulu." });
  req.user = u;
  return fn(req, res);
});

/* Batasi percobaan login: 5 kali salah per email dan IP, lalu tunggu 15 menit */
const gagalMasuk = new Map();
const terlaluBanyak = k => { const g = gagalMasuk.get(k); return !!g && g.sampai > Date.now() && g.n >= 5; };
const catatGagal = k => {
  const g = gagalMasuk.get(k);
  if (!g || g.sampai <= Date.now()) gagalMasuk.set(k, { n: 1, sampai: Date.now() + 15 * 60 * 1000 });
  else g.n++;
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post("/api/daftar", aman(async (req, res) => {
  const b = req.body || {};
  const nama = typeof b.nama === "string" ? b.nama.trim() : "";
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  const pw = typeof b.password === "string" ? b.password : "";
  if (nama.length < 2 || nama.length > 100) return res.status(400).json({ error: "Nama harus 2 sampai 100 huruf." });
  if (email.length > 150 || !EMAIL.test(email)) return res.status(400).json({ error: "Format email tidak valid." });
  if (pw.length < 8 || pw.length > 100) return res.status(400).json({ error: "Password minimal 8 karakter." });
  if ((await pool.query("SELECT 1 FROM pengguna WHERE email = $1", [email])).rows.length) return res.status(409).json({ error: "Email sudah terdaftar. Silakan masuk." });
  let user;
  try {
    user = (await pool.query("INSERT INTO pengguna (nama, email, password_hash) VALUES ($1, $2, $3) RETURNING id, nama, email", [nama, email, await hashPassword(pw)])).rows[0];
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Email sudah terdaftar. Silakan masuk." });
    throw err;
  }
  await buatSesi(req, res, user.id);
  res.status(201).json(user);
}));

app.post("/api/masuk", aman(async (req, res) => {
  const b = req.body || {};
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  const pw = typeof b.password === "string" ? b.password.slice(0, 100) : "";
  const kunci = req.ip + "|" + email;
  if (terlaluBanyak(kunci)) return res.status(429).json({ error: "Terlalu banyak percobaan. Coba lagi dalam 15 menit." });
  const { rows } = await pool.query("SELECT id, nama, email, password_hash FROM pengguna WHERE email = $1", [email]);
  const ok = rows.length ? await cekPassword(pw, rows[0].password_hash) : (await cekPassword(pw, HASH_PALSU), false);
  if (!ok) { catatGagal(kunci); return res.status(401).json({ error: "Email atau password salah." }); }
  gagalMasuk.delete(kunci);
  await buatSesi(req, res, rows[0].id);
  res.json({ id: rows[0].id, nama: rows[0].nama, email: rows[0].email });
}));

app.post("/api/keluar", aman(async (req, res) => {
  const t = ambilCookie(req, "sid");
  if (t) await pool.query("DELETE FROM sesi WHERE token_hash = $1", [sha(t)]);
  res.clearCookie("sid", { path: "/" });
  res.json({ ok: true });
}));

app.get("/api/saya", aman(async (req, res) => {
  const u = await penggunaDariRequest(req);
  if (!u) return res.status(401).json({ error: "Belum masuk." });
  res.json(u);
}));

/* ===== Peta: cari alamat dan ubah titik peta menjadi alamat (OpenStreetMap Nominatim) ===== */
const NOMINATIM = (process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org").replace(/\/$/, "");
const JEDA_GEO = process.env.GEO_JEDA_MS !== undefined ? Number(process.env.GEO_JEDA_MS) : 1100; /* aturan Nominatim: maksimal 1 permintaan per detik */
let antrianGeo = Promise.resolve();
const cacheGeo = new Map();
function geoFetch(pathQuery) {
  const kerja = antrianGeo.then(async () => {
    const res = await fetch(NOMINATIM + pathQuery, {
      headers: { "User-Agent": "jeyshop-tugas/1.0 (tugas kuliah)", "Accept-Language": "id" },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error("geo " + res.status);
    return res.json();
  });
  antrianGeo = kerja.catch(() => {}).then(() => new Promise(r => setTimeout(r, JEDA_GEO)));
  return kerja;
}
function rapikanAlamat(d) {
  const a = d.address || {};
  const jalan = [a.road, a.house_number ? "No. " + a.house_number : ""].filter(Boolean).join(" ");
  const bagian = [...new Set([jalan, a.neighbourhood, a.suburb, a.village, a.city_district].filter(Boolean))];
  let alamat = bagian.join(", ");
  if (!alamat) alamat = String(d.display_name || "").split(", ").slice(0, 3).join(", ");
  let provinsi = String(a.state || a.region || "").replace(/^Provinsi\s+/i, "");
  if (/jakarta/i.test(provinsi)) provinsi = "DKI Jakarta";
  else if (/yogyakarta/i.test(provinsi)) provinsi = "DI Yogyakarta";
  return {
    alamat: alamat.slice(0, 300),
    kota: String(a.city || a.town || a.municipality || a.county || a.regency || a.state_district || "").slice(0, 50),
    provinsi: provinsi.slice(0, 50),
    kode_pos: /^\d{5}$/.test(a.postcode || "") ? a.postcode : ""
  };
}
const galatPeta = "Layanan peta sedang tidak bisa diakses. Isi alamat secara manual.";
app.get("/api/geo/balik", wajibMasuk(async (req, res) => {
  const lat = Number(req.query.lat), lon = Number(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return res.status(400).json({ error: "Koordinat tidak valid." });
  const kunci = lat.toFixed(4) + "," + lon.toFixed(4);
  if (!cacheGeo.has(kunci)) {
    try {
      cacheGeo.set(kunci, await geoFetch(`/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat}&lon=${lon}`));
      if (cacheGeo.size > 200) cacheGeo.delete(cacheGeo.keys().next().value);
    } catch (e) { return res.status(502).json({ error: galatPeta }); }
  }
  const d = cacheGeo.get(kunci);
  if (!d || d.error) return res.status(404).json({ error: "Alamat di titik ini tidak ditemukan. Geser pin atau isi manual." });
  res.json({ ...rapikanAlamat(d), lat, lon });
}));
app.get("/api/geo/cari", wajibMasuk(async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 150) : "";
  if (q.length < 3) return res.status(400).json({ error: "Ketik minimal 3 huruf." });
  try {
    const d = await geoFetch(`/search?format=jsonv2&limit=5&countrycodes=id&q=${encodeURIComponent(q)}`);
    res.json(d.map(x => ({ label: x.display_name, lat: Number(x.lat), lon: Number(x.lon) })));
  } catch (e) { res.status(502).json({ error: galatPeta }); }
}));

/* Daftar produk (kategori dan warna ikut digabung) */
app.get("/api/produk", aman(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT p.id, p.nama, p.harga, k.kode AS kat, p.gambar, p.rating::float AS rating, p.terjual, p.deskripsi,
           COALESCE(array_agg(w.warna ORDER BY w.id) FILTER (WHERE w.warna IS NOT NULL), '{}') AS warna
    FROM produk p
    JOIN kategori k ON k.id = p.kategori_id
    LEFT JOIN produk_warna w ON w.produk_id = p.id
    GROUP BY p.id, k.kode
    ORDER BY p.id`);
  res.json(rows);
}));

/* Cek kode voucher */
app.get("/api/voucher/:kode", aman(async (req, res) => {
  const { rows } = await pool.query("SELECT kode, persen FROM voucher WHERE kode = $1 AND aktif", [req.params.kode.toUpperCase()]);
  if (!rows.length) return res.status(404).json({ error: "Kode voucher tidak valid." });
  res.json(rows[0]);
}));

/* Buat pesanan: semua harga, diskon, ongkir, dan total dihitung ulang di server */
app.post("/api/pesanan", wajibMasuk(async (req, res) => {
  const b = req.body || {};
  const teks = (v, max) => typeof v === "string" && v.trim().length > 0 && v.trim().length <= max;
  if (!teks(b.nama, 100)) return res.status(400).json({ error: "Nama wajib diisi." });
  if (typeof b.whatsapp !== "string" || !/^08\d{8,12}$/.test(b.whatsapp)) return res.status(400).json({ error: "Nomor WhatsApp harus diawali 08 (10-14 angka)." });
  if (!teks(b.alamat, 300)) return res.status(400).json({ error: "Alamat wajib diisi." });
  if (!teks(b.provinsi, 50) || !teks(b.kota, 50)) return res.status(400).json({ error: "Provinsi dan kota wajib dipilih." });
  if (typeof b.kode_pos !== "string" || !/^\d{5}$/.test(b.kode_pos)) return res.status(400).json({ error: "Kode pos harus 5 angka." });
  if (!KURIR[b.kurir]) return res.status(400).json({ error: "Kurir tidak valid." });
  if (!BAYAR[b.pembayaran]) return res.status(400).json({ error: "Metode pembayaran tidak valid." });
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 50) return res.status(400).json({ error: "Keranjang kosong." });
  const koordinat = v => (v === undefined || v === null || v === "") ? null : Number(v);
  const lat = koordinat(b.lat), lng = koordinat(b.lng);
  if ((lat !== null && (!Number.isFinite(lat) || Math.abs(lat) > 90)) || (lng !== null && (!Number.isFinite(lng) || Math.abs(lng) > 180))) return res.status(400).json({ error: "Koordinat lokasi tidak valid." });

  const items = [];
  for (const i of b.items) {
    const id = Number(i.id), qty = Number(i.qty);
    if (!Number.isInteger(id) || !Number.isInteger(qty) || qty < 1 || qty > 99) return res.status(400).json({ error: "Data item tidak valid." });
    items.push({ id, qty, warna: typeof i.warna === "string" ? i.warna : "" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const ids = [...new Set(items.map(i => i.id))];
    const prod = await client.query("SELECT id, nama, harga FROM produk WHERE id = ANY($1)", [ids]);
    const warna = await client.query("SELECT produk_id, warna FROM produk_warna WHERE produk_id = ANY($1)", [ids]);
    const peta = Object.fromEntries(prod.rows.map(p => [p.id, p]));
    for (const i of items) {
      if (!peta[i.id]) { await client.query("ROLLBACK"); return res.status(400).json({ error: "Ada produk yang tidak ditemukan." }); }
      const pilihan = warna.rows.filter(w => w.produk_id === i.id).map(w => w.warna);
      if (i.warna && !pilihan.includes(i.warna)) { await client.query("ROLLBACK"); return res.status(400).json({ error: `Warna ${i.warna} tidak tersedia untuk ${peta[i.id].nama}.` }); }
    }
    const subtotal = items.reduce((a, i) => a + peta[i.id].harga * i.qty, 0);

    let voucher = null, diskon = 0;
    if (b.voucher) {
      const v = await client.query("SELECT kode, persen FROM voucher WHERE kode = $1 AND aktif", [String(b.voucher).toUpperCase()]);
      if (!v.rows.length) { await client.query("ROLLBACK"); return res.status(400).json({ error: "Kode voucher tidak valid." }); }
      voucher = v.rows[0].kode; diskon = Math.round(subtotal * v.rows[0].persen / 100);
    }
    const ongkir = subtotal >= GRATIS_ONGKIR_MIN ? 0 : KURIR[b.kurir].tarif;
    const total = subtotal - diskon + ongkir;

    const ins = await client.query(
      `INSERT INTO pesanan (nama, whatsapp, alamat, provinsi, kota, kode_pos, catatan, kurir, pembayaran, subtotal, diskon, ongkir, total, voucher_kode, pengguna_id, lat, lng)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
      [b.nama.trim(), b.whatsapp, b.alamat.trim(), b.provinsi.trim(), b.kota.trim(), b.kode_pos, (b.catatan || "").toString().slice(0, 300) || null,
       KURIR[b.kurir].nama, BAYAR[b.pembayaran], subtotal, diskon, ongkir, total, voucher, req.user.id, lat, lng]);
    const pid = ins.rows[0].id;
    const kode = (await client.query(
      "UPDATE pesanan SET kode = 'JS-' || EXTRACT(YEAR FROM NOW())::int || '-' || LPAD(id::text, 4, '0') WHERE id = $1 RETURNING kode", [pid])).rows[0].kode;
    for (const i of items) {
      await client.query(
        "INSERT INTO item_pesanan (pesanan_id, produk_id, nama_produk, warna, harga, jumlah) VALUES ($1,$2,$3,$4,$5,$6)",
        [pid, i.id, peta[i.id].nama, i.warna || null, peta[i.id].harga, i.qty]);
      await client.query("UPDATE produk SET terjual = terjual + $1 WHERE id = $2", [i.qty, i.id]);
    }
    await client.query("COMMIT");
    res.status(201).json({ kode, total });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}));

/* Riwayat pesanan milik pengguna yang login (terbaru di atas) */
app.get("/api/pesanan", wajibMasuk(async (req, res) => {
  const o = await pool.query("SELECT id, kode, status, total, dibuat_pada FROM pesanan WHERE pengguna_id = $1 ORDER BY id DESC LIMIT 100", [req.user.id]);
  const ids = o.rows.map(r => r.id);
  const it = ids.length ? await pool.query(
    `SELECT i.pesanan_id, i.nama_produk AS nama, i.warna, i.harga, i.jumlah AS qty, pr.gambar
     FROM item_pesanan i JOIN produk pr ON pr.id = i.produk_id WHERE i.pesanan_id = ANY($1) ORDER BY i.id`, [ids]) : { rows: [] };
  res.json(o.rows.map(r => ({
    kode: r.kode, status: r.status, total: r.total, dibuat_pada: r.dibuat_pada,
    items: it.rows.filter(x => x.pesanan_id === r.id).map(({ pesanan_id, ...x }) => x)
  })));
}));

/* Detail pesanan: hanya bisa dilihat oleh pemiliknya */
app.get("/api/pesanan/:kode", wajibMasuk(async (req, res) => {
  const o = await pool.query("SELECT * FROM pesanan WHERE kode = $1 AND pengguna_id = $2", [req.params.kode, req.user.id]);
  if (!o.rows.length) return res.status(404).json({ error: "Pesanan tidak ditemukan." });
  const p = o.rows[0];
  const it = await pool.query(
    `SELECT i.nama_produk AS nama, i.warna, i.harga, i.jumlah AS qty, pr.gambar
     FROM item_pesanan i JOIN produk pr ON pr.id = i.produk_id WHERE i.pesanan_id = $1 ORDER BY i.id`, [p.id]);
  res.json({
    kode: p.kode, nama: p.nama, status: p.status,
    alamat: `${p.alamat}, ${p.kota}, ${p.provinsi} ${p.kode_pos}`,
    kurir: p.kurir, pembayaran: p.pembayaran,
    lat: p.lat === null ? null : Number(p.lat), lng: p.lng === null ? null : Number(p.lng),
    subtotal: p.subtotal, diskon: p.diskon, ongkir: p.ongkir, total: p.total, items: it.rows
  });
}));

if (process.env.VERCEL) {
  module.exports = app;
} else {
  siapkanServer()
    .then(() => {
      app.listen(PORT, () => console.log(`jeyshop berjalan di http://localhost:${PORT}`));
    })
    .catch(err => {
      console.error("Gagal terhubung atau menyiapkan database PostgreSQL:\n  " + err.message);
      console.error("Periksa: PostgreSQL sudah jalan? Database sudah dibuat? DATABASE_URL di file .env sudah benar?");
      process.exit(1);
    });
}