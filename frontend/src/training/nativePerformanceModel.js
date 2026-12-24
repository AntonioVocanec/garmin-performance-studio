export const periods = Object.freeze([7, 28, 90, 365])
export const chartFields = Object.freeze({
  endurance:Object.freeze(['score']),
  tolerance:Object.freeze(['acuteImpactLoadKm','acuteToleranceKm'])
})
export const source = 'garmin-connect-sdk-0.3.20-daily'
const clock = day => new Date(day+'T00:00:00Z')
export const civil = day => typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(+clock(day)) && clock(day).toISOString().slice(0,10)===day
const shift = (day,n) => new Date(+clock(day)+86400000*n).toISOString().slice(0,10)
const finite = n => typeof n==='number' && Number.isFinite(n) && n>=0

function clean(rows, fields, from, day) {
  const values = new Map(), conflicts = new Set()
  for (const row of Array.isArray(rows)?rows:[]) {
    if (!civil(row?.date) || row.date<from || row.date>day || conflicts.has(row.date)) continue
    const usable = Object.fromEntries(fields.filter(k=>finite(row[k])).map(k=>[k,row[k]]))
    if (!Object.keys(usable).length) continue
    if (values.has(row.date)) {
      const known = values.get(row.date)
      if (Object.keys(usable).some(k=>k in known && known[k]!==usable[k])) {
        conflicts.add(row.date);values.delete(row.date);continue
      }
      values.set(row.date,{...known,...usable})
    } else values.set(row.date,usable)
  }
  return values
}

export function acceptsHistory(data, metric, day) {
  return civil(day) && Object.hasOwn(chartFields,metric) && data?.ok===true && data.metric===metric && data.day===day
    && data.source===source && data.scope==='garmin-account'
    && data.from===shift(day,-364) && (data.snapshotThrough===null || civil(data.snapshotThrough))
    && Array.isArray(data.rows) && data.rows.length<=365
}

export function rangeModel(metric, day, span, snapshot=[], dashboard=[]) {
  const keys=Object.hasOwn(chartFields,metric)?chartFields[metric]:null
  if (!civil(day)||!keys||!periods.includes(span)) return {rows:[],count:0,first:null}
  const from=shift(day,1-span)
  const archived=clean(snapshot,keys,from,day)
  const fresh=clean(dashboard,keys,shift(day,-27),day)
  const rows=Array.from({length:span},(_,i)=>{
    const date=shift(from,i)
    const actual={...fresh.get(date),...archived.get(date)}
    return {date,...Object.fromEntries(keys.map(k=>[k,actual[k]??null]))}
  })
  // Count a Running Tolerance day only when both plotted metrics exist. A single measured
  // series is still drawn honestly, with a specific per-series coverage footnote.
  const counts=Object.fromEntries(keys.map(k=>[k,rows.filter(r=>r[k]!==null).length]))
  const matching=rows.filter(r=>keys.every(k=>r[k]!==null))
  return {rows,count:matching.length,counts,first:matching[0]?.date??null}
}


// Keep native rows and the exact-date current DTO in separate provider
// contracts. Only the chart projection prefers an actual MCP score.
export const enduranceMcpSource = 'garmin-mcp-endurance-current-dto'
const enduranceReportSource = 'garmin-mcp-endurance-dated'
const enduranceSourceRows = new Set([enduranceMcpSource,'garmin-mcp-endurance-daily','garmin-mcp-endurance-extended-dto'])
export function mergeEnduranceReported(nativeRows, reported, day) {
  if (!civil(day) || ![enduranceMcpSource,enduranceReportSource].includes(reported?.source) ||
      reported.metric!=='endurance' || reported.day!==day ||
      reported.from!==shift(day,-364) || reported.ok!==true ||
      !Array.isArray(reported.rows) || reported.rows.length>365) return nativeRows
  const exact=clean(reported.rows.filter(row=>enduranceSourceRows.has(row?.source)),
                    ['score'],shift(day,-364),day)
  const legacy=clean(nativeRows,['score'],shift(day,-364),day)
  for(const [date,value] of exact)legacy.set(date,value)
  return [...legacy.entries()].sort(([a],[b])=>a.localeCompare(b))
    .map(([date,value])=>({date,...value}))
}