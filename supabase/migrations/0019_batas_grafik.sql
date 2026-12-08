-- Pengaturan grafik (rentang sumbu Y & garis batas) yang diisi operator di dashboard.
-- JALANKAN MANUAL di SQL Editor project vupbropaxsqireeullbm. Aman dijalankan ulang.
alter table public.devices add column if not exists batas_grafik jsonb;

-- batas_grafik hanya boleh diubah operator.
create or replace function public.guard_devices() returns trigger
language plpgsql as $$
begin
  if not public.is_api_role() or public.is_operator() then
    return new;
  end if;
  if (new.interval_detik, new.pompa_detik, new.valve_detik, new.baca_sensor_detik,
      new.stabil_detik, new.sampel_ms, new.trim_persen, new.name, new.project,
      new.min_air_cm, new.max_air_cm, new.pakai_radar, new.wifi_diminta, new.wizard_ping,
      new.jadwal_mulai, new.lokasi_teks, new.batas_grafik)
     is distinct from
     (old.interval_detik, old.pompa_detik, old.valve_detik, old.baca_sensor_detik,
      old.stabil_detik, old.sampel_ms, old.trim_persen, old.name, old.project,
      old.min_air_cm, old.max_air_cm, old.pakai_radar, old.wifi_diminta, old.wizard_ping,
      old.jadwal_mulai, old.lokasi_teks, old.batas_grafik) then
    raise exception 'Hanya operator yang boleh mengubah jadwal, batas/tinggi air, radar, pilihan WiFi, lokasi, pengaturan grafik, atau identitas alat'
      using errcode = '42501';
  end if;
  return new;
end $$;
