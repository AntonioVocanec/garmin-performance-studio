import {test, expect} from '@playwright/test'
import {dashboardPayload, mockDashboardApi} from './fixtures'

test('Training builds the activity list on demand and revalidates the archive on return', async ({page})=>{
  await mockDashboardApi(page)
  let count=26
  await page.route('**/api/dashboard?**', r=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')!)}))
  await page.route('**/api/analytics/training-log?*', r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,coverage:{[date]:true},history:[],activities:Array.from({length:count},(_,i)=>({
      id:String(i+1000),date,name:'Probe '+i,type:i%2?'walking':'running',isRun:!(i%2),trainingLoad:5
    }))}})
  })
  await page.goto('/#training-load')
  const rows=page.locator('#ps-items .ps-archive-row'), totals=page.locator('#ps-items [role=status]')
  await expect(page.locator('#ps-summary .ps-latest .ps-row')).toHaveCount(3)
  await expect(rows).toHaveCount(0)
  await page.locator('#ps-summary .ps-latest a[href="#activity-details"]').first().click()
  await expect(totals).toHaveText('1–12 od 26')
  await page.locator('#ps-items [data-ps-page="1"]').click()
  await expect(rows.first().locator('strong')).toHaveText('Probe 12')
  await page.locator('#ps-archive select').selectOption('run')
  await expect(totals).toHaveText('1–12 od 13')
  await page.locator('#ps-archive input').fill('Probe 20')
  await expect(rows).toHaveCount(1)
  await expect(rows.locator('strong')).toHaveText('Probe 20')
  await page.locator('#ps-archive input').fill('')
  await page.locator('#dashboard-tab-overview').click()
  count=27
  await page.locator('#dashboard-tab-performance').click()
  await expect(totals).toHaveText('1–12 od 14')
})

test('reselecting active Training chart controls preserves the measured point and open table',async({page})=>{
  await mockDashboardApi(page)
  await page.route('**/api/analytics/training-log?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,activities:[],history:[],coverage:{[date]:true}}})
  })
  await page.goto('/#daily-training-data')
  const daily=page.locator('#daily-training-data'), table=daily.locator('.ps-measures')
  await daily.locator('[data-ps-series="load"]').click()
  await daily.locator('[data-ps-duration="28"]').click()
  const chart=daily.locator('[data-plot="ps-history"]')
  await expect(chart).toBeVisible()
  await chart.focus()
  await chart.press('Home')
  await expect(chart).toHaveAttribute('aria-valuenow','1')
  await table.locator('summary').click()
  const point=await chart.getAttribute('aria-valuetext')
  await daily.locator('[data-ps-series="load"]').click()
  await daily.locator('[data-ps-duration="28"]').click()
  await expect(table).toHaveAttribute('open','')
  await expect(chart).toHaveAttribute('aria-valuetext',point!)
  await expect(table.locator('tbody tr')).toHaveCount(28)
  await daily.locator('[data-ps-duration="7"]').click()
  await expect(chart).toHaveAttribute('aria-valuemax','7')
  await expect(table.locator('tbody tr')).toHaveCount(7)
})
