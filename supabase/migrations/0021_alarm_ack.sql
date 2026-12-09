-- =====================================================================
--  0021: ACK alarm pompa/relay dari dashboard
--  device_commands.type boleh 'alarm_ack'. Operator menekan tombol ACK di dashboard
--  setelah mengecek lokasi; alat menghapus alarm (kolamAlarmReset) dan jadwal otomatis
--  jalan lagi. Hanya operator yang boleh membuat perintah (guard_device_commands, 0009).
-- =====================================================================
alter table public.device_commands drop constraint if exists device_commands_type_check;
alter table public.device_commands
  add constraint device_commands_type_check
  check (type in ('control', 'modbus', 'ph_cal', 'tss_hw', 'ota', 'alarm_ack'));
