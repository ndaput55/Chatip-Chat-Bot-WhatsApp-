
const db = require("./database");

async function buatSlot(tanggal) {
    const jamMulaiOperasional = 10 * 60;
    const jamSelesaiOperasional = 21 * 60;
    const durasiSlot = 15;

    for (
        let menit = jamMulaiOperasional;
        menit < jamSelesaiOperasional;
        menit += durasiSlot
    ) {
        const jamAkhir = menit + durasiSlot;

        const formatJam = (totalMenit) => {
            const jam = Math.floor(totalMenit / 60);
            const menit = totalMenit % 60;

            return `${String(jam).padStart(2, "0")}:${String(menit).padStart(2, "0")}:00`;
        };

        await db.query(
            `INSERT IGNORE INTO slot_pengantaran
             (tanggal, jam_mulai, jam_selesai, kapasitas, terpesan)
             VALUES (?, ?, ?, 10, 0)`,
            [
                tanggal,
                formatJam(menit),
                formatJam(jamAkhir)
            ]
        );
    }

    return "Slot pengantaran berhasil dibuat.";
}

module.exports = { buatSlot };
