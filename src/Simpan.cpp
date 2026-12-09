#include "Simpan.h"
#include "Modes.h"
#include "TSS_Sensor.h"
#include <Preferences.h>

extern TSS_Sensor tssSensor;

struct Setelan {
  uint32_t otomatis, jeda, pompa, valve, baca, stabil, sampel;
  int32_t trim, mulai;
  float slope, offset;
};
static Setelan tersimpan = {};
// Jumlah pembacaan per siklus disimpan di kunci sendiri ("nbaca"), bukan di struct Setelan,
// supaya setelan lama (v1) tetap terbaca setelah update firmware.
static int nbacaTersimpan = 1;

static Setelan sekarang() {
  Setelan s = tersimpan;
  if (modeDiketahui) // sebelum diketahui, jangan timpa mode yang tersimpan
    s.otomatis = modeOtomatis;
  s.jeda = jedaSiklusMs;
  s.pompa = pompaMaksMs;
  s.valve = valveMaksMs;
  s.baca = intervalBacaSensorMs;
  s.stabil = stabilMs;
  s.sampel = intervalSampelMs;
  s.trim = trimPersen;
  s.mulai = jadwalMulaiDetik;
  tssSensor.getCalibration(s.slope, s.offset);
  return s;
}

void setelanMuat() {
  Preferences p;
  Setelan s;
  if (!p.begin("setelan", true))
    return; // belum pernah disimpan
  bool ada = p.getBytes("v1", &s, sizeof(s)) == sizeof(s);
  nbacaTersimpan = constrain(p.getInt("nbaca", 1), 1, 10);
  jumlahBacaSiklus = nbacaTersimpan;
  p.end();
  if (!ada)
    return;
  tersimpan = s;
  jedaSiklusMs = s.jeda;
  pompaMaksMs = s.pompa;
  valveMaksMs = s.valve;
  intervalBacaSensorMs = s.baca;
  stabilMs = s.stabil;
  intervalSampelMs = s.sampel;
  trimPersen = s.trim;
  jadwalMulaiDetik = s.mulai;
  tssSensor.setCalibration(s.slope, s.offset);
  // Hanya otomatis yang dipulihkan; selain itu alat diam sampai mode terbaca dari web.
  if (s.otomatis) {
    modeDiketahui = true;
    modeOtomatis = true;
  }
  Serial.printf("[SETELAN] Dipulihkan: mode terakhir %s, siklus tiap %lu dtk\n",
                s.otomatis ? "otomatis" : "manual", jedaSiklusMs / 1000UL);
}

void setelanSimpanBilaBerubah() {
  Setelan s = sekarang();
  bool nbacaBerubah = jumlahBacaSiklus != nbacaTersimpan;
  if (memcmp(&s, &tersimpan, sizeof(s)) == 0 && !nbacaBerubah)
    return;
  Preferences p;
  if (!p.begin("setelan", false))
    return;
  p.putBytes("v1", &s, sizeof(s));
  p.putInt("nbaca", jumlahBacaSiklus);
  p.end();
  tersimpan = s;
  nbacaTersimpan = jumlahBacaSiklus;
}
