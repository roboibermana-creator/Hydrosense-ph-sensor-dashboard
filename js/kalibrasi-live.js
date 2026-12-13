// Halaman Kalibrasi (operator):
//  1. LIVE SENSOR: pH, TSS, dan tinggi air terkini sebelum/selama kalibrasi.
//     Selama halaman ini dibuka di MODE MANUAL, alat membaca pH, TSS, dan radar tiap 15 dtk (WiFi) /
//     30 dtk (GSM) dan menulisnya ke devices.live_* (firmware Tasks.cpp + migrasi 0024).
//     Bacaan live TIDAK masuk riwayat.
//  2. CATAT KALIBRASI MODBUS POLL: kalibrasi pH lewat alat Modbus Poll Portable tidak lewat ESP,
//     jadi dicatat manual ke tabel calibration (source = 'modbus_poll'). Panel Calibration Status
//     (calib-status.js) ikut membaca catatan ini.
import { supabase, DEVICE_ID, el, parseTimestamp, formatDate, formatTime } from "./core.js?v=20261210b";

const RENTANG_RADAR_CM = 500; // tinggi air = persen x rentang (firmware: tinggi = 500 - jarak asli)
const BATAS_SEGAR_MS = 90000;

const kotak = (id, judul, isi, sub) => `
  <div style="flex:1;min-width:120px;padding:10px;border:1px solid var(--line, #d0d7de);border-radius:8px">
    <div style="font-size:11px;opacity:.75;letter-spacing:.04em">${judul}</div>
    <div id="${id}" style="font-size:26px;font-weight:700;margin-top:2px">--</div>
    <div id="${id}Sub" style="font-size:11px;opacity:.75">${sub}</div>
  </div>`;

const HTML_LIVE = `
  <div class="panel-heading"><span>LIVE SENSOR</span></div>
  <div style="display:flex;gap:8px;flex-wrap:wrap">
    ${kotak("livePh", "pH", "--", "suhu -- · mV --")}
    ${kotak("liveTss", "TSS (mg/L)", "--", "raw --")}
    ${kotak("liveLevel", "TINGGI AIR (cm)", "--", "jarak --")}
  </div>
  <div class="calibration-rows" style="margin-top:8px">
    <div><span>Status</span><b id="liveStatus">--</b></div>
    <div><span>Diperbarui</span><b id="liveUmur">--</b></div>
  </div>
  <div style="margin-top:6px;font-size:11px;opacity:.8">
    Selama halaman ini terbuka di MODE MANUAL, alat membaca pH, TSS, dan radar tiap 15 detik (WiFi)
    atau 30 detik (GSM). Angka ini hanya untuk dilihat saat kalibrasi dan TIDAK disimpan ke riwayat.
    Tunggu angka stabil sebelum menekan tombol kalibrasi.
  </div>`;

const HTML_MP = `
  <div class="panel-heading"><span>CATAT KALIBRASI MODBUS POLL</span></div>
  <div style="font-size:11px;opacity:.8">
    Kalibrasi pH dengan alat Modbus Poll Portable (titik pH 4, pH 7, pH 9/10) ditulis langsung ke probe,
    tidak lewat ESP, jadi tidak tercatat otomatis. Isi setelah selesai kalibrasi di lapangan supaya Calibration Status ikut ter-update.
  </div>
  <label style="display:block;font-size:12px;margin-top:8px">Tanggal &amp; jam kalibrasi
    <input type="datetime-local" id="mpWaktu" style="width:100%" /></label>
  <div style="margin-top:8px;font-size:12px;display:grid;gap:4px">
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="mpT4" checked style="width:16px;height:16px;min-width:16px;margin:0;padding:0;flex:none;accent-color:var(--orange,#e0874a)" /> Titik pH 4 (buffer 4.01)</label>
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="mpT7" checked style="width:16px;height:16px;min-width:16px;margin:0;padding:0;flex:none;accent-color:var(--orange,#e0874a)" /> Titik pH 7 (buffer 6.86, offset)</label>
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="mpT9" checked style="width:16px;height:16px;min-width:16px;margin:0;padding:0;flex:none;accent-color:var(--orange,#e0874a)" /> Titik pH 9/10, buffer
      <select id="mpBufBasa" style="width:auto;margin-left:4px"><option value="9.18">9.18</option><option value="10.01">10.01</option></select></label>
  </div>
  <label style="display:block;font-size:12px;margin-top:8px">Offset pH 7 yang ditulis alat (opsional, dari layar "Tulis pH7 ...?", mis. -0.04)
    <input type="number" step="0.01" min="-2" max="2" id="mpOffset" style="width:100%" /></label>
  <button type="button" id="btnMpSimpan" class="calibrate-button" style="width:100%;margin-top:8px">
    CATAT KALIBRASI MODBUS POLL
  </button>
  <div class="calibration-rows" style="margin-top:8px">
    <div><span>Catatan terakhir</span><b id="mpTerakhir">--</b></div>
  </div>
  <div class="warning" id="mpLog" style="margin-top:8px">&gt; SIAP</div>`;

function sisip(id, html, sebelum, acuan) {
  if (el(id) || !acuan) return null;
  const s = document.createElement("section");
  s.className = "data-panel calibration-panel";
  s.id = id;
  s.innerHTML = html;
  if (sebelum) acuan.parentNode.insertBefore(s, acuan);
  else acuan.parentNode.insertBefore(s, acuan.nextSibling);
  return s;
}

const angka = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const fmt = (v, d) => (v === null ? "--" : v.toFixed(d));

function halamanTerbuka() {
  const p = el("page-kalibrasi");
  return !!p && p.classList.contains("active") && !document.hidden;
}

async function muatLive() {
  if (!halamanTerbuka()) return;
  const { data, error } = await supabase
    .from("devices")
    .select("*")
    .eq("project", "hydrosense")
    .eq("name", DEVICE_ID)
    .maybeSingle();
  if (error || !data) {
    el("liveStatus").textContent = "GAGAL MEMBACA";
    return;
  }
  const adaKolom = "live_at" in data;
  const ph = angka(data.live_ph);
  const suhu = angka(data.live_suhu);
  const mv = angka(data.live_ph_mv);
  const tss = angka(data.live_tss);
  const raw = angka(data.live_tss_raw ?? data.tss_raw);
  const pct = angka(data.live_level_pct);
  const jarak = angka(data.live_jarak_cm);
  el("livePh").textContent = fmt(ph, 2);
  el("livePhSub").textContent = `suhu ${fmt(suhu, 1)} °C · ${fmt(mv, 1)} mV`;
  el("liveTss").textContent = fmt(tss, 1);
  el("liveTssSub").textContent = `raw ${fmt(raw, 2)}`;
  el("liveLevel").textContent = pct === null ? "--" : ((pct / 100) * RENTANG_RADAR_CM).toFixed(0);
  el("liveLevelSub").textContent = `jarak radar ${fmt(jarak, 0)} cm`;

  const ms = parseTimestamp(data.live_at);
  const umur = ms === null ? null : Date.now() - ms;
  el("liveUmur").textContent =
    ms === null ? "belum ada" : `${formatDate(ms)} ${formatTime(ms)} (${Math.max(0, Math.round(umur / 1000))} dtk lalu)`;
  const hb = parseTimestamp(data.heartbeat_at);
  const online = hb !== null && Date.now() - hb < BATAS_SEGAR_MS;
  let st;
  if (!adaKolom) st = "PERLU MIGRASI 0024 + FIRMWARE BARU";
  else if (!online) st = "ALAT OFFLINE";
  else if (data.mode === "otomatis") st = "MODE OTOMATIS: LIVE HANYA DI MODE MANUAL";
  else if (umur !== null && umur < BATAS_SEGAR_MS) st = "LIVE";
  else st = "MENUNGGU BACAAN ALAT (15-30 DTK)";
  const s = el("liveStatus");
  s.textContent = st;
  s.style.color = st === "LIVE" ? "var(--neon)" : "var(--orange)";
  const basi = st !== "LIVE";
  ["livePh", "liveTss", "liveLevel"].forEach((id) => (el(id).style.opacity = basi ? "0.45" : "1"));
}

// ---------------- Catat kalibrasi Modbus Poll ----------------
function isiWaktuSekarang() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  el("mpWaktu").value = d.toISOString().slice(0, 16);
}
const logMp = (t, galat) => {
  const b = el("mpLog");
  b.textContent = "> " + t;
  b.style.color = galat ? "var(--orange)" : "";
};

async function muatTerakhirMp() {
  const { data, error } = await supabase
    .from("calibration")
    .select("titik, aksi, nilai, cal_offset, created_at")
    .eq("sensor", "ph")
    .eq("source", "modbus_poll")
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) {
    el("mpTerakhir").textContent = "--";
    return;
  }
  const rows = data || [];
  if (!rows.length) {
    el("mpTerakhir").textContent = "belum ada";
    return;
  }
  const t0 = rows[0].created_at;
  const sesi = rows.filter((r) => r.created_at === t0);
  const nama = (r) =>
    r.titik === "ph4" ? "pH 4" : r.titik === "ph7" ? "pH 7" + (r.cal_offset != null ? ` ${Number(r.cal_offset) >= 0 ? "+" : ""}${Number(r.cal_offset).toFixed(2)}` : "")
      : r.titik === "ph10" ? `pH ${Number(r.nilai) > 9.5 ? "10" : "9"}` : r.titik;
  const bagian = sesi.map((r) => (r.aksi === "verifikasi" ? "cek " : "") + nama(r));
  el("mpTerakhir").textContent = `${formatDate(t0)} ${formatTime(t0).slice(0, 5)} (${bagian.join(", ")})`;
}

async function simpanMp() {
  const btn = el("btnMpSimpan");
  const waktu = el("mpWaktu").value ? new Date(el("mpWaktu").value) : null;
  if (!waktu || Number.isNaN(waktu.getTime())) return logMp("Isi tanggal dan jam kalibrasi.", true);
  if (waktu.getTime() > Date.now() + 5 * 60000) return logMp("Tanggal kalibrasi tidak boleh di masa depan.", true);
  const t4 = el("mpT4").checked, t7 = el("mpT7").checked, t9 = el("mpT9").checked;
  if (!t4 && !t7 && !t9) return logMp("Centang minimal satu titik.", true);
  const basa = Number(el("mpBufBasa").value);
  const offStr = el("mpOffset").value;
  const off = offStr === "" ? null : Number(offStr);
  if (off !== null && (!Number.isFinite(off) || Math.abs(off) > 2)) return logMp("Offset pH 7 harus antara -2 dan +2.", true);
  const created_at = waktu.toISOString();
  const dasar = { device_id: DEVICE_ID, sensor: "ph", aksi: "kalibrasi", sample_index: 0, source: "modbus_poll", created_at };
  const rows = [];
  if (t4) rows.push({ ...dasar, titik: "ph4", nilai: 4.01 });
  if (t7) rows.push({ ...dasar, titik: "ph7", nilai: 6.86, cal_offset: off });
  if (t9) rows.push({ ...dasar, titik: "ph10", nilai: basa });
  const ringkas = [t4 && "pH 4", t7 && "pH 7", t9 && `pH 9/10 (${basa.toFixed(2)})`].filter(Boolean).join(", ");
  if (!confirm(`Catat kalibrasi Modbus Poll ${formatDate(created_at)} ${formatTime(created_at).slice(0, 5)} (${ringkas})?`)) return;
  btn.disabled = true;
  try {
    const { error } = await supabase.from("calibration").insert(rows);
    if (error) throw error;
    logMp(`Tercatat: ${ringkas}. Calibration Status sudah diperbarui.`, false);
    window.dispatchEvent(new Event("ph-cal-done"));
    muatTerakhirMp();
  } catch (e) {
    logMp("Gagal menyimpan: " + e.message, true);
  } finally {
    btn.disabled = false;
  }
}

export function initKalibrasiLive() {
  const status = el("calibration");
  if (!status) return;
  if (sisip("livePanel", HTML_LIVE, true, status)) {
    muatLive();
    setInterval(muatLive, 3000);
    document.addEventListener("visibilitychange", muatLive);
    // Saat pindah ke halaman Kalibrasi, langsung muat tanpa menunggu 3 dtk.
    new MutationObserver(muatLive).observe(el("page-kalibrasi"), { attributes: true, attributeFilter: ["class"] });
  }
  if (sisip("mpCalPanel", HTML_MP, false, status)) {
    isiWaktuSekarang();
    el("btnMpSimpan").addEventListener("click", simpanMp);
    muatTerakhirMp();
  }
}
