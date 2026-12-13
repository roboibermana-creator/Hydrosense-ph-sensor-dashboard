// Kartu curah hujan (kolom rain_* di tabel 'Hydrosense table').
import { supabase, numeric, parseTimestamp, saringSlot, RAIN_MIN_KETUKAN, state, DEVICE_ID } from "./core.js?v=20261210b";
import { alatSegar } from "./alat-status.js?v=20261210b";
import { hmiSetKpi, jamData } from "./dashboard.js?v=20261210b";


// ---------------- Rain gauge (kolom rain_* di "Hydrosense table") ----------------
// Kategori BMKG. Kalau tabel belum ada / kosong, kartu menampilkan "Belum terpasang"
// tanpa mengganggu bagian lain.
//  Per jam (mm/jam): <1 gerimis, 1-5 ringan, 5-10 sedang, 10-20 lebat, >20 sangat lebat
//    (BMKG tidak mendefinisikan "ekstrem" untuk skala per jam).
//  Per hari (mm/24 jam): <5 gerimis, 5-20 ringan, 20-50 sedang, 50-100 lebat,
//    100-150 sangat lebat, >150 ekstrem.
const RAIN_TABLE = "Hydrosense table";

// Saringan angin/gangguan kini dijalankan di alat (lihat core.js); saringSlot hanya meneruskan.
export { saringSlot, RAIN_MIN_KETUKAN };
// Akumulasi hari ini (sejak 00:00 WITA) & 60 menit terakhir dari slot kiriman (3 menit).
export async function hujanTersaring() {
  const WITA = 8 * 3600000;
  const awalHari = Math.floor((Date.now() + WITA) / 86400000) * 86400000 - WITA;
  const { data, error } = await supabase
    .from(RAIN_TABLE)
    .select("timestamp, rain_mm_10min")
    .not("rain_mm_per_hour", "is", null)
    .not("rain_mm_10min", "is", null)
    .gte("timestamp", new Date(awalHari).toISOString())
    .order("timestamp", { ascending: true })
    .limit(1000);
  if (error) throw error;
  let hari = 0;
  let jam = 0;
  for (const r of data || []) {
    const mm = saringSlot(numeric(r.rain_mm_10min)) ?? 0;
    const t = parseTimestamp(r.timestamp);
    hari += mm;
    if (t !== null && Date.now() - t < 3600000) jam += mm;
  }
  return { hari, jam };
}
export function rainKategori(mm) {
  if (mm <= 0) return ["ok", "TIDAK HUJAN"];
  if (mm < 1) return ["ok", "GERIMIS"];
  if (mm < 5) return ["info", "RINGAN"];
  if (mm < 10) return ["warn", "SEDANG"];
  if (mm < 20) return ["alarm", "LEBAT"];
  return ["alarm", "SANGAT LEBAT"];
}
export function rainKategoriHari(mm) {
  if (mm <= 0) return ["ok", "TIDAK HUJAN"];
  if (mm < 5) return ["ok", "GERIMIS"];
  if (mm < 20) return ["info", "RINGAN"];
  if (mm < 50) return ["warn", "SEDANG"];
  if (mm < 100) return ["alarm", "LEBAT"];
  if (mm < 150) return ["alarm", "SANGAT LEBAT"];
  return ["alarm", "EKSTREM"];
}
// Alat masih hidup? Pakai denyut dari countdown.js bila ada, kalau tidak (mis. halaman tamu)
// baca langsung heartbeat_at di tabel devices.
export async function alatHidup() {
  if (state.hb && Number.isFinite(state.hb.hbMs)) return alatSegar(new Date(state.hb.hbMs).toISOString());
  const { data, error } = await supabase
    .from("devices")
    .select("heartbeat_at")
    .eq("project", "hydrosense")
    .eq("name", DEVICE_ID)
    .maybeSingle();
  return !error && !!data && alatSegar(data.heartbeat_at);
}
async function refreshRain() {
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  try {
    const { data, error } = await supabase
      .from(RAIN_TABLE)
      .select("timestamp, rain_mm_10min, rain_mm_per_hour, rain_mm_today")
      .not("rain_mm_per_hour", "is", null)
      .order("timestamp", { ascending: false })
      .limit(1);
    if (error) throw error;
    const row = data && data[0];
    const ms = parseTimestamp(row?.timestamp);
    // Alat hanya mengirim baris hujan bila ada ketukan terkonfirmasi. Jadi "tidak ada baris
    // baru" bisa berarti tidak hujan. Bedakan dari alat mati lewat denyut tabel devices.
    const barisSegar = ms !== null && Date.now() - ms < 15 * 60000;
    let alatOnline = false;
    if (!barisSegar) {
      try {
        alatOnline = await alatHidup();
      } catch (e) {
        alatOnline = false;
      }
    }
    const fresh = barisSegar || alatOnline;
    const mm = numeric(row?.rain_mm_per_hour);
    if (!row || mm === null) throw new Error("kosong");
    // Angka utama = akumulasi harian (kategori BMKG 24 jam di pil). Di bawahnya hujan per
    // 3 menit dan intensitas per jam (jendela 60 menit alat), semuanya dari baris terakhir.
    let hari = numeric(row.rain_mm_today) ?? 0;
    let mmJam = mm;
    const mm10 = barisSegar ? saringSlot(numeric(row.rain_mm_10min)) : alatOnline ? 0 : null;
    try {
      const t = await hujanTersaring(); // akumulasi tanpa slot ber-ketukan sedikit
      hari = t.hari;
      mmJam = t.jam;
    } catch (e) {
      console.warn("Saringan hujan gagal, pakai angka alat:", e.message);
    }
    const [st, txt] = fresh ? rainKategoriHari(hari) : ["offline", "DATA LAMA"];
    hmiSetKpi("kpiRain", "rainPill", st, txt);
    set("rainToday", hari.toFixed(1));
    set("rain10", mm10 === null ? "-" : mm10.toFixed(2));
    set("rainNow", mmJam.toFixed(1));
    set("rainStatusText", barisSegar ? "Online" : alatOnline ? "Online, tidak hujan" : "Tidak update");
    set("rainLastUpdate", jamData(row.timestamp));
    document.getElementById("rainFill").style.width = Math.min(100, hari) + "%"; // skala 0-100 mm/hari
  } catch (e) {
    hmiSetKpi("kpiRain", "rainPill", "offline", "NO DATA");
    set("rainNow", "-");
    set("rainToday", "-");
    set("rain10", "-");
    set("rainNow", "-");
    set("rainStatusText", "Belum ada");
  }
}
refreshRain();
setInterval(refreshRain, 30000);

document.querySelectorAll(".hmi-kpi.is-link").forEach((card) =>
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      card.click();
    }
  }),
);
