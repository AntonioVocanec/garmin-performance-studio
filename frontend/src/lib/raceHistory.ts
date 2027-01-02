export const raceDistances = [
  { key:'time5K', label:'5 km', prediction:'5K', km:5, color:'var(--ui-blue)' },
  { key:'time10K', label:'10 km', prediction:'10K', km:10, color:'var(--ui-green)' },
  { key:'timeHalfMarathon', label:'Polumaraton', prediction:'Half marathon', km:21.0975, color:'var(--ui-violet)' },
  { key:'timeMarathon', label:'Maraton', prediction:'Marathon', km:42.195, color:'var(--ui-yellow)' },
] as const;
export type RaceKey = typeof raceDistances[number]['key'];
export type RaceHistory = {through:string;from:string;rows:Array<{date:string}&Partial<Record<RaceKey,number>>>;source:string;partial:boolean};
const DAY=86400000;
function dayStamp(input:unknown) {
  if(typeof input!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(input))return null;
  const stamp=Date.parse(input);return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===input?stamp:null;
}
export function raceDuration(value:unknown) {
  if(typeof value!=='number'||!Number.isFinite(value)||value<=0)return '—';
  const rounded=Math.round(value), hours=Math.floor(rounded/3600), minutes=Math.floor((rounded%3600)/60), seconds=rounded%60;
  return hours?`${hours}:${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`:`${minutes}:${String(seconds).padStart(2,'0')}`;
}
export function racePrediction(seconds:unknown, label:string) {
  const distance=raceDistances.find(d=>d.prediction===label || d.label===label);
  const time=raceDuration(seconds);
  if(!distance || typeof seconds!=='number' || !Number.isFinite(seconds) || seconds<=0)return time;
  return `${time} (${raceDuration(seconds/distance.km)}/km)`;
}
export function raceWindow(history:RaceHistory|null|undefined, target:string, key:RaceKey, days:number) {
  const through=dayStamp(history?.through), selected=dayStamp(target), sourceStart=dayStamp(history?.from);
  if(through===null||selected===null||sourceStart===null||through>selected||sourceStart>through||!Array.isArray(history?.rows)||![7,28,90].includes(days))return [];
  const start=Math.max(sourceStart,through-(days-1)*DAY), values=new Map<string,number|null>();
  for(const row of history.rows){
    const stamp=dayStamp(row?.date), value=row?.[key];
    if(stamp===null||stamp<start||stamp>through||typeof value!=='number'||!Number.isFinite(value)||value<=0)continue;
    if(values.has(row.date)&&values.get(row.date)!==value)values.set(row.date,null);
    else values.set(row.date,value);
  }
  return [...values].filter((value):value is [string,number]=>value[1]!==null).sort((a,b)=>a[0].localeCompare(b[0])).map(([date,value])=>({date,value,stamp:Date.parse(date)}));
}
function labelDate(date:string) {return new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date));}
const SVG='http://www.w3.org/2000/svg';
function svgEl(tag:string,attrs:Record<string,string|number>={}) {const el=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));return el;}
type RaceSelection={dayLabel:string;predictions:{label:string;timeSeconds:number|undefined}[]};
export function createRaceHistory(root:HTMLElement,showCards:(selection:RaceSelection|null)=>void) {
  const current=root.querySelector<HTMLButtonElement>('[data-race-current]')!;
  const intro=root.querySelector<HTMLElement>('[data-race-intro]')!;
  let history:RaceHistory|null|undefined, target='', status:'loading'|'ready'|'error'='loading', key:RaceKey='time5K', days=7, selectedDate='';
  const chart=root.querySelector<HTMLElement>('[data-race-chart]')!, info=root.querySelector<HTMLElement>('[data-race-inspect]')!, coverage=root.querySelector<HTMLElement>('[data-race-coverage]')!, detail=root.querySelector<HTMLElement>('[data-race-values]')!, table=root.querySelector<HTMLElement>('[data-race-table]')!;
  function showDay(date:string) {
    selectedDate=date;
    current.hidden=!date;
    intro.hidden=!!date;
    if(status!=='ready')return;
    if(!date){showCards(null);return;}
    const day=history && {...history,rows:history.rows.filter(row=>row?.date===date)};
    const predictions=raceDistances.map(({key,prediction})=>({
      label:prediction,
      timeSeconds:raceWindow(day,target,key,days)[0]?.value,
    }));
    showCards({dayLabel:labelDate(date),predictions});
  }
  current.addEventListener('click',()=>{
    selectedDate='';
    render();
    root.querySelector<HTMLElement>('#race-predictions-date')?.focus({preventScroll:true});
  });
  function render() {
    root.querySelectorAll<HTMLButtonElement>('[data-race-distance]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.raceDistance===key)));
    root.querySelectorAll<HTMLButtonElement>('[data-race-days]').forEach(button=>button.setAttribute('aria-pressed',String(Number(button.dataset.raceDays)===days)));
    const focusedDate=chart.contains(document.activeElement)?document.activeElement?.getAttribute('data-date'):null;
    chart.replaceChildren();info.textContent='';coverage.textContent='';table.replaceChildren();detail.hidden=true;
    const points=status==='ready'?raceWindow(history,target,key,days):[];
    if(!points.length){showDay('');chart.classList.add('race-history-empty');chart.textContent=status==='loading'?'Učitavam povijest procjena…':status==='error'?'Povijest procjena trenutačno nije dostupna.':'Nema spremljenih procjena za odabrano razdoblje.';return;}
    chart.classList.remove('race-history-empty');detail.hidden=false;
    const first=points[0],last=points[points.length-1], span=last.stamp-first.stamp;
    const metric=raceDistances.find(d=>d.key===key)!;
    coverage.textContent=`${points.length} / ${days} dana · Posljednja procjena ${labelDate(last.date)}${history?.partial?' · Djelomična povijest':''}`;
    const min=Math.min(...points.map(p=>p.value)),max=Math.max(...points.map(p=>p.value)), pad=Math.max(1,(max-min)*.12,Math.min(15,Math.round(min*.003)));
    const low=min-pad,high=max+pad, x=(p:typeof first)=>span?54+286*(p.stamp-first.stamp)/span:197,y=(value:number)=>14+100*(high-value)/(high-low);
    const svg=svgEl('svg',{viewBox:'0 0 360 142',role:'group','aria-label':`Povijest procjene za ${metric.label}`});
    for(const level of [high,(low+high)/2,low]){
      const pos=y(level);svg.append(svgEl('line',{x1:54,x2:340,y1:pos,y2:pos,class:'race-history-gridline'}));
      const text=svgEl('text',{x:47,y:pos+3,'text-anchor':'end',class:'race-history-axis'});text.textContent=raceDuration(level);svg.append(text);
    }
    let path='';points.forEach((point,index)=>{const prev=points[index-1],join=prev&&point.stamp-prev.stamp===DAY;path+=`${join?'L':'M'}${x(point)} ${y(point.value)} `;});
    svg.append(svgEl('path',{d:path,stroke:metric.color,'stroke-width':2,fill:'none','stroke-linejoin':'round','stroke-linecap':'round','vector-effect':'non-scaling-stroke'}));
    const prediction=(point:typeof first)=>racePrediction(point.value,metric.label);
    const inspect=(point:typeof first,historical=true)=>{
      showDay(historical ? point.date : '');
      info.textContent=`${labelDate(point.date)} · ${prediction(point)}`;
      svg.querySelectorAll('circle').forEach(c=>{
        const selected=c.getAttribute('data-date')===point.date;
        c.setAttribute('r',selected?'4':'2.6');
        c.setAttribute('tabindex',selected?'0':'-1');
      });
    };
    for(const point of points){
      const circle=svgEl('circle',{cx:x(point),cy:y(point.value),r:2.6,fill:metric.color,stroke:'var(--ui-inset)','stroke-width':.8,'data-date':point.date,tabindex:0,role:'img','aria-label':`${labelDate(point.date)}: ${prediction(point)}`});
      const title=svgEl('title');title.textContent=`${labelDate(point.date)} · ${prediction(point)}`;circle.append(title);
      circle.addEventListener('keydown',event=>{const e=event as KeyboardEvent,index=points.indexOf(point),next=e.key==='Home'?0:e.key==='End'?points.length-1:e.key==='ArrowLeft'?Math.max(0,index-1):e.key==='ArrowRight'?Math.min(points.length-1,index+1):-1;if(next<0)return;e.preventDefault();inspect(points[next]);(svg.querySelectorAll('circle')[next] as SVGCircleElement)?.focus({preventScroll:true});});
      circle.addEventListener('pointerenter',()=>inspect(point));circle.addEventListener('focus',()=>inspect(point));circle.addEventListener('click',()=>inspect(point));svg.append(circle);
      const row=document.createElement('tr');for(const value of [labelDate(point.date),prediction(point)]){const cell=document.createElement('td');cell.textContent=value;row.append(cell);}table.append(row);
    }
    const short=(date:string)=>labelDate(date).replace(/\s*\d{4}\.$/,'');
    for(const [point,anchor] of (span?[[first,'start'],[last,'end']]:[[first,'middle']]) as Array<[typeof first,string]>){const text=svgEl('text',{x:x(point),y:135,'text-anchor':anchor,class:'race-history-axis'});text.textContent=short(point.date);svg.append(text);}
    chart.append(svg);
    // Initial drawing highlights the last point without replacing the current estimates.
    inspect(points.find(p=>p.date===selectedDate)??last,!!selectedDate);
    if(focusedDate)svg.querySelector<SVGCircleElement>('circle[tabindex="0"]')?.focus({preventScroll:true});
  }
  root.addEventListener('click',event=>{
    const button=(event.target as Element)?.closest<HTMLButtonElement>('button[data-race-distance],button[data-race-days]');if(!button)return;
    const distance=raceDistances.find(item=>item.key===button.dataset.raceDistance);
    if(distance)key=distance.key;else if([7,28,90].includes(Number(button.dataset.raceDays)))days=Number(button.dataset.raceDays);render();
  });
  return {update(next:RaceHistory|null|undefined,day:string,state:typeof status){if(day!==target||state!=='ready')selectedDate='';history=next;target=day;status=state;render();}};
}
