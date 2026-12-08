// Penilaian online/offline alat (dipakai semua modul status). File terpisah dari core.js supaya
// browser yang masih menyimpan core.js lama tidak gagal memuat dashboard.
import { state, parseTimestamp } from "./core.js?v=20261208i";

// Alat dianggap online bila SALAH SATU sinyalnya masih baru: heartbeat (devices.heartbeat_at)
// ATAU bacaan terakhir di tabel data (pH/TSS/level). Batas 90 dtk = 3x interval heartbeat terpanjang
// lewat GSM (30 dtk), supaya satu heartbeat yang telat tidak langsung menandai alat offline.
export const ALAT_SEGAR_MS = 90000;

export function alatSegar(heartbeatIso) {
  const sekarang = Date.now();
  const hb = Date.parse(heartbeatIso);
  if (Number.isFinite(hb) && sekarang - hb < ALAT_SEGAR_MS) return true;
  const ts = parseTimestamp(state.latestSensorSnapshot?.timestamp);
  return ts !== null && sekarang - ts < ALAT_SEGAR_MS;
}
