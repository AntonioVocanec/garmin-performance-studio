import {esc} from './ui.js'
import {zagrebToday} from '../lib/api'

const periods = [7, 28, 90]
// Categorical colours adapted for the dark Studio UI, not Garmin's exact RGB palette.
const labels = new Map([
  ['PRODUCTIVE','Produktivan'], ['PEAKING','Vrhunska forma'], ['MAINTAINING','Održavanje forme'],
  ['RECOVERY','Oporavak'], ['STRAINED','Opterećen'], ['UNPRODUCTIVE','Neproduktivan'],
  ['DETRAINING','Pad forme'], ['OVERREACHING','Preopterećenje'], ['NO_STATUS','Bez statusa (Garmin)'],
  ['PAUSED','Pauzirano'], ['UNKNOWN','Neprepoznat Garminov status'], ['MISSING','Nema zapisa']
])
const short = new Intl.DateTimeFormat('hr-HR',{day:'numeric', month:'short',timeZone:'UTC'})
const long = new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const clock = day => new Date(day+'T00:00:00Z')
const valid = day => typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(+clock(day)) && clock(day).toISOString().slice(0,10)===day
const civilOffset = (day,n) => new Date(+clock(day)+n*86400000).toISOString().slice(0,10)

export function category(record) {
  // A dated load-only record is not a categorical observation. Do not guess Garmin enum numbers.
  if (!record) return 'MISSING'
  const raw = [record.feedback,record.trainingStatus].find(v=>typeof v==='string' && v.trim())
  if (!raw) return record.trainingStatus == null || record.trainingStatus === '' ? 'MISSING' : 'UNKNOWN'
  const token=raw.trim().toUpperCase().replace(/[-\s]+/g,'_')
  if (/^(NO_STATUS|TRAINING_STATUS_PAUSED)(_|$)/.test(token)) return token.startsWith('NO_')?'NO_STATUS':'PAUSED'
  const first=token.split('_')[0]
  if(first==='RECOVERING')return 'RECOVERY'
  return labels.has(first) && first!=='MISSING' ? first : 'UNKNOWN'
}

export function timeline(end,n,history=[],current=null) {
  if(!valid(end)||!periods.includes(n))return []
  const from=civilOffset(end,1-n), byDate=new Map()
  // API projects one dated observation per day. A currently displayed Garmin record
  // has precedence only on its own measurement date, never on a dashboard/fetch date.
  for(const record of [...history,current]){
    if(!valid(record?.date)||record.date<from||record.date>end)continue
    const code=typeof record.code==='string' && labels.has(record.code)?record.code:category(record)
    if(code!=='MISSING')byDate.set(record.date,code)
  }
  return Array.from({length:n},(_,i)=>{
    const date=civilOffset(from,i)
    return {date,code:byDate.get(date)??'MISSING'}
  })
}

export function renderStatusHistory(host,{date,history,current},previous={}) {
  let n=periods.includes(previous.period)?previous.period:28
  let selected=valid(previous.date)?previous.date:date
  const heading='Povijest statusa treninga'
  host.className='panel ps-status-history'
  host.setAttribute('aria-label',heading)
  host.innerHTML='<p class="ps-status-eyebrow">IZVEDBA · TRAINING STATUS</p><div class="ps-status-heading"><h2>'+heading+'</h2><div class="ps-options" role="group" aria-label="Razdoblje statusa treninga">'
    +periods.map(p=>'<button type="button" data-status-period="'+p+'">'+p+' dana</button>').join('')
    +'</div></div><p class="ps-status-intro">Garminova ocjena za pojedini dan. Crta završava odabranim datumom; za detalje odaberi dan na crti.</p><div class="ps-status-body"></div>'
  const rangeHost=host.querySelector('.ps-status-body')
  function draw(){
    const rows=timeline(date,n,history,current)
    if (!rows.length) {rangeHost.textContent='Nema valjanog datuma za prikaz.';return}
    const counts=new Map()
    for(const {code} of rows)counts.set(code,(counts.get(code)||0)+1)
    const observed=n-(counts.get('MISSING')||0)
    const known=observed-(counts.get('UNKNOWN')||0)
    host.dataset.period=String(n)
    for(const b of host.querySelectorAll('[data-status-period]'))b.setAttribute('aria-pressed',String(Number(b.dataset.statusPeriod)===n))
    const endCode=rows.at(-1).code
    rangeHost.innerHTML='<div class="ps-status-now"><span>'+(date===zagrebToday()?'Danas':'Odabrani dan')+' · '+long.format(clock(date))+'</span><strong><i aria-hidden="true" data-code="'+endCode+'"></i>'+labels.get(endCode)+'</strong></div>'
      +'<p class="ps-status-caption">Zabilježeno: <b>'+observed+' od '+n+' dana</b>. '
      +(observed===0?'U ovom razdoblju nema datiranih Garminovih statusa.':known<observed?'Neprepoznati statusi prikazani su zasebno.':'Dani bez očitanja ostaju prazni.')+'</p>'
      +'<div class="ps-status-track"><div class="ps-status-band" aria-hidden="true">'
      +rows.map(row=>'<i data-code="'+row.code+'"></i>').join('')
      +'</div><input type="range" min="0" max="'+(n-1)+'" step="1" aria-label="Dan na vremenskoj crti statusa treninga"></div>'
      +'<div class="ps-status-axis" aria-hidden="true"><span>'+short.format(clock(rows[0].date))+'</span><span>'+short.format(clock(date))+'</span></div>'
      +'<div class="ps-status-pick"><button type="button" data-step="-1" aria-label="Prethodni dan na crti">‹</button><output aria-live="polite"></output><button type="button" data-step="1" aria-label="Sljedeći dan na crti">›</button></div>'
      +'<ul class="ps-status-legend" aria-label="Legenda statusa">'+[...labels].filter(([key])=>counts.has(key)).map(([key,label])=>'<li><i data-code="'+key+'" aria-hidden="true"></i>'+esc(label)+'</li>').join('')+'</ul>'
    const input=rangeHost.querySelector('input'), output=rangeHost.querySelector('output')
    const buttons=rangeHost.querySelectorAll('[data-step]')
    function select(i){
      const row=rows[i]
      selected=row.date
      host.dataset.cursor=selected
      input.value=String(i)
      const description=long.format(clock(selected))+' · '+labels.get(row.code)
      input.setAttribute('aria-valuetext',description)
      output.textContent=description
      buttons[0].disabled=i===0;buttons[1].disabled=i===n-1
    }
    const idx=rows.findIndex(row=>row.date===selected)
    select(idx<0 ? n-1 : idx)
    input.oninput=()=>select(Number(input.value))
    for(const b of buttons)b.onclick=()=>select(Number(input.value)+Number(b.dataset.step))
  }
  for(const b of host.querySelectorAll('[data-status-period]'))b.onclick=()=>{n=Number(b.dataset.statusPeriod);draw()}
  draw()
}
