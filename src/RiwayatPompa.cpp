// Catatan pompa diantre di RAM lalu dikirim task heartbeat, supaya mematikan
// pompa tidak pernah menunggu jaringan. Gagal kirim = dipindah ke antrean SD
// (tahan reboot). Tanpa SD tetap di RAM (maks 20, yang terlama dibuang).
#include "RiwayatPompa.h"
#include "Config.h"
#include "Modes.h"
#include "Network.h"
#include "SdQueue.h"
#include <freertos/queue.h>
#include <time.h>

struct CatatanPompa {
  uint32_t matiMs; // millis() saat pompa mati
  uint32_t durasiDetik;
  bool otomatis;
  bool floatPenuh;
  bool waktuHabis;
};

static QueueHandle_t antrean = nullptr;
static uint32_t nyalaMs = 0;
static bool nyalaOtomatis = false;
static bool habis = false;

void riwayatPompaMulai() { antrean = xQueueCreate(20, sizeof(CatatanPompa)); }

void riwayatPompaNyala() {
  nyalaMs = millis();
  nyalaOtomatis = modeOtomatis;
  habis = false;
}

void riwayatPompaWaktuHabis() { habis = true; }

void riwayatPompaMati(bool floatPenuh) {
  if (!antrean)
    return;
  CatatanPompa c = {millis(), (millis() - nyalaMs + 500) / 1000, nyalaOtomatis,
                    floatPenuh, habis && !floatPenuh};
  habis = false;
  if (xQueueSend(antrean, &c, 0) != pdTRUE) {
    CatatanPompa lama;
    xQueueReceive(antrean, &lama, 0);
    xQueueSend(antrean, &c, 0);
  }
}

void riwayatPompaKirim() {
  CatatanPompa c;
  while (antrean && xQueuePeek(antrean, &c, 0) == pdTRUE) {
    String payload = String("{\"device_id\":\"") + DEVICE_ID +
                     "\",\"durasi_detik\":" + String(c.durasiDetik) +
                     ",\"mode\":\"" + (c.otomatis ? "otomatis" : "manual") +
                     "\",\"float_penuh\":" + (c.floatPenuh ? "true" : "false") +
                     ",\"waktu_habis\":" + (c.waktuHabis ? "true" : "false");
    // Waktu asli pompa mati; tanpa jam valid database memakai waktu terima.
    time_t sekarang = time(nullptr);
    if (sekarang > 1700000000) {
      time_t selesai = sekarang - (millis() - c.matiMs) / 1000;
      struct tm t;
      char iso[24];
      gmtime_r(&selesai, &t);
      strftime(iso, sizeof(iso), "%Y-%m-%dT%H:%M:%SZ", &t);
      payload += String(",\"selesai\":\"") + iso + "\"";
    }
    payload += "}";
    int kode = -1;
    if (!kirimRiwayatPompaKeSupabase(payload, kode) &&
        !sdQueueTambah(payload, "pump_log")) {
      Serial.printf("[POMPA] riwayat belum terkirim (HTTP %d)\n", kode);
      return;
    }
    xQueueReceive(antrean, &c, 0);
  }
}
