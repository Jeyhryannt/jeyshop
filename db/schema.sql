-- Skema database jeyshop (PostgreSQL). Dijalankan otomatis saat server start.

CREATE TABLE IF NOT EXISTS kategori (
  id    SERIAL PRIMARY KEY,
  kode  VARCHAR(20) UNIQUE NOT NULL,
  nama  VARCHAR(50) NOT NULL
);

CREATE TABLE IF NOT EXISTS produk (
  id           SERIAL PRIMARY KEY,
  nama         VARCHAR(100) NOT NULL,
  harga        INTEGER NOT NULL CHECK (harga > 0),
  kategori_id  INTEGER NOT NULL REFERENCES kategori(id),
  gambar       VARCHAR(200),
  rating       NUMERIC(2,1) NOT NULL DEFAULT 4.8,
  terjual      INTEGER NOT NULL DEFAULT 0,
  deskripsi    TEXT
);

CREATE TABLE IF NOT EXISTS produk_warna (
  id         SERIAL PRIMARY KEY,
  produk_id  INTEGER NOT NULL REFERENCES produk(id) ON DELETE CASCADE,
  warna      VARCHAR(30) NOT NULL,
  UNIQUE (produk_id, warna)
);

CREATE TABLE IF NOT EXISTS voucher (
  kode    VARCHAR(30) PRIMARY KEY,
  persen  INTEGER NOT NULL CHECK (persen BETWEEN 1 AND 100),
  aktif   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS pesanan (
  id            SERIAL PRIMARY KEY,
  kode          VARCHAR(20) UNIQUE,
  nama          VARCHAR(100) NOT NULL,
  whatsapp      VARCHAR(20) NOT NULL,
  alamat        TEXT NOT NULL,
  provinsi      VARCHAR(50) NOT NULL,
  kota          VARCHAR(50) NOT NULL,
  kode_pos      VARCHAR(5) NOT NULL,
  catatan       TEXT,
  kurir         VARCHAR(50) NOT NULL,
  pembayaran    VARCHAR(50) NOT NULL,
  subtotal      INTEGER NOT NULL,
  diskon        INTEGER NOT NULL DEFAULT 0,
  ongkir        INTEGER NOT NULL,
  total         INTEGER NOT NULL,
  voucher_kode  VARCHAR(30) REFERENCES voucher(kode),
  status        VARCHAR(20) NOT NULL DEFAULT 'dikemas'
                CHECK (status IN ('dibayar','dikemas','dikirim','diterima')),
  dibuat_pada   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS item_pesanan (
  id           SERIAL PRIMARY KEY,
  pesanan_id   INTEGER NOT NULL REFERENCES pesanan(id) ON DELETE CASCADE,
  produk_id    INTEGER NOT NULL REFERENCES produk(id),
  nama_produk  VARCHAR(100) NOT NULL,
  warna        VARCHAR(30),
  harga        INTEGER NOT NULL,
  jumlah       INTEGER NOT NULL CHECK (jumlah > 0)
);

-- Akun pengguna dan sesi login
CREATE TABLE IF NOT EXISTS pengguna (
  id             SERIAL PRIMARY KEY,
  nama           VARCHAR(100) NOT NULL,
  email          VARCHAR(150) UNIQUE NOT NULL,
  password_hash  TEXT NOT NULL,
  dibuat_pada    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sesi (
  token_hash   CHAR(64) PRIMARY KEY,
  pengguna_id  INTEGER NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  kedaluwarsa  TIMESTAMPTZ NOT NULL
);

-- Pesanan dimiliki oleh pengguna yang membuatnya
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS pengguna_id INTEGER REFERENCES pengguna(id);

-- Titik lokasi pengiriman dari peta (opsional)
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS lat NUMERIC(9,6);
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS lng NUMERIC(9,6);
