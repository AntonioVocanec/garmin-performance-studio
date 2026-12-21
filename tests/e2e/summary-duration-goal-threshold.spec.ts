import {expect, test} from '@playwright/test'
import {dashboardPayload, mockDashboardApi} from './fixtures'

const day = '2028-02-29'
const dayAt = (offset: number) => new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10)
const cases = [
  {seconds: 3599, target: 1, actualText: '59 min 59 s / 1 h', state: 'open', note: 'Još 1 s', aria: '59 min 59 s od 1 h. Još 1 s'},
  {seconds: 3600, target: 1, actualText: '1 / 1 h', state: 'met', note: 'Cilj ostvaren', aria: '1 h od 1 h. Cilj ostvaren'},
  {seconds: 3601, target: 1, actualText: '1 h 1 s / 1 h', state: 'met', note: 'Cilj ostvaren', aria: '1 h 1 s od 1 h. Cilj ostvaren'},
  {seconds: 0, target: 1, actualText: '0 / 1 h', state: 'open', note: 'Još 1 h', aria: '0 s od 1 h. Još 1 h'},
  {seconds: 1800, target: 1, actualText: '0,5 / 1 h', state: 'open', note: 'Još 0,5 h', aria: '30 min od 1 h. Još 30 min'},
  {seconds: 8099, target: 2.25, actualText: '2 h 14 min 59 s / 2 h 15 min', state: 'open', note: 'Još 1 s', aria: '2 h 14 min 59 s od 2 h 15 min. Još 1 s'},
  {seconds: 8100, target: 2.25, actualText: '2,25 / 2,25 h', state: 'met', note: 'Cilj ostvaren', aria: '2 h 15 min od 2 h 15 min. Cilj ostvaren'},
  {seconds: 3599.9999, target: 1, actualText: 'nepunih 1 h / 1 h', state: 'open', note: 'Još manje od 0,001 s', aria: 'nepunih 1 h od 1 h. Još manje od 0,001 s'},
] as const

for (const width of [361, 1279]) for (const sample of cases) {
  test('visible duration goal shows '+sample.seconds+' seconds toward '+sample.target+' h at '+width+' px', async ({page}) => {
    await page.setViewportSize({width, height: 840})
    await page.clock.setFixedTime(new Date(day+'T13:00:00Z'))
    await page.route('**/api/**', route => route.fulfill({status: 404, json: {ok: false}}))
    await mockDashboardApi(page)
    await page.route('**/api/dashboard?**', route => route.fulfill({json: dashboardPayload(day)}))
    const goals = [
      {id: 'duration', sport: 'run', period: 'month', metric: 'duration', target: sample.target},
      {id: 'count', sport: 'run', period: 'month', metric: 'count', target: 2},
      {id: 'distance', sport: 'run', period: 'month', metric: 'distance', target: 10},
      {id: 'days', sport: 'run', period: 'month', metric: 'days', target: 2},
    ]
    await page.route('**/api/analytics/summary-goals', route => route.fulfill({json: {schemaVersion:1, revision:'a'.repeat(32), goals}}))
    const row = (id: number, offset: number, type: string, durationSeconds: number, distanceMeters: number) =>
      ({id, date: dayAt(offset), type, name: 'QA activity '+id, isRun: type==='running', durationSeconds, distanceMeters, elevationGain: 0})
    const first = row(900, 0, 'running', 0, 3000)
    const second = row(901, 0, 'running', sample.seconds, 3400)
    await page.route('**/api/analytics/training-log?*', route => route.fulfill({json: {
      ok: true, date: day, coverage: Object.fromEntries(Array.from({length:365}, (_, index) => [dayAt(-index), true])),
      activities: [first, second, first, row(902, -1, 'road_biking', 3600, 24000),
        row(903, 1, 'running', 650, 2300), row(904, -29, 'running', 998, 2400)], history: [],
    }}))
    await page.goto('/#training-load')
    const card = (id: string) => page.locator('#training-load-goals [data-goal-id="'+id+'"]')
    const duration = card('duration')
    await expect(duration).toBeVisible()
    await expect(duration).toHaveAttribute('data-goal-state', sample.state)
    await expect(duration.locator('.sg-amount')).toHaveText(sample.actualText)
    await expect(duration.locator('.sg-note')).toHaveText(sample.note)
    expect(await duration.getAttribute('aria-label')).toContain(sample.aria)
    const arc = duration.locator('.sg-arc')
    if(sample.seconds===0) await expect(arc).toHaveCount(0)
    else await expect(arc).toHaveAttribute('stroke-dasharray',
      (100*Math.min(1,sample.seconds/(sample.target*3600))).toFixed(6)+' 100')
    await expect(card('count')).toHaveAttribute('data-goal-state','met')
    await expect(card('count').locator('.sg-amount')).toHaveText('2 / 2')
    await expect(card('distance')).toHaveAttribute('data-goal-state','open')
    await expect(card('distance').locator('.sg-amount')).toHaveText('6,4 / 10 km')
    await expect(card('days').locator('line[data-state]')).toHaveCount(29)
    await expect(card('days').locator('line[data-state=active]')).toHaveCount(1)
    await expect(card('days').locator('line[data-date="2028-02-29"]')).toHaveAttribute('data-state','active')
    expect(await duration.locator('.sg-amount').evaluate(el =>
      el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  })
}