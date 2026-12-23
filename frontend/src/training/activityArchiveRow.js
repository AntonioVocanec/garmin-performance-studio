import { activitySport } from './progress.js'
import { esc, icon, kmNumber, time } from './ui.js'

const hrDate = new Intl.DateTimeFormat('hr-HR', {day:'numeric', month:'long', year:'numeric', timeZone:'UTC'})
const zagreb = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Europe/Zagreb', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', hourCycle:'h23',
})
const loadNumber = new Intl.NumberFormat('hr-HR',{maximumFractionDigits:3})
const nonnegative = v => typeof v==='number' && Number.isFinite(v) && v>=0
const validDay = d => typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) &&
  new Date(Date.parse(d)).toISOString().slice(0,10)===d
const glyphs = {
  run:['shoe','Trčanje'], ride:['bike','Biciklizam'], virtual:['bike','Virtualna vožnja'],
  sauna:['sauna','Sauna'], workout:['dumbbell','Vježbanje'], walk:['walk','Hodanje'],
  hike:['mountain','Planinarenje'], swim:['swim','Plivanje'], row:['row','Veslanje'], ski:['ski','Skijanje'],
}

// Use the precision of the recorded individual activity, not the rounded daily chart.
export function activityLoadLabel(load){
  return !nonnegative(load)?null:load>0&&load<.001?'<0,001':loadNumber.format(load)
}

export function archiveActivityKind(item){
  // isSauna alone may be an older label substring, not actual Garmin provenance.
  const sport = activitySport(item)
  return sport==='sauna'?'sauna':sport==='run'?'run':'other'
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

export function archiveActivityRow(item,current=false){
  const sport=activitySport(item)
  const [glyph,label]=glyphs[sport]??['activity','Aktivnost']
  const start=archiveActivityStart(item)
  const duration=nonnegative(item.durationSeconds)?time(item.durationSeconds):null
  const loadText=activityLoadLabel(item.trainingLoad)
  const distance=nonnegative(item.distanceMeters)&&item.distanceMeters>0?kmNumber(item.distanceMeters/1000,2):null
  const title=String(item.name??'').trim()||label
  const action=item.id!=null&&item.id!==''
  const tag=action?'a':'div'
  const open=action?'href="#activity-details" data-ps-activity="'+esc(item.id)+'"':''
  const selected=action&&current?' aria-current="true"':''
  const date=start.day?'<time datetime="'+esc(start.datetime)+'" data-archive-start>'+
    esc(start.label)+(start.clock?' <span class="ps-archive-clock">· '+esc(start.clock)+'</span>':'')+'</time>':''
  return '<'+tag+' class="ps-archive-row" data-archive-sport="'+(sport??'other')+'" '+open+selected+'>'+
    '<span class="ps-archive-symbol" role="img" aria-label="'+label+'">'+icon(glyph,21)+'</span>'+
    '<span class="ps-archive-title"><strong>'+esc(title)+'</strong><span class="ps-archive-meta">'+date+
      (duration!==null?'<span class="ps-archive-duration" data-archive-duration>Trajanje '+esc(duration)+'</span>':'')+'</span></span>'+
    (loadText!=null||distance!=null?'<span class="ps-archive-values">'+
       (distance!=null?'<b data-archive-distance>'+esc(distance)+' km</b>':'')+
       (loadText!=null?'<small data-archive-load>Load '+esc(loadText)+'</small>':'')+'</span>':'')+
    (action?'<span class="ps-archive-open">'+icon('right',16)+'</span>':'')+'</'+tag+'>'
}

