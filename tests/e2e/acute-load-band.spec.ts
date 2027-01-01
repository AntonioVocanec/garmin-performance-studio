import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const dayAt=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const verified='garmin-primary-chronic-load-v1'
test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true})

for(const width of [320,390,1366]) test('Chronic-based Acute archive keeps its exact daily edges, missing days and separate ratio at '+width,async({page})=>{
  await page.setViewportSize({width,height:900})
  await mockDashboardApi(page)
  let calls=0,ratioPosts=0
  let primaryArchive=true
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    p.normalized.garminTraining.trainingStatus.date=d
    p.normalized.garminTraining.trainingStatus.acuteLoad=750
    return r.fulfill({json:p})
  })
  await page.route('**/api/analytics/training-log?*',r=>{
    calls++
    const date=new URL(r.request().url()).searchParams.get('day')!
    const slots=Array.from({length:28},(_,i)=>i-27)
    const history=slots.filter(i=>i!==-2).map(i=>({date:dayAt(date,i),acuteLoad:i===-9?1210:i===-1?399:i===0?750:575}))
    const chronicObservations=primaryArchive?slots.map(i=>({date:dayAt(date,i),sourceDate:dayAt(date,i===-4?-5:i),
      source:verified,primaryDeviceVerified:i!==-3,chronicLoad:i>=-3?500:530-Math.floor((i+12)/4)*11})):undefined
    return r.fulfill({json:{ok:true,date,coverage:{},activities:[],history,chronicObservations}})
  })
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    if(r.request().method()==='POST')ratioPosts++
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,state:'cached',canStart:false,
      observations:[{date:dayAt(date,-20),ratio:.9},{date:dayAt(date,-1),ratio:.8},{date,ratio:.84}]}})
  })
  await page.goto('/#load-focus-tool')
  const tool=page.locator('#load-focus-tool')
  const tab=tool.getByRole('tab',{name:'Training Load'})
  await expect(tab).toBeVisible()
  if(width<1000)await tab.tap();else await tab.click()
  const training=tool.getByRole('tabpanel',{name:'Training Load'})
  // This fixture describes 28 dates. The released tool now opens on seven.
  await training.getByRole('button',{name:'28 dana',exact:true}).click()
  const acute=training.locator('.lf-acute-panel'), chart=acute.locator('[data-plot=lf-acute-chart]')
  const summary=acute.locator('.lf-estimate-summary')
  await expect(acute.getByText('Optimalni raspon · OTKOR',{exact:true})).toBeVisible()
  await expect(acute.getByText('Procjena prema Garmin Chronic Loadu (×0,8 i ×1,5), nije izvorni Garminov raspon.')).toBeVisible()
  await expect(acute.getByText('Potvrđeni Garmin Chronic Load: 26 od 28 dana.',{exact:false})).toBeVisible()
  await expect(chart.locator('.tl-range-area')).toHaveCount(2)
  await expect(chart.locator('.tl-range-area').first()).toHaveAttribute('d',/^M[\d. ]+C.*Z$/)
  await expect(chart.locator('.tl-day-dot')).toHaveCount(27)
  const data=await chart.evaluate(e=>JSON.parse((e as HTMLElement).dataset.chart!))
  expect(data.range.days.at(-1)).toMatchObject({min:400,max:750})
  expect(data.range.days.at(-4)).toBeNull()
  expect(data.range.days.at(-5)).toBeNull()
  expect(data.rows[0].data.at(-3)).toBeNull()
  expect(data.rows[0].data.at(-10)).toBe(1210)
  await chart.focus()
  await chart.press('End')
  await expect(summary).toContainText('400 – 750 bodova')
  await expect(summary).toContainText('Unutar optimalnog raspona')
  await chart.press('ArrowLeft')
  await expect(summary).toContainText('Ispod optimalnog raspona')
  await chart.press('ArrowLeft')
  await expect(summary).toContainText('Nedovoljno podataka')
  await expect(summary).not.toContainText(/Ispod|Unutar|Iznad/)
  await chart.press('ArrowLeft')
  await expect(summary).toContainText('Nema potvrđenog Garmin Chronic Loada')
  await expect(summary).not.toContainText(/Ispod|Unutar|Iznad/)
  for(let i=0;i<6;i++)await chart.press('ArrowLeft')
  await expect(summary).toContainText('Iznad optimalnog raspona')
  await expect(chart).toHaveAttribute('aria-valuetext',/Iznad optimalnog raspona prema procjeni aplikacije OTKOR/)
  const ratio=training.locator('[data-plot=lf-ratio-chart]')
  await expect(ratio.locator('.tl-range-area')).toHaveAttribute('d',/^M[\d. L]+Z$/)
  await expect(ratio.locator('.tl-range-edge')).toHaveAttribute('stroke-dasharray','3 3')
  await ratio.focus()
  await ratio.press('End')
  await expect(ratio).toHaveAttribute('aria-valuetext',/Garmin Load Ratio 0,84/)
  expect(ratioPosts).toBe(0)
  expect(calls).toBe(1)
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
  await expect.poll(()=>tool.evaluate(el=>[...el.querySelectorAll('*')].every(e=>!['auto','scroll'].includes(getComputedStyle(e).overflowY)))).toBe(true)
  primaryArchive=false
  await page.reload()
  const reOpen=tool.getByRole('tab',{name:'Training Load'})
  if(width<1000)await reOpen.tap();else await reOpen.click()
  await training.getByRole('button',{name:'28 dana',exact:true}).click()
  await expect(chart.locator('.tl-range-area')).toHaveCount(0)
  await expect(chart.locator('.tl-day-dot')).toHaveCount(27)
  await expect(summary).toContainText('Nema potvrđenog Garmin Chronic Loada')
  await expect(acute.getByText('Potvrđeni Garmin Chronic Load: 0 od 28 dana.')).toBeVisible()
  expect(calls).toBe(2)
  expect(ratioPosts).toBe(0)
})

test('Focus explains only the matched dated Garmin flag and leaves unknown/above unprescribed',async({page})=>{
  await page.setViewportSize({width:390,height:1060})
  await mockDashboardApi(page)
  let code='AEROBIC_HIGH_SHORTAGE',high=100
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    p.normalized.garminTraining.loadFocus={date:d,feedback:code,bands:{
      aerobicLow:{load:170,targetMin:160,targetMax:220},aerobicHigh:{load:high,targetMin:145,targetMax:180},
      anaerobic:{load:50,targetMin:40,targetMax:75}}}
    if(code==='AEROBIC_LOW_SHORTAGE')p.normalized.garminTraining.loadFocus.bands.aerobicLow.load=95
    return r.fulfill({json:p})
  })
  await page.goto('/#load-focus-tool')
  const tool=page.locator('#load-focus-tool')
  const guide=tool.locator('[data-lf-explanation]')
  await expect(guide).toContainText('Tempo trčanje ili dulja brža vožnja bicikla')
  await expect(guide).toContainText('predviđeno umjesto da dodaješ još jedan trening')
  if(process.env.ACUTE_BAND_VISUAL==='1')await tool.screenshot({path:'tmp/load-focus-explanation-preview-390.png'})
  code='AEROBIC_LOW_SHORTAGE'
  await page.locator('#ps-prev').click()
  await expect(guide).toContainText('tempom pri kojem možeš razgovarati')
  code='ABOVE_TARGETS';high=190
  await page.locator('#ps-prev').click()
  await expect(tool.locator('[data-key=aerobicHigh]')).toContainText('190,0')
  await expect(guide).toHaveCount(0)
  code='BALANCED';high=155
  await page.locator('#ps-prev').click()
  await expect(guide).toContainText('uravnoteženu')
  await expect(guide).not.toContainText('Što može pomoći')
  code='NOT_A_GARMIN_FEEDBACK'
  await page.locator('#ps-prev').click()
  await expect(tool.locator('#garmin-load-focus-feedback')).toContainText('NOT A GARMIN FEEDBACK')
  await expect(guide).toHaveCount(0)
})
