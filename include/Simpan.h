#pragma once
// Setelan yang dibutuhkan untuk tetap bersiklus tanpa jaringan, disimpan di NVS:
// mode terakhir, jadwal, dan faktor kalibrasi TSS.

void setelanMuat();              // sekali di setup(), sebelum task jalan
void setelanSimpanBilaBerubah(); // dipanggil task kontrol; menulis hanya bila berubah
