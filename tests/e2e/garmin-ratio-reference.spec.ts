import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true})
for(const width of [320,390,1366])test('fixed Garmin ratio range preserves boundary, zero and absence at '+width,async({page})=>{
  await page.setViewportSize({width,height:900})
  await mockDashboardApi(page)
  let mode='outside',posts=0
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    p.normalized.garminTraining.trainingStatus.loadRatio=null
    return r.fulfill({json:p})
  })
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    if(r.request().method()==='POST')posts++
    const date=new URL(r.request().url()).searchParams.get('day')!
    const values=mode==='missing'?[]:mode==='inside'?Array(28).fill(1):Array.from({length:28},(_,i)=>
      [1.01,.92,.9,1.08,1.14,1.18,1.03][i%7])
    if(mode==='outside'){
      const fixed=[.79,.8,null,1.5,1.51,0,.98]
      values.splice(21,7,...fixed)
    }
    const observations=values.map((ratio,i)=>({date:shift(date,i-27),ratio}))
    return r.fulfill({json:{ok:true,date,state:'cached',canStart:false,observations}})
  })
  await page.goto('/#load-focus-tool')
  const tool=page.locator('#load-focus-tool')
  const enter=async()=>{const t=tool.getByRole('tab',{name:'Training Load'});if(width<1041)await t.tap();else await t.click()}
  await enter()
  const pane=tool.getByRole('tabpanel',{name:'Training Load'})
  await pane.getByRole('button',{name:'28 dana',exact:true}).click()
  const label=pane.locator('.lf-ratio-reference'), chart=pane.locator('[data-plot=lf-ratio-chart]')
  await expect(label).toContainText('Garminov referentni raspon · 0,8–1,5')
  await expect(label).toContainText('Unutar Garminova raspona')
  await expect(label).not.toContainText('Studio')
  await expect(chart.locator('.tl-range-area')).toHaveCount(1)
  await expect(chart.locator('.tl-day-dot')).toHaveCount(27)
  const extract=()=>chart.evaluate(e=>{const p=JSON.parse((e as HTMLElement).dataset.chart!);
    return {days:p.range.days,ticks:p.ticks,values:p.rows[0].data}})
  const result=await extract()
  expect(result.days.every((d:any)=>d.min===.8&&d.max===1.5)).toBe(true)
  expect(result.values.length).toBe(28)
  expect(result.values.slice(-7)).toEqual([.79,.8,null,1.5,1.51,0,.98])
  expect(result.ticks.at(-1)).toBeGreaterThanOrEqual(1.51)
  await chart.focus()
  await chart.press('End');await chart.press('ArrowLeft')
  await expect(chart).toHaveAttribute('aria-valuetext',/Garmin Load Ratio 0,00.*Ispod Garminova raspona/)
  await chart.press('ArrowLeft')
  await expect(chart).toHaveAttribute('aria-valuetext',/Garmin Load Ratio 1,51.*Iznad Garminova raspona/)
  await chart.press('ArrowLeft')
  await expect(chart).toHaveAttribute('aria-valuetext',/Garmin Load Ratio 1,50.*Unutar Garminova raspona/)
  await chart.press('ArrowLeft')
  await expect(chart).toHaveAttribute('aria-valuetext',/Garmin Load Ratio nema očitanja/)
  await chart.press('ArrowLeft')
  await expect(chart).toHaveAttribute('aria-valuetext',/Garmin Load Ratio 0,80.*Unutar Garminova raspona/)
  await chart.press('ArrowLeft')
  await expect(chart).toHaveAttribute('aria-valuetext',/Garmin Load Ratio 0,79.*Ispod Garminova raspona/)
  await chart.press('Escape')
  await chart.blur()
  if(width===390&&process.env.GARMIN_BAND_VISUAL==='1'){
    const section=pane.locator('section').filter({has:page.locator('[data-plot=lf-ratio-chart]')})
    await section.screenshot({path:'tmp/garmin-ratio-reference-preview-390.png'})
  }
  mode='inside'
  await page.locator('#ps-prev').click()
  await expect(chart.locator('.tl-day-dot')).toHaveCount(28)
  expect((await extract()).ticks.at(-1)).toBeGreaterThanOrEqual(1.5)
  mode='missing'
  await page.locator('#ps-prev').click()
  await expect(label).toContainText('Za odabrani dan nema očitanja')
  await expect(pane).toContainText('Nema datiranog očitanja za ovo razdoblje.')
  await expect(label).toContainText('Garminov referentni raspon · 0,8–1,5')
  await expect(chart).toHaveCount(0) // No empty reference days beyond the final real measurement.
  expect(posts).toBe(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})

