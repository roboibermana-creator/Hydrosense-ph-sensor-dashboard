// Kalibrasi rain gauge dari dashboard (tanpa Serial Monitor): perintah mulai | selesai | batal
// dikirim ke device_commands (type=rain_cal). Alat menghitung mm per ketukan dari volume yang
// dituang (rumus sama dengan perintah Serial B/E) lalu membalas lewat kolom status/pesan.
import { supabase, DEVICE_ID, el } from "./core.js?v=20261210a";

export function initRainCal() {
  if (!el("btnRainCalMulai")) return;
  const TOMBOL = ["btnRainCalMulai", "btnRainCalSelesai", "btnRainCalBatal", "btnRainNolkan"];

  function setLog(text, isError) {
    const box = el("rainCalLog");
    if (!box) return;
    box.textContent = "> " + text;
    box.style.color = isError ? "var(--orange)" : "";
  }
  function kunci(disabled) {
    TOMBOL.forEach((id) => {
      if (el(id)) el(id).disabled = disabled;
    });
  }

  async function kirim(perintah, params) {
    setLog(`Perintah ${perintah} terkirim, menunggu balasan alat...`, false);
    kunci(true);
    try {
      const { data, error } = await supabase
        .from("device_commands")
        .insert({ device_id: DEVICE_ID, type: "rain_cal", status: "pending", perintah, params })
        .select("id")
        .single();
      if (error) throw error;
      // GSM saat dashboard idle bisa sampai ~1 menit; WiFi beberapa detik.
      for (let i = 0; i < 80; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const { data: r, error: e2 } = await supabase
          .from("device_commands")
          .select("status, pesan")
          .eq("id", data.id)
          .maybeSingle();
        if (e2) return setLog("Gagal cek balasan: " + e2.message, true);
        if (r && r.status !== "pending") {
          setLog((r.status === "sukses" ? "OK: " : "GAGAL: ") + (r.pesan || ""), r.status !== "sukses");
          return;
        }
      }
      setLog("Timeout: alat belum membalas (offline atau sedang sibuk). Cek lagi nanti.", true);
    } catch (err) {
      setLog(
        /rain_cal|check constraint/.test(err.message)
          ? "Gagal: jalankan migrasi 0023 di Supabase dulu."
          : "Gagal kirim perintah: " + err.message,
        true,
      );
    } finally {
      kunci(false);
    }
  }

  el("btnRainCalMulai").addEventListener("click", () => kirim("mulai", {}));
  el("btnRainCalBatal").addEventListener("click", () => kirim("batal", {}));
  el("btnRainNolkan")?.addEventListener("click", () => {
    if (!confirm("Nolkan total hujan hari ini di alat? (Riwayat yang sudah tersimpan di database tidak ikut terhapus.)")) return;
    kirim("nolkan", {});
  });
  el("btnRainCalSelesai").addEventListener("click", () => {
    const v = Number(el("rainCalVolume").value);
    if (!(v >= 1 && v <= 5000)) return setLog("Isi volume air 1-5000 mL.", true);
    if (!confirm(`Selesai: volume ${v} mL. Alat menghitung dan MENYIMPAN mm per ketukan baru. Lanjut?`)) return;
    kirim("selesai", { volume_ml: v });
  });
}
