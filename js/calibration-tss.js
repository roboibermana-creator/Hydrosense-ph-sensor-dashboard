// ---------------- Kalibrasi TSS (slope & offset) ----------------
// Faktor Y = slope*X + offset dihitung dari tabel calibration (sensor=tss, aksi=kalibrasi)
// (regresi linear least squares, sama seperti calibrateLinearRegression()
// di firmware) atau diisi manual, lalu disimpan ke calibration (aksi=faktor).
// ESP32 membaca baris terbaru tabel itu secara berkala dan menerapkannya.
import { supabase, DEVICE_ID, el, numeric, state } from "./core.js?v=20261208g";

export function initCalibrationTss() {

  function setTssCalLog(text, isError) {
    const box = el("tssCalLog");
    if (!box) return;
    box.textContent = "> " + text;
    box.style.color = isError ? "var(--orange)" : "";
  }

  async function muatKalibrasiTssAktif() {
    const { data, error } = await supabase
      .from("calibration")
      .select("slope, cal_offset, source, created_at")
      .eq("sensor", "tss")
      .eq("aksi", "faktor")
      .order("id", { ascending: false })
      .limit(1);

    const slopeEl = el("tssCalSlopeNow");
    const offsetEl = el("tssCalOffsetNow");
    const metaEl = el("tssCalMetaNow");

    if (error) {
      // Gagal baca bukan berarti belum ada kalibrasi: jangan tampilkan 1 / 0.
      if (slopeEl) slopeEl.textContent = "--";
      if (offsetEl) offsetEl.textContent = "--";
      if (metaEl) metaEl.textContent = "! GAGAL MEMUAT: " + error.message;
      return;
    }

    if (!data || data.length === 0) {
      if (slopeEl) slopeEl.textContent = "1.000000";
      if (offsetEl) offsetEl.textContent = "0.000000";
      if (metaEl)
        metaEl.textContent =
          "! BELUM ADA KALIBRASI (default slope=1, offset=0)";
      return;
    }

    const row = data[0];
    if (slopeEl) slopeEl.textContent = Number(row.slope).toFixed(6);
    if (offsetEl)
      offsetEl.textContent = Number(row.cal_offset).toFixed(6);
    if (metaEl) {
      const waktu = row.created_at
        ? new Date(row.created_at).toLocaleString("id-ID", {
            timeZone: "Asia/Makassar",
          })
        : "-";
      metaEl.textContent =
        (row.source === "manual" ? "MANUAL" : "REGRESI OTOMATIS") +
        " · " +
        waktu;
    }
  }

  function leastSquares(points) {
    // Y = slope*X + offset -- rumus sama dgn calibrateLinearRegression()
    // di TSS_Sensor.cpp (firmware)
    const n = points.length;
    let sumX = 0,
      sumY = 0,
      sumXY = 0,
      sumX2 = 0;
    for (const p of points) {
      sumX += p.x;
      sumY += p.y;
      sumXY += p.x * p.y;
      sumX2 += p.x * p.x;
    }
    const denom = n * sumX2 - sumX * sumX;
    if (denom === 0) return null;
    const slope = (n * sumXY - sumX * sumY) / denom;
    const offset = (sumY - slope * sumX) / n;
    return { slope, offset };
  }

  async function hitungKalibrasiTssOtomatis() {
    const btn = el("btnHitungKalibrasiTss");
    if (btn) btn.disabled = true;
    setTssCalLog("Mengambil sample kalibrasi...", false);
    try {
      const { data, error } = await supabase
        .from("calibration")
        .select("standard:titik, tss:nilai, raw_value")
        .eq("sensor", "tss")
        .eq("aksi", "kalibrasi");
      if (error) throw error;

      // Rata-ratakan tiap titik standard (std_a/b/c) dulu supaya noise
      // antar-sample tidak ikut merusak garis regresi, baru fit garis
      // lurus lewat titik rata-rata tsb.
      const grup = {};
      for (const row of data || []) {
        const raw = numeric(row.raw_value);
        const actual = numeric(row.tss);
        if (raw === null || actual === null) continue;
        if (!grup[row.standard])
          grup[row.standard] = { sumRaw: 0, sumActual: 0, n: 0 };
        grup[row.standard].sumRaw += raw;
        grup[row.standard].sumActual += actual;
        grup[row.standard].n += 1;
      }

      const titik = Object.values(grup)
        .filter((g) => g.n > 0)
        .map((g) => ({ x: g.sumRaw / g.n, y: g.sumActual / g.n }));

      if (titik.length < 2) {
        setTssCalLog(
          "Gagal: butuh minimal 2 titik standard dengan sample lengkap (raw_value & tss terisi).",
          true,
        );
        return;
      }

      const hasil = leastSquares(titik);
      if (!hasil) {
        setTssCalLog(
          "Gagal: raw_value pada semua titik sama (tidak ada variasi).",
          true,
        );
        return;
      }

      const { error: insertError } = await supabase
        .from("calibration")
        .insert({
          device_id: DEVICE_ID,
          sensor: "tss",
          aksi: "faktor",
          slope: hasil.slope,
          cal_offset: hasil.offset,
          source: "regression",
          points_count: titik.length,
        });
      if (insertError) throw insertError;

      setTssCalLog(
        `Berhasil: Y = ${hasil.slope.toFixed(6)}X + ${hasil.offset.toFixed(6)} (dari ${titik.length} titik standard)`,
        false,
      );
      await muatKalibrasiTssAktif();
    } catch (err) {
      setTssCalLog("Gagal hitung kalibrasi: " + err.message, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function setTssSlopeLog(text, isError) {
    const box = el("tssSlopeLog");
    if (!box) return;
    box.textContent = "> " + text;
    box.style.color = isError ? "var(--orange)" : "";
  }

  // Terima koma desimal (Excel Indonesia) dan tanda minus hasil salin-tempel
  // rumus. Kolom kosong = tidak valid, bukan 0 (Number("") menghasilkan 0).
  function bacaAngka(id) {
    const teks = (el(id)?.value || "")
      .trim()
      .replace(/[−–]/g, "-")
      .replace(/\s+/g, "")
      .replace(",", ".");
    return teks === "" ? NaN : Number(teks);
  }

  async function simpanKalibrasiTssManual() {
    const btn = el("btnSimpanManualTss");
    const slope = bacaAngka("inputManualSlope");
    const offset = bacaAngka("inputManualOffset");
    if (!Number.isFinite(slope) || !Number.isFinite(offset)) {
      setTssSlopeLog("Isi slope & offset dengan angka yang valid.", true);
      return;
    }
    if (slope <= 0) {
      setTssSlopeLog("Slope harus lebih besar dari 0.", true);
      return;
    }
    const rumus = `TSS = ${slope} × raw ${offset < 0 ? "-" : "+"} ${Math.abs(offset)}`;
    if (!confirm(`Simpan dan pakai di alat?\n${rumus}`)) return;
    if (btn) btn.disabled = true;
    try {
      const { error } = await supabase
        .from("calibration")
        .insert({
          device_id: DEVICE_ID,
          sensor: "tss",
          aksi: "faktor",
          slope,
          cal_offset: offset,
          source: "manual",
        });
      if (error) throw error;
      setTssSlopeLog(`Tersimpan: ${rumus}`, false);
      await muatKalibrasiTssAktif();
    } catch (err) {
      setTssSlopeLog("Gagal simpan: " + err.message, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  if (el("btnHitungKalibrasiTss")) {
    el("btnHitungKalibrasiTss").addEventListener(
      "click",
      hitungKalibrasiTssOtomatis,
    );
  }
  if (el("btnSimpanManualTss")) {
    el("btnSimpanManualTss").addEventListener(
      "click",
      simpanKalibrasiTssManual,
    );
  }

  // -------- Input sample kalibrasi (raw sensor + gravimetri manual) --------
  function setTssSampleLog(text, isError) {
    const box = el("tssSampleLog");
    if (!box) return;
    box.textContent = "> " + text;
    box.style.color = isError ? "var(--orange)" : "";
  }

  function tampilkanRawTssTerkini() {
    const rawEl = el("tssCalRawNow");
    if (!rawEl) return;
    const raw = state.hb?.tssRaw;
    rawEl.textContent = raw === null || raw === undefined
      ? "--"
      : raw.toFixed(2) + " mg/L";
  }
  // Bacaan raw datang dari refreshDashboard() (siklus lain) -- cukup
  // dipoll pelan di sini supaya panel ini selalu ikut update.
  setInterval(tampilkanRawTssTerkini, 2000);
  tampilkanRawTssTerkini();

  // Ambil pembacaan: kumpulkan N bacaan raw baru (satu per denyut alat), buang
  // 20% terendah dan 20% tertinggi (trimmed mean), lalu KUNCI hasilnya ke kolom
  // Raw TSS Manual. Nilai tidak berubah lagi sampai tombol ditekan ulang.
  let pengambil = null;

  function trimmedMean(nilai) {
    const urut = [...nilai].sort((x, y) => x - y);
    const buang = Math.floor(urut.length * 0.15);
    const dipakai = urut.slice(buang, urut.length - buang);
    const mean = dipakai.reduce((a, b) => a + b, 0) / dipakai.length;
    const sd = dipakai.length > 1 ? Math.sqrt(dipakai.reduce((a, b) => a + (b - mean) ** 2, 0) / (dipakai.length - 1)) : 0;
    return { mean, sd, n: dipakai.length };
  }

  function selesaiAmbil() {
    clearInterval(pengambil.timer);
    pengambil = null;
    const btn = el("btnAmbilTss");
    if (btn) btn.textContent = "AMBIL PEMBACAAN (TRIMMED MEAN)";
  }

  function ambilPembacaanTss() {
    if (pengambil) return; // sedang berjalan
    const target = Math.min(30, Math.max(5, Math.round(Number(el("tssTrimN")?.value) || 10)));
    const btn = el("btnAmbilTss");
    pengambil = { nilai: [], hbTerakhir: state.hb?.hbMs ?? null, mulai: Date.now() };
    if (btn) btn.textContent = `MENGUMPULKAN 0/${target}...`;
    setTssSampleLog(`Mengumpulkan ${target} bacaan baru dari alat (satu per denyut)...`, false);
    pengambil.timer = setInterval(() => {
      const hb = state.hb;
      if (hb && hb.tssRaw !== null && hb.tssRaw !== undefined && hb.hbMs !== pengambil.hbTerakhir) {
        pengambil.hbTerakhir = hb.hbMs;
        pengambil.nilai.push(hb.tssRaw);
        if (btn) btn.textContent = `MENGUMPULKAN ${pengambil.nilai.length}/${target}...`;
      }
      if (pengambil.nilai.length >= target) {
        const { mean, sd, n } = trimmedMean(pengambil.nilai);
        el("tssCalLocked").textContent = mean.toFixed(2) + " mg/L";
        el("tssCalSd").textContent = `${sd.toFixed(2)} / ${n} dari ${target}`;
        el("inputRawManualTss").value = mean.toFixed(2);
        setTssSampleLog(`Terkunci: ${mean.toFixed(2)} mg/L (trimmed mean ${n} dari ${target} bacaan, SD ${sd.toFixed(2)}). Tekan tombol lagi untuk mengambil ulang.`, false);
        selesaiAmbil();
      } else if (Date.now() - pengambil.mulai > 300000) {
        setTssSampleLog("Gagal: tidak ada bacaan baru dari alat dalam 5 menit (alat offline?).", true);
        selesaiAmbil();
      }
    }, 1000);
  }
  el("btnAmbilTss")?.addEventListener("click", ambilPembacaanTss);

  async function simpanSampleKalibrasiTss() {
    const btn = el("btnSimpanSampleTss");
    const standard = el("selectStandardTss")?.value;
    const gravimetri = Number(el("inputGravimetriTss")?.value);

    // Prioritaskan input manual (dibaca dari Serial Monitor 'T') --
    // tidak tergantung ESP32 harus online/berhasil kirim ke
    // Hydrosense table dulu, yang sering gagal kalau WiFi tidak stabil.
    const rawManualStr = el("inputRawManualTss")?.value;
    const rawManual =
      rawManualStr !== "" && rawManualStr !== undefined
        ? Number(rawManualStr)
        : null;
    const raw =
      rawManual !== null && Number.isFinite(rawManual)
        ? rawManual
        : state.hb?.tssRaw;

    if (raw === null || raw === undefined) {
      setTssSampleLog(
        "Raw TSS belum tersedia -- isi 'Raw TSS Manual' (baca dari Serial Monitor 'T'), atau pastikan alat online & sudah kirim data.",
        true,
      );
      return;
    }
    if (!Number.isFinite(gravimetri)) {
      setTssSampleLog("Isi nilai gravimetri dengan angka yang valid.", true);
      return;
    }

    if (btn) btn.disabled = true;
    try {
      // sample_index harus 1-20 (constraint tabel) -- pakai jumlah
      // sample "kalibrasi" yang sudah ada untuk standard ini + 1.
      const { count, error: countError } = await supabase
        .from("calibration")
        .select("id", { count: "exact", head: true })
        .eq("sensor", "tss")
        .eq("titik", standard)
        .eq("aksi", "kalibrasi");
      if (countError) throw countError;

      const sampleIndex = (count || 0) + 1;
      if (sampleIndex > 20) {
        setTssSampleLog(
          `Sudah ada 20 sample untuk ${standard}. Hapus sample lama dulu di Supabase kalau mau ulangi titik ini.`,
          true,
        );
        return;
      }

      const { error } = await supabase
        .from("calibration")
        .insert({
          device_id: DEVICE_ID,
          sensor: "tss",
          titik: standard,
          aksi: "kalibrasi",
          sample_index: sampleIndex,
          nilai: gravimetri,
          suhu: state.latestSensorSnapshot?.temp ?? 0,
          raw_value: raw,
        });
      if (error) throw error;

      setTssSampleLog(
        `Sample #${sampleIndex} untuk ${standard} disimpan (raw=${raw.toFixed(2)}, gravimetri=${gravimetri}).`,
        false,
      );
      if (el("inputGravimetriTss")) el("inputGravimetriTss").value = "";
      if (el("inputRawManualTss")) el("inputRawManualTss").value = "";
      // Titik standard berikutnya perlu pembacaan baru.
      if (el("tssCalLocked")) el("tssCalLocked").textContent = "--";
      if (el("tssCalSd")) el("tssCalSd").textContent = "--";
    } catch (err) {
      setTssSampleLog("Gagal simpan sample: " + err.message, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  if (el("btnSimpanSampleTss")) {
    el("btnSimpanSampleTss").addEventListener(
      "click",
      simpanSampleKalibrasiTss,
    );
  }

  muatKalibrasiTssAktif();
}
