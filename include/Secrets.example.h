// Salin file ini menjadi Secrets.h (tidak ikut git) lalu isi nilainya.
#pragma once
#define WIFI_SSID "isi-ssid-wifi"
#define WIFI_PASSWORD "isi-password-wifi"
// Opsional: WiFi cadangan
#define WIFI_SSID2 "isi-ssid-cadangan"
#define WIFI_PASSWORD2 "isi-password-cadangan"
#define OTA_PASSWORD "isi-password-ota" // harus sama dengan --auth di platformio.ini env:ota
