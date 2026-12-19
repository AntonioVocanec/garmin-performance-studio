const hrDate = new Intl.DateTimeFormat('hr-HR', {day:'numeric', month:'long', year:'numeric', timeZone:'UTC'})
const zagreb = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Europe/Zagreb', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', hourCycle:'h23',
})
const validDay = d => typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) &&
  new Date(Date.parse(d)).toISOString().slice(0,10)===d
const RUNS=new Set(['running','trail_running','track_running','treadmill_running','ultra_run','virtual_running','obstacle_run']);
export function archiveActivityKind(item){
  if(item?.isSauna)return 'sauna'
  return item?.isRun === true && RUNS.has(String(item.type))?'run':'other'
}
export function archiveActivityStart(item){
  const day = validDay(item.date) ? item.date : null
  const label = day ? hrDate.format(new Date(day+'T00:00:00Z')) : ''
  const noTime = {day,label,clock:null,datetime:day}
  if(!day||typeof item.startedAt!=='string')return noTime
  const stamp = item.startedAt.trim()
  const match = /^(\d{4}-\d\d-\d\d)[ T](\d\d):(\d\d)(?::(\d\d)(\.\d{1,9})?)?(Z|[+-]\d\d:\d\d)?$/.exec(stamp)
  if(!match||!validDay(match[1])||+match[2]>23||+match[3]>59||
     (match[4]!=null&&+match[4]>59))return noTime
  if(!match[6]){
    // Garmin's existing startTimeLocal is a civil timestamp; do not reinterpret with the browser's timezone.
    if(match[1]!==day)return noTime
    return {...noTime,clock:match[2]+':'+match[3],datetime:stamp.replace(' ','T')}
  }
  // An explicitly zoned instant may be normalized. Require agreement with the archive's calendar day.
  const instant = new Date(stamp.replace(' ','T'))
  if(!Number.isFinite(instant.getTime()))return noTime
  const fields = Object.fromEntries(zagreb.formatToParts(instant).map(x=>[x.type,x.value]))
  if([fields.year,fields.month,fields.day].join('-')!==day)return noTime
  return {...noTime,clock:fields.hour+':'+fields.minute,datetime:instant.toISOString()}
}
