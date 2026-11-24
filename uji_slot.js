const { buatSlot } = require("./slot");

async function main() {
    try {
        const hasil = await buatSlot("2026-11-19");
        console.log(hasil);
    } catch (error) {
        console.error(error.message);
    } finally {
        process.exit();
    }
}

main();