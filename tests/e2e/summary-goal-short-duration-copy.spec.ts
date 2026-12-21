import { test, expect } from '@playwright/test'
import { dashboardPayload, mockDashboardApi } from './fixtures'

const day = '2025-03-16'
for (const width of [320, 1366]) {
  for (const [seconds, goal, label, expectedState] of [
    [null, 1, '-', 'unknown'], [0, 1, '0', 'open'], [1, 1, '1 s', 'open'], [2, 1, '2 s', 'open'],
    [0.5, 1, '0,5 s', 'open'], [36, .01, '36 s', 'met'], [59.9, 1, '59,9 s', 'open'],
  ] as const) {
    test('short recorded duration is visible without inventing time on unknown days ' + width + '/' + seconds, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.clock.setFixedTime(new Date(day+'T13:00:00Z'))
      await page.route('**/api/**', r=>r.fulfill({ status:404,json:{ok:false} }))
      await mockDashboardApi(page)
      await page.route('**/api/dashboard?**', r=>r.fulfill({json:dashboardPayload(day)}))
      const goals = [{id:'duration',sport:'run',period:'week',metric:'duration',target:goal},...([2,12,22] as const).map(n=>({id:'count-'+n,sport:'run',period:'week',metric:'count',target:n}))]
      await page.route('**/api/analytics/summary-goals', r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),goals}}))
      const known=seconds!==null
      const activities = known && seconds>0 ? [{id:901,date:day,type:'running',name:'Synthetic short run',isRun:true,durationSeconds:seconds,distanceMeters:1}] : []
      const coverage=Object.fromEntries(Array.from({length:7},(_,i)=>[new Date(Date.parse(day)-i*86400000).toISOString().slice(0,10),known]))
      await page.route('**/api/analytics/training-log?**', r=>r.fulfill({json:{ok:true,date:day,activities,history:[],coverage}}))
      const logResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/analytics/training-log'&&r.status()===200)
      await page.goto('/#training-load')
      await logResponse
      await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('aria-busy','false')
      const a=page.locator('[data-goal-id="duration"]')
      await expect(a).toHaveAttribute('data-goal-state',expectedState)
      const amount=a.locator('.sg-amount')
      if (known) {
        await expect(amount).toHaveText(label+' / '+(goal===.01?'36 s':'1 h'))
        const qty=activities.length
        for (const [threshold,noun] of [[2,qty?'aktivnost':'aktivnosti'],[12,'aktivnosti'],[22,qty?'aktivnost':'aktivnosti']] as const) {
          const note=page.locator('[data-goal-id="count-'+threshold+'"] .sg-note')
          await expect(note).toHaveText(new RegExp('^Jo[šs] '+(threshold-qty)+' '+noun+'$'))
        }
      } else {
        await expect(amount).toHaveText(/^[-−—]\s*\/\s*1 h$/)
      }
      await expect(a).toHaveAccessibleName(/Uredi cilj/)
      expect(await amount.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
      if(seconds===1)await expect(a).toHaveAccessibleName(/1 s od 1 h/)
    })
  }
}