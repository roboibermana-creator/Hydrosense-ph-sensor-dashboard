// Riwayat pompa (tabel pump_log, diisi alat tiap pompa selesai menyala). Pengganti current
// sensor: float switch saat pompa mati menunjukkan apakah air benar-benar sampai penuh.
import { supabase, DEVICE_ID, el } from "./core.js?v=20261208g";
import { batasRentang, onRentangBerubah, fmtTanggalJam } from "./range.js?v=20261208g";

const POLL_MS = 15000;
const MAKS_BARIS = 200;

const fmtDurasi = (d) => (d < 60 ? `${d} dtk` : `${Math.floor(d / 60)} mnt ${d % 60} dtk`);

function keterangan(r) {
  if (r.float_penuh) return ["ok", "Penuh"];
  if (r.waktu_habis) return ["alarm", "Waktu habis, tidak penuh: cek pompa/relay"];
  return ["warn", "Dihentikan sebelum penuh"];
}

async function load() {
  const isi = el("pumpLogBody");
  if (!isi) return;
  let q = supabase
    .from("pump_log")
    .select("selesai, durasi_detik, mode, float_penuh, waktu_habis")
    .eq("device_id", DEVICE_ID)
    .order("selesai", { ascending: false })
    .limit(MAKS_BARIS);
  const b = batasRentang();
  if (b) q = q.gte("selesai", new Date(b.dari).toISOString()).lte("selesai", new Date(b.sampai).toISOString());
  const { data, error } = await q;
  const kosong = (teks) => (isi.innerHTML = `<tr><td colspan="5" class="pl-kosong">${teks}</td></tr>`);
  if (error)
    return kosong(
      /pump_log/.test(error.message)
        ? "Tabel riwayat belum ada: jalankan migrasi 0018 di Supabase."
        : "Gagal memuat riwayat pompa.",
    );
  if (!data.length) return kosong("Belum ada riwayat pompa pada rentang ini.");
  isi.innerHTML = data
    .map((r) => {
      const mati = Date.parse(r.selesai);
      const [st, teks] = keterangan(r);
      return (
        `<tr><td>${fmtTanggalJam(mati - r.durasi_detik * 1000)}</td>` +
        `<td>${fmtDurasi(r.durasi_detik)}</td>` +
        `<td>${r.mode === "otomatis" ? "Otomatis" : "Manual"}</td>` +
        `<td><b>${r.float_penuh ? 1 : 0}</b></td>` +
        `<td><span class="hmi-pill ${st}">${teks}</span></td></tr>`
      );
    })
    .join("");
}

export function initPumpLog() {
  if (!el("pumpLogBody")) return;
  load();
  setInterval(load, POLL_MS);
  onRentangBerubah(load);
}
