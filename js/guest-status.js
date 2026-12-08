// Status valve & pompa untuk kartu Aktuator di Dashboard Utama (hanya baca).
// Di mode operator ini diisi oleh control.js; di mode tamu control.js tidak dimuat.
import { supabase, DEVICE_ID, el } from "./core.js?v=20261208d";
import { alatSegar } from "./alat-status.js?v=20261208d";

// Batas offline: lihat alatSegar() di core.js.

function setState(id, on, textOn, textOff) {
  const e = el(id);
  if (!e) return;
  e.textContent = on === null ? "--" : on ? textOn : textOff;
  e.className = "hmi-state " + (on === null ? "" : on ? "on" : "off");
}

async function poll() {
  try {
    const { data } = await supabase
      .from("devices")
      .select("pompa_nyala, valve_buka, heartbeat_at")
      .eq("project", "hydrosense")
      .eq("name", DEVICE_ID)
      .maybeSingle();
    const fresh = data && alatSegar(data.heartbeat_at);
    setState("dashValveState", fresh ? !!data.valve_buka : null, "BUKA", "TUTUP");
    setState("dashPumpState", fresh ? !!data.pompa_nyala : null, "JALAN", "BERHENTI");
  } catch (e) {
    console.error("Gagal baca status aktuator:", e);
  }
}

export function initGuestStatus() {
  poll();
  setInterval(poll, 4000);
}
