#pragma once
// Riwayat tiap kali pompa menyala -> tabel pump_log (migrasi 0018). Tanpa current
// sensor, float switch saat pompa mati jadi bukti pompa benar-benar menyedot.

void riwayatPompaMulai();       // sekali dari mulaiSemuaTask()
void riwayatPompaNyala();       // pompa berubah OFF -> ON (Pompa.cpp)
void riwayatPompaWaktuHabis();  // panggil SEBELUM pompaOff() saat batas waktu habis
void riwayatPompaMati(bool floatPenuh); // pompa berubah ON -> OFF (Pompa.cpp)
void riwayatPompaKirim();       // kirim antrean; dipanggil task heartbeat
