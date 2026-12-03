-- Pilihan radar untuk mode otomatis, diatur dari menu KALIBRASI dashboard:
--   pakai_radar = true  : siklus memeriksa tinggi air kolam (radar) sebelum mulai
--   pakai_radar = false : tanpa radar, tinggi air tidak diperiksa
-- NULL = pakai pilihan lokal alat (Serial 'J'). Alat membaca kolom ini tiap ~30 dtk.
-- JALANKAN MANUAL di SQL Editor project vupbropaxsqireeullbm. Tanpa migrasi ini alat hanya
-- mencetak peringatan [KOLAM]; fungsi lain tidak terpengaruh.
alter table public.devices add column if not exists pakai_radar boolean;

create or replace function public.guard_devices() returns trigger
language plpgsql as $$
begin
  if not public.is_api_role() or public.is_operator() then
    return new;
  end if;
  if (new.interval_detik, new.pompa_detik, new.valve_detik, new.baca_sensor_detik,
      new.stabil_detik, new.sampel_ms, new.trim_persen, new.name, new.project,
      new.min_air_cm, new.max_air_cm, new.pakai_radar)
     is distinct from
     (old.interval_detik, old.pompa_detik, old.valve_detik, old.baca_sensor_detik,
      old.stabil_detik, old.sampel_ms, old.trim_persen, old.name, old.project,
      old.min_air_cm, old.max_air_cm, old.pakai_radar) then
    raise exception 'Hanya operator yang boleh mengubah jadwal, batas/tinggi air, radar, atau identitas alat'
      using errcode = '42501';
  end if;
  return new;
end $$;
