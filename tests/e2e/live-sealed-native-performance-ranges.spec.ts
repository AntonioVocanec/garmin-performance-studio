import {test, expect, type Page} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
test.beforeEach(async({context, page, baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url())
    if(u.origin!==origin || req.method()!=='GET' || u.pathname.startsWith('/api/')) return route.abort()
    return route.continue()
  })
  // A page fixture may supply a synthetic mock, but unknown calls never reach live APIs.
  await page.route('**/api/**',route=>route.fulfill({json:{ok:false}}))
})
import {mkdir,readFile} from 'node:fs/promises'

const day='2026-12-19'
const shift=(on:string,n:number)=>new Date(Date.parse(on)+n*86400000).toISOString().slice(0,10)
const toolFor={endurance:'endurance-score',tolerance:'running-tolerance'} as const
const source='garmin-connect-sdk-0.3.20-daily'
type Metric='endurance'|'tolerance'
function data(metric:Metric,on:string){
 const coverage=metric==='endurance'?365:205
 const rows=Array.from({length:coverage},(_,i)=>{
  const date=shift(day,i+1-coverage)
  return metric==='endurance'?{date,score:6850+(i%21)*10}:{date,acuteImpactLoadKm:i===0?0:25+i%18,acuteToleranceKm:40+i%11}
 }).filter(r=>r.date<=on&&r.date>=shift(on,-364))
 return {ok:true,metric,day:on,from:shift(on,-364),source,scope:'garmin-account',snapshotThrough:day,rows}
}
async function fixture(page:Page,verified=true){
 await mockDashboardApi(page)
 await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
 await page.route('**/api/dashboard?**', r=>{
  const on=new URL(r.request().url()).searchParams.get('date')!
  const p=dashboardPayload(on)
  if(verified)(p.normalized.garminTraining as any).nativeDailyHistoryVersion=1
  p.normalized.garminTraining.enduranceScore={date:on,score:7011,periodAverage:6950,periodMax:7090,
   classification:{key:'trained',label:'Utreniran'},history:[{date:on,score:7011}]}
  p.normalized.garminTraining.runningTolerance={date:on,acuteImpactLoadKm:28.2,acuteToleranceKm:38,acuteDistanceKm:25,
   usedPercent:74.21,status:'within',feedback:'MEDIUM_LOAD',history:[]}
  return r.fulfill({json:p})
 })
}
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
for(const width of [320,390,1366])for(const metric of ['endurance','tolerance'] as const){
 test(`scoped native ${metric} exact ranges, archived coverage and existing detail on ${width}`,async({page})=>{
  await page.setViewportSize({width,height:860})
  await fixture(page)
  const reads:string[]=[]
  await page.route('**/api/analytics/native-performance-history?**',r=>{
   const args=new URL(r.request().url()).searchParams
   reads.push(args.get('metric')+':'+args.get('day'))
   return r.fulfill({json:data(args.get('metric') as Metric,args.get('day')!)})
  })
  await page.goto('/#training-load')
  await expect(page.locator('#training-load')).toBeVisible()
  expect(reads).toEqual([])
  if(metric==='endurance')await page.locator('#endurance-score-summary a').click()
  else{
   await page.locator('#training-load-ratios > summary').click()
   await page.locator('#running-tolerance-summary a').click()
  }
  const id=toolFor[metric], box=page.locator('#'+id), chart=box.locator('#'+id+'-chart')
  await expect(page).toHaveURL(new RegExp('#'+id+'$'))
  await expect(page.locator('#date')).toHaveValue(day)
  await expect(chart.locator('canvas')).toBeVisible()
  await expect(box.getByRole('button',{name:'7 dana',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(box.locator('.native-performance-coverage')).toContainText('7/7')
  const compact=metric==='endurance'?box.locator('#endurance-score-value'):box.locator('#running-tolerance-load')
  await expect(compact).toHaveText(metric==='endurance'?/7\D?011/:'28,2 km')
  for(const n of [28,90,365]){
   await box.getByRole('button',{name:n+' dana',exact:true}).click()
   const coverage=n===365&&metric==='tolerance'?205:n
   await expect(box.locator('.native-performance-coverage')).toContainText(coverage+'/'+n)
   await expect(chart).toHaveAttribute('aria-label',new RegExp(n+' dana'))
   await expect(chart.locator('canvas')).toBeVisible()
  }
  expect(reads).toEqual([metric+':'+day])
  await expect(compact).toHaveText(metric==='endurance'?/7\D?011/:'28,2 km')
  if(metric==='tolerance'){
   await expect(box.locator('.native-performance-coverage')).toContainText('29. svibnja 2026.')
   await expect(box.locator('.native-performance-coverage')).not.toContainText('2026..')
  }
  if(width===390&&process.env.GPS_NATIVE_PREVIEWS==='1'){
   await mkdir('tmp/native-range-previews',{recursive:true})
   await box.locator('.garmin-performance-card').screenshot({path:'tmp/native-range-previews/'+id+'.png',animations:'disabled'})
  }
  const inspector=box.locator('details[data-chart-inspector-for="'+id+'-chart"]')
  await expect(inspector).toHaveCount(1)
  await expect(inspector.locator('summary')).toContainText('Dnevni podaci i CSV')
  await expect(box.locator('.chart-context')).toContainText('Razdoblje')
  await inspector.locator('summary').click()
  const csv=page.waitForEvent('download')
  await inspector.getByRole('button',{name:'Preuzmi CSV'}).click()
  const download=await csv
  expect(download.suggestedFilename()).toContain(id+'-chart')
  const csvBody=await readFile((await download.path())!,'utf8')
  expect(csvBody).toContain('2026-12-19')
  if(metric==='tolerance'){
   expect(csvBody).toContain('2025-12-20')
   const missing=csvBody.split('\n').find(s=>s.includes('2025-12-20'))!.split(';')
   expect(missing.slice(1,3)).toEqual(['""','""'])
  }
  expect(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
  expect(await box.locator('.native-performance-trend').evaluate(e=>getComputedStyle(e).overflowY)).not.toMatch(/auto|scroll/)
  expect(await box.getByRole('button',{name:'7 dana',exact:true}).evaluate(e=>e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(43.9)
 })
}

test('date changes invalidate held archive and allow an honest empty window',async({page})=>{
 await fixture(page)
 let release!:()=>void
 const pause=new Promise<void>(r=>release=r)
 const recorded:string[]=[]
 await page.route('**/api/analytics/native-performance-history?**',async r=>{
  const on=new URL(r.request().url()).searchParams.get('day')!
  recorded.push(on)
  if(on===day)await pause
  try {await r.fulfill({json:on===day?data('tolerance',on):{...data('tolerance',on),rows:[]}})}catch{}
 })
 try{
  await page.goto('/#running-tolerance-chart')
  const box=page.locator('#running-tolerance')
  await expect(box.locator('.native-performance-coverage')).toContainText('Provjeravam')
  await box.getByRole('button',{name:'365 dana',exact:true}).click()
  await page.locator('#ps-prev').click()
  const previous=shift(day,-1)
  await expect(page.locator('#date')).toHaveValue(previous)
  await expect(box.locator('.native-performance-coverage')).toContainText('0/365')
  release()
  await expect(box.locator('#running-tolerance-chart')).toContainText('Nema Garminovih zapisa')
  expect(recorded).toEqual([day,previous])
  await expect(box.getByRole('button',{name:'365 dana',exact:true})).toHaveAttribute('aria-pressed','true')
 }finally{release()}
})

test('an archive error exposes a local retry; no automatic reads on period changes',async({page})=>{
 await fixture(page)
 let count=0
 await page.route('**/api/analytics/native-performance-history?**',r=>{
  count++
  return count===1?r.fulfill({status:503,json:{detail:'unavailable'}}):r.fulfill({json:data('endurance',day)})
 })
 await page.goto('/#endurance-score-chart')
 const box=page.locator('#endurance-score')
 await expect(box.locator('.native-performance-coverage')).toContainText('Privatna arhiva nije dostupna')
 await box.getByRole('button',{name:'90 dana',exact:true}).click()
 await expect(box.locator('.native-performance-coverage')).toContainText('1/90')
 expect(count).toBe(1)
 await box.getByRole('button',{name:/^Ponovno .* arhivu$/}).click()
 await expect(box.locator('.native-performance-coverage')).toContainText('90/90')
 expect(count).toBe(2)
})

test('an older cached dashboard aggregate cannot masquerade as date-proven history',async({page})=>{
 await fixture(page,false)
 await page.route('**/api/analytics/native-performance-history?**', r=>r.fulfill({json:{...data('endurance',day),rows:[],snapshotThrough:null}}))
 await page.goto('/#endurance-score-chart')
 const box=page.locator('#endurance-score')
 await expect(box.locator('#endurance-score-value')).toHaveText(/7\D?011/)
 await expect(box.locator('.native-performance-coverage')).toContainText('0/7')
 await expect(box.locator('#endurance-score-chart canvas')).toHaveCount(0)
})


