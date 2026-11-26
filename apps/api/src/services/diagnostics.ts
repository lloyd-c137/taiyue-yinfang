const TECH_SERVICES = ['gateway', 'tech', 'node-connector'] as const;

export function buildDiagnosticLogFilter(storeId: string, filters: { level: string; service?: string; query?: string }) {
  const conditions = ['store_id=?', "service IN ('gateway','tech','node-connector')"];
  const args: unknown[] = [storeId];
  if (filters.level === 'WARN') conditions.push("level IN ('ERROR','WARN')");
  else if (filters.level === 'ERROR') conditions.push("level='ERROR'");
  else if (filters.level === 'INFO') conditions.push("level IN ('ERROR','WARN','INFO')");
  if (filters.service && TECH_SERVICES.includes(filters.service as typeof TECH_SERVICES[number])) {
    conditions.push('service=?');
    args.push(filters.service);
  }
  if (filters.query) {
    const pattern = `%${filters.query.replace(/[\\%_]/g, '\\$&')}%`;
    conditions.push("(event LIKE ? ESCAPE '\\' OR path LIKE ? ESCAPE '\\' OR request_id LIKE ? ESCAPE '\\' OR error_code LIKE ? ESCAPE '\\' OR message LIKE ? ESCAPE '\\' OR context_json LIKE ? ESCAPE '\\')");
    args.push(pattern, pattern, pattern, pattern, pattern, pattern);
  }
  return { where: `WHERE ${conditions.join(' AND ')}`, args };
}
