-- Hujan per selang 10 menit (jumlah hujan sejak kiriman sebelumnya), bukan jendela 1 jam.
-- JALANKAN MANUAL di SQL Editor project vupbropaxsqireeullbm SEBELUM firmware baru diunggah.
-- Aman dijalankan ulang.
alter table public."Hydrosense table" add column if not exists rain_mm_10min numeric;
