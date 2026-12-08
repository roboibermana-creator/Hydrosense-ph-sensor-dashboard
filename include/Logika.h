#pragma once
// Aturan keputusan murni (tanpa Arduino) supaya bisa diuji saat kompilasi:
// test/logika_test.cpp.

// ---------------- Mode operasi ----------------
enum AksiMode { AKSI_TAHAN, AKSI_OTOMATIS, AKSI_MANUAL, AKSI_KELUAR_OTOMATIS };

constexpr AksiMode aksiBacaMode(bool bacaOk, bool webOtomatis,
                                bool sedangOtomatis) {
  // Gagal membaca web = mode tidak diketahui: jangan ganti mode dan jangan
  // mulai siklus, coba baca lagi.
  return !bacaOk          ? AKSI_TAHAN
         : webOtomatis    ? AKSI_OTOMATIS
         : sedangOtomatis ? AKSI_KELUAR_OTOMATIS
                          : AKSI_MANUAL;
}

// ---------------- Tinggi air dari radar 4-20 mA ----------------
// Keluaran radar mencakup 0..rentangCm. terbalik = keluaran adalah JARAK ke
// permukaan air (tinggi air = maksimum - jarak); kalau tidak, keluaran adalah
// tinggi air. maksCm = jarak sensor ke dasar kolam. Hasil dibatasi 0..maksCm.
constexpr float batasi(float v, float bawah, float atas) {
  return v < bawah ? bawah : v > atas ? atas : v;
}

constexpr float bacaanRadarCm(float arusMa, float iMinMa, float iMaksMa,
                              float rentangCm) {
  return (arusMa - iMinMa) / (iMaksMa - iMinMa) * rentangCm;
}

constexpr float tinggiAirCm(float arusMa, float iMinMa, float iMaksMa,
                            float rentangCm, float maksCm, bool terbalik) {
  return batasi(
      terbalik ? maksCm - bacaanRadarCm(arusMa, iMinMa, iMaksMa, rentangCm)
               : bacaanRadarCm(arusMa, iMinMa, iMaksMa, rentangCm),
      0.0f, maksCm);
}

// Arus MENTAH (sebelum dibatasi 4-20 mA) di luar 3,6-21 mA = loop putus / sensor
// rusak; bacaannya tidak boleh dipakai sebagai level.
constexpr bool arusRadarValid(float arusMentahMa) {
  return arusMentahMa >= 3.6f && arusMentahMa <= 21.0f;
}

// ---------------- Kunci float switch di mode manual ----------------
// Sekali chamber penuh saat pompa diminta jalan, pompa terkunci OFF walau float
// switch kembali LOW. Lepas bila perintah "berhenti" atau tombol ON ditekan lagi.
constexpr bool kunciFloatBaru(bool terkunci, bool floatPenuh, bool mintaJalan,
                              bool tekanOnBaru) {
  return mintaJalan && (floatPenuh || (terkunci && !tekanOnBaru));
}

// ---------------- Valve di mode manual ----------------
constexpr bool bolehPerintahValve(bool tutupTertunda, long idBaris,
                                  long idDiabaikan, bool perintahBeda) {
  // Setelah keluar dari otomatis valve ditutup paksa dulu, dan valve_cmd pada
  // baris web yang memicu perpindahan diabaikan supaya tidak membukanya lagi.
  return !tutupTertunda && idBaris != idDiabaikan && perintahBeda;
}

// ---------------- Saringan rain gauge ----------------
// Ketukan dihitung hanya bila kontak reed menahan LOW minimal minLowMs DAN
// jaraknya dari ketukan sebelumnya minimal jedaMs. Gangguan PLN 50 Hz di kabel
// menahan LOW kurang dari 20 ms, jadi tidak lolos.
constexpr bool ketukanHujanSah(unsigned long lamaLowMs, unsigned long sejakKetukanMs,
                               unsigned long minLowMs, unsigned long jedaMs) {
  return lamaLowMs >= minLowMs && sejakKetukanMs >= jedaMs;
}
