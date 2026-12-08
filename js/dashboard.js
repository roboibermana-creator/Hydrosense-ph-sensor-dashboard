// Dashboard Utama: ambil data sensor, kartu KPI, grafik, alarm, polling.
import { supabase, DEVICE_ID, numeric, parseTimestamp, formatTime, state } from "./core.js?v=20261208e";
import { registerHover, smoothPath } from "./chart.js?v=20261208e";
import {
  batasRentang, labelRentang, kunciRentang, onRentangBerubah, pasangPemilih,
  ambilSemua, ringkas, fmtTanggalJam,
} from "./range.js?v=20261208e";
import { setelan, muatSetelan, pasangEditorGrafik } from "./batas.js?v=20261208e";

// Rentang sumbu Y TETAP per metrik supaya kurva tidak "bergerigi" karena skala otomatis
// memperbesar fluktuasi kecil. Hanya melebar bila data benar-benar keluar dari rentang.
// bagi = jumlah garis bantu di grafik tren. Ubah angkanya di sini bila perlu. Hujan sengaja
// tetap otomatis (tidak ada batas atas yang wajar).
const SUMBU_TETAP = {
  ph: { lo: 0, hi: 10, bagi: 5 }, // 0, 2, 4, 6, 8, 10
  tss: { lo: 0, hi: 5000, bagi: 5 }, // 0, 1000, ... 5000 (garis baku mutu 200 ada di dekat dasar)
  wl: { lo: 0, hi: 100, bagi: 4 },
  temp: { lo: 0, hi: 50, bagi: 5 }, // hanya dipakai tab "Semua"
};
// Radar hanya syarat siklus: yang ditampilkan tinggi air (cm) = tinggi kolam - jarak radar.
// Alat mengirim persen terhadap tinggi kolam (devices.max_air_cm), jadi cm = persen x tinggi.
const kolam = { max: 500, min: 20 };

const SUMBU_PER_KANVAS = { "#teleChart": "ph", "#tssChart": "tss", "#wlChart": "wl" };

async function getLatestSensorData() {
  const { data, error } = await supabase
    .from("Hydrosense table")
    .select(
      "id, timestamp, ph, probe_mv, ntu, tss, water_temperature, water_level",
    )
    .not("tss", "is", null) // tabel ini juga berisi baris level & hujan
    .order("timestamp", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Supabase latest error: ${error.message}`);
  return data;
}

const TABEL = "Hydrosense table";

// Riwayat rentang waktu diambil ulang paling sering tiap 60 detik (bisa ribuan baris).
const simpanan = new Map();
async function riwayat(nama, kolom, penanda) {
  const buat = () => supabase.from(TABEL).select(kolom).not(penanda, "is", null);
  const batas = batasRentang();
  if (!batas) {
    // Terbaru: 120 pembacaan TERAKHIR tanpa melihat jam (tetap tampil walau alat offline).
    const { data, error } = await buat().order("timestamp", { ascending: false }).limit(120);
    if (error) throw new Error(`Supabase ${nama} error: ${error.message}`);
    return (data || []).reverse();
  }
  const kunci = kunciRentang();
  const lama = simpanan.get(nama);
  if (lama && lama.kunci === kunci && Date.now() - lama.waktu < 60000) return lama.baris;
  const baris = ringkas(await ambilSemua(buat, "timestamp", batas));
  simpanan.set(nama, { kunci, waktu: Date.now(), baris });
  return baris;
}

const keCm = (persen) => {
  const p = numeric(persen);
  return p === null ? null : (p / 100) * kolam.max;
};

const getSensorHistory = () =>
  riwayat("sensor", "timestamp, ph, tss, water_temperature, water_level", "tss");

// Tinggi air dari semua baris yang membawa level (baris sensor maupun baris level-only).
async function getLevelHistory() {
  const baris = await riwayat("level", "timestamp, water_level", "water_level");
  return baris.map((r) => ({ timestamp: r.timestamp, wl: keCm(r.water_level) }));
}

// Akumulasi hujan hari ini (mm) untuk tab "Hujan".
async function getRainHistory() {
  const baris = await riwayat("hujan", "timestamp, rain_mm_today", "rain_mm_today");
  return baris.map((r) => ({ timestamp: r.timestamp, rain: numeric(r.rain_mm_today) }));
}

async function muatBatasKolam() {
  const { data, error } = await supabase
    .from("devices")
    .select("*")
    .eq("project", "hydrosense")
    .eq("name", DEVICE_ID)
    .maybeSingle();
  if (!error && data) {
    kolam.max = numeric(data.max_air_cm) ?? 500;
    kolam.min = numeric(data.min_air_cm) ?? 20;
    muatSetelan(data.batas_grafik);
  }
  SUMBU_TETAP.wl.hi = kolam.max;
  terapkanBatas();
}

// Garis batas = pengaturan operator, kalau kosong baku mutu bawaan.
const BATAS_BAWAAN = { ph: { min: 6, max: 9 }, tss: { max: 200 }, wl: {}, rain: {} };
function terapkanBatas() {
  for (const [k, bawaan] of Object.entries(BATAS_BAWAAN)) {
    HMI_LIMIT[k].min = setelan(k).min ?? bawaan.min;
    HMI_LIMIT[k].max = setelan(k).max ?? bawaan.max;
  }
  HMI_LIMIT.wl.min = kolam.min;
}

// Rentang sumbu Y yang diisi operator menang atas rentang otomatis/bawaan.
function rentangSumbu(k, lo, hi) {
  const s = setelan(k);
  lo = s.yMin ?? lo;
  hi = s.yMax ?? hi;
  return [lo, hi > lo ? hi : lo + 1];
}

// Garis & titik di luar rentang sumbu dipotong di tepi area grafik.
function potongArea(ctx, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 6, y - 6, w + 12, h + 12);
  ctx.clip();
}

// Jam pembacaan terakhir; kalau bukan hari ini, tanggalnya ikut ditampilkan.
export function jamData(waktu) {
  const ms = parseTimestamp(waktu);
  if (ms === null) return "-";
  const lengkap = fmtTanggalJam(ms);
  return lengkap.slice(0, 5) === fmtTanggalJam(Date.now()).slice(0, 5)
    ? formatTime(ms).slice(0, 5)
    : lengkap;
}

function updateLevel(levelEntries) {
  const wl = levelEntries.at(-1)?.wl ?? null;
  const teks = wl === null ? "-" : wl.toFixed(0);
  document.querySelector("#wlNow").textContent = teks;
  document.querySelector("#wlNowSummary").textContent = teks;
  document.querySelector("#wlStatus").textContent =
    wl === null ? "-" : wl < kolam.min ? "KERING" : "CUKUP";
  document.querySelector("#wlStatusSummaryText").textContent =
    wl === null ? "-" : jamData(levelEntries.at(-1).timestamp);
  document.querySelector("#wlMinText").textContent = kolam.min.toFixed(0);
  document.querySelector("#wlMaxText").textContent = kolam.max.toFixed(0);
  document.querySelector("#wlMinMark").style.left = Math.min(100, (kolam.min / kolam.max) * 100) + "%";

  const vals = levelEntries.map((e) => e.wl).filter((v) => v !== null);
  const avg = vals.length
    ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(0) + " cm"
    : "--";
  ["#avgWl", "#avgWlSummary", "#avgWlCtrl"].forEach(
    (s) => (document.querySelector(s).textContent = avg),
  );
}

function normalizeSensorRow(row) {
  return {
    id: row?.id ?? null,
    timestamp: row?.timestamp ?? null,
    ph: numeric(row?.ph),
    temp: numeric(row?.water_temperature),
    tss: numeric(row?.tss),
    tssRaw: null, // raw TSS tidak di tabel utama; wizard kalibrasi memakai state.hb.tssRaw (tabel devices)
    wl: numeric(row?.water_level),
    voltage: numeric(row?.probe_mv),
    ntu: numeric(row?.ntu),
    dist: null,
  };
}

function updateClock() {
  const now = new Date();
  document.querySelector("#dateNow").textContent =
    `DATE // ${now.toLocaleDateString("id-ID", { timeZone: "Asia/Makassar" })}`;
  document.querySelector("#timeNow").textContent =
    `${now.toLocaleTimeString("id-ID", { timeZone: "Asia/Makassar", hour12: false })} WITA`;
}

// Data terakhir untuk menggambar ulang grafik halaman pH/TSS/Level. Kanvas yang tersembunyi
// berukuran 0, jadi grafik harus digambar ulang saat halamannya dibuka atau jendela diubah
// (kalau tidak, garisnya baru muncul di refresh 5 detik berikutnya).
let lastChartData = null;
function repaintPageCharts() {
  if (!lastChartData) return;
  const { entries, levelEntries } = lastChartData;
  paintChart(entries, "#teleChart");
  paintChart(entries, "#tssChart");
  paintChart(levelEntries, "#wlChart");
}

function paintChart(entries, canvasId) {
  const canvas = document.querySelector(canvasId);
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect(),
    ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * ratio));
  canvas.height = Math.max(1, Math.floor(rect.height * ratio));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  let mapFn;
  if (canvasId === "#teleChart") mapFn = (e) => numeric(e.ph);
  else if (canvasId === "#tssChart") mapFn = (e) => numeric(e.tss);
  else if (canvasId === "#wlChart") mapFn = (e) => numeric(e.wl);

  const points = entries
    .map(mapFn)
    .filter((value) => value !== null && value !== undefined);
  if (!points.length) {
    ctx.fillStyle = "#5b6670";
    ctx.font = "13px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Belum ada data", rect.width / 2, rect.height / 2);
    registerHover(canvas, []);
    return;
  }

  const low = Math.min(...points),
    high = Math.max(...points),
    padding = Math.max(0.05, (high - low) * 0.35);
  let min = low - padding,
    max = high + padding;
  if (canvasId === "#tssChart" || canvasId === "#wlChart") {
    if (max - min < 1) {
      max += 10;
      min = Math.max(0, min - 10);
    }
  }
  const sumbu = SUMBU_TETAP[SUMBU_PER_KANVAS[canvasId]];
  if (sumbu) {
    // Rentang tetap; melebar hanya bila data keluar darinya.
    min = low < sumbu.lo ? low - padding : sumbu.lo;
    max = high > sumbu.hi ? high + padding : sumbu.hi;
  }
  [min, max] = rentangSumbu(SUMBU_PER_KANVAS[canvasId], min, max);

  const width = rect.width,
    height = rect.height,
    left = 43,
    right = 18,
    top = 12,
    bottom = 31;

  // Label sumbu Y mengikuti skala otomatis di semua grafik
  const wrap = canvas.closest(".chart-wrap");
  const desimal = canvasId === "#teleChart" ? 2 : 1;
  const setAxis = (sel, text) => {
    const el = wrap && wrap.querySelector(sel);
    if (el) el.textContent = text;
  };
  setAxis(".y-top", max.toFixed(desimal));
  setAxis(".y-mid", ((min + max) / 2).toFixed(desimal));
  setAxis(".y-bottom", min.toFixed(desimal));

  if (canvasId === "#teleChart") {
    document.querySelector("#chartStart").textContent = formatTime(
      entries[0].timestamp,
    ).slice(0, 5);
    document.querySelector("#chartMiddle").textContent = formatTime(
      entries[Math.floor(entries.length / 2)].timestamp,
    ).slice(0, 5);
    document.querySelector("#chartEnd").textContent = formatTime(
      entries.at(-1).timestamp,
    ).slice(0, 5);
  }

  ctx.strokeStyle = "#0b5cad";
  ctx.lineWidth = 2;
  ctx.shadowBlur = 0;
  const hoverPts = [];
  entries.forEach((entry, index) => {
    const value = mapFn(entry);
    if (value === null || value === undefined) return;
    const x =
      left +
      (index / Math.max(entries.length - 1, 1)) * (width - left - right);
    const y =
      top + ((max - value) / (max - min)) * (height - top - bottom);
    hoverPts.push({ x, y, v: value, t: parseTimestamp(entry.timestamp) });
  });
  potongArea(ctx, left, top, width - left - right, height - top - bottom);
  ctx.beginPath();
  smoothPath(ctx, hoverPts);
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
  // Tooltip nilai saat kursor di atas grafik (sama seperti grafik Dashboard Utama).
  registerHover(canvas, hoverPts, {
    decimals: desimal,
    unit: canvasId === "#tssChart" ? " mg/L" : canvasId === "#wlChart" ? " cm" : "",
  });

  // Titik data terakhir ditandai supaya nilai terkini mudah dilihat
  const lastIdx = entries.findLastIndex(
    (e) => mapFn(e) !== null && mapFn(e) !== undefined,
  );
  if (lastIdx >= 0) {
    const v = mapFn(entries[lastIdx]);
    const x =
      left +
      (lastIdx / Math.max(entries.length - 1, 1)) *
        (width - left - right);
    const y = top + ((max - v) / (max - min)) * (height - top - bottom);
    ctx.beginPath();
    ctx.fillStyle = "#0b5cad";
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function updateLatest(latest, isConnected) {
  if (!isConnected) {
    const els = [
      "#phNow",
      "#phStatus",
      "#voltNow",
      "#tempNow",
      "#tempStatus",
      "#phNowSummary",
      "#phStatusSummary",
      "#tssNow",
      "#tssStatus",
      "#tssNowSummary",
      "#tssStatusSummary",
      "#ntuNow",
    ];
    els.forEach((selector) => {
      const el = document.querySelector(selector);
      if (el) el.textContent = "-";
    });
    document.querySelector("#phStatusSummaryText").innerHTML = "-";
    document.querySelector("#tssStatusSummaryText").innerHTML = "-";
    document.querySelector("#voltNowSummary").textContent = "-";
    document.querySelector("#tempNowSummary").textContent = "-";

    document.querySelector("#lastUpdate").textContent = formatTime(
      latest?.timestamp,
    );
    document
      .querySelectorAll(".lastUpdateGeneric")
      .forEach((el) => (el.textContent = formatTime(latest?.timestamp)));
    return;
  }

  const ph = numeric(latest?.ph);
  const temp = numeric(latest?.temp);
  const tss = numeric(latest?.tss);

  // pH Sensor
  if (ph !== null) {
    const txt = ph.toFixed(2);
    const st = ph < 6.5 ? "ACIDIC" : ph > 7.5 ? "ALKALINE" : "NEUTRAL";
    document.querySelector("#phNow").textContent = txt;
    document.querySelector("#phStatus").textContent = st;
    document.querySelector("#phNowSummary").textContent = txt;
    document.querySelector("#phStatusSummaryText").textContent = jamData(latest.timestamp);
  } else {
    document.querySelector("#phNow").textContent = "-";
    document.querySelector("#phStatus").textContent = "-";
    document.querySelector("#phNowSummary").textContent = "-";
    document.querySelector("#phStatusSummaryText").innerHTML = "-";
  }
  if (temp !== null) {
    const tempSt = temp < 20 ? "COLD" : temp > 32 ? "HOT" : "NORMAL";
    document.querySelector("#tempNow").textContent = temp.toFixed(1);
    document.querySelector("#tempStatus").textContent = tempSt;
    document.querySelector("#tempNowSummary").textContent =
      temp.toFixed(1) + " \u00B0C";
  } else {
    document.querySelector("#tempNow").textContent = "-";
    document.querySelector("#tempStatus").textContent = "-";
    document.querySelector("#tempNowSummary").textContent = "-";
  }

  // TSS Sensor
  if (tss !== null) {
    document.querySelector("#tssNow").textContent = tss.toFixed(1);
    document.querySelector("#tssNowSummary").textContent = tss.toFixed(1);
    const tssSt = tss < 50 ? "NORMAL" : "HIGH";
    document.querySelector("#tssStatus").textContent = tssSt;
    document.querySelector("#tssStatusSummaryText").textContent = jamData(latest.timestamp);
  } else {
    document.querySelector("#tssNow").textContent = "-";
    document.querySelector("#tssNowSummary").textContent = "-";
    document.querySelector("#tssStatus").textContent = "-";
    document.querySelector("#tssStatusSummaryText").innerHTML = "-";
  }

  const mv = numeric(latest?.voltage);
  document.querySelector("#voltNow").textContent =
    mv !== null ? mv.toFixed(1) : "-";
  document.querySelector("#voltNowSummary").textContent =
    mv !== null ? mv.toFixed(1) + " mV" : "-";
  const ntu = numeric(latest?.ntu);
  document.querySelector("#ntuNow").textContent =
    ntu !== null ? ntu.toFixed(1) : "-";

  document.querySelector("#lastUpdate").textContent = formatTime(
    latest?.timestamp,
  );
  document
    .querySelectorAll(".lastUpdateGeneric")
    .forEach((el) => (el.textContent = formatTime(latest?.timestamp)));
}

async function refreshDashboard() {
  try {
    await muatBatasKolam();
    const [latestRow, historyRows, levelEntries, rainEntries] = await Promise.all([
      getLatestSensorData(),
      getSensorHistory(),
      getLevelHistory().catch((err) => {
        console.error(err);
        return [];
      }),
      getRainHistory().catch((err) => {
        console.error(err);
        return [];
      }),
    ]);
    hmiState.rainEntries = rainEntries;
    const latest = normalizeSensorRow(latestRow);
    state.latestSensorSnapshot = latest;
    const entries = historyRows
      .map(normalizeSensorRow)
      .map((entry) => ({ ...entry, wl: keCm(entry.wl) }))
      .filter((entry) => entry.timestamp)
      .sort(
        (a, b) =>
          parseTimestamp(a.timestamp) - parseTimestamp(b.timestamp),
      );

    const latestMs = parseTimestamp(latest?.timestamp);
    const isConnected =
      latestMs !== null && Date.now() - latestMs < 60000;

    // Tampilkan pembacaan TERAKHIR walau alat offline (status koneksi
    // tetap ditandai terpisah di indikator atas).
    updateLatest(latest || {}, !!latest);

    lastChartData = { entries, levelEntries };
    paintChart(entries, "#teleChart");
    paintChart(entries, "#tssChart");
    paintChart(levelEntries, "#wlChart");
    document.querySelector("#sesiPill").textContent = labelRentang().toUpperCase();

    document.querySelector("#readingCount").textContent = String(
      entries.length,
    ).padStart(6, "0");
    document.querySelector("#sessionReadings").textContent =
      entries.length;
    document.querySelector("#sessionReadingsSummary").textContent =
      entries.length;
    document.querySelector("#sessionReadingsTssSummary").textContent =
      entries.length;
    document.querySelector("#sessionReadingsCtrl").textContent =
      entries.length;
    document.querySelector("#sessionReadingsTssCtrl").textContent =
      entries.length;

    const phEntries = entries.filter((e) => numeric(e.ph) !== null);
    document.querySelector("#avgPh").textContent = phEntries.length
      ? (
          phEntries.reduce(
            (total, entry) => total + Number(entry.ph),
            0,
          ) / phEntries.length
        ).toFixed(2)
      : "--";
    document.querySelector("#avgPhSummary").textContent =
      document.querySelector("#avgPh").textContent;
    document.querySelector("#avgPhCtrl").textContent =
      document.querySelector("#avgPh").textContent;

    const tempEntries = entries.filter(
      (e) => numeric(e.temp ?? e.temperature) !== null,
    );
    document.querySelector("#avgTemp").textContent = tempEntries.length
      ? (
          tempEntries.reduce(
            (total, entry) =>
              total + Number(entry.temp ?? entry.temperature),
            0,
          ) / tempEntries.length
        ).toFixed(1) + " \u00B0C"
      : "--";

    const tssEntries = entries.filter((e) => numeric(e.tss) !== null);
    document.querySelector("#avgTss").textContent = tssEntries.length
      ? (
          tssEntries.reduce(
            (total, entry) => total + Number(entry.tss),
            0,
          ) / tssEntries.length
        ).toFixed(1)
      : "0";
    document.querySelector("#avgTssSummary").textContent =
      document.querySelector("#avgTss").textContent + " mg/L";
    document.querySelector("#avgTssCtrl").textContent =
      document.querySelector("#avgTssSummary").textContent;

    updateLevel(levelEntries);

    updateDashboardHmi(latest, entries, levelEntries, isConnected);

    if (isConnected) {
      document.querySelector("#connectionStatus").textContent =
        "SUPABASE ONLINE";
      document.querySelector("#wifiIcon").className =
        "pixel-icon wifi-icon is-online";
    } else {
      document.querySelector("#connectionStatus").textContent =
        "NO RECENT DATA";
      document.querySelector("#wifiIcon").className =
        "pixel-icon wifi-icon is-offline";
    }
    document
      .querySelectorAll(".chart-line")
      .forEach((el) => (el.hidden = true));
  } catch (error) {
    document.querySelector("#connectionStatus").textContent =
      "SUPABASE OFFLINE";
    document.querySelector("#wifiIcon").className =
      "pixel-icon wifi-icon is-offline";
    console.error("Supabase refresh failed:", error);
  }
}

updateClock();
// ===================== Dashboard Utama (HMI) =====================
// Batas baku mutu PermenLH 9/2006 (nikel) + setpoint level.
const HMI_LIMIT = {
  ph: { min: 6, max: 9, label: "pH terukur", unit: "", dec: 2 },
  tss: { max: 200, label: "TSS (mg/L)", unit: " mg/L", dec: 1 },
  wl: { min: 20, label: "Tinggi air (cm)", unit: " cm", dec: 0 },
  rain: { label: "Akumulasi hujan hari ini (mm)", unit: " mm", dec: 1 },
  all: { label: "Semua parameter", unit: "", dec: 1 },
};
const hmiState = { metric: "ph", entries: [], levelEntries: [], rainEntries: [], pts: [], hidden: new Set() };

// Tab "Semua": semua parameter dalam satu grafik. Skalanya berbeda-beda (pH 0-14, TSS
// ribuan, dst), jadi tiap garis digambar relatif terhadap min-maks-nya sendiri; nilai asli
// ada di legenda dan tooltip.
const ALL_SERIES = [
  { k: "ph", name: "pH", color: "#0b5cad", dec: 2, unit: "" },
  { k: "tss", name: "TSS", color: "#e65100", dec: 0, unit: " mg/L" },
  { k: "wl", name: "Tinggi air", color: "#00897b", dec: 0, unit: " cm" },
  { k: "temp", name: "Suhu", color: "#8d6e63", dec: 1, unit: " \u00B0C" },
];

export function hmiSetKpi(cardId, pillId, status, text) {
  const card = document.getElementById(cardId);
  const pill = document.getElementById(pillId);
  if (card) card.dataset.st = status;
  if (pill) {
    pill.textContent = text;
    pill.className = "hmi-pill " + status;
  }
}

function hmiStatusPh(v) {
  if (v === null) return ["offline", "NO DATA"];
  if (v < HMI_LIMIT.ph.min || v > HMI_LIMIT.ph.max) return ["alarm", "DI LUAR BAKU MUTU"];
  if (v < HMI_LIMIT.ph.min + 0.3 || v > HMI_LIMIT.ph.max - 0.3) return ["warn", "WASPADA"];
  return ["ok", "NORMAL"];
}
function hmiStatusTss(v) {
  if (v === null) return ["offline", "NO DATA"];
  if (v > HMI_LIMIT.tss.max) return ["alarm", "DI LUAR BAKU MUTU"];
  if (v >= HMI_LIMIT.tss.max * 0.8) return ["warn", "WASPADA"];
  return ["ok", "NORMAL"];
}
function hmiStatusWl(v) {
  if (v === null) return ["offline", "NO DATA"];
  return v < kolam.min ? ["alarm", "KERING"] : ["ok", "CUKUP"];
}

function hmiNum(sel) {
  const el = document.querySelector(sel);
  if (!el) return null;
  const n = parseFloat(String(el.textContent).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function updateDashboardHmi(latest, entries, levelEntries, isConnected) {
  hmiState.entries = entries;
  hmiState.levelEntries = levelEntries;

  // Nilai diambil dari elemen yang sudah diisi updateLatest()/updateLevel()
  // supaya aturan "data basi = -" tetap satu sumber.
  const ph = hmiNum("#phNowSummary");
  const tss = hmiNum("#tssNowSummary");
  const wl = hmiNum("#wlNowSummary");

  const [phSt, phTxt] = hmiStatusPh(ph);
  const [tssSt, tssTxt] = hmiStatusTss(tss);
  const [wlSt, wlTxt] = hmiStatusWl(wl);
  hmiSetKpi("kpiPh", "phPill", phSt, phTxt);
  hmiSetKpi("kpiTss", "tssPill", tssSt, tssTxt);
  hmiSetKpi("kpiWl", "wlPill", wlSt, wlTxt);

  const { min: phMin, max: phMax } = HMI_LIMIT.ph;
  const band = document.getElementById("phBand");
  band.style.left = (phMin / 14) * 100 + "%";
  band.style.width = ((phMax - phMin) / 14) * 100 + "%";
  document.getElementById("phScaleText").textContent = `baku mutu ${phMin} – ${phMax}`;
  document.getElementById("tssScaleMax").textContent = HMI_LIMIT.tss.max;

  const phMark = document.getElementById("phMark");
  if (phMark) {
    phMark.hidden = ph === null;
    if (ph !== null) phMark.style.left = Math.min(100, Math.max(0, (ph / 14) * 100)) + "%";
  }
  const tssFill = document.getElementById("tssFill");
  if (tssFill) {
    const pct = tss === null ? 0 : Math.min(100, (tss / HMI_LIMIT.tss.max) * 100);
    tssFill.style.width = pct + "%";
    document.getElementById("tssScaleText").textContent =
      tss === null ? `batas ${HMI_LIMIT.tss.max} mg/L` : `${pct.toFixed(0)}% dari batas ${HMI_LIMIT.tss.max} mg/L`;
  }
  const wlFill = document.getElementById("wlFill");
  if (wlFill) wlFill.style.width = (wl === null ? 0 : Math.min(100, (wl / kolam.max) * 100)) + "%";

  const lastMs = parseTimestamp(latest?.timestamp);
  document.getElementById("dashLastUpdate").textContent =
    lastMs === null ? "--:--:--" : formatTime(latest.timestamp);

  hmiRenderAlarms({ ph, tss, wl, phSt, tssSt, wlSt, isConnected, lastMs });
  hmiPaintChart();
}

function hmiRenderAlarms(s) {
  const list = document.getElementById("alarmList");
  if (!list) return;
  const items = [];
  if (!s.isConnected)
    items.push(["alarm", "Tidak ada data baru dari ESP32",
      s.lastMs ? "Data terakhir " + formatTime(s.lastMs) + " WITA" : "Belum pernah menerima data"]);
  if (s.phSt === "alarm") items.push(["alarm", `pH di luar baku mutu (${s.ph.toFixed(2)})`, `Batas ${HMI_LIMIT.ph.min} – ${HMI_LIMIT.ph.max}`]);
  else if (s.phSt === "warn") items.push(["warn", `pH mendekati batas (${s.ph.toFixed(2)})`, `Batas ${HMI_LIMIT.ph.min} – ${HMI_LIMIT.ph.max}`]);
  if (s.tssSt === "alarm") items.push(["alarm", `TSS melebihi baku mutu (${s.tss.toFixed(0)} mg/L)`, `Batas ${HMI_LIMIT.tss.max} mg/L`]);
  else if (s.tssSt === "warn") items.push(["warn", `TSS mendekati batas (${s.tss.toFixed(0)} mg/L)`, `≥ 80% dari ${HMI_LIMIT.tss.max} mg/L`]);
  if (s.wlSt === "alarm")
    items.push(["warn", `Air kolam di bawah batas minimal (${s.wl.toFixed(0)} cm)`, `Batas ${kolam.min.toFixed(0)} cm`]);

  const active = items.filter((i) => i[0] !== "info").length;
  const badge = document.getElementById("alarmCount");
  badge.textContent = active ? `${active} AKTIF` : "NORMAL";
  badge.className = "hmi-pill " + (items.some((i) => i[0] === "alarm") ? "alarm" : active ? "warn" : "ok");

  if (!items.length) items.push(["ok", "Semua parameter dalam batas normal", "Diperbarui otomatis tiap 5 detik"]);
  const jam = formatTime(Date.now()).slice(0, 5);
  list.innerHTML = items
    .map(([sev, title, sub]) =>
      `<li class="al"><i class="sev ${sev}"></i><div class="txt"><b>${title}</b><span>${sub}</span></div><time>${jam}</time></li>`)
    .join("");
}

// Memecah deret titik (urut waktu, tiap item punya .t dalam ms) menjadi segmen terpisah di setiap
// jeda data yang panjang, supaya kurva TIDAK ditarik melintasi jeda berjam-jam/berhari-hari
// (itu yang membuat garis tampak melengkung aneh). Jeda = lebih dari 10x selang tipikal
// (median), minimal 20 menit.
function hmiPecahJeda(items) {
  if (items.length < 3) return [items];
  const dt = [];
  for (let i = 1; i < items.length; i++) dt.push(items[i].t - items[i - 1].t);
  dt.sort((a, b) => a - b);
  const batas = Math.max(dt[Math.floor(dt.length / 2)] * 10, 20 * 60 * 1000);
  const hasil = [[items[0]]];
  for (let i = 1; i < items.length; i++) {
    if (items[i].t - items[i - 1].t > batas) hasil.push([]);
    hasil[hasil.length - 1].push(items[i]);
  }
  return hasil;
}

// Bila ada jeda panjang, tampilkan hanya rangkaian data TERBARU (asal cukup titik): sumbu waktu
// yang membentang berhari-hari membuat tiap kelompok data menciut jadi garis tipis.
function hmiRangkaianTerbaru(items) {
  const segmen = hmiPecahJeda(items);
  const akhir = segmen[segmen.length - 1];
  return segmen.length > 1 && akhir.length >= 10 ? akhir : items;
}

// Kurva halus (interpolasi kubik monoton) dipakai bersama dari chart.js.
const hmiSmoothPath = smoothPath;

// Rata-rata bergerak terpusat untuk meredam data yang sangat bergerigi di grafik "Semua".
// Hanya mengubah GAMBAR garis; angka di legenda dan tooltip tetap data asli.
// 1 = tanpa perataan; makin besar makin halus (disarankan 3-9, ganjil).
const HMI_SMOOTH_WINDOW = 5;
function hmiMovingAvg(vals, w) {
  if (w <= 1) return vals.slice();
  const half = Math.floor(w / 2);
  return vals.map((_, i) => {
    let sum = 0, c = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(vals.length - 1, i + half); j++) { sum += vals[j]; c++; }
    return sum / c;
  });
}

// Rentang panjang (> 20 jam) butuh tanggal di sumbu waktu.
const labelWaktu = (t, lebar) => (lebar > 20 * 3600e3 ? fmtTanggalJam(t) : formatTime(t).slice(0, 5));

// Grafik tren dengan batas baku mutu, rentang aman, dan tooltip hover.
function hmiPaintChart() {
  const canvas = document.getElementById("dashChart");
  if (!canvas || !canvas.offsetParent) return;
  const m = hmiState.metric;
  if (m === "all") return hmiPaintAll(canvas);
  const lim = HMI_LIMIT[m];
  const src =
    m === "rain" ? hmiState.rainEntries : m === "wl" && hmiState.levelEntries.length ? hmiState.levelEntries : hmiState.entries;
  let pts = src
    .map((e) => ({ t: parseTimestamp(e.timestamp), v: e[m] }))
    .filter((p) => p.t !== null && p.v !== null && p.v !== undefined);
  if (!batasRentang()) pts = hmiRangkaianTerbaru(pts);

  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * ratio));
  canvas.height = Math.max(1, Math.floor(rect.height * ratio));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const W = rect.width, H = rect.height;
  const L = 46, R = 16, T = 26, B = 28;
  ctx.clearRect(0, 0, W, H);
  ctx.font = "11px Consolas, 'Roboto Mono', monospace";

  if (!pts.length) {
    ctx.fillStyle = "#5b6670";
    ctx.font = "13px 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Belum ada data untuk ditampilkan", W / 2, H / 2);
    hmiState.pts = [];
    return;
  }

  const vals = pts.map((p) => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lim.min !== undefined) lo = Math.min(lo, lim.min);
  if (lim.max !== undefined) hi = Math.max(hi, lim.max);
  const pad = Math.max((hi - lo) * 0.12, m === "ph" ? 0.2 : 2);
  lo = Math.max(0, lo - pad); hi = hi + pad;
  const sumbu = SUMBU_TETAP[m];
  const bagi = sumbu ? sumbu.bagi : 4;
  if (sumbu) {
    // Rentang tetap (mis. pH 0-10); melebar hanya bila data keluar darinya.
    const dMin = Math.min(...vals), dMax = Math.max(...vals);
    lo = dMin < sumbu.lo ? Math.max(0, dMin - pad) : sumbu.lo;
    hi = dMax > sumbu.hi ? dMax + pad : sumbu.hi;
  }
  [lo, hi] = rentangSumbu(m, lo, hi);
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
  const X = (t) => L + ((t - t0) / Math.max(t1 - t0, 1)) * (W - L - R);
  const Y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);

  // satuan sumbu Y
  ctx.fillStyle = "#5b6670"; ctx.textAlign = "right";
  ctx.fillText(m === "ph" ? "pH" : lim.unit.trim(), L - 6, 11);

  // grid + label sumbu
  ctx.strokeStyle = "#eef0f2"; ctx.lineWidth = 1; ctx.fillStyle = "#5b6670"; ctx.textAlign = "right";
  for (let i = 0; i <= bagi; i++) {
    const v = lo + ((hi - lo) * i) / bagi, y = Y(v);
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke();
    ctx.fillText(v.toFixed(m === "ph" || m === "rain" || hi - lo < 10 ? 1 : 0), L - 6, y + 4);
  }
  ctx.textAlign = "center";
  for (let i = 0; i <= 4; i++) {
    const t = t0 + ((t1 - t0) * i) / 4, x = X(t);
    ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, H - B); ctx.stroke();
    ctx.fillText(labelWaktu(t, t1 - t0), x, H - 8);
  }

  // rentang aman + garis batas
  potongArea(ctx, L, T, W - L - R, H - T - B);
  const yMax = lim.max !== undefined ? Y(lim.max) : T;
  const yMin = lim.min !== undefined ? Y(lim.min) : Y(lo);
  ctx.fillStyle = "rgba(30,125,50,0.06)";
  if (lim.min !== undefined && lim.max !== undefined) ctx.fillRect(L, yMax, W - L - R, yMin - yMax);
  ctx.setLineDash([6, 4]); ctx.strokeStyle = "#c62828"; ctx.lineWidth = 1.5;
  ctx.fillStyle = "#c62828"; ctx.textAlign = "right"; ctx.font = "10px 'Segoe UI', Roboto, sans-serif";
  [["max", "Batas atas"], ["min", "Batas bawah"]].forEach(([k, name]) => {
    if (lim[k] === undefined) return;
    const y = Y(lim[k]);
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke();
    ctx.fillText(`${name} ${lim[k]}${lim.unit}`, W - R - 4, k === "max" ? y - 5 : y + 13);
  });
  ctx.setLineDash([]);

  // area + garis data
  const segmen = hmiPecahJeda(pts.map((p) => ({ t: p.t, x: X(p.t), y: Y(p.v) })));
  for (const seg of segmen) {
    if (seg.length < 2) {
      ctx.beginPath(); ctx.arc(seg[0].x, seg[0].y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = "#0b5cad"; ctx.fill();
      continue;
    }
    ctx.beginPath();
    hmiSmoothPath(ctx, seg);
    ctx.lineTo(seg[seg.length - 1].x, H - B); ctx.lineTo(seg[0].x, H - B); ctx.closePath();
    ctx.fillStyle = "rgba(11,92,173,0.08)"; ctx.fill();
    ctx.beginPath();
    hmiSmoothPath(ctx, seg);
    ctx.strokeStyle = "#0b5cad"; ctx.lineWidth = 2.5; ctx.lineJoin = "round"; ctx.stroke();
  }
  const last = pts[pts.length - 1];
  ctx.beginPath(); ctx.arc(X(last.t), Y(last.v), 5, 0, Math.PI * 2);
  ctx.fillStyle = "#0b5cad"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
  ctx.restore();

  hmiState.pts = pts.map((p) => ({ x: X(p.t), y: Y(p.v), t: p.t, v: p.v }));
  hmiState.chartBox = { L, R, T, B, W, H };
}

function hmiRenderAllLegend(last) {
  const box = document.getElementById("dashLegendAll");
  if (!box) return;
  box.innerHTML =
    ALL_SERIES.map((s) => {
      const v = last?.[s.k];
      const off = hmiState.hidden.has(s.k);
      return `<button type="button" class="lg-all${off ? " off" : ""}" data-k="${s.k}" style="border:0;background:none;cursor:pointer;font:inherit;color:inherit;display:inline-flex;align-items:center;gap:6px;opacity:${off ? 0.4 : 1}"><i style="display:inline-block;width:18px;height:3px;background:${s.color}"></i>${s.name} <b>${v === null || v === undefined ? "-" : v.toFixed(s.dec) + s.unit}</b></button>`;
    }).join("") +
    '<span class="hint">Skala tetap: pH 0-10, TSS 0-5000, Tinggi air 0 - tinggi kolam, Suhu 0-50; klik nama untuk sembunyikan</span>';
}

function hmiPaintAll(canvas) {
  let rows = hmiState.entries
    .map((e) => ({ t: parseTimestamp(e.timestamp), vals: e }))
    .filter((r) => r.t !== null);
  if (!batasRentang()) rows = hmiRangkaianTerbaru(rows);
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * ratio));
  canvas.height = Math.max(1, Math.floor(rect.height * ratio));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const W = rect.width, H = rect.height;
  const L = 46, R = 16, T = 14, B = 28;
  ctx.clearRect(0, 0, W, H);
  ctx.font = "11px Consolas, 'Roboto Mono', monospace";
  hmiRenderAllLegend(rows.length ? rows[rows.length - 1].vals : null);
  if (!rows.length) {
    ctx.fillStyle = "#5b6670";
    ctx.font = "13px 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Belum ada data untuk ditampilkan", W / 2, H / 2);
    hmiState.pts = [];
    return;
  }
  const t0 = rows[0].t, t1 = rows[rows.length - 1].t || t0 + 1;
  const X = (t) => L + ((t - t0) / Math.max(t1 - t0, 1)) * (W - L - R);
  const Y = (f) => T + (1 - f) * (H - T - B);

  ctx.strokeStyle = "#eef0f2"; ctx.lineWidth = 1; ctx.fillStyle = "#5b6670"; ctx.textAlign = "right";
  for (let i = 0; i <= 4; i++) {
    const y = Y(i / 4);
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke();
    ctx.fillText(i * 25 + "%", L - 6, y + 4);
  }
  ctx.textAlign = "center";
  for (let i = 0; i <= 4; i++) {
    const t = t0 + ((t1 - t0) * i) / 4, x = X(t);
    ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, H - B); ctx.stroke();
    ctx.fillText(labelWaktu(t, t1 - t0), x, H - 8);
  }

  rows.forEach((r) => (r.x = X(r.t)));
  for (const s of ALL_SERIES) {
    if (hmiState.hidden.has(s.k)) continue;
    const have = rows.filter((r) => r.vals[s.k] !== null && r.vals[s.k] !== undefined);
    if (!have.length) continue;
    // Diratakan dulu (HMI_SMOOTH_WINDOW), baru dinormalkan ke 0-100% dan digambar sebagai kurva halus.
    const smooth = hmiMovingAvg(have.map((r) => r.vals[s.k]), HMI_SMOOTH_WINDOW);
    // Rentang TETAP per garis (SUMBU_TETAP), melebar hanya bila data keluar darinya.
    const ax = SUMBU_TETAP[s.k];
    const lo = ax ? Math.min(ax.lo, ...smooth) : Math.min(...smooth);
    const hi = ax ? Math.max(ax.hi, ...smooth) : Math.max(...smooth);
    const F = (v) => (hi - lo < 1e-9 ? 0.5 : (v - lo) / (hi - lo));
    const curve = have.map((r, i) => ({ t: r.t, x: r.x, y: Y(F(smooth[i])) }));
    for (const seg of hmiPecahJeda(curve)) {
      if (seg.length < 2) {
        ctx.beginPath(); ctx.arc(seg[0].x, seg[0].y, 2, 0, Math.PI * 2);
        ctx.fillStyle = s.color; ctx.fill();
        continue;
      }
      ctx.beginPath();
      hmiSmoothPath(ctx, seg);
      ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.stroke();
    }
    const lp = curve[curve.length - 1];
    ctx.beginPath(); ctx.arc(lp.x, lp.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = s.color; ctx.fill();
  }
  hmiState.pts = rows.map((r) => ({ x: r.x, y: H / 2, t: r.t, all: r.vals }));
  hmiState.chartBox = { L, R, T, B, W, H };
}

function hmiInitDashboard() {
  document.getElementById("dashLegendAll")?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-k]");
    if (!b) return;
    const k = b.dataset.k;
    hmiState.hidden.has(k) ? hmiState.hidden.delete(k) : hmiState.hidden.add(k);
    hmiPaintChart();
  });
  const tabs = document.getElementById("dashChartTabs");
  tabs?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-metric]");
    if (!btn) return;
    tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
    hmiState.metric = btn.dataset.metric;
    document.getElementById("dashLegendName").textContent = HMI_LIMIT[hmiState.metric].label;
    const semua = hmiState.metric === "all";
    document.getElementById("dashLegend").style.display = semua ? "none" : "";
    document.getElementById("dashLegendAll").style.display = semua ? "" : "none";
    hmiPaintChart();
  });

  const canvas = document.getElementById("dashChart");
  const tip = document.getElementById("dashChartTip");
  canvas?.addEventListener("mousemove", (e) => {
    if (!hmiState.pts.length) return;
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left;
    let best = hmiState.pts[0];
    for (const p of hmiState.pts) if (Math.abs(p.x - mx) < Math.abs(best.x - mx)) best = p;
    const lim = HMI_LIMIT[hmiState.metric];
    tip.hidden = false;
    if (best.all) {
      tip.innerHTML =
        ALL_SERIES.filter((s) => !hmiState.hidden.has(s.k) && best.all[s.k] != null)
          .map((s) => `<b><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${s.color};margin-right:6px;border:1px solid #fff"></i>${s.name} ${best.all[s.k].toFixed(s.dec)}${s.unit}</b>`)
          .join("") + `<span>${fmtTanggalJam(best.t) + " WITA"}</span>`;
      tip.style.left = Math.min(best.x + 12, r.width - 170) + "px";
      tip.style.top = Math.max(e.clientY - r.top - 60, 4) + "px";
    } else {
      tip.innerHTML = `<b>${best.v.toFixed(lim.dec)}${lim.unit}</b><span>${fmtTanggalJam(best.t) + " WITA"}</span>`;
      tip.style.left = Math.min(best.x + 12, r.width - 150) + "px";
      tip.style.top = Math.max(best.y - 44, 4) + "px";
    }
    canvas.style.setProperty("--cx", best.x + "px");
    canvas.parentElement.style.setProperty("--cx", best.x + "px");
    canvas.parentElement.classList.add("hovering");
  });
  canvas?.addEventListener("mouseleave", () => {
    tip.hidden = true;
    canvas.parentElement.classList.remove("hovering");
  });

  // Link "Buka kontrol / kalibrasi" -> pindah halaman lewat menu sidebar
  document.querySelectorAll("[data-goto]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      document.querySelector(`.nav-link[data-target='${a.dataset.goto}']`)?.click();
    }),
  );
  // Grafik digambar ulang saat halaman dashboard dibuka lagi / jendela diubah
  window.addEventListener("hs:halaman", hmiPaintChart);
  window.addEventListener("resize", hmiPaintChart);
  window.addEventListener("hs:halaman", repaintPageCharts);
  window.addEventListener("resize", repaintPageCharts);
}
pasangPemilih();
onRentangBerubah(refreshDashboard);
pasangEditorGrafik({
  minAir: () => kolam.min,
  onSimpan: () => {
    terapkanBatas();
    window.dispatchEvent(new Event("hs:halaman")); // gambar ulang semua grafik
    refreshDashboard(); // teks kartu & alarm ikut batas baru
  },
});
hmiInitDashboard();
refreshDashboard();
setInterval(updateClock, 1000);
setInterval(refreshDashboard, 5000);
window.addEventListener("resize", refreshDashboard);
