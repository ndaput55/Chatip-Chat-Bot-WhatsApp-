const db = require("./database");

async function testDb() {
    try {
        const [rows] = await db.query("SELECT 1 + 1 AS hasil");
        console.log("Koneksi berhasil! Hasil query:", rows[0].hasil);

        const [tabel] = await db.query("SHOW TABLES");
        console.log("Tabel di database:", tabel);
    } catch (err) {
        console.error("Koneksi gagal:", err.code, "-", err.message);
    } finally {
        await db.end();
    }
}

testDb();