-- Data awal jeyshop. Aman dijalankan berulang (tidak menimpa data yang sudah ada).

INSERT INTO kategori (kode, nama) VALUES
  ('gelang', 'Gelang'), ('anting', 'Anting'), ('hiasan', 'Hiasan rumah')
ON CONFLICT (kode) DO NOTHING;

INSERT INTO voucher (kode, persen) VALUES ('JEYSHOP10', 10)
ON CONFLICT (kode) DO NOTHING;

INSERT INTO produk (id, nama, harga, kategori_id, gambar, rating, terjual, deskripsi) VALUES
  (1, 'Gelang manik pastel', 35000, (SELECT id FROM kategori WHERE kode='gelang'), 'images/gb1.jpg', 4.8, 120,
     'Dirangkai satu per satu dari manik pilihan dengan tali elastis yang nyaman. Ukuran bisa disesuaikan, cocok untuk dipakai sehari-hari maupun jadi hadiah.'),
  (2, 'Gelang tali anyam', 20000, (SELECT id FROM kategori WHERE kode='gelang'), 'images/gb2.jpg', 4.8, 120,
     'Gelang tali anyam yang ringan dan kuat, dibuat dengan tangan. Ukuran bisa disesuaikan, cocok untuk dipakai sehari-hari maupun jadi hadiah.'),
  (3, 'Gelang charm bunga', 45000, (SELECT id FROM kategori WHERE kode='gelang'), 'images/gb3.jpg', 4.8, 120,
     'Gelang dengan charm bunga mungil yang dirangkai satu per satu. Manis untuk dipakai sehari-hari maupun jadi hadiah.'),
  (4, 'Anting rotan', 25000, (SELECT id FROM kategori WHERE kode='anting'), 'images/gb4.jpg', 4.8, 120,
     'Anting anyaman rotan yang ringan dan nyaman dipakai seharian. Dibuat dengan tangan oleh pengrajin lokal.'),
  (5, 'Anting mutiara mini', 40000, (SELECT id FROM kategori WHERE kode='anting'), 'images/gb5.jpg', 4.8, 120,
     'Anting mutiara mini yang elegan, cocok untuk acara santai maupun resmi. Dibuat dengan tangan.'),
  (6, 'Hiasan dinding makrame', 120000, (SELECT id FROM kategori WHERE kode='hiasan'), 'images/gb6.jpg', 4.8, 120,
     'Hiasan dinding makrame simpul tangan untuk mempercantik ruangmu. Setiap karya dibuat satu per satu.')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('produk', 'id'), (SELECT MAX(id) FROM produk));

INSERT INTO produk_warna (produk_id, warna) VALUES
  (1,'Biru'),(1,'Pink'),(1,'Putih'),
  (2,'Biru'),(2,'Coklat'),
  (3,'Pink'),(3,'Hijau'),
  (4,'Natural'),
  (5,'Emas'),
  (6,'Natural')
ON CONFLICT (produk_id, warna) DO NOTHING;
