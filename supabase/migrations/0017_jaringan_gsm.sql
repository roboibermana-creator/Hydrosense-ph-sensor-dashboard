-- Jaringan alat: GSM jalur utama, WiFi hanya bila diminta dashboard, poller dihemat.
--   wifi_diminta : toggle "pakai WiFi" di halaman KALIBRASI dashboard (operator).
--                  true  = alat menyalakan WiFi dan memakainya selama tersambung
--                  false = alat memakai GSM saja (WiFi mati)
--   wizard_ping  : diisi dashboard tiap ~45 dtk selama halaman kalibrasi/kontrol dibuka. Alat
--                  membandingkan nilainya antar-heartbeat (bukan dengan jam): berubah = dashboard
--                  sedang dipakai -> poller wizard/jadwal dipercepat. Diam -> diperlambat.
--                  Isinya teks "<waktu ISO>|kal" (halaman Kalibrasi) atau "|ctl" (halaman Kontrol);
--                  penanda |kal membuat alat membaca sensor berkala di mode manual (wizard kalibrasi).
--   jaringan, gsm_rssi_dbm, hb_gagal : diisi ALAT di tiap heartbeat, untuk mendiagnosa kenapa alat
--                  tampak offline (jalur 'gsm'/'wifi', kekuatan sinyal, jumlah heartbeat gagal
--                  berturut-turut sebelum yang ini).
-- JALANKAN MANUAL di SQL Editor project vupbropaxsqireeullbm SEBELUM firmware baru diunggah.
-- Bila firmware baru sudah jalan lebih dulu, alat otomatis jatuh ke heartbeat lama (tanpa kolom
-- ini) dan mencoba lagi tiap 10 menit, jadi tidak sampai tampak offline.
alter table public.devices add column if not exists wifi_diminta boolean not null default false;
alter table public.devices add column if not exists wizard_ping text;
alter table public.devices add column if not exists jaringan text;
alter table public.devices add column if not exists gsm_rssi_dbm integer;
alter table public.devices add column if not exists hb_gagal integer;

-- wifi_diminta & wizard_ping hanya boleh diubah operator (alat tidak menulisnya).
create or replace function public.guard_devices() returns trigger
language plpgsql as $$
begin
  if not public.is_api_role() or public.is_operator() then
    return new;
  end if;
  if (new.interval_detik, new.pompa_detik, new.valve_detik, new.baca_sensor_detik,
      new.stabil_detik, new.sampel_ms, new.trim_persen, new.name, new.project,
      new.min_air_cm, new.max_air_cm, new.pakai_radar, new.wifi_diminta, new.wizard_ping)
     is distinct from
     (old.interval_detik, old.pompa_detik, old.valve_detik, old.baca_sensor_detik,
      old.stabil_detik, old.sampel_ms, old.trim_persen, old.name, old.project,
      old.min_air_cm, old.max_air_cm, old.pakai_radar, old.wifi_diminta, old.wizard_ping) then
    raise exception 'Hanya operator yang boleh mengubah jadwal, batas/tinggi air, radar, pilihan WiFi, atau identitas alat'
      using errcode = '42501';
  end if;
  return new;
end $$;
