// Klien Supabase, id alat, helper umum, dan state bersama antar-modul.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://vupbropaxsqireeullbm.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mvifCe-YeWbL4Wyp3jf1fA_Xwz2P26Z";

// Kata sandi akses (kalau sudah masuk) dikirim sebagai header x-access-key pada SETIAP
// permintaan; database yang memeriksanya (lihat supabase/migrations/0009_auth_roles.sql).
export const ACCESS_KEY_STORE = "hydrosense.accessKey";
const fetchWithKey = (input, init = {}) => {
  const key = localStorage.getItem(ACCESS_KEY_STORE);
  if (!key) return fetch(input, init);
  const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
  headers.set("x-access-key", key);
  return fetch(input, { ...init, headers });
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: fetchWithKey },
});
export const DEVICE_ID = "hydrosense-inlet-01";
export const el = (id) => document.getElementById(id);

// State bersama antar-modul (modul ES tidak boleh menugaskan ulang impor).
export const state = {
  // Bacaan terakhir (diisi tiap refreshDashboard()) -- dipakai panel sampel kalibrasi TSS.
  latestSensorSnapshot: null,
  // Denyut alat terakhir dari tabel devices (diisi countdown.js):
  // { sisa, fase, mode, diterimaMs, hbMs, tssRaw }
  hb: null,
};

export const numeric = (value) => {
  // Number(null) === 0 dan Number("") === 0 -- keduanya HARUS dianggap
  // "tidak ada data" (mis. baris TSS-only dengan ph:null dari Supabase),
  // bukan literal angka 0, supaya tidak salah tampil sebagai pH 0.00.
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export const parseTimestamp = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n < 100000000000 ? n * 1000 : n;
};

export const formatTime = (value) => {
  const ms = parseTimestamp(value);
  if (ms === null) return "--:--:--";
  return new Date(ms).toLocaleTimeString("id-ID", {
    timeZone: "Asia/Makassar",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
};
export const formatDate = (value) => {
  const ms = parseTimestamp(value);
  if (ms === null) return "--.--.----";
  return new Date(ms).toLocaleDateString("id-ID", {
    timeZone: "Asia/Makassar",
  });
};

// Hujan dikirim alat tiap 3 menit ke kolom rain_mm_10min (nama lama dipertahankan).
// Saringan konfirmasi sudah dijalankan DI ALAT (Config.h: RAIN_AMBANG_MM_JAM = 12,4 mm/jam
// dalam 3 menit = 3 ketukan x 0,31 mm), jadi dashboard tidak menyaring lagi supaya tidak
// tersaring dua kali. Samakan angka di bawah bila Config.h diubah (hanya untuk keterangan).
export const RAIN_MM_PER_TIP = 0.31;
export const RAIN_SLOT_MENIT = 3;
export const RAIN_AMBANG_MM_JAM = 12.4;
export const RAIN_MIN_KETUKAN = 3;
export function saringSlot(mm) {
  return mm === null || mm === undefined ? null : mm;
}
