
const db = require("./database");

// Mengambil daftar menu yang tersedia
async function ambilMenu() {
    const [menu] = await db.query(
        `SELECT id_menu, nama_menu, harga, stok
         FROM menu
         WHERE stok > 0
         ORDER BY id_menu ASC`
    );

    return menu;
}

// Menampilkan daftar menu
function formatMenu(menu) {
    if (menu.length === 0) {
        return "Maaf, saat ini menu sedang kosong.";
    }

    let hasil = "DAFTAR MENU CHATIP\n\n";

    menu.forEach((item) => {
        hasil += `${item.id_menu}. ${item.nama_menu}\n`;
        hasil += `   Harga: Rp${Number(item.harga).toLocaleString("id-ID")}\n`;
        hasil += `   Stok: ${item.stok}\n\n`;
    });

    hasil += "Ketik ID menu untuk memilih.";

    return hasil;
}

// Membuat atau mengambil sesi pelanggan
async function ambilSesi(nomor) {
    await db.query(
        `INSERT IGNORE INTO sesi_chat (nomor_whatsapp, tahap)
         VALUES (?, 'awal')`,
        [nomor]
    );

    const [rows] = await db.query(
        `SELECT * FROM sesi_chat WHERE nomor_whatsapp = ?`,
        [nomor]
    );

    return rows[0];
}

// Memperbarui tahap percakapan
async function ubahTahap(nomor, tahap) {
    await db.query(
        `UPDATE sesi_chat SET tahap = ? WHERE nomor_whatsapp = ?`,
        [tahap, nomor]
    );
}

// Mengambil keranjang pelanggan
async function ambilKeranjang(nomor) {
    const [rows] = await db.query(
        `SELECT
            k.id_menu,
            k.jumlah,
            m.nama_menu,
            m.harga,
            m.stok,
            k.jumlah * m.harga AS subtotal
         FROM keranjang_chat k
         JOIN menu m ON m.id_menu = k.id_menu
         WHERE k.nomor_whatsapp = ?
         ORDER BY k.id_keranjang`,
        [nomor]
    );

    return rows;
}

// Membuat ringkasan keranjang
function formatKeranjang(items) {
    if (items.length === 0) {
        return "Keranjang masih kosong.";
    }

    let total = 0;
    let hasil = "KERANJANG PESANAN CHATIP\n\n";

    items.forEach((item) => {
        const subtotal = Number(item.subtotal);
        total += subtotal;

        hasil += `${item.nama_menu}\n`;
        hasil += `${item.jumlah} x Rp${Number(item.harga).toLocaleString("id-ID")}\n`;
        hasil += `Subtotal: Rp${subtotal.toLocaleString("id-ID")}\n\n`;
    });

    hasil += `TOTAL: Rp${total.toLocaleString("id-ID")}\n\n`;
    hasil += "Ketik ID menu lain untuk menambah pesanan.\n";
    hasil += "Ketik SELESAI untuk melanjutkan checkout.";

    return hasil;
}

// Memvalidasi tanggal kalender
function tanggalValid(tanggal) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
        return false;
    }

    const [tahun, bulan, hari] = tanggal.split("-").map(Number);
    const tanggalObj = new Date(Date.UTC(tahun, bulan - 1, hari));

    return (
        tanggalObj.getUTCFullYear() === tahun &&
        tanggalObj.getUTCMonth() === bulan - 1 &&
        tanggalObj.getUTCDate() === hari
    );
}

// Menampilkan slot yang masih tersedia
async function tampilkanSlot(tanggal) {
    const [slots] = await db.query(
        `SELECT id_slot, jam_mulai, jam_selesai,
                kapasitas, terpesan
         FROM slot_pengantaran
         WHERE tanggal = ?
           AND terpesan < kapasitas
         ORDER BY jam_mulai`,
        [tanggal]
    );

    if (slots.length === 0) {
        return "Maaf, tidak ada slot tersedia pada tanggal tersebut. Silakan ketik tanggal lain dengan format YYYY-MM-DD.";
    }

    let hasil = `SLOT PENGANTARAN ${tanggal}\n\n`;

    slots.forEach((slot, index) => {
        hasil += `${index + 1}. ${String(slot.jam_mulai).slice(0, 5)} - ${String(slot.jam_selesai).slice(0, 5)} `;
        hasil += `(tersisa ${slot.kapasitas - slot.terpesan})\n`;
    });

    hasil += "\nKetik nomor slot yang dipilih.";

    return hasil;
}

// Membuat pesanan menggunakan transaksi database
async function simpanPesanan(nomor, sesi) {
    const conn = await db.getConnection();

    try {
        await conn.beginTransaction();

        const [items] = await conn.execute(
            `SELECT
                k.id_menu,
                k.jumlah,
                m.nama_menu,
                m.harga,
                m.stok
             FROM keranjang_chat k
             JOIN menu m ON m.id_menu = k.id_menu
             WHERE k.nomor_whatsapp = ?
             FOR UPDATE`,
            [nomor]
        );

        if (items.length === 0) {
            throw new Error("Keranjang kosong.");
        }

        let total = 0;

        for (const item of items) {
            if (item.jumlah > item.stok) {
                throw new Error(
                    `Stok ${item.nama_menu} tidak mencukupi. Stok tersisa ${item.stok}.`
                );
            }

            total += Number(item.harga) * Number(item.jumlah);
        }

        let idSlot = null;
        let jamPengantaran = null;

        if (sesi.metode_pengiriman === "Diantar") {
            const [slots] = await conn.execute(
                `SELECT *
                 FROM slot_pengantaran
                 WHERE id_slot = ?
                   AND tanggal = ?
                 FOR UPDATE`,
                [sesi.id_slot, sesi.tanggal_pengantaran]
            );

            if (
                slots.length === 0 ||
                slots[0].terpesan >= slots[0].kapasitas
            ) {
                throw new Error(
                    "Slot pengantaran sudah penuh. Silakan pilih slot lain."
                );
            }

            idSlot = slots[0].id_slot;
            jamPengantaran = slots[0].jam_mulai;

            await conn.execute(
                `UPDATE slot_pengantaran
                 SET terpesan = terpesan + 1
                 WHERE id_slot = ?
                   AND terpesan < kapasitas`,
                [idSlot]
            );

            const [cekSlot] = await conn.execute(
                `SELECT terpesan, kapasitas
                 FROM slot_pengantaran
                 WHERE id_slot = ?`,
                [idSlot]
            );

            if (cekSlot[0].terpesan > cekSlot[0].kapasitas) {
                throw new Error("Kapasitas slot telah tercapai.");
            }
        }

        // Menyimpan atau memperbarui data pelanggan
        await conn.execute(
            `INSERT INTO pelanggan (nama, nomor_whatsapp)
             VALUES (?, ?)
             ON DUPLICATE KEY UPDATE nama = VALUES(nama)`,
            [sesi.nama_pelanggan, nomor]
        );

        const [pelanggan] = await conn.execute(
            `SELECT id_pelanggan
             FROM pelanggan
             WHERE nomor_whatsapp = ?`,
            [nomor]
        );

        const idPelanggan = pelanggan[0].id_pelanggan;

        const statusPembayaran =
            sesi.metode_pembayaran === "COD"
                ? "Belum Dibayar"
                : "Belum Dibayar";

        const [pesanan] = await conn.execute(
            `INSERT INTO pesanan (
                id_pelanggan,
                total_harga,
                metode_pengiriman,
                alamat_pengiriman,
                patokan_alamat,
                tanggal_pengantaran,
                jam_pengantaran,
                metode_pembayaran,
                status_pembayaran,
                status_pesanan,
                id_slot
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu', ?)`,
            [
                idPelanggan,
                total,
                sesi.metode_pengiriman,
                sesi.alamat_pengiriman,
                sesi.patokan_alamat,
                sesi.metode_pengiriman === "Diantar"
                    ? sesi.tanggal_pengantaran
                    : null,
                jamPengantaran,
                sesi.metode_pembayaran,
                statusPembayaran,
                idSlot
            ]
        );

        const idPesanan = pesanan.insertId;

        // Menyimpan detail dan mengurangi stok
        for (const item of items) {
            const harga = Number(item.harga);
            const subtotal = harga * Number(item.jumlah);

            await conn.execute(
                `INSERT INTO detail_pesanan (
                    id_pesanan,
                    id_menu,
                    jumlah,
                    harga_satuan,
                    subtotal
                ) VALUES (?, ?, ?, ?, ?)`,
                [
                    idPesanan,
                    item.id_menu,
                    item.jumlah,
                    harga,
                    subtotal
                ]
            );

            const [updateStok] = await conn.execute(
                `UPDATE menu
                 SET stok = stok - ?
                 WHERE id_menu = ?
                   AND stok >= ?`,
                [item.jumlah, item.id_menu, item.jumlah]
            );

            if (updateStok.affectedRows !== 1) {
                throw new Error(
                    `Stok ${item.nama_menu} berubah. Silakan ulangi pesanan.`
                );
            }
        }
        

        await conn.execute(
            `DELETE FROM keranjang_chat WHERE nomor_whatsapp = ?`,
            [nomor]
        );

        await conn.execute(
            `UPDATE sesi_chat
             SET tahap = 'awal',
                 id_menu = NULL,
                 jumlah = NULL,
                 metode_pengiriman = NULL,
                 alamat_pengiriman = NULL,
                 patokan_alamat = NULL,
                 tanggal_pengantaran = NULL,
                 id_slot = NULL,
                 metode_pembayaran = NULL,
                 nama_pelanggan = NULL
             WHERE nomor_whatsapp = ?`,
            [nomor]
        );

        await conn.commit();

        return {
            idPesanan,
            total,
            metode: sesi.metode_pembayaran,
            pengiriman: sesi.metode_pengiriman,
            tanggal: sesi.tanggal_pengantaran,
            jam: jamPengantaran
        };

    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
    }
}

// Fungsi utama percakapan CHATIP
async function prosesPesan(nomor, pesan) {
    const teks = String(pesan || "").trim();
    const perintah = teks.toLowerCase();

    let sesi = await ambilSesi(nomor);

    // Memulai atau mengulang percakapan
    if (
        ["halo", "hai", "menu", "mulai"].includes(perintah)
    ) {
        const menu = await ambilMenu();

        await ubahTahap(nomor, "pilih_menu");

        return (
            "Halo! Selamat datang di CHATIP.\n\n" +
            formatMenu(menu)
        );
    }

    if (perintah === "batal") {
        await db.query(
            `DELETE FROM keranjang_chat WHERE nomor_whatsapp = ?`,
            [nomor]
        );

        await db.query(
            `UPDATE sesi_chat
             SET tahap = 'awal',
                 id_menu = NULL,
                 jumlah = NULL,
                 metode_pengiriman = NULL,
                 alamat_pengiriman = NULL,
                 patokan_alamat = NULL,
                 tanggal_pengantaran = NULL,
                 id_slot = NULL,
                 metode_pembayaran = NULL,
                 nama_pelanggan = NULL
             WHERE nomor_whatsapp = ?`,
            [nomor]
        );

        return "Pesanan dibatalkan. Ketik HALO untuk memulai kembali.";
    }

    switch (sesi.tahap) {

        case "awal": {
            const menu = await ambilMenu();
            await ubahTahap(nomor, "pilih_menu");
            return "Selamat datang di CHATIP.\n\n" + formatMenu(menu);
        }

        case "pilih_menu": {
            const idMenu = Number(teks);

            if (!Number.isInteger(idMenu) || idMenu <= 0) {
                return "Masukkan ID menu berupa angka. Ketik HALO untuk melihat menu.";
            }

            const [menu] = await db.query(
                `SELECT * FROM menu WHERE id_menu = ? AND stok > 0`,
                [idMenu]
            );

            if (menu.length === 0) {
                return "Menu tidak ditemukan atau stok habis. Silakan pilih ID menu lain.";
            }

            await db.query(
                `UPDATE sesi_chat
                 SET id_menu = ?, tahap = 'jumlah'
                 WHERE nomor_whatsapp = ?`,
                [idMenu, nomor]
            );

            return `Kamu memilih ${menu[0].nama_menu}.\nStok tersedia: ${menu[0].stok}.\n\nMasukkan jumlah yang ingin dipesan.`;
        }

        case "jumlah": {
            const jumlah = Number(teks);

            if (!Number.isInteger(jumlah) || jumlah <= 0) {
                return "Jumlah harus berupa bilangan bulat lebih dari 0.";
            }

            const [menu] = await db.query(
                `SELECT nama_menu, stok
                 FROM menu WHERE id_menu = ?`,
                [sesi.id_menu]
            );

            if (menu.length === 0 || jumlah > menu[0].stok) {
                return `Jumlah melebihi stok yang tersedia. Stok saat ini: ${menu[0]?.stok ?? 0}.`;
            }

            await db.query(
                `INSERT INTO keranjang_chat
                    (nomor_whatsapp, id_menu, jumlah)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    jumlah = jumlah + VALUES(jumlah)`,
                [nomor, sesi.id_menu, jumlah]
            );

            await ubahTahap(nomor, "keranjang");

            const items = await ambilKeranjang(nomor);

            return (
                `${menu[0].nama_menu} berhasil ditambahkan.\n\n` +
                formatKeranjang(items)
            );
        }

        case "keranjang": {
            if (perintah === "selesai") {
                const items = await ambilKeranjang(nomor);

                if (items.length === 0) {
                    return "Keranjang masih kosong. Pilih menu terlebih dahulu.";
                }

                await ubahTahap(nomor, "pengiriman");

                return (
                    formatKeranjang(items) +
                    "\n\nPilih metode pengiriman:\n1. Diantar\n2. Ambil sendiri"
                );
            }

            const idMenu = Number(teks);

            if (!Number.isInteger(idMenu) || idMenu <= 0) {
                return "Masukkan ID menu atau ketik SELESAI untuk checkout.";
            }

            const [menu] = await db.query(
                `SELECT id_menu, nama_menu, stok
                 FROM menu WHERE id_menu = ? AND stok > 0`,
                [idMenu]
            );

            if (menu.length === 0) {
                return "Menu tidak tersedia. Silakan pilih ID menu lain.";
            }

            await db.query(
                `UPDATE sesi_chat
                 SET id_menu = ?, tahap = 'jumlah'
                 WHERE nomor_whatsapp = ?`,
                [idMenu, nomor]
            );

            return `Kamu memilih ${menu[0].nama_menu}. Masukkan jumlah pesanan.`;
        }

        case "pengiriman": {
            if (teks === "1" || perintah === "diantar") {
                await db.query(
                    `UPDATE sesi_chat
                     SET metode_pengiriman = 'Diantar',
                         tahap = 'nama'
                     WHERE nomor_whatsapp = ?`,
                    [nomor]
                );

                return "Pesanan akan diantar. Silakan masukkan nama penerima.";
            }

            if (teks === "2" || perintah === "ambil sendiri") {
                await db.query(
                    `UPDATE sesi_chat
                     SET metode_pengiriman = 'Ambil Sendiri',
                         tahap = 'nama'
                     WHERE nomor_whatsapp = ?`,
                    [nomor]
                );

                return "Kamu memilih ambil sendiri. Silakan masukkan nama penerima.";
            }

            return "Pilih metode pengiriman:\n1. Diantar\n2. Ambil sendiri.";
        }

        case "nama": {
            if (teks.length < 2 || teks.length > 100) {
                return "Masukkan nama antara 2 sampai 100 karakter.";
            }

            await db.query(
                `UPDATE sesi_chat
                 SET nama_pelanggan = ?,
                     tahap = ?
                 WHERE nomor_whatsapp = ?`,
                [
                    teks,
                    sesi.metode_pengiriman === "Diantar"
                        ? "alamat"
                        : "pembayaran",
                    nomor
                ]
            );

            if (sesi.metode_pengiriman === "Diantar") {
                return "Masukkan alamat lengkap pengantaran.";
            }

            return "Pilih metode pembayaran:\n1. QRIS\n2. Transfer Bank\n3. COD";
        }

        case "alamat": {
            if (teks.length < 5) {
                return "Alamat terlalu singkat. Silakan masukkan alamat lengkap.";
            }

            await db.query(
                `UPDATE sesi_chat
                 SET alamat_pengiriman = ?, tahap = 'patokan'
                 WHERE nomor_whatsapp = ?`,
                [teks, nomor]
            );

            return "Masukkan patokan lokasi, misalnya nama gedung, gerbang, atau toko terdekat.";
        }

        case "patokan": {
            await db.query(
                `UPDATE sesi_chat
                 SET patokan_alamat = ?, tahap = 'jadwal_tanggal'
                 WHERE nomor_whatsapp = ?`,
                [teks, nomor]
            );

            return "Masukkan tanggal pengantaran dengan format YYYY-MM-DD.\nContoh: 2026-11-19";
        }

        case "jadwal_tanggal": {
            if (!tanggalValid(teks)) {
                return "Format tanggal tidak valid. Gunakan YYYY-MM-DD.";
            }

            const hariIni = new Date();
            const tanggalLokal = new Date(
                hariIni.getFullYear(),
                hariIni.getMonth(),
                hariIni.getDate()
            );

            const [tahun, bulan, hari] = teks.split("-").map(Number);
            const tanggalDipilih = new Date(tahun, bulan - 1, hari);

            if (tanggalDipilih < tanggalLokal) {
                return "Tanggal tidak boleh di masa lalu. Masukkan tanggal lain.";
            }

            await db.query(
                `UPDATE sesi_chat
                 SET tanggal_pengantaran = ?, tahap = 'jadwal_slot'
                 WHERE nomor_whatsapp = ?`,
                [teks, nomor]
            );

            return await tampilkanSlot(teks);
        }

        case "jadwal_slot": {
            const nomorSlot = Number(teks);

            if (!Number.isInteger(nomorSlot) || nomorSlot <= 0) {
                return "Masukkan nomor slot yang tersedia.";
            }

            const [slots] = await db.query(
                `SELECT id_slot, jam_mulai, jam_selesai,
                        kapasitas, terpesan
                 FROM slot_pengantaran
                 WHERE tanggal = ?
                   AND terpesan < kapasitas
                 ORDER BY jam_mulai`,
                [sesi.tanggal_pengantaran]
            );

            const slot = slots[nomorSlot - 1];

            if (!slot) {
                return "Nomor slot tidak tersedia. Silakan pilih dari daftar slot.";
            }

            await db.query(
                `UPDATE sesi_chat
                 SET id_slot = ?, tahap = 'pembayaran'
                 WHERE nomor_whatsapp = ?`,
                [slot.id_slot, nomor]
            );

            return (
                `Slot dipilih: ${String(slot.jam_mulai).slice(0, 5)} - ${String(slot.jam_selesai).slice(0, 5)}.\n\n` +
                "Pilih metode pembayaran:\n1. QRIS\n2. Transfer Bank\n3. COD"
            );
        }

        case "pembayaran": {
            const metode = {
                "1": "QRIS",
                "2": "Transfer Bank",
                "3": "COD",
                "qris": "QRIS",
                "transfer": "Transfer Bank",
                "cod": "COD"
            }[perintah];

            if (!metode) {
                return "Pilih pembayaran:\n1. QRIS\n2. Transfer Bank\n3. COD";
            }

            await db.query(
                `UPDATE sesi_chat
                 SET metode_pembayaran = ?, tahap = 'konfirmasi'
                 WHERE nomor_whatsapp = ?`,
                [metode, nomor]
            );

            sesi = await ambilSesi(nomor);

            const items = await ambilKeranjang(nomor);
            const total = items.reduce(
                (sum, item) => sum + Number(item.subtotal),
                0
            );

            let ringkasan = "RINGKASAN PESANAN CHATIP\n\n";
            ringkasan += formatKeranjang(items) + "\n\n";
            ringkasan += `Nama: ${sesi.nama_pelanggan}\n`;
            ringkasan += `Pengiriman: ${sesi.metode_pengiriman}\n`;

            if (sesi.metode_pengiriman === "Diantar") {
                const [slot] = await db.query(
                    `SELECT jam_mulai, jam_selesai
                     FROM slot_pengantaran
                     WHERE id_slot = ?`,
                    [sesi.id_slot]
                );

                ringkasan += `Alamat: ${sesi.alamat_pengiriman}\n`;
                ringkasan += `Patokan: ${sesi.patokan_alamat}\n`;
                ringkasan += `Tanggal: ${sesi.tanggal_pengantaran}\n`;
                ringkasan += `Jam: ${String(slot[0].jam_mulai).slice(0, 5)} - ${String(slot[0].jam_selesai).slice(0, 5)}\n`;
            }

            ringkasan += `Pembayaran: ${metode}\n`;
            ringkasan += `Total pembayaran: Rp${total.toLocaleString("id-ID")}\n\n`;
            ringkasan += "Ketik YA untuk konfirmasi atau BATAL untuk membatalkan.";

            return ringkasan;
        }

        case "konfirmasi": {
            if (perintah !== "ya") {
                return "Ketik YA untuk mengonfirmasi pesanan atau BATAL untuk membatalkan.";
            }

            const hasil = await simpanPesanan(nomor, sesi);

            let pesanBerhasil = "PESANAN CHATIP BERHASIL DIBUAT!\n\n";
            pesanBerhasil += `Nomor pesanan: #${hasil.idPesanan}\n`;
            pesanBerhasil += `Total: Rp${hasil.total.toLocaleString("id-ID")}\n`;
            pesanBerhasil += `Pengiriman: ${hasil.pengiriman}\n`;
            pesanBerhasil += `Pembayaran: ${hasil.metode}\n`;

            if (hasil.pengiriman === "Diantar") {
                pesanBerhasil += `Tanggal: ${hasil.tanggal}\n`;
                pesanBerhasil += `Jam: ${String(hasil.jam).slice(0, 5)}\n`;
            }

            if (hasil.metode === "QRIS") {
                pesanBerhasil += "\nPembayaran QRIS akan diproses melalui sistem pembayaran resmi.";
            } else if (hasil.metode === "Transfer Bank") {
                pesanBerhasil += "\nSilakan ikuti instruksi transfer dari admin CHATIP.";
            } else {
                pesanBerhasil += "\nPembayaran dilakukan saat pesanan diterima atau diambil.";
            }

            pesanBerhasil += "\nTerima kasih telah memesan di CHATIP!";

            return pesanBerhasil;
        }

        default:
            return "Ketik HALO untuk memulai pemesanan CHATIP atau BATAL untuk membatalkan.";
    }
}

module.exports = { prosesPesan };
