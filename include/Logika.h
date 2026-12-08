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

// Mode tidak terbaca (jaringan putus / alat reboot offline): siklus terjadwal tetap
// jalan bila mode terakhir yang diketahui otomatis.
constexpr bool lanjutTanpaJaringan(bool modeDiketahui, bool otomatis) {
  return modeDiketahui && otomatis;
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

// ---------------- Jadwal siklus berbasis jam ----------------
// Teks "HH:MM" -> detik sejak tengah malam; -1 bila kosong / tidak sah.
constexpr bool digitJam(char c) { return c >= '0' && c <= '9'; }
constexpr long detikJamMenit(long jam, long menit) {
  return jam < 24 && menit < 60 ? jam * 3600 + menit * 60 : -1;
}
constexpr long detikDariJam(const char *s) {
  return digitJam(s[0]) && digitJam(s[1]) && s[2] == ':' && digitJam(s[3]) && digitJam(s[4])
             ? detikJamMenit((s[0] - '0') * 10 + (s[1] - '0'), (s[3] - '0') * 10 + (s[4] - '0'))
             : -1;
}

// Slot = jam mulai + k x interval; hitungan diulang tiap hari mulai jam mulai.
// epochLokal = epoch + offset zona, mulai = detik sejak tengah malam, interval >= 10.
constexpr unsigned long nomorSlot(unsigned long epochLokal, unsigned long mulai,
                                  unsigned long interval) {
  return (epochLokal - mulai) / 86400UL * 100000UL + (epochLokal - mulai) % 86400UL / interval;
}
constexpr unsigned long terkecil(unsigned long a, unsigned long b) { return a < b ? a : b; }
constexpr unsigned long detikKeSlotBerikut(unsigned long epochLokal, unsigned long mulai,
                                           unsigned long interval) {
  return terkecil(interval - (epochLokal - mulai) % 86400UL % interval,
                  86400UL - (epochLokal - mulai) % 86400UL);
}
