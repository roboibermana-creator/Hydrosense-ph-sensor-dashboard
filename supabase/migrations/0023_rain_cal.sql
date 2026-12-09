-- Kalibrasi rain gauge dari dashboard (tanpa Serial): device_commands.type boleh 'rain_cal'
-- (perintah mulai | selesai | batal, params.volume_ml). Hanya operator yang boleh membuat
-- perintah (guard_device_commands, 0009). Daftar tipe sudah mencakup 'alarm_ack' (0021).
-- JALANKAN MANUAL di SQL Editor project vupbropaxsqireeullbm. Aman dijalankan ulang.
alter table public.device_commands drop constraint if exists device_commands_type_check;
alter table public.device_commands
  add constraint device_commands_type_check
  check (type in ('control', 'modbus', 'ph_cal', 'tss_hw', 'ota', 'alarm_ack', 'rain_cal'));
