import {test, expect} from '@playwright/test'
import {day,shift,toolFor,data,fixture,type Metric} from './nativePerformanceFixture'
import {mkdir,readFile} from 'node:fs/promises'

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

for(const metric of ['endurance','tolerance'] as const) test(`${metric} reuses a single chart, releases it on close and reopens from local rows`,async({page})=>{
 await fixture(page)
 let reads=0
 await page.route('**/api/analytics/native-performance-history?**',r=>{
   reads++
   return r.fulfill({json:data(metric,day)})
 })
 const id=toolFor[metric], box=page.locator('#'+id), chart=box.locator('#'+id+'-chart')
 await page.goto('/#'+id)
 await expect(box.locator('.native-performance-coverage')).toContainText('7/7')
 await expect(chart.locator('canvas')).toBeVisible()
 const instance=await chart.getAttribute('_echarts_instance_')
 expect(instance).toBeTruthy()
 const initialWidth=await chart.locator('canvas').evaluate(canvas=>canvas.clientWidth)
 for(const days of [365,7,90,28,365]){
   await box.locator('[data-native-performance-period="'+days+'"]').click()
   await expect(chart).toHaveAttribute('aria-label',new RegExp(days+' dana'))
   await expect(chart).toHaveAttribute('_echarts_instance_',instance!)
 }
 await page.setViewportSize({width:390,height:860})
 await expect.poll(()=>chart.locator('canvas').evaluate(canvas=>canvas.clientWidth)).toBeLessThan(initialWidth)
 await chart.press('End')
 await chart.press('ArrowLeft')
 const readout=box.locator('.chart-date-readout time')
 await expect(readout).toHaveAttribute('datetime',shift(day,-1))
 const table=box.locator('[data-chart-inspector-for="'+id+'-chart"]')
 await table.locator('summary').click()
 await expect(table.locator('tbody tr')).toHaveCount(365)
 await page.evaluate(()=>{location.hash='training-load'})
 await expect(page.locator('#training-load')).toBeVisible()
 await expect(chart.locator('canvas')).toHaveCount(0)
 await expect(table).toHaveCount(0)
 await page.evaluate(id=>{location.hash=id},id)
 await expect(chart.locator('canvas')).toBeVisible()
 await expect(chart).toHaveAttribute('aria-label',/365 dana/)
 await expect(readout).toHaveAttribute('datetime',shift(day,-1))
 expect(reads).toBe(1)
})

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

