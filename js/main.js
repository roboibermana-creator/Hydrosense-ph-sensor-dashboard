// Titik masuk dashboard.
//
// Peran (lihat js/auth.js dan supabase/migrations/0009_auth_roles.sql):
//   visitor  = belum login   : Dashboard Utama saja, hanya baca
//   tamu     = akun tamu     : semua menu detail, tanpa kontrol
//   operator = akun operator : semua menu dan kontrol
// Modul kontrol, kalibrasi, jadwal, dan editor tata letak hanya DIMUAT untuk operator.
// Catatan: pembatasan tampilan ini bukan pengaman utama; yang mengunci penulisan ke
// alat adalah trigger/RLS di database, yang memeriksa peran akun yang sedang masuk.
import { getAccess } from "./auth.js?v=20261210b";
import { initAuthUi } from "./auth-ui.js?v=20261210b";

const access = await getAccess();
const role = access.role;
document.body.dataset.role = role;
initAuthUi(access);

if (role === "visitor") {
  // Tidak ada halaman lain untuk dibuka: lepas tautan dari kartu KPI sebelum modul lain
  // memasang pendengarnya.
  document.querySelectorAll("[data-goto]").forEach((e) => {
    e.removeAttribute("data-goto");
    e.classList.remove("is-link");
    e.removeAttribute("role");
    e.removeAttribute("tabindex");
  });
}

await import("./nav.js?v=20261210b");
await import("./dashboard.js?v=20261210b");
await import("./rain.js?v=20261210b");

// Kolom teks status kolam (air kering = jadwal otomatis ditolak), untuk semua peran.
const { initKolam } = await import("./kolam.js?v=20261210b");
initKolam();

// Status kalibrasi pH di Dashboard Utama (baca saja, untuk semua peran).
const { initCalibStatus } = await import("./calib-status.js?v=20261210b");
initCalibStatus();

if (role !== "operator") {
  // Status valve/pompa tetap tampil di Dashboard Utama, tapi hanya dibaca.
  const { initGuestStatus } = await import("./guest-status.js?v=20261210b");
  initGuestStatus();
}

// Ekspor Excel pH & TSS: boleh untuk semua peran (data hanya dibaca).
const { initEkspor } = await import("./ekspor.js?v=20261210b");
initEkspor();

if (role === "tamu" || role === "operator") {
  const { initRainPage } = await import("./rain-page.js?v=20261210b");
  initRainPage();
  const { initLokasi } = await import("./lokasi.js?v=20261210b");
  initLokasi();
}

if (role === "operator") {
  const { initPumpLog } = await import("./pump-log.js?v=20261210b");
  initPumpLog();
  // Live sensor & catatan kalibrasi Modbus Poll di halaman Kalibrasi. Dimuat lebih dulu dan
  // terpisah, supaya galat di modul lain tidak membuat panel ini hilang.
  try {
    const { initKalibrasiLive } = await import("./kalibrasi-live.js?v=20261213b");
    initKalibrasiLive();
  } catch (e) {
    console.error("Panel live sensor gagal dimuat:", e);
  }
  const [
    { initControl },
    { initCalibrationTss },
    { initTssFactor },
    { initPhCalibration },
    { initMode },
    { initCountdown },
    { initSchedule },
    { initLayoutEditor },
    { initMinAir },
    { initJaringan },
    { initRainCal },
  ] = await Promise.all([
    import("./control.js?v=20261210b"),
    import("./calibration-tss.js?v=20261210b"),
    import("./tss-factor.js?v=20261210b"),
    import("./ph-calibration.js?v=20261210b"),
    import("./mode.js?v=20261210b"),
    import("./countdown.js?v=20261210b"),
    import("./schedule.js?v=20261210b"),
    import("./layout-editor.js?v=20261210b"),
    import("./min-air.js?v=20261210b"),
    import("./jaringan.js?v=20261210b"),
    import("./rain-cal.js?v=20261210b"),
  ]);

  initControl();
  initCalibrationTss();
  initTssFactor();
  initPhCalibration();
  initMode();
  initCountdown();
  initSchedule();
  initLayoutEditor();
  initMinAir();
  initJaringan();
  initRainCal();
}
