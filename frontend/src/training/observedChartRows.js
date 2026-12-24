// Trim only the unavailable trailing days from a dated chart window. Keep
// leading and interior dates (including nulls) so chronology and gaps remain
// honest. Callers must provide actual numeric observations, not reference bands.
export function observedChartRows(rows, keys) {
  let end = rows.length - 1
  while(end >= 0 && !keys.some(key => Number.isFinite(rows[end]?.[key]))) end--
  return rows.slice(0, end + 1)
}
