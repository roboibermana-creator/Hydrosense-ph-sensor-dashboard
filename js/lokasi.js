// Kartu "Lokasi Alat": teks yang diketik operator (devices.lokasi_teks). Tidak memakai GPS.
// Tamu hanya membaca. Dimuat untuk peran tamu/operator.
import { supabase, DEVICE_ID, el } from "./core.js?v=20261208f";

const POLL_MS = 60000;
const BELUM_ADA = "Lokasi belum diisi.";

const alat = (q) => q.eq("project", "hydrosense").eq("name", DEVICE_ID);

async function poll() {
  const teks = el("lokasiTeks");
  if (!teks) return;
  const { data, error } = await alat(supabase.from("devices").select("lokasi_teks")).maybeSingle();
  if (error) {
    teks.textContent = /lokasi_teks/.test(error.message)
      ? "Kolom lokasi belum ada: jalankan migrasi 0018 di Supabase."
      : "Gagal memuat lokasi.";
    return;
  }
  const isi = data?.lokasi_teks || "";
  teks.textContent = isi || BELUM_ADA;
  const input = el("lokasiInput");
  // Jangan menimpa teks yang sedang diketik.
  if (input && document.activeElement !== input && !input.dataset.diubah) input.value = isi;
}

async function simpan() {
  const input = el("lokasiInput");
  const status = el("lokasiStatus");
  const tombol = el("lokasiSimpan");
  tombol.disabled = true;
  try {
    const { data, error } = await alat(
      supabase.from("devices").update({ lokasi_teks: input.value.trim() || null }),
    ).select("name");
    if (error) throw error;
    if (!data?.length) throw new Error("baris alat tidak ditemukan");
    delete input.dataset.diubah;
    status.textContent = "Tersimpan.";
    await poll();
  } catch (e) {
    status.textContent = "Gagal menyimpan: " + e.message;
  } finally {
    tombol.disabled = false;
  }
}

export function initLokasi() {
  el("lokasiSimpan")?.addEventListener("click", simpan);
  el("lokasiInput")?.addEventListener("input", (e) => (e.target.dataset.diubah = "1"));
  poll();
  setInterval(poll, POLL_MS);
}
