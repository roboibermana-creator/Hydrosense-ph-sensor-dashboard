// Pengaturan grafik per parameter: rentang sumbu Y dan garis batas bawah/atas.
// Disimpan di devices.batas_grafik (jsonb) supaya sama di semua perangkat; hanya operator yang
// boleh mengubah (migrasi 0019). Isian kosong = bawaan.
import { supabase, DEVICE_ID } from "./core.js?v=20261209b";

const PARAM = [
  { k: "ph", nama: "pH", satuan: "pH", bawaan: ["otomatis", "otomatis", "6", "9"] },
  { k: "tss", nama: "TSS", satuan: "mg/L", bawaan: ["otomatis", "otomatis", "-", "200"] },
  { k: "wl", nama: "Tinggi air", satuan: "cm", bawaan: ["otomatis", "otomatis", "", "-"] },
  { k: "rain", nama: "Hujan", satuan: "mm", bawaan: ["0", "otomatis", "-", "-"] },
];
const ISIAN = ["yMin", "yMax", "min", "max"];

let simpanan = {};
export const setelan = (k) => simpanan[k] || {};
export const muatSetelan = (nilai) => (simpanan = nilai || {});

/** Pasang tombol #aturGrafik. `minAir()` = batas bawah tinggi air (diatur di Kalibrasi). */
export function pasangEditorGrafik({ minAir, onSimpan }) {
  const tombol = document.getElementById("aturGrafik");
  if (!tombol) return;
  const dialog = document.createElement("dialog");
  dialog.className = "rentang-dialog grafik-dialog";
  dialog.innerHTML = `
    <h3>Atur grafik</h3>
    <table>
      <thead><tr><th>Parameter</th><th>Sumbu Y bawah</th><th>Sumbu Y atas</th>
        <th>Garis batas bawah</th><th>Garis batas atas</th></tr></thead>
      <tbody>${PARAM.map(
        (p) => `<tr><th>${p.nama} (${p.satuan})</th>${ISIAN.map(
          (f, i) =>
            `<td><input type="number" step="any" data-k="${p.k}" data-f="${f}" placeholder="${p.bawaan[i]}"
              aria-label="${p.nama} ${f}" ${p.k === "wl" && f === "min" ? "disabled" : ""}></td>`,
        ).join("")}</tr>`,
      ).join("")}</tbody>
    </table>
    <p>Kosong = otomatis (sumbu mengikuti data) / baku mutu bawaan (garis batas). Batas bawah tinggi air mengikuti batas minimal siklus di menu Kalibrasi.</p>
    <p class="r-galat" role="alert"></p>
    <div class="grafik-aksi">
      <button type="button" class="hmi-btn g-simpan">Simpan</button>
      <button type="button" class="hmi-btn g-bawaan">Kosongkan semua</button>
      <button type="button" class="hmi-btn g-batal">Batal</button>
    </div>`;
  document.body.appendChild(dialog);
  const galat = dialog.querySelector(".r-galat");
  const isian = [...dialog.querySelectorAll("input")];

  tombol.addEventListener("click", () => {
    isian.forEach((i) => {
      i.value = setelan(i.dataset.k)[i.dataset.f] ?? "";
      if (i.disabled) i.value = minAir();
    });
    galat.textContent = "";
    dialog.showModal();
  });
  dialog.querySelector(".g-batal").addEventListener("click", () => dialog.close());
  dialog.querySelector(".g-bawaan").addEventListener("click", () =>
    isian.forEach((i) => !i.disabled && (i.value = "")),
  );
  dialog.querySelector(".g-simpan").addEventListener("click", async () => {
    const baru = {};
    for (const i of isian) {
      if (i.disabled || i.value === "") continue;
      (baru[i.dataset.k] ||= {})[i.dataset.f] = Number(i.value);
    }
    for (const p of PARAM) {
      const s = baru[p.k] || {};
      if ((s.yMin !== undefined && s.yMax !== undefined && s.yMax <= s.yMin) || (s.min !== undefined && s.max !== undefined && s.max <= s.min)) {
        galat.textContent = `${p.nama}: nilai atas harus lebih besar dari nilai bawah.`;
        return;
      }
    }
    galat.textContent = "Menyimpan...";
    const { data, error } = await supabase
      .from("devices")
      .update({ batas_grafik: baru })
      .eq("project", "hydrosense")
      .eq("name", DEVICE_ID)
      .select("id");
    if (error || !data?.length) {
      galat.textContent = /batas_grafik/.test(error?.message || "")
        ? "Gagal: jalankan dulu migrasi 0019 di Supabase."
        : "Gagal menyimpan: " + (error?.message || "alat tidak ditemukan");
      return;
    }
    muatSetelan(baru);
    dialog.close();
    onSimpan();
  });
}
