import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
for(const width of [393,1311])for(const coverage of ['active','rest','unknown','partial','normal','stale'] as const){
 test('calendar-year first-day proof and exact small distance '+coverage+' at '+width,async({page})=>{
  const d=coverage==='normal'?'2023-12-31':'2024-12-31',jan=d.slice(0,4)+'-01-01',dayAt=(back:number)=>new Date(Date.parse(d)-back*864e5).toISOString().slice(0,10)
  const metres={active:9999.75,rest:10000,unknown:10000.25,partial:9999,normal:0,stale:3500}[coverage]
  const row=(id:number,date:string,distanceMeters:number)=>({id,date,type:'running',name:'QA run',isRun:true,durationSeconds:1800,distanceMeters})
  await page.setViewportSize({width,height:854});await page.clock.setFixedTime(new Date(d+'T13:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page)
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(d)}))
  await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'c'.repeat(32),goals:[
   {id:'days',sport:'run',period:'year',metric:'days',target:2},{id:'distance',sport:'run',period:'month',metric:'distance',target:10}]}}))
  const asked:boolean[]=[]
  await page.route('**/api/analytics/training-log?**',r=>{
   const args=new URL(r.request().url()).searchParams;asked.push(args.get('calendarGoalStart')==='true')
   const acts=[row(104,d,metres)];if(coverage==='normal')acts.push(row(102,jan,5000))
   const data:any={ok:true,date:d,activities:acts,coverage:Object.fromEntries(Array.from({length:365},(_,i)=>[dayAt(i),true])),history:[]}
   if(coverage!=='normal')data.calendarGoalStart={date:coverage==='stale'?'2020-01-01':jan,verified:['active','rest','stale'].includes(coverage),activities:['active','partial','stale'].includes(coverage)?[row(102,jan,5000),row(999,'2024-01-02',999)]:[]}
   return r.fulfill({json:data})
  })
  await page.goto('/#training-load');const days=page.locator('[data-goal-id="days"]'),dist=page.locator('[data-goal-id="distance"]')
  await expect(days.locator('line[data-state]')).toHaveCount(coverage==='normal'?365:366);await expect(days).not.toHaveAttribute('data-goal-state','unknown')
  const active=['active','partial','normal'].includes(coverage)
  await expect(days.locator('line[data-date="'+jan+'"]')).toHaveAttribute('data-state',active?'active':coverage==='rest'?'rest':'unknown')
  const state=['active','normal'].includes(coverage)?'met':coverage==='rest'?'open':'partial'
  await expect(days).toHaveAttribute('data-goal-state',state)
  await expect(days.locator('.sg-amount')).toHaveText((state==='partial'?'Najmanje ':'')+(active?'2':'1')+' / 2 dana')
  expect(asked.length).toBeGreaterThan(0);expect(asked.every(v=>v===(coverage!=='normal'))).toBe(true)
  await expect(dist).toHaveAttribute('data-goal-state',metres>=10000?'met':'open')
  if(coverage==='active'||coverage==='unknown'){
   await expect(dist.locator('.sg-amount')).toHaveText(new Intl.NumberFormat('hr-HR',{maximumFractionDigits:3}).format(metres)+' m / 10 km')
   await expect(dist).toHaveAttribute('aria-label',new RegExp((metres<10000?'75 m':'25 m')+' od 10 km'))
  }else if(coverage==='rest')await expect(dist.locator('.sg-amount')).toHaveText('10 / 10 km')
  const note=metres>=10000?'Cilj ostvaren':metres===9999.75?'Jos manje od 1 m':metres===9999?'Jos 0,001 km':metres===0?'Jos 10 km':'Jos 6,5 km'
  const words=note.replace('Jos','Jo[s\u0161]');await expect(dist.locator('.sg-note')).toHaveText(new RegExp('^'+words+'$'));await expect(dist).toHaveAttribute('aria-label',new RegExp(words+'$'))
 })
}
