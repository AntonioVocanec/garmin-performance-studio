import './summaryGoals.css'
import {
  calendarGoalPeriod, goalCap, goalMetrics, goalPeriods, goalProgress, goalSports,
  metricsForSport, parseGoalState, validGoal,
} from './summaryGoalsModel.js'

const num=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:3})
const dateFmt=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',timeZone:'UTC'})
const labels=new Map(goalSports)
const shortMetric={days:'Aktivni dani',count:'Aktivnosti',duration:'Sati',distance:'Kilometri'}
const icons={
  shoe:'<path d="M4 13c1.7-1 2.8-4 3.6-7l3.2 1c1.6 3.3 2.8 4.3 5.2 5l4.6 1.1c1.8.4 2.4 1.5 2.4 2.9v1.5H3v-2.7c0-.9.4-1.6 1-1.8Z"/><path d="M4 15.1h18M10.8 10.1l2-1.2m-.3 3.1 2.1-.9"/>',
  bike:'<circle cx="5.6" cy="15.3" r="4.3"/><circle cx="18.4" cy="15.3" r="4.3"/><path d="M6 15.3l3.8-6.1 3.1 6.1H6m7 0 3-7.9h2.8m-8.8 1.8H15M8 7.3h3.5"/>',
  workout:'<path d="M2.5 10v4m3-6v8m13-8v8m3-6v4M5.5 12h13m-11-3v6m9-6v6"/>',
  swim:'<path d="M3 16c3-2 5 2 8 0s5 2 9 0M3 20c3-2 5 2 8 0s5 2 9 0m-9-6 2-4 4 2m-6 2-3-3-3 2"/><circle cx="17" cy="7" r="2"/>',
  row:'<path d="M3 15h18l-3.5 4h-11L3 15ZM4 8l15 5M8 10l-3 2L2 10l2-2m10 5 3-7 3 1"/><circle cx="14" cy="5" r="1.5"/>',
  ski:'<path d="M4 17l15 1 3-2M3 20l15 1 3-2M8 14l4-7 5 2m-5-2 3 6-4 3M5 10l3 1-3 5"/><circle cx="14" cy="4" r="1.7"/>',
}
const styleFor={
  run:['#9ae8c9','shoe'],ride:['#8dcaff','bike'],virtual:['#a4c5ff','bike'],walk:['#b8e4a6','shoe'],
  hike:['#a7dabe','shoe'],workout:['#c9b9ff','workout'],swim:['#84dafa','swim'],row:['#9be5df','row'],ski:['#b2d8fa','ski'],
}
const months=['Sij','Velj','Ožu','Tra','Svi','Lip','Srp','Kol','Ruj','Lis','Stu','Pro']
const endpoint='/api/analytics/summary-goals'
const unit={days:' dana',count:'',duration:' h',distance:' km'}
const basis={
  days:'Jedan datum broji se jednom, i ako taj dan imaš više treninga.',
  count:'Svaki zabilježeni trening broji se zasebno.',
  duration:'Zbrajaju se samo izmjerena trajanja.',
  distance:'Zbrajaju se samo zabilježeni kilometri.',
}

let root,rail,nav,prev,next,windowLabel,add,empty,legend,notice,retry,modal,form,feedback,dialogChart,dateHint,metricHint
let goals=[],selected='',log=null,loadState='loading',editing=null,busy=false,warning=''
// Only a detached, failed save can offer its draft again, in this session on
// the same date and against the same authoritative original.
let detached=null // owner of a submitted write while its dialog is closed
// Ephemeral, per target and day, never shared between devices or reloaded.
const heldDrafts=new Map()
function matchesOwner(d,state){
  const g=state.goals.find(item=>item.id===d.id)
  return d.original?sameGoal(d.original,g):!g
}
let scrollStart=null,dragged=false,preventClick=false
let confirmed=null,active=false,draftId=null,connection='loading',readTask=null,readController=null,limitedAt=0,kind='error'
const find=(base,name)=>base.querySelector('[data-goals-'+name+']')
const dateText=d=>dateFmt.format(new Date(d+'T00:00:00Z'))
const dayUnit=value=>value%10===1&&value%100!==11?' dan':' dana'
const countUnit=value=>value%10===1&&value%100!==11?' aktivnost':' aktivnosti'
const valueText=(kind,value)=>num.format(value)+(kind==='days'?dayUnit(value):unit[kind])
const sameGoal=(a,b)=>a&&b&&JSON.stringify(a)===JSON.stringify(b)
function readableExact(kind,value){
  if(kind==='distance'&&value>0&&value<0.001)return 'manje od 1 m'
  if(kind!=='duration')return valueText(kind,value)
  const seconds=Math.round(value*3600000)/1000,hours=Math.floor(seconds/3600),mins=Math.floor((seconds%3600)/60)
  if(value>0&&seconds===0)return 'manje od 0,001 s'
  const rest=Math.round((seconds-hours*3600-mins*60)*1000)/1000
  return [hours?hours+' h':'',mins?mins+' min':'',rest?num.format(rest)+' s':''].filter(Boolean).join(' ')||'0 s'
}

function exactActual(g,p){
  if(g.metric==='distance'&&p.value>0&&!p.atTarget&&
      (p.value<0.001||num.format(p.value)===num.format(g.target))){
    const metres=num.format(1000*p.value)
    if(metres!==num.format(1000*g.target))return metres===num.format(0)?'manje od 0,001 m':metres+' m'
  }
  const actual=readableExact(g.metric,p.value)
  if(!['duration','distance'].includes(g.metric)||p.atTarget||actual!==readableExact(g.metric,g.target))return actual
  return (!p.reached?'nepunih ':'više od ')+actual
}

function applySnapshot(state,ownCommit=null){
  for(const [key,d] of heldDrafts){
    // A successful compare-and-set on another goal is the one revision change
    // we can attribute. An external revision or different original invalidates it.
    const advance=ownCommit&&ownCommit.id!==d.id&&ownCommit.revision===d.revision&&
      confirmed?.revision===d.revision
    if(d.day!==selected||!matchesOwner(d,state)||(state.revision!==d.revision&&!advance))heldDrafts.delete(key)
    else d.revision=state.revision
  }
  confirmed=state
  goals=state.goals
  connection='ready'
  warning=''
  kind='error'
  render()
}
function disconnected(){
  connection=confirmed?'stale':'unavailable'
  warning=confirmed?'Veza sa Studiom nije dostupna. Prikazani su zadnji potvrđeni ciljevi.':
    'Veza sa Studiom nije dostupna. Ciljevi nisu učitani.'
  kind='error'
  render()
}
function stopRead(){
  const c=readController
  readController=null
  readTask=null
  c?.abort()
}
async function request(method,body,controller=new AbortController()){
  const timeout=setTimeout(()=>controller.abort(),6000)
  try{
    const response=await fetch(endpoint,{method,signal:controller.signal,cache:'no-store',
      credentials:'same-origin',mode:'same-origin',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
    const data=await response.json()
    if(response.ok){
      const state=parseGoalState(data)
      if(!state)throw Error('Invalid OTKOR response')
      return {state,ok:true}
    }
    const current=response.status===409?parseGoalState(data?.current):null
    if(current)return {state:current,reason:data.reason,ok:false}
    if(response.status===422)return {rejected:true,ok:false}
    throw Error('OTKOR unavailable')
  }finally{clearTimeout(timeout)}
}
function refreshGoals(force=false){
  if(!active||busy||navigator.onLine===false)return
  if(readTask)return readTask
  if(!force&&connection==='ready'&&Date.now()-limitedAt<2500)return
  limitedAt=Date.now()
  const controller=readController=new AbortController()
  readTask=request('GET',null,controller).then(({state})=>{
    if(readController!==controller||!active||busy)return
    if(state)applySnapshot(state)
    else disconnected()
  }).catch(()=>{if(readController===controller&&active&&!busy)disconnected()})
    .finally(()=>{if(readController===controller){readController=null;readTask=null}})
  return readTask
}
function newId(list){
  let value
  do{value=globalThis.crypto?.randomUUID?.()??'goal-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12)}
  while(list.some(g=>g.id===value))
  return value
}

function spots(ticks,large){
  const n=ticks.length,center=large?104:30,rad=large?98:28
  const depth=large?(n>100?10:13):(n>100?4:n>7?6:8)
  const width=large?(n>100?1.06:3):(n>100?.43:n>7?2.45:5)
  return ticks.map((t,i)=>{
    const a=2*Math.PI*(i+.5)/n-Math.PI/2, c=Math.cos(a),s=Math.sin(a)
    const coords=[center+(rad-depth)*c,center+(rad-depth)*s,center+rad*c,center+rad*s]
    return '<line class="sg-tick" data-state="'+t.state+'" data-date="'+t.date+'" stroke-width="'+width+'" x1="'+coords[0].toFixed(3)+'" y1="'+coords[1].toFixed(3)+'" x2="'+coords[2].toFixed(3)+'" y2="'+coords[3].toFixed(3)+'"/>'
  }).join('')
}
function monthMarks(ticks){
  if(ticks.length<360)return ''
  return ticks.filter(t=>t.date.slice(8)==='01').map(t=>{
    const i=ticks.indexOf(t),a=(i+15)*Math.PI*2/ticks.length-Math.PI/2
    return '<text class="sg-month" x="'+(104+76*Math.cos(a)).toFixed(2)+'" y="'+(106+76*Math.sin(a)).toFixed(2)+'" text-anchor="middle">'+months[Number(t.date.slice(5,7))-1]+'</text>'
  }).join('')
}
function graphic(g,stats,large=false){
  const [tone,type]=styleFor[g.sport]
  const svgSize=large?208:60, center=svgSize/2
  const calendar=g.metric==='days', ticks=stats?.ticks??[]
  const fraction=stats?.fraction??0
  let lines
  if(calendar&&ticks.length)lines=spots(ticks,large)
  else{
    const r=large?94:25, stroke=large?11:5
    lines='<circle class="sg-track" cx="'+center+'" cy="'+center+'" r="'+r+'" stroke-width="'+stroke+'"/>'
    if(!calendar&&fraction>0){
      lines+='<circle class="sg-arc" cx="'+center+'" cy="'+center+'" r="'+r+'" stroke-width="'+stroke+'" pathLength="100" stroke-dasharray="'+(100*fraction).toFixed(6)+' 100" transform="rotate(-90 '+center+' '+center+')"/>'
    }
  }
  const glyph=large?'translate(82 71) scale(1.8)':'translate(19 19) scale(.9)'
  const inside='<g class="sg-glyph" transform="'+glyph+'">'+icons[type]+'</g>'
  const marks=large&&calendar?monthMarks(ticks):''
  const centerCount=large?'<text class="sg-center" x="104" y="126" text-anchor="middle">'+(stats?.value==null?'—':num.format(stats.value))+'</text>':''
  return '<svg class="sg-ring'+(large?' sg-enlarged':'')+'" viewBox="0 0 '+svgSize+' '+svgSize+'" aria-hidden="true" data-goal-shape="'+(calendar?'calendar':'continuous')+'" data-goal-count="'+ticks.length+'" style="--sg-tone:'+tone+'">'+lines+inside+marks+centerCount+'</svg>'
}
function explain(g,p){
  if(!p||p.value===null){
    if(loadState==='loading')return 'Učitavam arhivu'
    return p&&(p.withheldZero||p.verified<p.elapsed)?'Nema potvrđenog podatka':'Nema podataka'
  }
  if(p.exceedsCalendar)return 'U razdoblju je '+p.days+' dana'
  if(p.state==='partial')return p.reached?'Cilj dosegnut po dostupnim podacima':'Djelomični podaci'
  if(p.reached)return 'Cilj ostvaren'
  const remaining=(g.metric==='duration'&&p.remaining>0&&num.format(p.remaining)===num.format(0)||
    g.metric==='distance'&&p.remaining>0&&p.remaining<0.001)?
    readableExact(g.metric,p.remaining):valueText(g.metric,p.remaining)
  return 'Još '+remaining+(g.metric==='count'?countUnit(p.remaining):'')
}
function progressTitle(g,p){
  const count=p?.value==null?'':(p.state==='partial'?'Najmanje ':'')+exactActual(g,p)+' od '+(g.metric==='days'?num.format(g.target)+' dana':readableExact(g.metric,g.target))+'. '
  const remainder=g.metric==='duration'&&p?.remaining!=null&&p.state==='open'?
    'Još '+readableExact(g.metric,p.remaining):explain(g,p)
  return 'Uredi cilj: '+labels.get(g.sport)+', '+goalPeriods[g.period]+', '+goalMetrics[g.metric]+'. '+count+remainder
}
function goalCard(g,out){
  const p=goalProgress(g,selected,log)
  const compactActual=p?.value==null?'—':num.format(p.value)
  // Do not make a short/over-target reading look equal to its goal.
  const clarify=['duration','distance'].includes(g.metric)&&p?.value!=null&&!p.atTarget&&
    (compactActual===num.format(g.target)||g.metric==='distance'&&p.value>0&&p.value<0.001)
  // For a positive sub-minute recording, fractional hours can round to a visible zero.
  // Use the existing exact duration formatter without changing progress, ring or thresholds.
  const shortDuration=g.metric==='duration'&&p?.value>0&&p.value<1/60
  const showExact=clarify||shortDuration
  const actual=showExact?exactActual(g,p):compactActual
  const short=shortMetric[g.metric]
  const target=showExact?readableExact(g.metric,g.target):valueText(g.metric,g.target)
  const state=p?.state??'unknown'
  const bound=state==='partial'&&p.value>0?'Najmanje ':''
  const ring=graphic(g,p)
  if(!out){
    out=document.createElement('button')
    out.type='button'
    out.dataset.goalId=g.id
    out.className='sg-card'
    out.innerHTML=ring+'<span class="sg-name"></span><span class="sg-basis"></span><strong class="sg-amount"></strong><span class="sg-note"></span>'
  }else{
    // The graphic is non-interactive; preserve the button and text elements
    // that may hold focus or be the target of an in-progress pointer gesture.
    out.firstElementChild.outerHTML=ring
  }
  out.dataset.goalMetric=g.metric
  out.dataset.goalState=state
  out.setAttribute('aria-label',progressTitle(g,p))
  const text=[labels.get(g.sport),goalPeriods[g.period]+' · '+short,bound+actual+' / '+target,explain(g,p)]
  text.forEach((value,i)=>{
    const label=out.children[i+1]
    if(label.textContent!==value)label.textContent=value
  })
  return out
}
function stride(){
  return rail.children.length>1?rail.children[1].offsetLeft-rail.children[0].offsetLeft:rail.children[0]?.offsetWidth||1
}
function updateButtons(){
  const length=goals.length,over=length>3
  nav.hidden=!over
  const first=Math.min(Math.max(0,Math.round(rail.scrollLeft/stride())),Math.max(0,length-3))
  prev.disabled=first===0
  next.disabled=first>=Math.max(0,length-3)
  windowLabel.textContent=over?first+1+'–'+Math.min(first+3,length)+' od '+length:''
}
function render(){
  const old=rail.scrollLeft, oldFocus=document.activeElement?.dataset.goalId
  add.disabled=goals.length>=goalCap||connection!=='ready'
  add.setAttribute('aria-label',goals.length>=goalCap?'Najviše šest ciljeva':'Dodaj cilj')
  empty.disabled=connection!=='ready'
  add.title=add.getAttribute('aria-label')
  const cards=new Map(Array.from(rail.children,card=>[card.dataset.goalId,card]))
  const ids=new Set(goals.map(g=>g.id))
  for(const [id,card] of cards)if(!ids.has(id))card.remove()
  // An input's native change can render this rail between pointerdown and
  // pointerup. Keep a surviving card connected and in place when possible.
  let nextCard=rail.firstElementChild
  for(const g of goals){
    const card=goalCard(g,cards.get(g.id))
    if(card!==nextCard)rail.insertBefore(card,nextCard)
    nextCard=card.nextElementSibling
  }
  rail.hidden=!goals.length
  empty.hidden=goals.length>0||connection!=='ready'
  legend.hidden=!goals.some(g=>g.metric==='days')
  notice.textContent=warning||(connection==='loading'?'Učitavam spremljene ciljeve…':'')
  notice.dataset.state=kind
  notice.hidden=!notice.textContent
  retry.hidden=connection!=='unavailable'&&connection!=='stale'
  rail.scrollLeft=old
  if(oldFocus)rail.querySelector('[data-goal-id="'+oldFocus+'"]')?.focus({preventScroll:true})
  updateButtons()
}
function gestureMove(amount){
  rail.scrollTo({left:rail.scrollLeft+amount*stride(),behavior:'auto'})
  updateButtons()
}
function hookRail(){
  prev.onclick=()=>gestureMove(-1)
  next.onclick=()=>gestureMove(1)
  rail.addEventListener('scroll',updateButtons,{passive:true})
  rail.addEventListener('keydown',e=>{
    if(e.target!==rail)return
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();gestureMove(e.key==='ArrowRight'?1:-1)}
    if(e.key==='Home'||e.key==='End'){e.preventDefault();rail.scrollLeft=e.key==='Home'?0:rail.scrollWidth;updateButtons()}
  })
  rail.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='mouse'||e.button!==0||rail.scrollWidth<=rail.clientWidth)return
    scrollStart={id:e.pointerId,x:e.clientX,at:rail.scrollLeft}
    dragged=false
    preventClick=false
  })
  rail.addEventListener('pointermove',e=>{
    if(!scrollStart||e.pointerId!==scrollStart.id||!(e.buttons&1))return
    const dx=e.clientX-scrollStart.x
    if(!dragged&&Math.abs(dx)<6)return
    if(!dragged){dragged=true;rail.setPointerCapture(e.pointerId)}
    rail.classList.add('is-dragging')
    rail.scrollLeft=scrollStart.at-dx
  })
  const release=e=>{
    if(!scrollStart||scrollStart.id!==e.pointerId)return
    preventClick=dragged
    scrollStart=null
    dragged=false
    rail.classList.remove('is-dragging')
  }
  rail.addEventListener('pointerup',release)
  rail.addEventListener('pointercancel',release)
  rail.addEventListener('click',e=>{
    if(preventClick){e.preventDefault();e.stopPropagation();preventClick=false;return}
    const id=e.target.closest('button[data-goal-id]')?.dataset.goalId
    if(id)openEditor(id)
  })
}
function updateEditor(){
  const {sport,period,metric,target}=form.elements
  const selectedMetric=metric.value,isDays=selectedMetric==='days'
  const chosen=metricsForSport(sport.value)
  if(!chosen.some(([k])=>k===selectedMetric))metric.value=chosen[0]?.[0]??''
  const actualMetric=metric.value
  const whole=actualMetric==='days'||actualMetric==='count'
  const dates=calendarGoalPeriod(selected,period.value)
  const max=actualMetric==='days'?(dates?.days??366):1e6
  target.step=whole?'1':'.01'
  target.min=whole?'1':'.01'
  target.max=String(max)
  target.inputMode=whole?'numeric':'decimal'
  dateHint.textContent=dates?dateText(dates.start)+' – '+dateText(dates.end)+' · podaci do '+dateText(dates.asOf):''
  metricHint.textContent=basis[actualMetric]??''
  if(actualMetric==='days')metricHint.textContent+=' Najviše '+max+' za ovo razdoblje.'
  if((isDays||actualMetric==='days')&&editing&&editing.metric==='days'&&editing.target>max&&editing.period===period.value)
    metricHint.textContent+=' Postavljeni cilj prelazi broj dana u ovom razdoblju.'
  updateEditorChart()
}
function rebuildMetrics(want=form.elements.metric.value){
  const entries=metricsForSport(form.elements.sport.value),metric=form.elements.metric
  metric.replaceChildren(...entries.map(([key,label])=>new Option(label,key)))
  if(entries.some(([key])=>key===want))metric.value=want
  updateEditor()
}
function updateEditorChart(){
  // Keep the saved goal intact for cancel/conflict handling. Preview only the
  // current valid calendar draft against the already-loaded, date-bound log.
  const {sport,period,metric,target}=form.elements
  const daysInWindow=calendarGoalPeriod(selected,period.value)?.days
  const g=editing&&daysInWindow&&metric.value==='days'&&validGoal({
    id:editing.id,sport:sport.value,period:period.value,metric:metric.value,target:target.valueAsNumber,
  },daysInWindow)
  const p=g?goalProgress(g,selected,log):null
  if(!p){dialogChart.hidden=true;dialogChart.replaceChildren();return}
  const days='Potvrđeni dani: '+p.verified+'/'+p.elapsed+'<br>'+explain(g,p)
  dialogChart.hidden=false
  dialogChart.innerHTML=graphic(g,p,true)+'<p>'+dateText(p.start)+' – '+dateText(p.end)+'<br>'+days+'</p>'
}
function openEditor(id=null){
  if(busy||connection!=='ready')return
  const g=id===null?null:goals.find(item=>item.id===id)
  if(id!==null&&!g || id===null&&goals.length>=goalCap)return
  const key=g?.id??null,d=heldDrafts.get(key)
  const resume=d&&d.day===selected&&d.revision===confirmed?.revision&&matchesOwner(d,confirmed)?d:null
  // Only reopening its own editor consumes this recovery (including Cancel).
  heldDrafts.delete(key)
  editing=g
  draftId=resume?.id??g?.id??newId(goals)
  const fields=resume?.fields??g
  find(modal,'editor-title').textContent=g?'Uredi cilj':'Dodaj novi cilj'
  form.elements.sport.value=fields?.sport??goalSports[0][0]
  form.elements.period.value=fields?.period??'week'
  form.elements.target.value=fields?.target??''
  rebuildMetrics(fields?.metric??'days')
  feedback.textContent=resume?.message??''
  find(modal,'remove').hidden=!g
  modal.showModal()
  form.elements.sport.focus({preventScroll:true})
}
function closeEditor(focusId=editing?.id??'',committed=false){
  if(busy&&!committed)return
  modal.close()
  editing=null
  draftId=null
  ;(focusId&&rail.querySelector('[data-goal-id="'+focusId+'"]')||(!add.disabled?add:rail)).focus({preventScroll:true})
}
function outcome(which,state){
  const found=state.goals.find(g=>g.id===which.id)
  return which.action==='remove'?!found:sameGoal(which.goal,found)
}
function finish(which){
  warning=which.action==='remove'?'Cilj je uklonjen.':'Cilj je spremljen.'
  kind='success'
  render()
  if(detached?.id===which.id){
    detached=null
    return // Completion belongs to the old route; never scroll or steal focus.
  }
  if(which.action!=='remove')rail.querySelector('[data-goal-id="'+which.id+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  closeEditor(which.action==='remove'?null:which.id,true)
}
async function change(action,original,attempted=null){
  if(busy)return
  if(!confirmed||navigator.onLine===false){
    feedback.textContent='Nema veze sa Studiom. Promjena nije spremljena.'
    return
  }
  const known=confirmed.goals.find(g=>g.id===draftId)
  if(original&&!sameGoal(original,known)){
    feedback.textContent='Cilj je promijenjen na drugom uređaju. Zatvori i ponovno otvori cilj.'
    return
  }
  if(!original&&known&&!sameGoal(known,attempted)){
    feedback.textContent='U aplikaciji OTKOR već postoji cilj iz ovog pokušaja. Zatvori i uredi spremljeni cilj.'
    return
  }
  if(!original&&confirmed.goals.length>=goalCap&&!known){
    feedback.textContent='Možeš imati najviše šest ciljeva.'
    return
  }
  const change={revision:confirmed.revision,action,id:draftId,...(attempted?{day:selected,goal:attempted}:{})}
  if(!original&&known&&sameGoal(known,attempted)){
    finish(change)
    return
  }
  busy=true
  stopRead()
  const save=find(modal,'save'),remove=find(modal,'remove'),cancel=find(modal,'cancel')
  // The pending write already owns a snapshot. Do not accept edits its
  // acknowledgement could silently close without saving.
  const inputs=[...form.querySelectorAll('input[name],select[name]')].filter(el=>!el.disabled)
  for(const input of inputs)input.disabled=true
  save.disabled=true
  remove.disabled=true
  cancel.disabled=true
  feedback.textContent='Spremam u OTKOR…'
  try{
    const result=await request('POST',change)
    if(result.rejected){
      feedback.textContent='Provjeri iznos cilja i razdoblje.'
      return
    }
    if(!result.state)throw Error('OTKOR did not acknowledge preferences')
    const saved=outcome(change,result.state)
    applySnapshot(result.state,result.ok&&saved?change:null)
    if(saved){
      // A server-confirmed equivalent outcome is safe, including a retry after a lost reply.
      finish(change)
      return
    }
    if(!result.ok){
      feedback.textContent=result.reason==='cap'?'Možeš imati najviše šest ciljeva.':
        original&&!sameGoal(original,result.state.goals.find(g=>g.id===change.id))?
          'Cilj je promijenjen na drugom uređaju. Zatvori i ponovno otvori cilj.':
          'Ciljevi su se promijenili na drugom uređaju. Pregled je osvježen. Provjeri unos pa ponovno spremi.'
      return
    }
    throw Error('OTKOR did not confirm the requested operation')
  }catch{
    // Do not resend a write automatically. Read authoritative state once to
    // distinguish a failed save from a commit whose response was interrupted.
    try{
      const latest=await request('GET')
      if(!latest.state)throw Error('No current state')
      applySnapshot(latest.state)
      if(outcome(change,latest.state)){ finish(change);return }
      feedback.textContent='Spremanje nije potvrđeno. Unos je zadržan; provjeri ga pa ponovno spremi.'
    }catch{
      disconnected()
      feedback.textContent='Spremanje nije potvrđeno. Unos je zadržan. Pričekaj vezu sa Studiom.'
    }
  }finally{
    if(detached?.id===change.id){
      const d=detached
      detached=null
      // Never retain an old-date or conflicted snapshot. A recovered create
      // has its own null slot; opening an existing goal must not consume it.
      if(d.day===selected&&confirmed?.revision===change.revision&&matchesOwner(d,confirmed)){
        d.message=feedback.textContent
        d.revision=change.revision
        heldDrafts.set(d.original?.id??null,d)
      }
    }
    for(const input of inputs)input.disabled=false
    busy=false;save.disabled=false;remove.disabled=false;cancel.disabled=false
  }
}
function hookEditor(){
  form.elements.sport.onchange=()=>rebuildMetrics()
  form.elements.period.onchange=updateEditor
  form.elements.metric.onchange=updateEditor
  form.elements.target.oninput=updateEditorChart
  find(modal,'cancel').onclick=()=>closeEditor()
  modal.addEventListener('cancel',e=>{e.preventDefault();if(!busy)closeEditor()})
  form.addEventListener('submit',e=>{
    e.preventDefault()
    if(busy||!form.reportValidity()||!draftId)return
    const {sport,period,metric,target}=form.elements
    const days=calendarGoalPeriod(selected,period.value)?.days??366
    const attempted=validGoal({id:draftId,sport:sport.value,period:period.value,metric:metric.value,target:target.valueAsNumber},days)
    if(!attempted){feedback.textContent='Unesi valjanu pozitivnu vrijednost za odabranu mjeru.';return}
    void change(editing?'update':'create',editing,attempted)
  })
  find(modal,'remove').onclick=()=>{
    if(editing)void change('remove',editing)
  }
}
export function mountSummaryGoals(){
  if(root)return
  root=document.querySelector('#training-load-goals')
  if(!root)return
  rail=find(root,'rail')
  nav=find(root,'nav')
  prev=find(root,'previous')
  next=find(root,'next')
  windowLabel=find(root,'window')
  add=find(root,'add')
  empty=find(root,'empty')
  legend=find(root,'legend')
  notice=find(root,'storage')
  retry=find(root,'retry')
  modal=document.querySelector('#training-load-goal-editor')
  form=modal.querySelector('form')
  feedback=find(modal,'feedback')
  dialogChart=find(modal,'chart')
  dateHint=find(modal,'range')
  metricHint=find(modal,'basis')
  form.elements.sport.replaceChildren(...goalSports.map(([key,label])=>new Option(label,key)))
  form.elements.period.replaceChildren(...Object.entries(goalPeriods).map(([key,label])=>new Option(label,key)))
  add.onclick=()=>openEditor()
  empty.onclick=()=>openEditor()
  hookRail()
  hookEditor()
  retry.onclick=()=>void refreshGoals(true)
  new ResizeObserver(updateButtons).observe(rail)
  window.addEventListener('focus',()=>void refreshGoals())
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refreshGoals()})
  window.addEventListener('online',()=>void refreshGoals(true))
  window.addEventListener('offline',()=>{if(active){stopRead();disconnected()}})
  render()
}
export function setSummaryGoalsActive(open){
  if(active===open)return
  active=open
  if(open){
    mountSummaryGoals()
    if(navigator.onLine===false)disconnected()
    else void refreshGoals(true)
  }else{
    stopRead()
    if(modal?.open){
      if(busy){
        const {sport,period,metric,target}=form.elements
        detached={id:draftId,day:selected,original:editing,
          fields:{sport:sport.value,period:period.value,metric:metric.value,target:target.value}}
        // display:none on the parent doesn't release an HTML dialog's inert
        // top layer. Release it now, but let the single in-flight write finish.
        modal.close()
        editing=null
        draftId=null
      }else closeEditor()
    }
  }
}
export function renderSummaryGoals(data,day,state){
  mountSummaryGoals()
  if(!root)return
  const same=log===data&&selected===day&&loadState===state
  if(selected!==day)heldDrafts.clear()
  selected=day
  log=data?.date===day?data:null
  loadState=state
  if(same)return
  render()
  if(modal.open)updateEditor()
}

