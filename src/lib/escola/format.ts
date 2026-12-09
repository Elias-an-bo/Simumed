const TZ = "America/Sao_Paulo";

/** Data para a escola, no horário de Brasília: 09/12/2026. */
export function fmtDate(d: Date): string {
  return d.toLocaleDateString("pt-BR", { timeZone: TZ, dateStyle: "short" });
}

export function fmtDateTime(d: Date): string {
  return d.toLocaleString("pt-BR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
}

/** Dia e mês no horário de Brasília: 09/12. */
export function fmtDayMonth(d: Date): string {
  return d.toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
}
