// Lane "Kuras Otomatis" (state_machine.workflow.json):
//   Kuras di AWAL siklus (valve dibuka di STATE_AUTO_BACA_LEVEL) -> tunggu float switch LOW ->
//   tutup valve -> kembali ke awal siklus untuk mengisi chamber.
//   (Sampel siklus sebelumnya sengaja dibiarkan di chamber sampai di sini.)
#include "Modes.h"
#include "Pompa.h"

void handleKurasOtomatis() {
  switch (state) {
  case STATE_AUTO_TUNGGU_KOSONG: {
    // Selama valve membuang, pompa harus mati (float switch LOW membuka
    // kunci pompa, jadi tidak cukup mengandalkan float).
    if (pumpState)
      pompaOff();
    // Selesai kalau float switch LOW (chamber kosong) ATAU waktu valve dari
    // jadwal habis. Pindah state hanya kalau valve benar-benar menutup
    // (valveTutup false = masih debounce, coba lagi iterasi berikutnya).
    // Di jadwal jam, pembuangan awal juga berhenti begitu slot siklus tiba (valve dibuka 5 menit
    // sebelumnya), supaya pompa tidak tertunda.
    bool slotTiba = kurasAwalSiklus && jadwalJamAktif() && jadwalSisaDetik() == 0;
    if (!bacaFloatSwitch() || slotTiba ||
        (millis() - timerKurasMulai >= valveMaksMs)) {
      if (valveTutup()) {
        if (kurasAwalSiklus) {
          // Sampel lama sudah dibuang: lanjut isi chamber. Jeda siklus sudah lewat, jadi tidak
          // menunggu lagi; motor valve butuh VALVE_TRAVEL_MS untuk menutup sebelum pompa nyala.
          kurasAwalSiklus = false;
          kurasAwalSelesai = true;
          valveSudahDiperintahTutup = true;
          valveTutupSelesai = millis() + VALVE_TRAVEL_MS;
          state = STATE_AUTO_BACA_LEVEL;
        } else {
          // Jalur lama (tidak lagi dipakai siklus normal): jeda dihitung dari SINI.
          waktuSiklusMulai = millis();
          state = STATE_A_CEK_STOP;
        }
      }
    }
    break;
  }

  default:
    break;
  }
}
