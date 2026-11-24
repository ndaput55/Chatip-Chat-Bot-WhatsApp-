const express = require("express");
const cors = require("cors");
require("dotenv").config();

const db = require("./database");

const app = express();
const PORT = process.env.PORT || 3000;
const { prosesPesan } = require("./bot");

app.use(cors());
app.use(express.json());


// =================================
// MIDDLEWARE AUTENTIKASI ADMIN
// =================================

function autentikasiAdmin(req, res, next) {
    const adminKey = req.headers["x-admin-key"];

    if (
        !process.env.ADMIN_API_KEY ||
        adminKey !== process.env.ADMIN_API_KEY
    ) {
        return res.status(401).json({
            success: false,
            message: "Akses ditolak. Kunci admin tidak valid."
        });
    }

    next();
}


// Menampilkan frontend CHATIP
app.use(express.static("public"));

app.get("/", (req, res) => {
    res.sendFile(__dirname + "/public/index.html");
});

// Status server
app.get("/api/status", (req, res) => {
    res.json({
        success: true,
        application: "CHATIP",
        status: "Online"
    });
});

// Menguji koneksi database
app.get("/api/db-status", async (req, res) => {
    try {
        await db.query("SELECT 1");

        res.json({
            success: true,
            message: "Koneksi MySQL berhasil",
            database: process.env.DB_NAME
        });
    } catch (error) {
        console.error("Database error:", error.message);

        res.status(500).json({
            success: false,
            message: "Koneksi MySQL gagal"
        });
    }
});

// Mengambil seluruh menu
app.get("/api/menu", async (req, res) => {
    try {
        const [rows] = await db.query(
            "SELECT * FROM menu ORDER BY id_menu ASC"
        );

        res.json({
            success: true,
            total: rows.length,
            data: rows
        });
    } catch (error) {
        console.error("Menu error:", error.message);

        res.status(500).json({
            success: false,
            message: "Gagal mengambil data menu"
        });
    }
});


/* =================================
   API CHAT WEB CHATIP
   Dipakai oleh public/index.html
================================= */

app.post("/api/chat", async (req, res) => {
    const { message, sessionId } = req.body;

    if (!message || typeof message !== "string" || !sessionId) {
        return res.status(400).json({
            success: false,
            message: "Pesan atau sessionId tidak valid"
        });
    }

    try {
        const balasan = await prosesPesan(String(sessionId), message.trim());

        const reply =
            typeof balasan === "string"
                ? balasan
                : balasan?.reply || balasan?.pesan || JSON.stringify(balasan);

        return res.json({ success: true, reply });

    } catch (error) {
        console.error("Chat error:", error);

        return res.status(500).json({
            success: false,
            message: "Bot gagal memproses pesan"
        });
    }
});


/* =================================
   API MEMBUAT PESANAN CHATIP
   TERINTEGRASI SLOT PENGANTARAN
================================= */

app.post("/api/pesanan", async (req, res) => {

    const {
        nama,
        nomor_whatsapp,
        metode_pengiriman,
        alamat_pengiriman,
        items,
        id_slot
    } = req.body;

    // =================================
    // 1. VALIDASI DATA PESANAN
    // =================================

    if (
        !nama ||
        !nomor_whatsapp ||
        !metode_pengiriman ||
        !Array.isArray(items) ||
        items.length === 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Data pesanan belum lengkap"
        });
    }

    if (!["Diantar", "Ambil Sendiri"].includes(metode_pengiriman)) {
        return res.status(400).json({
            success: false,
            message: "Metode pengiriman tidak valid"
        });
    }

    if (items.some(item =>
        !Number.isInteger(Number(item.id_menu)) ||
        !Number.isInteger(Number(item.jumlah)) ||
        Number(item.id_menu) <= 0 ||
        Number(item.jumlah) <= 0
    )) {
        return res.status(400).json({
            success: false,
            message: "ID menu atau jumlah tidak valid"
        });
    }

    // Validasi alamat pengiriman
    if (
        metode_pengiriman === "Diantar" &&
        !alamat_pengiriman
    ) {
        return res.status(400).json({
            success: false,
            message: "Alamat pengiriman wajib diisi"
        });
    }

    // Validasi slot pengantaran
    if (
        metode_pengiriman === "Diantar" &&
        (!Number.isInteger(Number(id_slot)) || Number(id_slot) <= 0)
    ) {
        return res.status(400).json({
            success: false,
            message: "Slot pengantaran wajib dipilih"
        });
    }

    // Ambil koneksi database
    const connection = await db.getConnection();

    try {

        // =================================
        // 2. MEMULAI TRANSAKSI
        // =================================

        await connection.beginTransaction();

        let slotTerpilih = null;

        // =================================
        // 3. VALIDASI DAN KUNCI SLOT
        // =================================

        if (metode_pengiriman === "Diantar") {

            const [slotRows] = await connection.query(
                `SELECT
                    id_slot,
                    tanggal,
                    jam_mulai,
                    jam_selesai,
                    kapasitas,
                    terpesan
                 FROM slot_pengantaran
                 WHERE id_slot = ?
                 FOR UPDATE`,
                [Number(id_slot)]
            );

            if (slotRows.length === 0) {
                throw new Error("Slot pengantaran tidak ditemukan");
            }

            slotTerpilih = slotRows[0];

            // Periksa kapasitas slot
            if (
                Number(slotTerpilih.terpesan) >=
                Number(slotTerpilih.kapasitas)
            ) {
                throw new Error("Slot pengantaran sudah penuh");
            }

            // Periksa apakah waktu slot masih tersedia
            const [waktu] = await connection.query(
                `SELECT
                    (
                        tanggal > CURDATE()
                        OR (
                            tanggal = CURDATE()
                            AND jam_selesai > CURTIME()
                        )
                    ) AS masih_tersedia
                 FROM slot_pengantaran
                 WHERE id_slot = ?`,
                [Number(id_slot)]
            );

            if (
                waktu.length === 0 ||
                !waktu[0].masih_tersedia
            ) {
                throw new Error("Waktu slot pengantaran sudah lewat");
            }

            // Tambahkan jumlah pesanan pada slot
            const [hasilSlot] = await connection.query(
                `UPDATE slot_pengantaran
                 SET terpesan = terpesan + 1
                 WHERE id_slot = ?
                   AND terpesan < kapasitas`,
                [Number(id_slot)]
            );

            if (hasilSlot.affectedRows !== 1) {
                throw new Error("Slot pengantaran sudah penuh");
            }
        }

        // =================================
        // 4. MENCARI DATA PELANGGAN
        // =================================

        const [pelanggan] = await connection.query(
            `SELECT id_pelanggan
             FROM pelanggan
             WHERE nomor_whatsapp = ?`,
            [nomor_whatsapp]
        );

        let id_pelanggan;

        if (pelanggan.length > 0) {

            id_pelanggan = pelanggan[0].id_pelanggan;

            await connection.query(
                `UPDATE pelanggan
                 SET nama = ?
                 WHERE id_pelanggan = ?`,
                [nama, id_pelanggan]
            );

        } else {

            const [hasilPelanggan] = await connection.query(
                `INSERT INTO pelanggan
                 (nama, nomor_whatsapp)
                 VALUES (?, ?)`,
                [nama, nomor_whatsapp]
            );

            id_pelanggan = hasilPelanggan.insertId;
        }

        // =================================
        // 5. MEMERIKSA MENU DAN STOK
        // =================================

        let total_harga = 0;
        const detailItems = [];

        for (const item of items) {

            const id_menu = Number(item.id_menu);
            const jumlah = Number(item.jumlah);

            const [menu] = await connection.query(
                `SELECT
                    id_menu,
                    nama_menu,
                    harga,
                    stok
                 FROM menu
                 WHERE id_menu = ?
                 FOR UPDATE`,
                [id_menu]
            );

            if (menu.length === 0) {
                throw new Error(
                    `Menu ID ${id_menu} tidak ditemukan`
                );
            }

            const dataMenu = menu[0];

            if (Number(dataMenu.stok) < jumlah) {
                throw new Error(
                    `Stok ${dataMenu.nama_menu} tidak mencukupi`
                );
            }

            const harga = Number(dataMenu.harga);
            const subtotal = harga * jumlah;

            total_harga += subtotal;

            detailItems.push({
                id_menu,
                jumlah,
                harga,
                subtotal
            });

            // Kurangi stok menu
            await connection.query(
                `UPDATE menu
                 SET stok = stok - ?
                 WHERE id_menu = ?`,
                [jumlah, id_menu]
            );
        }

        // =================================
        // 6. MENYIMPAN DATA PESANAN
        // =================================

        const [hasilPesanan] = await connection.query(
            `INSERT INTO pesanan
            (
                id_pelanggan,
                total_harga,
                metode_pengiriman,
                alamat_pengiriman,
                id_slot
            )
            VALUES (?, ?, ?, ?, ?)`,
            [
                id_pelanggan,
                total_harga,
                metode_pengiriman,
                alamat_pengiriman || null,
                metode_pengiriman === "Diantar"
                    ? Number(id_slot)
                    : null
            ]
        );

        const id_pesanan = hasilPesanan.insertId;

        // =================================
        // 7. MENYIMPAN DETAIL PESANAN
        // =================================

        for (const item of detailItems) {

            await connection.query(
                `INSERT INTO detail_pesanan
                (
                    id_pesanan,
                    id_menu,
                    jumlah,
                    harga_satuan,
                    subtotal
                )
                VALUES (?, ?, ?, ?, ?)`,
                [
                    id_pesanan,
                    item.id_menu,
                    item.jumlah,
                    item.harga,
                    item.subtotal
                ]
            );
        }

        // =================================
        // 8. COMMIT TRANSAKSI
        // =================================

        await connection.commit();

        return res.status(201).json({
            success: true,
            message: "Pesanan CHATIP berhasil dibuat",
            data: {
                id_pesanan,
                nama,
                total_harga,
                metode_pengiriman,
                alamat_pengiriman: alamat_pengiriman || null,
                id_slot: metode_pengiriman === "Diantar"
                    ? Number(id_slot)
                    : null,
                jadwal: slotTerpilih
                    ? {
                        tanggal: slotTerpilih.tanggal,
                        jam_mulai: slotTerpilih.jam_mulai,
                        jam_selesai: slotTerpilih.jam_selesai
                    }
                    : null,
                status: "Menunggu",
                detail: detailItems
            }
        });

    } catch (error) {

        // =================================
        // 9. ROLLBACK JIKA GAGAL
        // =================================

        await connection.rollback();

        console.error(
            "Pesanan error:",
            error.message
        );

        return res.status(400).json({
            success: false,
            message: error.message
        });

    } finally {

        // Lepaskan koneksi database
        connection.release();

    }
});


// =================================
// API CEK STATUS PESANAN CHATIP
// =================================

app.get("/api/pesanan/:id", async (req, res) => {
    const id_pesanan = Number(req.params.id);
    const nomor_whatsapp = req.query.nomor_whatsapp;

    if (
        !Number.isInteger(id_pesanan) ||
        id_pesanan <= 0 ||
        !nomor_whatsapp
    ) {
        return res.status(400).json({
            success: false,
            message: "ID pesanan atau nomor WhatsApp tidak valid"
        });
    }

    try {
        const [rows] = await db.query(
            `SELECT
                p.id_pesanan,
                pl.nama,
                pl.nomor_whatsapp,
                p.total_harga,
                p.metode_pengiriman,
                p.alamat_pengiriman,
                p.status_pesanan,
                p.created_at,
                dp.id_menu,
                m.nama_menu,
                dp.jumlah,
                dp.harga_satuan,
                dp.subtotal
            FROM pesanan p
            JOIN pelanggan pl
                ON p.id_pelanggan = pl.id_pelanggan
            LEFT JOIN detail_pesanan dp
                ON p.id_pesanan = dp.id_pesanan
            LEFT JOIN menu m
                ON dp.id_menu = m.id_menu
            WHERE p.id_pesanan = ?
              AND pl.nomor_whatsapp = ?
            ORDER BY dp.id_detail ASC`,
            [id_pesanan, nomor_whatsapp]
        );

        if (rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Pesanan tidak ditemukan"
            });
        }

        const pesanan = {
            id_pesanan: rows[0].id_pesanan,
            nama: rows[0].nama,
            total_harga: rows[0].total_harga,
            metode_pengiriman: rows[0].metode_pengiriman,
            alamat_pengiriman: rows[0].alamat_pengiriman,
            status_pesanan: rows[0].status_pesanan,
            created_at: rows[0].created_at,
            detail: rows
                .filter(item => item.id_menu !== null)
                .map(item => ({
                    id_menu: item.id_menu,
                    nama_menu: item.nama_menu,
                    jumlah: item.jumlah,
                    harga_satuan: item.harga_satuan,
                    subtotal: item.subtotal
                }))
        };

        res.json({
            success: true,
            message: "Data pesanan berhasil ditemukan",
            data: pesanan
        });

    } catch (error) {
        console.error("Cek pesanan error:", error.message);

        res.status(500).json({
            success: false,
            message: "Gagal mengambil status pesanan"
        });
    }
});

/* =================================
   API RIWAYAT PESANAN CHATIP
================================= */

app.get("/api/riwayat/:nomor_whatsapp", async (req, res) => {
    const nomor_whatsapp = req.params.nomor_whatsapp;

    // Validasi nomor WhatsApp
    if (!/^[0-9]{8,15}$/.test(nomor_whatsapp)) {
        return res.status(400).json({
            success: false,
            message: "Format nomor WhatsApp tidak valid"
        });
    }

    try {
        const [rows] = await db.query(
            `SELECT
                p.id_pesanan,
                pl.nama,
                p.total_harga,
                p.metode_pengiriman,
                p.alamat_pengiriman,
                p.status_pesanan,
                p.created_at,
                dp.id_menu,
                m.nama_menu,
                dp.jumlah,
                dp.harga_satuan,
                dp.subtotal
            FROM pesanan p
            JOIN pelanggan pl
                ON p.id_pelanggan = pl.id_pelanggan
            LEFT JOIN detail_pesanan dp
                ON p.id_pesanan = dp.id_pesanan
            LEFT JOIN menu m
                ON dp.id_menu = m.id_menu
            WHERE pl.nomor_whatsapp = ?
            ORDER BY p.created_at DESC, p.id_pesanan DESC`,
            [nomor_whatsapp]
        );

        if (rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Belum ada riwayat pesanan"
            });
        }

        // Mengelompokkan detail berdasarkan ID pesanan
        const daftarPesanan = new Map();

        for (const row of rows) {
            if (!daftarPesanan.has(row.id_pesanan)) {
                daftarPesanan.set(row.id_pesanan, {
                    id_pesanan: row.id_pesanan,
                    nama: row.nama,
                    total_harga: row.total_harga,
                    metode_pengiriman: row.metode_pengiriman,
                    alamat_pengiriman: row.alamat_pengiriman,
                    status_pesanan: row.status_pesanan,
                    created_at: row.created_at,
                    detail: []
                });
            }

            if (row.id_menu !== null) {
                daftarPesanan.get(row.id_pesanan).detail.push({
                    id_menu: row.id_menu,
                    nama_menu: row.nama_menu,
                    jumlah: row.jumlah,
                    harga_satuan: row.harga_satuan,
                    subtotal: row.subtotal
                });
            }
        }

        const data = Array.from(daftarPesanan.values());

        return res.json({
            success: true,
            message: "Riwayat pesanan berhasil ditemukan",
            total_pesanan: data.length,
            data
        });

    } catch (error) {
        console.error("Riwayat pesanan error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Gagal mengambil riwayat pesanan"
        });
    }
});


/* =================================
   API ADMIN UPDATE STATUS PESANAN
================================= */

app.put(
    "/api/admin/pesanan/:id/status",
    autentikasiAdmin,
    async (req, res) => {
        const id_pesanan = Number(req.params.id);
        const { status_pesanan } = req.body;

        const statusValid = [
            "Menunggu",
            "Diproses",
            "Sedang Diantar",
            "Selesai",
            "Dibatalkan"
        ];

        if (
            !Number.isInteger(id_pesanan) ||
            id_pesanan <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "ID pesanan tidak valid"
            });
        }

        if (!statusValid.includes(status_pesanan)) {
            return res.status(400).json({
                success: false,
                message: "Status pesanan tidak valid"
            });
        }

        try {
            const [hasil] = await db.query(
                `UPDATE pesanan
                 SET status_pesanan = ?
                 WHERE id_pesanan = ?`,
                [status_pesanan, id_pesanan]
            );

            if (hasil.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Pesanan tidak ditemukan atau status tidak berubah"
                });
            }

            return res.json({
                success: true,
                message: "Status pesanan berhasil diperbarui",
                data: {
                    id_pesanan,
                    status_pesanan
                }
            });

        } catch (error) {
            console.error("Update status error:", error.message);

            return res.status(500).json({
                success: false,
                message: "Gagal memperbarui status pesanan"
            });
        }
    }
);

/* =================================
   API JADWAL PENGANTARAN CHATIP
================================= */

app.get("/api/slot", async (req, res) => {
    const { tanggal } = req.query;

    // Validasi format tanggal
    if (!tanggal || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
        return res.status(400).json({
            success: false,
            message: "Tanggal wajib diisi dengan format YYYY-MM-DD"
        });
    }

    // Pastikan tanggal benar-benar valid
    const date = new Date(`${tanggal}T00:00:00Z`);

    if (
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== tanggal
    ) {
        return res.status(400).json({
            success: false,
            message: "Tanggal tidak valid"
        });
    }

    try {
        const [rows] = await db.query(
            `SELECT
                id_slot,
                tanggal,
                jam_mulai,
                jam_selesai,
                kapasitas,
                terpesan,
                (kapasitas - terpesan) AS sisa_kapasitas
            FROM slot_pengantaran
            WHERE tanggal = ?
              AND kapasitas > terpesan
              AND (
                    tanggal > CURDATE()
                    OR (
                        tanggal = CURDATE()
                        AND jam_selesai > CURTIME()
                    )
              )
            ORDER BY jam_mulai ASC`,
            [tanggal]
        );

        return res.json({
            success: true,
            message: rows.length > 0
                ? "Jadwal pengantaran berhasil ditemukan"
                : "Tidak ada jadwal pengantaran yang tersedia",
            tanggal,
            total_slot: rows.length,
            data: rows
        });

    } catch (error) {
        console.error("Jadwal slot error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Gagal mengambil jadwal pengantaran"
        });
    }
});


// 1. Verifikasi webhook
app.get("/webhook", (req, res) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];

    if (
        mode === "subscribe" &&
        token === process.env.WEBHOOK_VERIFY_TOKEN
    ) {
        console.log("Webhook berhasil diverifikasi!");
        return res.status(200).send(challenge);
    }

    console.log("Verifikasi webhook ditolak");
    return res.sendStatus(403);
});


// 2. Menerima pesan masuk dari WhatsApp
app.post("/webhook", async (req, res) => {
    try {
        const body = req.body;

        console.log("\n========== WEBHOOK CHATIP ==========");
        console.log("Webhook menerima event WhatsApp");

        if (body.object === "whatsapp_business_account") {

            for (const entry of body.entry || []) {

                for (const change of entry.changes || []) {

                    const value = change.value || {};

                    // Memproses pesan masuk pelanggan
                    for (const message of value.messages || []) {

                        const nomor = message.from;
                        const jenis = message.type;

                        let isiPesan = "";

                        if (jenis === "text") {
                            isiPesan = message.text?.body || "";
                        }

                        console.log("Nomor pelanggan:", nomor);
                        console.log("Jenis pesan:", jenis);
                        console.log("Isi pesan:", isiPesan);

                        // Menjalankan bot otomatis
                        if (jenis === "text" && isiPesan) {

                            console.log("Memanggil fungsi bot...");

                            try {
                                const balasan = await prosesPesan(
                                    nomor,
                                    isiPesan
                                );

                                console.log("\nBALASAN BOT CHATIP:");
                                console.log(balasan);

                            } catch (error) {
                                console.error(
                                    "Kesalahan saat menjalankan bot:",
                                    error
                                );
                            }
                        }
                    }

                    // Memproses status pesan keluar
                    for (const status of value.statuses || []) {

                        console.log(
                            "Status pesan:",
                            status.status
                        );

                        console.log(
                            "ID pesan:",
                            status.id
                        );

                        console.log(
                            "Penerima:",
                            status.recipient_id
                        );
                    }
                }
            }

            console.log("====================================\n");

            return res.status(200).send("EVENT_RECEIVED");
        }

        // Jika objek webhook bukan WhatsApp
        return res.sendStatus(404);

    } catch (error) {

        console.error("Kesalahan webhook CHATIP:", error);

        return res.sendStatus(500);
    }
});

app.listen(PORT, () => {
    console.log("================================");
    console.log("       CHATIP BACKEND");
    console.log("================================");
    console.log(`Server: http://localhost:${PORT}`);
    console.log("Status: ONLINE");
});