
import {test, expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'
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
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const chart = async (target: ReturnType<import('@playwright/test').Page['locator']>) =>
  JSON.parse((await target.getAttribute('data-chart'))!)
const periods=[7,28,90,365]
for(const width of [320,390,1366]) test('daily CSV and Load Focus respect archive boundaries at '+width,async({page})=>{
  await page.setViewportSize({width,height:840})
  await mockDashboardApi(page)
  let archiveReads=0, ratioReads=0
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    p.normalized.garminTraining.trainingStatus.date=d
    p.normalized.garminTraining.trainingStatus.acuteLoad=180
    p.normalized.garminTraining.trainingStatus.loadRatio=.8
    return r.fulfill({json:p})
  })
  await page.route('**/api/analytics/training-log?*',r=>{
    archiveReads++
    const date=new URL(r.request().url()).searchParams.get('day')!
    const archive=Array.from({length:365},(_,i)=>shift(date,-i))
    const coverage=Object.fromEntries(archive.map((d,i)=>[d,i!==30]))
    const activities=[
      {id:'1',date,name:'Probe Run',isRun:true,distanceMeters:5000,trainingLoad:23},
      {id:'2',date:shift(date,-1),name:'Unknown Load',isRun:true,distanceMeters:3000,trainingLoad:null},
      {id:'3',date:shift(date,-364),name:'First archival training',isRun:true,distanceMeters:8000,trainingLoad:41},
      {id:'4',date:shift(date,-365),name:'Before archival window',isRun:true,distanceMeters:9000,trainingLoad:78},
      {id:'5',date:shift(date,1),name:'Future',isRun:true,distanceMeters:9000,trainingLoad:78},
      {id:'6',date:shift(date,-4),name:'Sauna',isSauna:true,trainingLoad:120}
    ]
    const history=archive.slice(0,90).map(d=>({date:d,acuteLoad:180}))
    const chronicObservations=archive.slice(0,28).map(d=>({date:d,sourceDate:d,chronicLoad:160,
      source:'garmin-primary-chronic-load-v1',primaryDeviceVerified:true}))
    return r.fulfill({json:{ok:true,date,coverage,activities,history,chronicObservations}})
  })
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    ratioReads++
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,state:'cached',observations:Array.from({length:28},(_,i)=>({date:shift(date,-i),ratio:.8}))}})
  })
  await page.goto('/#daily-training-data')
  await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  const d=await page.locator('#date').inputValue()
  const daily=page.locator('#daily-training-data')
  const dailyChart=daily.locator('[data-plot=ps-history]')
  await expect(dailyChart).toBeVisible()
  await expect(dailyChart).toHaveAttribute('aria-valuemax','7')
  for (const n of periods) {
    await daily.locator('[data-ps-duration="'+n+'"]').click()
    await expect(dailyChart).toHaveAttribute('aria-valuemax',String(n))
    const spec=await chart(dailyChart)
    expect(spec.rows[0].data.filter(Number.isFinite)).toHaveLength(Math.min(n,90))
    expect(spec.rows[1].data.filter(Number.isFinite)).toHaveLength(Math.min(n,28))
  }
  await expect(daily.locator('.ps-history-coverage')).toContainText('90 od 365 dana')
  await expect(daily.locator('.ps-history-coverage')).toContainText('28 od 365 dana')
  await daily.locator('[data-ps-series=load]').click()
  const load=(await chart(dailyChart)).rows[0].data
  expect(load[0]).toBe(41)
  expect(load.at(-31)).toBeNull()
  expect(load.at(-5)).toBe(0) // Confirmed day with Sauna only.
  expect(load.at(-3)).toBe(0)
  expect(load.at(-2)).toBeNull() // Recorded activity without load.
  expect(load.at(-1)).toBe(23)
  await daily.locator('[data-ps-series=km]').click()
  expect((await chart(dailyChart)).rows[0].data[0]).toBe(8)
  const download=page.waitForEvent('download')
  await daily.locator('[data-ps-csv]').click()
  const csv=(await readFile((await (await download).path())!,'utf8')).trim().split(/\r?\n/)
  expect(csv).toHaveLength(366)
  expect(csv[1]).toContain(shift(d,-364))
  expect(csv.at(-1)).toContain(d)
  expect(csv.some(x=>x.startsWith(shift(d,-365)))).toBe(false)
  expect(csv[0]).not.toContain('null')
  const reads=archiveReads
  await page.evaluate(()=>location.hash='lf-panel-exercise')
  const tool=page.locator('#load-focus-tool')
  const exercise=tool.getByRole('tabpanel',{name:'Exercise Load'})
  await expect(exercise).toBeVisible()
  const exerciseChart=exercise.locator('[data-plot=lf-exercise-chart]')
  await expect(exerciseChart).toHaveAttribute('aria-valuemax','7')
  for(const n of periods) {
    await exercise.getByRole('button',{name:n+' dana',exact:true}).click()
    await expect(exerciseChart).toHaveAttribute('aria-valuemax',String(n))
  }
  await expect(exercise.locator('.lf-covered')).toContainText('363 od 365 dana')
  expect((await chart(exerciseChart)).rows[0].data).toEqual(load)
  await exerciseChart.focus()
  await exerciseChart.press('Home')
  await expect(exercise.getByRole('combobox')).toHaveValue(shift(d,-364))
  await expect(exercise.locator('.lf-activities')).toContainText('First archival training')
  await tool.getByRole('tab',{name:'Training Load',exact:true}).click()
  const training=tool.getByRole('tabpanel',{name:'Training Load'})
  const acute=training.locator('[data-plot=lf-acute-chart]')
  const ratio=training.locator('[data-plot=lf-ratio-chart]')
  await expect(acute).toHaveAttribute('aria-valuemax','7')
  await expect.poll(async()=> (await chart(ratio)).rows[0].data.filter(Number.isFinite).length).toBe(7)
  const ratioCount=ratioReads
  expect(ratioCount).toBe(1)
  for(const n of periods) {
    await training.getByRole('button',{name:n+' dana',exact:true}).click()
    await expect(acute).toHaveAttribute('aria-valuemax',String(n))
    await expect(ratio).toHaveAttribute('aria-valuemax',String(n))
  }
  await expect(training).toContainText('Garmin Acute Load (90/365) · bodovi')
  expect((await chart(acute)).rows[0].data.filter(Number.isFinite)).toHaveLength(90)
  await expect(training.locator('[data-range-state]')).toContainText('28 od 365 dana')
  await expect(training).toContainText('Garminov referentni raspon')
  expect((await chart(acute)).range.days.filter(Boolean)).toHaveLength(28)
  expect((await chart(ratio)).rows[0].data.filter(Number.isFinite)).toHaveLength(28)
  expect((await chart(ratio)).rows[0].data.at(-29)).toBeNull()
  await acute.focus()
  await acute.press('Home')
  await expect(training.locator('[data-range-state]')).toHaveAttribute('data-range-state','unavailable')
  expect(archiveReads).toBe(reads)
  expect(ratioReads).toBe(ratioCount)
  await expect(page.locator('#date')).toHaveValue(d)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})

