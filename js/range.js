// Pemilih rentang waktu riwayat (gaya Zabbix): daftar cepat + Dari/Sampai sampai menit.
// Satu rentang dipakai bersama semua grafik dan riwayat pompa. Jam selalu WITA.
// "Terbaru" (bawaan) = pembacaan terakhir tanpa melihat jam, jadi tetap terisi saat alat offline.
const WITA = 8 * 3600e3;
const MENIT = 60e3;
const JAM = 3600e3;
const HARI = 86400e3;
const HALAMAN = 1000; // batas baris per permintaan Supabase
const MAKS_HALAMAN = 20;

const awalHari = (t) => Math.floor((t + WITA) / HARI) * HARI - WITA;
const awalMinggu = (t) => awalHari(t) - ((new Date(t + WITA).getUTCDay() + 6) % 7) * HARI;
const awalBulan = (t, geser = 0) => {
  const d = new Date(t + WITA);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + geser, 1) - WITA;
};
const awalTahun = (t, geser = 0) => Date.UTC(new Date(t + WITA).getUTCFullYear() + geser, 0, 1) - WITA;

const mundur = (lama) => (n) => [n - lama, n];

// [kunci, label, fungsi(sekarang) -> [dari, sampai]], dikelompokkan per kolom.
const KOLOM = [
  [
    ["h2", "2 hari terakhir", mundur(2 * HARI)],
    ["h7", "7 hari terakhir", mundur(7 * HARI)],
    ["h30", "30 hari terakhir", mundur(30 * HARI)],
    ["b3", "3 bulan terakhir", mundur(91 * HARI)],
    ["b6", "6 bulan terakhir", mundur(182 * HARI)],
    ["t1", "1 tahun terakhir", mundur(365 * HARI)],
    ["t2", "2 tahun terakhir", mundur(730 * HARI)],
  ],
  [
    ["kemarin", "Kemarin", (n) => [awalHari(n) - HARI, awalHari(n) - 1]],
    ["kemarinlusa", "Kemarin lusa", (n) => [awalHari(n) - 2 * HARI, awalHari(n) - HARI - 1]],
    ["harimglalu", "Hari ini minggu lalu", (n) => [awalHari(n) - 7 * HARI, awalHari(n) - 6 * HARI - 1]],
    ["mglalu", "Minggu lalu", (n) => [awalMinggu(n) - 7 * HARI, awalMinggu(n) - 1]],
    ["blnlalu", "Bulan lalu", (n) => [awalBulan(n, -1), awalBulan(n) - 1]],
    ["thnlalu", "Tahun lalu", (n) => [awalTahun(n, -1), awalTahun(n) - 1]],
  ],
  [
    ["hariini", "Hari ini", (n) => [awalHari(n), awalHari(n) + HARI - 1]],
    ["mgini", "Minggu ini", (n) => [awalMinggu(n), awalMinggu(n) + 7 * HARI - 1]],
    ["blnini", "Bulan ini", (n) => [awalBulan(n), awalBulan(n, 1) - 1]],
    ["thnini", "Tahun ini", (n) => [awalTahun(n), awalTahun(n, 1) - 1]],
  ],
  [
    ["m5", "5 menit terakhir", mundur(5 * MENIT)],
    ["m15", "15 menit terakhir", mundur(15 * MENIT)],
    ["m30", "30 menit terakhir", mundur(30 * MENIT)],
    ["j1", "1 jam terakhir", mundur(JAM)],
    ["j3", "3 jam terakhir", mundur(3 * JAM)],
    ["j6", "6 jam terakhir", mundur(6 * JAM)],
    ["j12", "12 jam terakhir", mundur(12 * JAM)],
    ["h1", "1 hari terakhir", mundur(HARI)],
  ],
];
const PRESET = new Map(KOLOM.flat().map(([k, label, f]) => [k, { label, f }]));

let pilihan = { key: "terbaru" };
const pendengar = [];
let dialog = null;

const fmt = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Makassar",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
export const fmtTanggalJam = (ms) => fmt.format(new Date(ms)).replace(",", "");

// null = "Terbaru"; selain itu { dari, sampai } dalam ms.
export function batasRentang() {
  if (pilihan.key === "terbaru") return null;
  if (pilihan.key === "custom") return { dari: pilihan.dari, sampai: pilihan.sampai };
  const [dari, sampai] = PRESET.get(pilihan.key).f(Date.now());
  return { dari, sampai };
}

export function labelRentang() {
  if (pilihan.key === "terbaru") return "Terbaru";
  if (pilihan.key === "custom") return fmtTanggalJam(pilihan.dari) + " – " + fmtTanggalJam(pilihan.sampai);
  return PRESET.get(pilihan.key).label;
}

export const kunciRentang = () =>
  pilihan.key === "custom" ? `${pilihan.dari}-${pilihan.sampai}` : pilihan.key;

export const onRentangBerubah = (fn) => pendengar.push(fn);

// Teks tombol pembuka pemilih. Tombol dengan data-label (kartu tren) menampilkan label itu,
// ditambah rentang terpilih bila bukan "Terbaru"; selain itu teks rentang saja.
function teksTombol(b) {
  const label = b.dataset.label;
  if (!label) return "🕒 " + labelRentang();
  return pilihan.key === "terbaru" ? "🕒 " + label : "🕒 " + label + ": " + labelRentang();
}

function ganti(baru) {
  pilihan = baru;
  document.querySelectorAll(".rentang-btn").forEach((b) => (b.textContent = teksTombol(b)));
  dialog?.close();
  pendengar.forEach((fn) => fn());
}

// Nilai <input type=datetime-local> dibaca & diisi sebagai WITA.
const keInput = (ms) => new Date(ms + WITA).toISOString().slice(0, 16);
const dariInput = (v) => Date.parse(v + ":00+08:00");

function buatDialog() {
  dialog = document.createElement("dialog");
  dialog.className = "rentang-dialog";
  dialog.innerHTML = `
    <div class="rentang-isi">
      <div class="rentang-custom">
        <label>Dari<input type="datetime-local" class="r-dari" /></label>
        <label>Sampai<input type="datetime-local" class="r-sampai" /></label>
        <button type="button" class="hmi-btn hmi-btn-utama r-pakai">Terapkan</button>
        <p class="r-galat" role="status"></p>
        <button type="button" class="hmi-btn r-terbaru">Terbaru (live)</button>
        <button type="button" class="hmi-btn r-tutup">Tutup</button>
      </div>
      <div class="rentang-cepat">${KOLOM.map(
        (k) => `<div>${k.map(([key, label]) => `<button type="button" data-r="${key}">${label}</button>`).join("")}</div>`,
      ).join("")}</div>
    </div>`;
  document.body.appendChild(dialog);
  const q = (s) => dialog.querySelector(s);
  q(".r-pakai").addEventListener("click", () => {
    const dari = dariInput(q(".r-dari").value);
    const sampai = dariInput(q(".r-sampai").value);
    if (!Number.isFinite(dari) || !Number.isFinite(sampai) || sampai <= dari) {
      q(".r-galat").textContent = "Isi Dari dan Sampai; Sampai harus setelah Dari.";
      return;
    }
    ganti({ key: "custom", dari, sampai: sampai + MENIT - 1 });
  });
  q(".r-terbaru").addEventListener("click", () => ganti({ key: "terbaru" }));
  q(".r-tutup").addEventListener("click", () => dialog.close());
  dialog.querySelectorAll("[data-r]").forEach((b) =>
    b.addEventListener("click", () => ganti({ key: b.dataset.r })),
  );
}

function buka() {
  if (!dialog) buatDialog();
  const b = batasRentang() || { dari: Date.now() - HARI, sampai: Date.now() };
  dialog.querySelector(".r-dari").value = keInput(b.dari);
  dialog.querySelector(".r-sampai").value = keInput(Math.min(b.sampai, Date.now()));
  dialog.querySelector(".r-galat").textContent = "";
  dialog.querySelectorAll("[data-r]").forEach((e) => e.classList.toggle("on", e.dataset.r === pilihan.key));
  dialog.showModal();
}

// Isi setiap elemen .pilih-rentang dengan tombol pembuka pemilih.
export function pasangPemilih() {
  document.querySelectorAll(".pilih-rentang").forEach((host) => {
    if (host.firstElementChild) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hmi-btn rentang-btn";
    if (host.dataset.label) b.dataset.label = host.dataset.label;
    b.textContent = teksTombol(b);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      buka();
    });
    host.appendChild(b);
  });
}

// Semua baris pada rentang (urut waktu naik). buat() mengembalikan query baru yang sudah
// difilter jenis barisnya; paling banyak MAKS_HALAMAN halaman TERBARU.
export async function ambilSemua(buat, kolomWaktu, batas) {
  const baris = [];
  for (let i = 0; i < MAKS_HALAMAN; i++) {
    const { data, error } = await buat()
      .gte(kolomWaktu, new Date(batas.dari).toISOString())
      .lte(kolomWaktu, new Date(batas.sampai).toISOString())
      .order(kolomWaktu, { ascending: false })
      .range(i * HALAMAN, i * HALAMAN + HALAMAN - 1);
    if (error) throw error;
    baris.push(...data);
    if (data.length < HALAMAN) break;
  }
  return baris.reverse();
}

// Ringkas jadi paling banyak ~maks titik (rata-rata per kelompok waktu) supaya grafik tetap ringan.
export function ringkas(baris, maks = 600) {
  if (baris.length <= maks) return baris;
  const n = Math.ceil(baris.length / maks);
  const hasil = [];
  for (let i = 0; i < baris.length; i += n) {
    const grup = baris.slice(i, i + n);
    const r = { ...grup[Math.floor(grup.length / 2)] };
    for (const k of Object.keys(r)) {
      if (k === "timestamp" || k === "id") continue;
      const v = grup.map((g) => g[k]).filter((x) => x !== null && x !== undefined).map(Number);
      r[k] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    }
    hasil.push(r);
  }
  return hasil;
}
