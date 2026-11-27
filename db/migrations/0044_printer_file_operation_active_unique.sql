-- Keep at most one unresolved FTPS operation per printer. UNKNOWN stays active
-- until a human reconciles the device result, preventing unsafe duplicate uploads.
CREATE UNIQUE INDEX idx_printer_file_operation_active
  ON printer_file_operations(printer_id)
  WHERE status IN ('QUEUED','RUNNING','UNKNOWN');
