// Halaman Rain Gauge: intensitas & akumulasi hujan, ringkasan, dan grafik riwayat.
// Data: kolom rain_* di tabel 'Hydrosense table' (baris yang rain_mm_per_hour-nya terisi).
import { supabase, el, numeric, parseTimestamp, formatTime } from "./core.js?v=20261210b";
import { drawSeries } from "./chart.js?v=20261210b";
import { setelan } from "./batas.js?v=20261210b";
import { rainKategori, rainKategoriHari, saringSlot, hujanTersaring, alatHidup } from "./rain.js?v=20261210b";
import { batasRentang, onRentangBerubah, ambilSemua, ringkas } from "./range.js?v=20261210b";

const LIMIT = 120;
const FRESH_MS = 15 * 60000; // sensor dianggap online kalau data < 15 menit
let rows = [];
let alatOnline = false; // denyut alat (tabel devices) masih segar?
let tersaring = null; // { hari, jam } dari slot 10 menit yang sudah disaring // [{ t, mmHour, mm10, today }] urut waktu naik

const set = (id, text) => {
  const e = el(id);
  if (e) e.textContent = text;
};

function paintChart() {
  const canvas = el("rainChart");
  if (!canvas || !canvas.offsetParent) return; // halaman sedang disembunyikan
  drawSeries(
    canvas,
    rows.filter((r) => r.mm10 !== null).map((r) => ({ t: r.t, v: r.mm10 })), // hujan per selang kiriman (3 menit)
    { decimals: 2, unit: " mm", yMin: setelan("rain").yMin, yMax: setelan("rain").yMax },
  );
}

// Panel utama = akumulasi harian (kategori 24 jam) dan intensitas per jam; ringkasan memuat
// hujan 3 menit terakhir, maks, dan rata-rata. Grafik menggambar per slot kiriman (3 menit).
function render() {
  const last = rows[rows.length - 1];
  const data = rows.filter((r) => r.mm10 !== null); // baris yang punya nilai per slot
  if (!last) {
    ["rainNowP", "rainTodayP", "rainMaxP", "rainAvgP", "rain10P"].forEach((id) => set(id, "-"));
    set("rainCatP", "-");
    set("rainCatTodayP", "-");
    set("rainLiveP", "NO DATA");
    set("rainUpdP", "--:--:--");
    set("rainOnlineP", "Belum ada data");
    set("rainCountP", "0");
    paintChart();
    return;
  }
  // Data hujan segar, ATAU alat masih berdenyut (tidak ada baris baru = tidak hujan / belum kirim).
  const barisSegar = Date.now() - last.t < FRESH_MS;
  const fresh = barisSegar || alatOnline;
  const hari = tersaring ? tersaring.hari : (last.today ?? 0);
  const mmJam = tersaring ? tersaring.jam : last.mmHour;
  const [, kategori] = rainKategori(mmJam);
  set("rainTodayP", hari.toFixed(1));
  set("rainCatTodayP", fresh ? rainKategoriHari(hari)[1] : "DATA LAMA");
  set("rainNowP", mmJam.toFixed(1));
  set("rainCatP", fresh ? kategori : "DATA LAMA");
  set("rainLiveP", fresh ? "LIVE" : "OFFLINE");
  set("rainUpdP", formatTime(last.t));
  set("rainOnlineP", barisSegar ? "Online" : alatOnline ? "Online, tidak hujan" : "Tidak update");
  const mm10Terakhir = data.length ? data[data.length - 1].mm10 : null;
  const mm10Tampil = barisSegar ? mm10Terakhir : alatOnline ? 0 : mm10Terakhir;
  set("rain10P", mm10Tampil === null ? "-" : `${mm10Tampil.toFixed(2)} mm`);
  if (!data.length) {
    set("rainMaxP", "-");
    set("rainAvgP", "-");
    set("rainCountP", "0");
    paintChart();
    return;
  }
  const vals = data.map((r) => r.mm10);
  set("rainMaxP", `${Math.max(...vals).toFixed(2)} mm`);
  set("rainAvgP", `${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)} mm`);
  set("rainCountP", String(vals.length));
  paintChart();
}

async function load() {
  const buat = () =>
    supabase
      .from("Hydrosense table")
      .select("timestamp, rain_mm_10min, rain_mm_per_hour, rain_mm_today")
      .not("rain_mm_per_hour", "is", null);
  const batas = batasRentang();
  let data;
  try {
    if (batas) data = ringkas(await ambilSemua(buat, "timestamp", batas));
    else {
      const hasil = await buat().order("timestamp", { ascending: false }).limit(LIMIT);
      if (hasil.error) throw hasil.error;
      data = hasil.data.reverse();
    }
  } catch (error) {
    console.error("Gagal baca data hujan:", error.message);
    return;
  }
  rows = (data || [])
    .map((r) => ({
      t: parseTimestamp(r.timestamp),
      mmHour: numeric(r.rain_mm_per_hour),
      mm10: saringSlot(numeric(r.rain_mm_10min)),
      today: numeric(r.rain_mm_today),
    }))
    .filter((r) => r.t !== null && r.mmHour !== null);
  try {
    tersaring = await hujanTersaring();
  } catch (e) {
    tersaring = null;
  }
  try {
    alatOnline = await alatHidup();
  } catch (e) {
    alatOnline = false;
  }
  render();
}

export function initRainPage() {
  if (!el("page-rain-gauge")) return;
  load();
  setInterval(load, 30000);
  onRentangBerubah(load);
  // Canvas hanya punya ukuran saat halamannya tampil: gambar ulang setelah pindah halaman / resize.
  window.addEventListener("hs:halaman", paintChart);
  window.addEventListener("resize", paintChart);
}
