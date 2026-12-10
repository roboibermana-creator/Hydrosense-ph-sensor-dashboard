// Spanduk di Dashboard Utama, dibaca dari baris alat (devices), untuk semua peran:
//   - "Status Kolam": siklus otomatis ditolak karena air kering / sensor level rusak
//   - pompa sedang menyala
//   - peringatan pompa/relay bermasalah (fase berawalan "ALARM", diisi firmware saat batas waktu
//     pompa habis tetapi float switch tidak penuh)
import { supabase, DEVICE_ID, el } from "./core.js?v=20261210b";
import { alatSegar } from "./alat-status.js?v=20261210b";

const POLL_MS = 5000;

function tampil(st, teks) {
  const box = el("kolamStatus");
  const t = el("kolamTeks");
  if (!box || !t) return;
  box.dataset.st = st;
  t.textContent = teks;
}

function tampilPompa(nyala, alarm) {
  const p = el("pompaBanner");
  if (p) p.hidden = !nyala;
  const a = el("pompaAlarm");
  if (a) a.hidden = !alarm;
}

async function poll() {
  try {
    const { data, error } = await supabase
      .from("devices")
      .select("mode, fase, heartbeat_at, pompa_nyala")
      .eq("project", "hydrosense")
      .eq("name", DEVICE_ID)
      .maybeSingle();
    if (error || !data) return tampil("netral", "Menunggu data alat…");
    const segar = alatSegar(data.heartbeat_at);
    const fase = String(data.fase || "");
    // Alarm tetap ditampilkan walau alat lalu offline: harus dicek ke lokasi.
    const alarm = data.mode === "otomatis" && fase.startsWith("ALARM");
    tampilPompa(segar && data.pompa_nyala === true, alarm);
    if (!segar) return tampil("netral", "Alat offline — status kolam tidak diketahui");
    if (data.mode !== "otomatis")
      return tampil("netral", "Mode manual — pemeriksaan air kolam hanya berlaku di jadwal otomatis");
    if (alarm) return tampil("alarm", "Jadwal otomatis DIHENTIKAN karena peringatan pompa");
    if (fase.startsWith("air kolam kering"))
      return tampil("alarm", "AIR KOLAM KERING — jadwal otomatis ditolak sampai air naik");
    if (fase.startsWith("sensor level kolam"))
      return tampil("alarm", "SENSOR LEVEL KOLAM TIDAK TERBACA — jadwal otomatis ditolak");
    tampil("ok", "Air kolam cukup — jadwal otomatis berjalan normal");
  } catch (e) {
    console.error("Gagal baca status kolam:", e);
  }
}

// ACK alarm: operator sudah mengecek pompa/relay di lokasi. Kirim perintah alarm_ack; alat
// menghapus alarm dan jadwal otomatis jalan lagi (hilang dari spanduk saat heartbeat berikutnya).
async function kirimAck() {
  const btn = el("btnAckAlarm");
  if (!confirm("Konfirmasi: pompa/relay sudah dicek di lokasi dan aman? Jadwal otomatis akan jalan lagi.")) return;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "MENGIRIM…";
  }
  try {
    const { error } = await supabase.from("device_commands").insert({
      device_id: DEVICE_ID,
      type: "alarm_ack",
      status: "pending",
      perintah: "ack",
      params: {},
    });
    if (error) throw error;
    if (btn) btn.textContent = "MENUNGGU ALAT…";
    setTimeout(() => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "✓ ACK";
      }
      poll();
    }, 15000);
  } catch (e) {
    alert("Gagal mengirim ACK: " + (e.message || e));
    if (btn) {
      btn.disabled = false;
      btn.textContent = "✓ ACK";
    }
  }
}

export function initKolam() {
  el("btnAckAlarm")?.addEventListener("click", kirimAck);
  poll();
  setInterval(poll, POLL_MS);
}
