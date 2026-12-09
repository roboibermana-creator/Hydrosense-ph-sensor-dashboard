// Semua task FreeRTOS HydroSense. Pembagian:
//   taskKontrol  (core 1, prio 3) state machine + perintah web + aktuator
//   taskSerial   (core 1, prio 2) menu Serial Monitor
//   logManual    (core 0, prio 1) log pH+TSS di mode manual
//   kirimLevel   (core 0, prio 1) kirim level air tiap 10 menit
//   ota          (core 0, prio 2) lihat OTA.cpp
#include "Tasks.h"
#include "App.h"
#include "OTA.h"
#include "SdQueue.h"
#include "Kolam.h"
#include "Rain.h"
#include "RiwayatPompa.h"
#include "Simpan.h"

// ---------------- Kontrol: state machine utama ----------------
static void langkahKontrol() {
  // 0. Relay valve tidak dibiarkan diberi tegangan setelah motor sampai ujung.
  valveUpdate();
  setelanSimpanBilaBerubah();
  // 1b. Override manual dari web -- lihat catatan di atas
  // cekOverrideManualDariWeb().
  cekOverrideManualDariWeb();
  // 1c-1g. Poller sekunder dari web (kalibrasi TSS/pH, jadwal, alat Modbus).
  // Tiap request HTTPS = handshake TLS baru (3-6 dtk). Kalau semuanya jalan
  // di satu putaran, perintah pompa/valve baru terbaca setelah 25-55 dtk.
  // Maka SATU poller per putaran, bergiliran; masing-masing tetap punya
  // throttle sendiri, jadi slot yang belum waktunya lewat tanpa biaya.
  // ACK alarm pompa: murah (tanpa HTTP bila tak ada alarm), jadi tiap putaran.
  cekAckAlarmDariWeb();
  cekRainCalDariWeb();
  static uint8_t giliran = 0;
  switch (giliran++ % 4) {
  case 0:
    // Wizard kalibrasi hardware TSS. Selalu dipanggil: perintah faktor sensor
    // (baca/tulis/uji) diizinkan; two-point lama ditolak selama flag mati.
    cekPerintahKalibrasiTssHwDariWeb();
    break;
  case 1:
    cekPerintahKalibrasiPhDariWeb();
    break;
  case 2:
    cekPerintahModbusDariWeb();
    break;
  default:
    cekKalibrasiTSSDariWeb();
    cekJadwalOtomatisDariWeb();
    cekMinAirDariWeb();
    cekPerintahOtaDariWeb();
    break;
  }
  // 2. Jalankan State Machine -- dibagi per lane sesuai
  //    state_machine.workflow.json
  if (stateInisialisasi(state)) {
    handleInisialisasi();
  } else if (state == STATE_AUTO_TUNGGU_KOSONG) {
    handleKurasOtomatis();
  } else if (modeOtomatis) {
    handleModeOtomatis();
  } else {
    handleModeManual();
  }
  cobaKirimUlangBuffer();
}

static void taskKontrol(void *) {
  for (;;) {
    langkahKontrol();
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

// ---------------- Jaga pompa saat mengisi chamber ----------------
// Task kontrol bisa tertahan belasan detik oleh HTTP yang timeout (sinyal jelek),
// jadi float switch & batas waktu pompa juga dijaga di sini.
static void taskJagaPompa(void *) {
  unsigned long penuhSejak = 0;
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(100));
    if (state != STATE_AUTO_ISI_CHAMBER || !pumpState) {
      penuhSejak = 0;
      continue;
    }
    if (!bacaFloatSwitch())
      penuhSejak = 0;
    else if (penuhSejak == 0)
      penuhSejak = millis();
    if (penuhSejak != 0 && millis() - penuhSejak >= FLOAT_DEBOUNCE_MS) {
      pompaDihentikanPenuh = true;
      pompaOff();
    } else if (millis() - timerIsiChamberMulai >= pompaMaksMs) {
      riwayatPompaWaktuHabis();
      pompaOff(); // alarm dipasang task kontrol
    }
  }
}

// ---------------- Serial Monitor ----------------
// Perintah Serial (kalibrasi pH, dump register, uji TSS) memakai bus Modbus,
// jadi dieksekusi sambil memegang mutex supaya tidak tabrakan dengan task
// logging / siklus otomatis.
static void taskSerial(void *) {
  for (;;) {
    if (Serial.available()) {
      char command = Serial.read();
      if (command == '\r' || command == '\n' || command == ' ')
        continue;
      // Pantau radar tidak memakai bus Modbus: jangan tahan mutex selama dipantau.
      if (command == 'W' || command == 'w') {
        pantauRadarSerial();
        continue;
      }
      if (!kunciModbus(30000)) {
        Serial.println(F("[SERIAL] Bus Modbus sibuk, coba lagi."));
        continue;
      }
      prosesPerintahSerial(command);
      lepasModbus();
    }
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

// ---------------- Pembacaan sensor di MODE MANUAL ----------------
// Mode manual TIDAK membaca sensor terus-menerus (hemat kuota GSM & umur sensor). pH, TSS, dan
// level (radar) dibaca & disimpan ke riwayat SEKALI tiap operator menekan BACA SENSOR di dashboard
// (bacaSensorDiminta, ModeManual.cpp); selain itu angka di dashboard diam. Selama dashboard di
// halaman KALIBRASI, TSS tetap dibaca berkala TANPA disimpan: hanya memperbarui tss_raw di
// heartbeat, yang disampel wizard kalibrasi TSS.
// Berjalan di task FreeRTOS sendiri (core 0) supaya pembacaan sensor yang lambat/timeout (Modbus)
// dan HTTPS TIDAK menahan polling command pompa di loop() utama. Di mode otomatis task ini diam
// (pembacaan ditangani state machine).
// Interval berkala (kalibrasi): WiFi 15 dtk; lewat GSM 30 dtk.
static unsigned long intervalLogManualMs() { return intervalJalur(15000, 30000, 30000); }

static void taskLoggingManual(void *) {
  unsigned long berkalaBerikut = 0; // millis(); baca berkala berikutnya (hanya saat kalibrasi)
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(500)); // hanya memeriksa penanda lokal, tanpa request jaringan
    if (modeOtomatis || !internetSiap())
      continue;
    const bool diminta = bacaSensorDiminta;
    const bool berkala =
        kalibrasiAktifSekarang() && (long)(millis() - berkalaBerikut) >= 0;
    if (!diminta && !berkala)
      continue;
    bacaSensorDiminta = false;
    berkalaBerikut = millis() + intervalLogManualMs();

    HasilPH hasil;
    hasil.valid = false;
    float tssRaw = 0.0f, tss = 0.0f;
    if (xSemaphoreTake(modbusMutex, pdMS_TO_TICKS(30000)) != pdTRUE)
      continue;
    if (!diminta) {
      bacaRataRataTSS(3, &tssRaw); // memperbarui tssRawTerakhir saja; tidak disimpan
      xSemaphoreGive(modbusMutex);
      continue;
    }
    hasil = bacaProsesPH();
    tss = bacaRataRataTSS(3, &tssRaw);
    xSemaphoreGive(modbusMutex);

    // Kedua sensor diam -> jangan kirim angka 0 palsu ke dashboard.
    if (!hasil.valid && tssRaw == 0.0f) {
      Serial.println(F("[LOG] Sensor pH & TSS tidak menjawab -- data tidak "
                       "dikirim."));
      continue;
    }
    // kirimDataKeAPI juga membaca radar dan mengirim level air dalam baris yang sama.
    bool ok = kirimDataKeAPI(hasil, tss);
    Serial.printf("[LOG] pH=%s TSS=%.2f -> %s\n",
                  hasil.valid ? String(hasil.ph, 2).c_str() : "n/a", tss,
                  ok ? "terkirim" : "GAGAL kirim");
  }
}

// Mode otomatis: kirim level air ke "Hydrosense table" (baris level-only) tiap 10 menit,
// terpisah dari siklus pH/TSS (radar hanya syarat siklus, bukan monitoring rapat).
static void taskKirimLevel(void *) {
  unsigned long slotTerkirim = 0;
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(10000));
    // Mode manual: level (radar) hanya dibaca saat BACA SENSOR ditekan (ikut baris pH/TSS).
    // Offline: tetap dibaca bila bisa disimpan di SD.
    if (!modeDiketahui || !modeOtomatis || slotKirimBerkala() == slotTerkirim ||
        (!internetSiap() && !sdQueueSiap()))
      continue;
    slotTerkirim = slotKirimBerkala();
    float levelPercent = 0.0, distanceCm = 0.0, currentMa = 0.0;
    readTankSensor(levelPercent, distanceCm, currentMa);
    if (!levelSensorValid()) { // radar putus: jangan kirim level palsu
      Serial.printf("[LEVEL] Radar tidak terbaca (%.2f mA) -- level tidak dikirim\n",
                    levelArusMentahMa());
      continue;
    }
    if (!kirimLevelKeAPI(levelPercent, distanceCm))
      Serial.println(F("[LEVEL] Level tidak terkirim dan tidak tersimpan"));
  }
}

// Denyut alat tiap 5 detik (mode, fase, countdown siklus berikutnya).
// WiFi 5 dtk; lewat GSM 10 dtk saat dashboard dibuka (balasan heartbeat membawa pesan dari
// dashboard, jadi dipercepat selama dibuka) dan 30 dtk saat tidak dipakai. Dashboard menganggap
// alat offline setelah 90 dtk tanpa sinyal (3x interval terpanjang).
static void taskHeartbeat(void *) {
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(intervalJalur(5000, 10000, 30000)));
    riwayatPompaKirim(); // offline: dipindah ke antrean SD
    if (!internetSiap())
      continue;
    if (!modeOtomatis) {
      kirimHeartbeatKeSupabase("manual", "manual", -1, pumpState,
                               valveTerbuka(), bacaFloatSwitch());
      continue;
    }
    long sisa = 0;
    const char *fase = "menunggu";
    bool siklusJalan = state != STATE_AUTO_BACA_LEVEL &&
                       state != STATE_A_CEK_STOP && state != STATE_A_BACA_MODE;
    if (siklusJalan) {
      switch (state) {
      case STATE_AUTO_ISI_CHAMBER:
        fase = "siklus: pompa mengisi";
        break;
      case STATE_AUTO_STABILISASI:
        fase = "siklus: menunggu stabil";
        break;
      case STATE_AUTO_BACA_KUALITAS:
      case STATE_AUTO_VALIDASI:
        fase = "siklus: membaca sensor";
        break;
      default:
        fase = "siklus: valve membuang";
        break;
      }
      sisa = -1; // jeda baru dihitung setelah siklus selesai
    } else if (jadwalJamAktif()) {
      sisa = jadwalSisaDetik();
    } else if (!siklusPertama) {
      unsigned long lewat = millis() - waktuSiklusMulai;
      sisa = lewat >= jedaSiklusMs ? 0 : (long)((jedaSiklusMs - lewat) / 1000UL);
    }
    // Siklus ditolak gerbang air kolam: kabarkan alasannya ke dashboard lewat kolom fase.
    if (!siklusJalan && kolamDitolak())
      fase = kolamStatusTeks();
    if (!siklusJalan && kolamAlarmAktif())
      fase = kolamAlarmTeks();
    kirimHeartbeatKeSupabase("otomatis", fase, sisa, pumpState, valveTerbuka(),
                             bacaFloatSwitch());
  }
}

void mulaiSemuaTask() {
  modbusMutex = xSemaphoreCreateMutex();
  riwayatPompaMulai();
  sdQueueMulai(); // antrean data offline di SD card
  rainMulai();    // rain gauge tipping bucket (GPIO4)
  gsmMulai();     // modem SIM7600: data seluler (no-op bila PAKAI_GSM 0)
  xTaskCreatePinnedToCore(taskKontrol, "kontrol", 16384, nullptr, 3, nullptr,
                          1);
  xTaskCreatePinnedToCore(taskJagaPompa, "jagaPompa", 4096, nullptr, 4, nullptr,
                          1);
  xTaskCreatePinnedToCore(taskSerial, "serial", 16384, nullptr, 2, nullptr, 1);
  xTaskCreatePinnedToCore(taskLoggingManual, "logManual", 16384, nullptr, 1,
                          nullptr, 0);
  xTaskCreatePinnedToCore(taskKirimLevel, "kirimLevel", 8192, nullptr, 1,
                          nullptr, 0);
  xTaskCreatePinnedToCore(taskHeartbeat, "heartbeat", 8192, nullptr, 1,
                          nullptr, 0);
  mulaiTaskOTA();
}
