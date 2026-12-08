// Jaringan alat (operator): toggle "pakai WiFi" di halaman KALIBRASI + sinyal "dashboard sedang
// dibuka" untuk alat.
//  - Alat memakai GSM sebagai jalur utama. WiFi hanya dinyalakan alat bila toggle ini ON
//    (devices.wifi_diminta), mis. untuk mempercepat kalibrasi. Alat membacanya dari balasan heartbeat.
//  - Selama halaman kalibrasi/kontrol terbuka, dashboard mengisi devices.wizard_ping tiap ~45 dtk.
//    Alat membandingkan nilainya antar-heartbeat: berubah = dashboard dipakai -> poller wizard,
//    jadwal, dan OTA dipercepat; diam -> diperlambat (hemat kuota GSM).
//  Kolom dibuat oleh migrasi 0017 (supabase/migrations/0017_jaringan_gsm.sql).
import { supabase, DEVICE_ID, el } from "./core.js?v=20261208e";

const HALAMAN_AKTIF = ["page-kalibrasi", "page-control-valve"];
const PING_MS = 45000;
const POLL_STATUS_MS = 6000;
const TOGGLE_ON = "gambarpixel/controls/toggle_switch_on_green.png";
const TOGGLE_OFF = "gambarpixel/controls/toggle_switch_off_red.png";

export function initJaringan() {
  if (!el("wifiDimintaToggle")) return;
  let wifiOn = false;
  let sibuk = false;
  let pingTerakhir = 0;
  let statusTerakhir = 0;
  let halamanPingTerakhir = null;

  const targetAlat = (q) => q.eq("project", "hydrosense").eq("name", DEVICE_ID);
  const halamanAktif = () => document.querySelector(".page-content.active")?.id;
  // Tab di latar belakang tetap dihitung dipakai selama masih di halaman kalibrasi/kontrol (operator
  // sedang menyalin angka di aplikasi lain). Tab ditutup = ping berhenti = alat melambat sendiri.
  const dashboardDipakai = () => HALAMAN_AKTIF.includes(halamanAktif());

  // Isi wizard_ping: waktu + penanda halaman. "|kal" (Kalibrasi) membuat alat membaca sensor
  // berkala di mode manual (wizard kalibrasi butuh nilai segar); "|ctl" (Kontrol) tidak.
  const tagPing = () =>
    new Date().toISOString() + "|" + (halamanAktif() === "page-kalibrasi" ? "kal" : "ctl");

  function log(teks, galat) {
    const e = el("jaringanLog");
    if (!e) return;
    e.textContent = "> " + teks;
    e.style.color = galat ? "var(--orange)" : "";
  }
  const adaMigrasi = (err) => /wifi_diminta|wizard_ping|0017/.test(err?.message || "");

  function renderToggle() {
    el("wifiDimintaToggleImg").src = wifiOn ? TOGGLE_ON : TOGGLE_OFF;
    el("wifiDimintaToggle").setAttribute("aria-checked", String(wifiOn));
    el("wifiDimintaLabel").textContent = wifiOn ? "WIFI ON" : "GSM SAJA";
    el("wifiDimintaLabel").className = "state-label " + (wifiOn ? "on" : "off");
  }

  async function ping(tambahan = {}) {
    pingTerakhir = Date.now();
    halamanPingTerakhir = halamanAktif();
    const { error } = await targetAlat(
      supabase
        .from("devices")
        .update({ wizard_ping: tagPing(), ...tambahan }),
    );
    if (error) {
      console.error("wizard_ping gagal:", error);
      if (adaMigrasi(error)) log("Kolom jaringan belum ada: jalankan migrasi 0017 di Supabase.", true);
    }
    return error;
  }

  async function aturWifi(minta, otomatis) {
    if (sibuk) return;
    sibuk = true;
    try {
      const { data, error } = await targetAlat(
        supabase
          .from("devices")
          .update({ wifi_diminta: minta, wizard_ping: tagPing() }),
      ).select("name");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("baris alat tidak ditemukan di tabel devices");
      pingTerakhir = Date.now();
      wifiOn = minta;
      renderToggle();
      log(
        minta
          ? "WiFi diminta: alat menyalakan WiFi dan memakainya begitu tersambung (sekitar 10-40 detik). Dimatikan otomatis saat halaman ini ditinggalkan."
          : otomatis
            ? "Meninggalkan halaman kalibrasi: permintaan WiFi dilepas, alat kembali ke GSM."
            : "Permintaan WiFi dilepas: alat kembali memakai GSM.",
        false,
      );
    } catch (err) {
      renderToggle();
      log(
        adaMigrasi(err)
          ? "Kolom jaringan belum ada: jalankan migrasi 0017 di Supabase."
          : "Gagal mengubah pilihan WiFi: " + err.message,
        true,
      );
    } finally {
      sibuk = false;
    }
  }

  const umurTeks = (iso) => {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "--";
    const d = Math.max(0, Math.round((Date.now() - t) / 1000));
    return d < 90 ? d + " dtk lalu" : Math.round(d / 60) + " mnt lalu";
  };
  const rssiTeks = (v) => {
    if (v === null || v === undefined) return "--";
    const mutu = v >= -70 ? "baik" : v >= -85 ? "sedang" : "lemah";
    return `${v} dBm (${mutu})`;
  };

  async function muatStatus() {
    statusTerakhir = Date.now();
    const { data, error } = await targetAlat(
      supabase
        .from("devices")
        .select("wifi_diminta,jaringan,gsm_rssi_dbm,hb_gagal,heartbeat_at"),
    ).maybeSingle();
    if (error) {
      if (adaMigrasi(error)) log("Kolom jaringan belum ada: jalankan migrasi 0017 di Supabase.", true);
      return;
    }
    if (!data) return;
    if (!sibuk) {
      wifiOn = !!data.wifi_diminta;
      renderToggle();
    }
    const jalur = data.jaringan ? data.jaringan.toUpperCase() : "--";
    el("jaringanNow").textContent =
      wifiOn && data.jaringan !== "wifi" ? `${jalur} (menunggu WiFi tersambung)` : jalur;
    el("gsmRssiNow").textContent = rssiTeks(data.gsm_rssi_dbm);
    el("hbUmurNow").textContent =
      umurTeks(data.heartbeat_at) +
      (data.hb_gagal ? ` (${data.hb_gagal}x gagal sebelumnya)` : "");
  }

  el("wifiDimintaToggle").addEventListener("click", () => aturWifi(!wifiOn, false));

  setInterval(() => {
    const dipakai = dashboardDipakai();
    // Ping tiap 45 dtk, atau segera saat pindah halaman (penanda |kal/|ctl berubah).
    if (dipakai && (Date.now() - pingTerakhir >= PING_MS || halamanAktif() !== halamanPingTerakhir))
      ping();
    const dikalibrasi = !document.hidden && halamanAktif() === "page-kalibrasi";
    if (dikalibrasi && Date.now() - statusTerakhir >= POLL_STATUS_MS) muatStatus();
    // Pindah dari halaman kalibrasi saat WiFi masih diminta: lepaskan (alat kembali ke GSM).
    if (wifiOn && halamanAktif() !== "page-kalibrasi" && !sibuk) aturWifi(false, true);
  }, 3000);
}
