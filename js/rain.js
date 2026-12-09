// Kartu curah hujan (kolom rain_* di tabel 'Hydrosense table').
import { supabase, numeric, parseTimestamp } from "./core.js?v=20261209c";
import { hmiSetKpi, jamData } from "./dashboard.js?v=20261209c";


// ---------------- Rain gauge (kolom rain_* di "Hydrosense table") ----------------
// Kategori BMKG. Kalau tabel belum ada / kosong, kartu menampilkan "Belum terpasang"
// tanpa mengganggu bagian lain.
//  Per jam (mm/jam): <1 gerimis, 1-5 ringan, 5-10 sedang, 10-20 lebat, >20 sangat lebat
//    (BMKG tidak mendefinisikan "ekstrem" untuk skala per jam).
//  Per hari (mm/24 jam): <5 gerimis, 5-20 ringan, 20-50 sedang, 50-100 lebat,
//    100-150 sangat lebat, >150 ekstrem.
const RAIN_TABLE = "Hydrosense table";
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
async function refreshRain() {
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  try {
    const { data, error } = await supabase
      .from(RAIN_TABLE)
      .select("timestamp, rain_mm_per_hour, rain_mm_today")
      .not("rain_mm_per_hour", "is", null)
      .order("timestamp", { ascending: false })
      .limit(1);
    if (error) throw error;
    const row = data && data[0];
    const ms = parseTimestamp(row?.timestamp);
    const fresh = ms !== null && Date.now() - ms < 15 * 60000;
    const mm = numeric(row?.rain_mm_per_hour);
    if (!row || mm === null) throw new Error("kosong");
    const [st, txt] = fresh ? rainKategori(mm) : ["offline", "DATA LAMA"];
    hmiSetKpi("kpiRain", "rainPill", st, txt);
    set("rainNow", mm.toFixed(1));
    const hari = numeric(row.rain_mm_today) ?? 0;
    set("rainToday", hari.toFixed(1));
    set("rainCatToday", rainKategoriHari(hari)[1]);
    set("rainStatusText", fresh ? "Online" : "Tidak update");
    set("rainLastUpdate", jamData(row.timestamp));
    document.getElementById("rainFill").style.width = Math.min(100, (mm / 20) * 100) + "%";
  } catch (e) {
    hmiSetKpi("kpiRain", "rainPill", "offline", "NO DATA");
    set("rainNow", "-");
    set("rainToday", "-");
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
