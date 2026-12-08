// Lane "Inisialisasi" (state_machine.workflow.json):
//   Boot -> Cek Koneksi -> Cek Stop -> Mode? -> (Otomatis | Manual | Stopped)
#include "App.h"
#include "Logika.h"

static bool wifiSudahDilaporkan =
    false; // supaya "WiFi tersambung!" cuma dicetak sekali

void kalibrasiAwal() {
  // Kalibrasi awal jika perlu
}

bool stateInisialisasi(SystemState s) {
  switch (s) {
  case STATE_INIT:
  case STATE_CEK_KONEKSI:
  case STATE_A_CEK_STOP:
  case STATE_A_BACA_MODE:
  case STATE_STOPPED:
    return true;
  default:
    return false;
  }
}

void handleInisialisasi() {
  switch (state) {
  case STATE_INIT:
    kalibrasiAwal();
#if PAKAI_WIFI
    jaringanMulai(); // kebijakan: GSM jalur utama, WiFi hanya diminta/cadangan (Network.cpp)
#endif
#if PAKAI_WIFI || PAKAI_GSM
    state = STATE_CEK_KONEKSI;
#else
    Serial.println(F("[WIFI] DIMATIKAN (PAKAI_WIFI 0, PAKAI_GSM 0): node tanpa internet."));
    state = STATE_A_CEK_STOP;
#endif
    break;
  case STATE_CEK_KONEKSI:
    // Boot tanpa jaringan dengan mode terakhir otomatis: setelah 2 menit jalankan jadwal.
    if (lanjutTanpaJaringan(modeDiketahui, modeOtomatis) && millis() >= 120000UL) {
      Serial.println(F("[MODE] Belum online -> jalankan jadwal otomatis tersimpan."));
      state = STATE_A_CEK_STOP;
      break;
    }
    // Throttle: jangan panggil supabaseSiap() (HTTP request) tiap iterasi
    // loop(), cukup tiap INTERVAL_RETRY_WIFI_MS -- supaya loop() tetap
    // responsif membaca command Serial selagi menunggu koneksi.
    if (millis() - timerRetryWifiTerakhir >= INTERVAL_RETRY_WIFI_MS) {
      timerRetryWifiTerakhir = millis();
      if (!internetSiap()) {
#if PAKAI_WIFI && !PAKAI_GSM
        // JANGAN panggil connectWiFi() di sini: WiFi.begin() tiap 3 dtk
        // memotong proses auth yang sedang berjalan (hotspot butuh >3 dtk)
        // sehingga tidak pernah tersambung. Retry ditangani watchdog
        // (Network.cpp, backoff 10-60 dtk) + auto-reconnect.
        Serial.printf("[WIFI] Belum tersambung (status=%d), menunggu...\n",
                      (int)WiFi.status());
#else
        Serial.printf("[GSM] Menunggu data seluler: %s\n", gsmStatusTeks());
#endif
      } else if (!wifiSudahDilaporkan) {
        if (wifiTersambung()) {
          Serial.print("[WIFI] Tersambung! IP: ");
          Serial.println(WiFi.localIP());
        } else {
          Serial.printf("[GSM] Data seluler siap (sinyal %d dBm)\n", gsmRssiDbm());
        }
        wifiSudahDilaporkan = true;
      } else if (supabaseSiap()) {
        digitalWrite(PIN_LED_ERROR, LOW);
        // Paksa ambil faktor kalibrasi TSS sekarang (bukan nunggu throttle 5
        // menit) supaya begitu online, kalibrasi terbaru dari web langsung
        // dipakai.
        timerCekKalibrasiTssTerakhir = 0;
        state = STATE_A_CEK_STOP;
      } else {
        tampilkanError("Internet tersambung tapi Supabase belum siap");
      }
    }
    break;
  case STATE_A_CEK_STOP:
    state = permintaanBerhenti() ? STATE_STOPPED : STATE_A_BACA_MODE;
    break;
  case STATE_A_BACA_MODE: {
#if !PAKAI_WIFI && !PAKAI_GSM
    // Tanpa internet mode tidak bisa dibaca dari Supabase. Boot selalu MANUAL
    // (aman, pompa/valve diam).
    static bool bootAwal = true;
    if (bootAwal) {
      bootAwal = false;
      modeOtomatis = false;
    }
    state = modeOtomatis ? STATE_AUTO_BACA_LEVEL : STATE_M_BACA_PERINTAH;
    break;
#endif
    // Satu fetch dipakai buat dua hal (cek mode DAN, kalau manual,
    // langsung eksekusi command-nya) -- sebelumnya ini 2 HTTP request
    // terpisah balapan minta data yang sama, buang-buang waktu TLS handshake.
#if FORCE_MODE_MANUAL
    modeOtomatis = false; // dikunci manual (lihat Config.h)
    terimaKontrolAwal(bacaKontrolDariSupabase());
    state = STATE_M_BACA_PERINTAH;
#else
    // Setelah gagal baca, beri jeda 2 detik sebelum mencoba lagi.
    static unsigned long gagalBacaTerakhir = 0; // 0 = bacaan terakhir berhasil
    if (gagalBacaTerakhir != 0 && millis() - gagalBacaTerakhir < 2000UL)
      break;
    KontrolManual k = bacaKontrolDariSupabase();
    // Sebelum mode diketahui, bacaan "manual" bukan "keluar dari otomatis".
    AksiMode aksi = aksiBacaMode(k.ok, k.mode == "otomatis",
                                 modeDiketahui && modeOtomatis);
    if (aksi == AKSI_TAHAN) {
      // Jaringan putus: mode TIDAK diubah dan jadwal tidak direset. Bila terakhir
      // otomatis, siklus tetap jalan (data disimpan di SD); selain itu menunggu.
      bool lanjut = lanjutTanpaJaringan(modeDiketahui, modeOtomatis);
      static unsigned long logTerakhir = 0;
      if (gagalBacaTerakhir == 0 || millis() - logTerakhir > 30000UL) {
        logTerakhir = millis();
        Serial.println(lanjut ? F("[MODE] Web tidak terbaca -> jadwal otomatis tetap jalan.")
                              : F("[MODE] Web tidak terbaca -> menunggu, mode tidak diubah."));
      }
      gagalBacaTerakhir = millis() | 1UL;
      state = lanjut ? STATE_AUTO_BACA_LEVEL : STATE_A_CEK_STOP;
      break;
    }
    gagalBacaTerakhir = 0;
    modeDiketahui = true;
    modeOtomatis = aksi == AKSI_OTOMATIS;
    if (aksi == AKSI_KELUAR_OTOMATIS)
      keluarDariOtomatis(k.id);
    if (!modeOtomatis)
      terimaKontrolAwal(k); // eksekusi langsung, tanpa fetch ulang
    state = modeOtomatis ? STATE_AUTO_BACA_LEVEL : STATE_M_BACA_PERINTAH;
#endif
    break;
  }
  case STATE_STOPPED:
    pompaOff();
    valveTutup();
    break;
  default:
    break;
  }
}
