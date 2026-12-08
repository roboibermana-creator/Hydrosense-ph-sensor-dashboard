// Control Valve & Pompa — kirim perintah manual ke Supabase (dibaca ESP32 dari device_commands, type=control)
import { supabase, DEVICE_ID } from "./core.js?v=20261208g";
import { alatSegar } from "./alat-status.js?v=20261208g";

export function initControl() {
  const TOGGLE_ON = "gambarpixel/controls/toggle_switch_on_green.png";
  const TOGGLE_OFF = "gambarpixel/controls/toggle_switch_off_red.png";
  const VALVE_OPEN = "gambarpixel/valve/valve-open.png";
  const VALVE_CLOSED = "gambarpixel/valve/valve-closed.png";
  const PUMP_RUN = "gambarpixel/valve/pump-running.png";
  const PUMP_STOP = "gambarpixel/valve/pump-stopped.png";
  // Animasi tangki: penuh 100% dalam 3 mnt 30 dtk saat pompa jalan,
  // kosong dalam 1 mnt saat valve terbuka.
  const TICK_MS = 1500,
    FILL_DETIK = 210,
    DRAIN_DETIK = 60,
    FILL_STEP = 100 / (FILL_DETIK * 1000 / TICK_MS),
    DRAIN_STEP = 100 / (DRAIN_DETIK * 1000 / TICK_MS);
  const CONTROL_TABLE = "device_commands"; // type = "control"

  let valveOpen = false,
    pumpOn = false,
    level = 100,
    sending = false;

  const byId = (id) => document.getElementById(id);
  const panel = byId("page-control-valve");
  if (!panel) return;

  function setControlStatus(text, isError) {
    const el = byId("controlStatusText");
    if (!el) return;
    el.textContent = "> " + text;
    el.style.color = isError ? "var(--orange)" : "";
  }

  function renderControls() {
    byId("valveToggleImg").src = valveOpen ? TOGGLE_ON : TOGGLE_OFF;
    byId("valveToggle").setAttribute("aria-checked", String(valveOpen));
    byId("valveStateLabel").textContent = valveOpen ? "BUKA" : "TUTUP";
    byId("valveStateLabel").className =
      "state-label " + (valveOpen ? "on" : "off");

    byId("pumpToggleImg").src = pumpOn ? TOGGLE_ON : TOGGLE_OFF;
    byId("pumpToggle").setAttribute("aria-checked", String(pumpOn));
    byId("pumpStateLabel").textContent = pumpOn ? "JALAN" : "BERHENTI";
    byId("pumpStateLabel").className =
      "state-label " + (pumpOn ? "on" : "off");

    byId("valveWheelImg").src = valveOpen ? VALVE_OPEN : VALVE_CLOSED;
    byId("valveWheelImg").className =
      "scene-valve " + (valveOpen ? "is-open" : "is-closed");
    byId("pipeLiquid").className =
      "pipe-liquid" + (valveOpen ? " is-flowing" : "");
    byId("pumpMotorImg").src = pumpOn ? PUMP_RUN : PUMP_STOP;
    byId("pumpMotorImg").className =
      "scene-pump " + (pumpOn ? "is-running" : "is-stopped");

    const dv = byId("dashValveState"), dp = byId("dashPumpState");
    if (dv) {
      dv.textContent = valveOpen ? "BUKA" : "TUTUP";
      dv.className = "hmi-state " + (valveOpen ? "on" : "off");
    }
    if (dp) {
      dp.textContent = pumpOn ? "JALAN" : "BERHENTI";
      dp.className = "hmi-state " + (pumpOn ? "on" : "off");
    }
  }

  function renderLevel() {
    level = Math.max(0, Math.min(100, level));
    // Tinggi gambar tangki hanya animasi; teksnya mengikuti float switch yang asli.
    if (floatHighTerakhir === false) level = Math.min(level, LEVEL_MAKS_TANPA_FLOAT);
    byId("tankFill").style.height = level + "%";
    byId("tankLevelLabel").textContent = "";

    const kondisi =
      floatHighTerakhir === true
        ? "Penuh"
        : pumpOn
          ? "Mengisi"
          : valveOpen
            ? "Mengosongkan"
            : floatHighTerakhir === false
              ? "Belum penuh"
              : "--";
    byId("tankCaption").textContent = kondisi;
    byId("chamberLevelText").textContent = kondisi;

    const parts = [];
    if (pumpOn) parts.push("Isi 0,4 L/min (400 mL/mnt)");
    if (valveOpen) parts.push("Buang 18 L/min");
    byId("flowRateText").textContent = parts.length
      ? parts.join(" / ")
      : "0 L/min (Mati)";
  }

  // Float switch terakhir dari alat: true/false, null = belum tahu / alat offline.
  let floatHighTerakhir = null;
  let pumpOnSebelumnya = false;
  const LEVEL_MAKS_TANPA_FLOAT = 95; // 100% hanya bila float switch benar-benar penuh

  function tick() {
    // Pompa baru mulai mengisi (mode apa pun): chamber dianggap kosong lagi,
    // kecuali float switch sudah menyatakan penuh.
    if (pumpOn && !pumpOnSebelumnya && floatHighTerakhir !== true) level = 0;
    pumpOnSebelumnya = pumpOn;
    if (valveOpen && level > 0) level -= DRAIN_STEP;
    if (pumpOn && level < 100) {
      const batas = floatHighTerakhir === true ? 100 : LEVEL_MAKS_TANPA_FLOAT;
      if (level < batas) level = Math.min(level + FILL_STEP, batas);
    }
    renderLevel();
  }

  // Kirim perintah manual ke Supabase. ESP32 membaca baris TERBARU dari
  // tabel device_commands type=control (order by id desc) lalu mengeksekusi ke pin
  // valve/pompa fisik saat mode = "manual".
  let bacaId = 0;
  let bacaSibuk = false;
  // Detik epoch penekanan pompa ON terakhir. Alat yang mengunci pompa karena float switch penuh
  // hanya melepasnya bila angka ini naik (tombol valve/BACA SENSOR tidak ikut melepas kunci).
  let pompaId = 0;
  async function sendControlCommand() {
    sending = true;
    setControlStatus("MENGIRIM PERINTAH...", false);
    try {
      const payload = {
        device_id: DEVICE_ID,
        type: "control",
        status: "aktif",
        params: {
          mode: "manual",
          valve_cmd: valveOpen ? "buka" : "tutup",
          pump_cmd: pumpOn ? "jalan" : "berhenti",
          // Permintaan BACA SENSOR terakhir (detik epoch); dibawa terus supaya tidak hilang bila
          // operator menekan toggle sebelum alat sempat membacanya. Alat hanya bereaksi bila naik.
          ...(bacaId ? { baca_id: bacaId } : {}),
          ...(pompaId ? { pompa_id: pompaId } : {}),
        },
      };
      const { error } = await supabase
        .from(CONTROL_TABLE)
        .insert(payload);
      if (error) throw error;
      setControlStatus("PERINTAH TERKIRIM KE SUPABASE", false);
    } catch (error) {
      console.error("Gagal kirim perintah kontrol:", error);
      setControlStatus("GAGAL KIRIM: " + error.message, true);
      throw error;
    } finally {
      sending = false;
    }
  }

  if (byId("valveToggle")) {
    byId("valveToggle").addEventListener("click", () => {
      if (sending) return;
      valveOpen = !valveOpen;
      valveClickAt = Date.now();
      renderControls();
      sendControlCommand();
    });
  }

  // Status ASLI pompa dari alat (kolom pump_* di tabel devices, ditulis firmware).
  // Dipoll tiap 3 detik; kalau alat menolak (interlock chamber penuh)
  // toggle dikembalikan ke BERHENTI dan muncul peringatan.
  let pumpClickAt = 0;
  const PUMP_SYNC_HOLD_MS = 30000; // setelah klik, status alat yang berbeda diabaikan selama ini
  // Batas offline: lihat alatSegar() di core.js (heartbeat ATAU data terakhir < 90 dtk).

  // true bila heartbeat alat masih segar. Gagal membaca (jaringan/Supabase)
  // dianggap online: pengiriman perintah sendiri yang akan melaporkan galatnya.
  async function alatOnline() {
    try {
      const { data, error } = await supabase
        .from("devices")
        .select("heartbeat_at")
        .eq("project", "hydrosense")
        .eq("name", DEVICE_ID)
        .maybeSingle();
      if (error) return true;
      if (!data || !data.heartbeat_at) return false;
      return alatSegar(data.heartbeat_at);
    } catch (e) {
      return true;
    }
  }

  function tampilkanAlatOffline() {
    const dlg = byId("offlineDialog");
    if (dlg && typeof dlg.showModal === "function") {
      if (!dlg.open) dlg.showModal();
    } else {
      alert("Alat sedang offline. Perintah pompa tidak dikirim.");
    }
  }
  let autoAktif = false; // true = alat mode otomatis & denyutnya segar
  let valveClickAt = 0;
  const VALVE_SYNC_HOLD_MS = 10000; // setelah klik, tunggu alat melapor posisi baru
  let faseSebelumnya = null; // untuk mendeteksi awal siklus

  // Kondisi NYATA alat (denyut tiap 5 dtk di tabel devices): pompa, valve,
  // float switch. Toggle valve mengikuti posisi asli di semua mode; pompa dan
  // level mengikuti di mode otomatis (pompa manual: syncPumpStatus). Float
  // switch HIGH (chamber penuh) langsung melompatkan level ke 100%.
  // Lampu float switch (kondisi asli sensor, bukan animasi chamber):
  // false = hijau (belum penuh), true = merah (penuh), null = abu (offline).
  function setFloatLamp(high) {
    const lamp = byId("floatLamp");
    const teks = byId("floatLampText");
    if (!lamp || !teks) return;
    lamp.className =
      "float-lamp" + (high === true ? " is-full" : high === false ? " is-ok" : "");
    teks.textContent =
      high === true
        ? "1 (Penuh)"
        : high === false
          ? "0 (Belum penuh)"
          : "-- (alat offline)";
  }

  async function syncKondisiAlat() {
    if (!byId("pumpToggle")) return;
    try {
      const { data, error } = await supabase
        .from("devices")
        .select("mode,fase,heartbeat_at,pompa_nyala,valve_buka,float_high")
        .eq("project", "hydrosense")
        .eq("name", DEVICE_ID)
        .maybeSingle();
      if (error || !data) return;
      const segar = alatSegar(data.heartbeat_at);
      autoAktif = segar && data.mode === "otomatis";
      const btnBaca = byId("btnBacaSensor");
      if (btnBaca) btnBaca.disabled = autoAktif || bacaSibuk;
      floatHighTerakhir =
        segar && typeof data.float_high === "boolean" ? data.float_high : null;
      setFloatLamp(floatHighTerakhir);
      if (!segar) return;
      if (autoAktif) {
        // Awal siklus (pompa mulai mengisi): tangki dianggap kosong, karena
        // siklus sebelumnya berakhir dengan pembuangan. Float switch HIGH
        // di bawah tetap menang.
        if (
          data.fase === "siklus: pompa mengisi" &&
          faseSebelumnya !== "siklus: pompa mengisi"
        )
          level = 0;
        faseSebelumnya = data.fase;
        if (
          data.pompa_nyala !== null &&
          Date.now() - pumpClickAt >= PUMP_SYNC_HOLD_MS
        )
          pumpOn = data.pompa_nyala;
        setControlStatus(
          "MODE OTOMATIS: tampilan mengikuti kondisi alat",
          false,
        );
      }
      if (
        data.valve_buka !== null &&
        (autoAktif || Date.now() - valveClickAt >= VALVE_SYNC_HOLD_MS)
      )
        valveOpen = data.valve_buka;
      if (data.float_high === true) level = 100;
      renderControls();
      renderLevel();
    } catch (e) {
      console.error("Gagal baca kondisi alat:", e);
    }
  }
  setInterval(syncKondisiAlat, 3000);
  syncKondisiAlat();
  async function syncPumpStatus() {
    if (sending || !byId("pumpToggle")) return;
    try {
      const { data, error } = await supabase
        .from("devices")
        .select("pump_on,pump_note,pump_updated_at,pompa_nyala,heartbeat_at,ip_address,mac_address")
        .eq("project", "hydrosense")
        .eq("name", DEVICE_ID)
        .maybeSingle();
      if (error || !data) return;
      const netEl = byId("dashDeviceNet");
      if (netEl)
        netEl.textContent =
          "IP " + (data.ip_address || "--") +
          " / MAC " + (data.mac_address || "--");
      // Mode otomatis: tampilan pompa/valve/level diatur syncKondisiAlat()
      // dari kondisi nyata alat, bukan dari status manual yang basi.
      if (autoAktif) return;
      // Heartbeat alat (mode manual tidak mengirim data pH/TSS): kalau
      // status pompa segar (<60 dtk), tandai alat online.
      const hbMs = Date.parse(data.pump_updated_at);
      const statusEl = document.querySelector("#connectionStatus");
      if (
        statusEl &&
        Number.isFinite(hbMs) &&
        Date.now() - hbMs < 60000 &&
        statusEl.textContent === "NO RECENT DATA"
      ) {
        statusEl.textContent = "ALAT ONLINE (MANUAL)";
        document.querySelector("#wifiIcon").className =
          "pixel-icon wifi-icon is-online";
      }
      // Setelah toggle diklik, alat butuh beberapa detik (poll perintah +
      // lapor status) sebelum devices.pump_updated_at ikut berubah. Selama masa
      // tunggu itu, status lama dari alat TIDAK boleh menimpa pilihan
      // user -- kalau tidak, toggle balik sendiri.
      // Ada DUA sumber status: jalur WiFi menulis pump_on + pump_updated_at; jalur LoRa
      // (gateway) hanya menulis pompa_nyala + heartbeat_at. Pakai yang lebih baru, dan
      // jangan timpa pilihan user dengan status basi (mis. tautan LoRa putus: pump_on
      // lama = true akan membuat toggle "berhenti" balik JALAN sendiri).
      const hbLora = Date.parse(data.heartbeat_at);
      const pakaiLora =
        Number.isFinite(hbLora) && (!Number.isFinite(hbMs) || hbLora >= hbMs);
      const stampStatus = pakaiLora ? hbLora : hbMs;
      const nilaiPompa = pakaiLora ? data.pompa_nyala : data.pump_on;
      const segarStatus =
        Number.isFinite(stampStatus) && Date.now() - stampStatus < 60000;
      const sejakKlik = Date.now() - pumpClickAt;
      // Perintah sudah terkirim: toggle bertahan sesuai pilihan user. Selama masa
      // tunggu, status alat yang berbeda (heartbeat sesaat sebelum alat memproses
      // perintah) diabaikan -- kecuali penolakan interlock yang baru.
      const tolakBaru =
        !pakaiLora &&
        data.pump_note === "ditolak_chamber_penuh" &&
        stampStatus >= pumpClickAt - 1000;
      if (sejakKlik < PUMP_SYNC_HOLD_MS && nilaiPompa !== pumpOn && !tolakBaru)
        return;
      if (!segarStatus) return; // alat tidak melapor: tampilan tetap pilihan user
      if (!pakaiLora && data.pump_note === "ditolak_chamber_penuh") {
        pumpOn = false;
        setControlStatus(
          "POMPA DITOLAK ALAT - CHAMBER PENUH (INTERLOCK)",
          true,
        );
      } else if (nilaiPompa !== null && nilaiPompa !== undefined && pumpOn !== nilaiPompa) {
        // null = alat belum pernah melapor status pompa; jangan timpa tampilan.
        pumpOn = nilaiPompa;
        setControlStatus(
          pakaiLora
            ? "STATUS POMPA DARI ALAT (LoRa)"
            : "STATUS POMPA DARI ALAT: " + data.pump_note,
          false,
        );
      }
      renderControls();
      renderLevel();
    } catch (e) {
      console.error("Gagal baca status pompa:", e);
    }
  }
  setInterval(syncPumpStatus, 3000);

  // BACA SENSOR (mode manual): sensor pH, TSS, dan level (radar) tidak dibaca terus-menerus;
  // sekali baca tiap tombol ditekan. Alat membacanya dari baris control (params.baca_id) pada poll
  // berikutnya, lalu data muncul di Dashboard Utama sekitar 10-40 detik kemudian.
  async function bacaSensorSekarang() {
    if (sending || bacaSibuk) return;
    if (autoAktif) {
      setControlStatus("MODE OTOMATIS: baca manual hanya di mode manual", true);
      return;
    }
    const btn = byId("btnBacaSensor");
    const label = byId("bacaSensorLabel");
    bacaSibuk = true;
    if (btn) btn.disabled = true;
    try {
      sending = true; // tahan sinkronisasi status selama pengecekan
      const online = await alatOnline();
      sending = false;
      if (!online) {
        setControlStatus("ALAT OFFLINE - PERMINTAAN BACA TIDAK DIKIRIM", true);
        tampilkanAlatOffline();
        return;
      }
      bacaId = Math.floor(Date.now() / 1000);
      await sendControlCommand();
      setControlStatus("PERMINTAAN BACA SENSOR TERKIRIM - HASIL MUNCUL SEKITAR 10-40 DETIK", false);
      if (label) {
        label.textContent = "DIMINTA";
        label.className = "state-label on";
        setTimeout(() => {
          label.textContent = "SIAP";
          label.className = "state-label off";
        }, 30000);
      }
    } catch (e) {
      sending = false;
    } finally {
      // Beri jeda singkat supaya tidak ditekan beruntun (tiap tekan = satu pembacaan sensor).
      setTimeout(() => {
        bacaSibuk = false;
        if (btn) btn.disabled = autoAktif;
      }, 5000);
    }
  }
  if (byId("btnBacaSensor"))
    byId("btnBacaSensor").addEventListener("click", bacaSensorSekarang);

  if (byId("pumpToggle")) {
    byId("pumpToggle").addEventListener("click", async () => {
      if (sending) return;
      pumpOn = !pumpOn;
      pumpClickAt = Date.now();
      // Klik pompa saat otomatis = pindah ke manual; valve ikut ditutup.
      if (autoAktif) valveOpen = false;
      renderControls();
      // Menyalakan pompa saat alat offline: perintah TIDAK dikirim (supaya tidak
      // dieksekusi tiba-tiba begitu alat online lagi), toggle kembali ke off.
      // Mematikan pompa selalu boleh dikirim.
      if (pumpOn) {
        sending = true; // tahan sinkronisasi status selama pengecekan
        const online = await alatOnline();
        sending = false;
        if (!online) {
          pumpOn = false;
          pumpClickAt = 0;
          renderControls();
          renderLevel();
          setControlStatus("ALAT OFFLINE - PERINTAH POMPA TIDAK DIKIRIM", true);
          tampilkanAlatOffline();
          return;
        }
        pompaId = Math.floor(Date.now() / 1000);
      }
      sendControlCommand();
    });
  }

  if (panel) {
    renderControls();
    renderLevel();
    setInterval(tick, TICK_MS);
  }
}
