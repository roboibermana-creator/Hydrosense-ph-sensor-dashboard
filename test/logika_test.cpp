// Tes aturan di include/Logika.h, dijalankan saat kompilasi (tidak perlu alat).
// Jalankan dari folder proyek:
//   ~/.platformio/packages/toolchain-xtensa-esp32s3/bin/xtensa-esp32s3-elf-g++ \
//     -std=gnu++11 -fsyntax-only -Iinclude test/logika_test.cpp
// Tanpa keluaran = semua lulus.
#include "Logika.h"

constexpr bool dekat(float a, float b) { return a - b < 0.1f && b - a < 0.1f; }

// ---- Mode: gagal membaca web tidak boleh mengubah mode ----
static_assert(aksiBacaMode(false, true, true) == AKSI_TAHAN,
              "gagal baca saat otomatis harus ditahan");
static_assert(aksiBacaMode(false, true, false) == AKSI_TAHAN,
              "gagal baca saat boot harus ditahan");
static_assert(aksiBacaMode(true, true, true) == AKSI_OTOMATIS, "tetap otomatis");
static_assert(aksiBacaMode(true, true, false) == AKSI_OTOMATIS,
              "web minta otomatis");
static_assert(aksiBacaMode(true, false, true) == AKSI_KELUAR_OTOMATIS,
              "otomatis ke manual harus dikenali");
static_assert(aksiBacaMode(true, false, false) == AKSI_MANUAL, "tetap manual");

// ---- Radar: 4-20 mA = jarak 0..500 cm, tinggi air = maksimum - jarak ----
// arus untuk jarak d cm = 4 + d / 500 * 16
static_assert(dekat(tinggiAirCm(4.0f, 4, 20, 500, 500, true), 500), "penuh 500");
static_assert(dekat(tinggiAirCm(12.0f, 4, 20, 500, 500, true), 250),
              "tengah 500");
static_assert(dekat(tinggiAirCm(20.0f, 4, 20, 500, 500, true), 0), "kosong 500");
static_assert(dekat(tinggiAirCm(12.96f, 4, 20, 500, 300, true), 20),
              "maks 300, jarak 280 = air 20 cm");
static_assert(dekat(tinggiAirCm(13.6f, 4, 20, 500, 300, true), 0),
              "maks 300, jarak 300 = kosong");
static_assert(dekat(tinggiAirCm(16.8f, 4, 20, 500, 300, true), 0),
              "jarak melebihi dasar = 0, tidak negatif");
static_assert(dekat(tinggiAirCm(4.0f, 4, 20, 500, 300, true), 300),
              "jarak 0 = penuh");
// Tidak terbalik: keluaran radar = tinggi air, dibatasi maksimum.
static_assert(dekat(tinggiAirCm(12.0f, 4, 20, 500, 300, false), 250),
              "mode level");
static_assert(dekat(tinggiAirCm(20.0f, 4, 20, 500, 300, false), 300),
              "mode level dibatasi maksimum");

// ---- Radar terbaca atau putus (arus mentah, sebelum dibatasi 4-20 mA) ----
static_assert(!arusRadarValid(0.0f), "loop putus tidak boleh dianggap terbaca");
static_assert(!arusRadarValid(3.5f), "di bawah 3,6 mA = gangguan");
static_assert(arusRadarValid(3.6f), "batas bawah masih terbaca");
static_assert(arusRadarValid(12.0f), "tengah rentang");
static_assert(arusRadarValid(21.0f), "batas atas masih terbaca");
static_assert(!arusRadarValid(21.5f), "di atas 21 mA = gangguan");

// ---- Kunci float switch di mode manual ----
// kunciFloatBaru(terkunci, floatPenuh, mintaJalan, tekanOnBaru)
static_assert(kunciFloatBaru(false, true, true, false),
              "chamber penuh saat diminta jalan harus mengunci");
static_assert(kunciFloatBaru(true, false, true, false),
              "float kembali 0 tidak boleh menyalakan pompa lagi");
static_assert(!kunciFloatBaru(true, false, true, true),
              "tombol ON ditekan lagi melepas kunci");
static_assert(kunciFloatBaru(true, true, true, true),
              "ON ditekan saat masih penuh tetap terkunci");
static_assert(!kunciFloatBaru(true, false, false, false),
              "perintah berhenti melepas kunci");
static_assert(!kunciFloatBaru(false, false, true, false),
              "tanpa pernah penuh tidak terkunci");

// ---- Valve manual setelah keluar dari otomatis ----
static_assert(!bolehPerintahValve(true, 11, 10, true),
              "selama tutup paksa tertunda, perintah valve menunggu");
static_assert(!bolehPerintahValve(false, 10, 10, true),
              "baris saat pindah mode tidak boleh membuka lagi");
static_assert(bolehPerintahValve(false, 11, 10, true),
              "perintah baru yang berbeda dijalankan");
static_assert(!bolehPerintahValve(false, 11, 10, false),
              "perintah sama tidak diulang");

// ---- Rain gauge: gangguan listrik tidak boleh terhitung sebagai ketukan ----
// ketukanHujanSah(lamaLowMs, sejakKetukanMs, minLowMs, jedaMs)
static_assert(!ketukanHujanSah(10, 60000, 20, 300),
              "LOW setengah gelombang 50 Hz (10 ms) harus ditolak");
static_assert(!ketukanHujanSah(19, 60000, 20, 300), "LOW kurang dari batas ditolak");
static_assert(ketukanHujanSah(20, 300, 20, 300), "tepat di batas diterima");
static_assert(ketukanHujanSah(100, 60000, 20, 300), "kontak reed normal diterima");
static_assert(!ketukanHujanSah(100, 100, 20, 300),
              "ketukan beruntun lebih cepat dari ember bisa bergerak ditolak");

// ---- Jadwal berbasis jam: slot = jam mulai + k x interval, diulang tiap hari ----
static_assert(detikDariJam("00:00") == 0, "tengah malam");
static_assert(detikDariJam("10:30") == 37800, "jam 10.30");
static_assert(detikDariJam("23:59") == 86340, "akhir hari");
static_assert(detikDariJam("") == -1, "kosong = jadwal jam mati");
static_assert(detikDariJam("24:00") == -1, "jam di luar rentang");
static_assert(detikDariJam("10:60") == -1, "menit di luar rentang");
static_assert(detikDariJam("9:00") == -1, "format harus HH:MM");

// hari ke-20000, jam mulai 10:00, tiap 1 jam
constexpr unsigned long HARI = 20000UL * 86400UL;
static_assert(nomorSlot(HARI + 36000, 36000, 3600) == nomorSlot(HARI + 39599, 36000, 3600),
              "10.00 sampai 10.59 satu slot");
static_assert(nomorSlot(HARI + 39600, 36000, 3600) != nomorSlot(HARI + 39599, 36000, 3600),
              "11.00 slot baru");
static_assert(detikKeSlotBerikut(HARI + 37800, 36000, 3600) == 1800,
              "aktif jam 10.30 menunggu sampai 11.00");
static_assert(detikKeSlotBerikut(HARI + 36000, 36000, 3600) == 3600, "tepat di slot");
// interval 7 jam tidak habis membagi 24 jam: besok kembali ke jam mulai
static_assert(detikKeSlotBerikut(HARI + 36000 + 86400 - 600, 36000, 25200) == 600,
              "slot terakhir dipotong di jam mulai hari berikutnya");
static_assert(nomorSlot(HARI + 36000 + 86400, 36000, 25200) !=
                  nomorSlot(HARI + 36000 + 86400 - 1, 36000, 25200),
              "jam mulai hari berikutnya = slot baru");
static_assert(detikKeSlotBerikut(HARI + 3600, 36000, 3600) == 3600, "sebelum jam mulai tetap per jam");

// ---- Jaringan putus: siklus tetap jalan hanya bila mode terakhir yang diketahui otomatis ----
static_assert(lanjutTanpaJaringan(true, true), "otomatis diketahui -> jadwal tetap jalan");
static_assert(!lanjutTanpaJaringan(true, false), "manual tidak boleh jadi otomatis");
static_assert(!lanjutTanpaJaringan(false, true), "mode belum pernah diketahui -> diam");
