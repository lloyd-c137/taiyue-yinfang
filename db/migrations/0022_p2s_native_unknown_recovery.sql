DROP INDEX idx_printer_native_command_active;
CREATE UNIQUE INDEX idx_printer_native_command_active ON printer_native_operations(printer_id)
  WHERE kind<>'TRIAL_START' AND status IN ('QUEUED','SENT','ACKED');
