
import { expect, test } from '@playwright/test'
import { dashboardPayload, mockDashboardApi } from './fixtures'

const initial = '2025-03-16'
const selected = '2025-03-15'
const goals = [
  { id: 'a-run', sport: 'run', period: 'week', metric: 'days', target: 3 },
  { id: 'b-ride', sport: 'ride', period: 'week', metric: 'days', target: 2 },
]
const surface = { amount: '.sg-amount', label: '.sg-name', edge: '.sg-card', outside: '.sg-amount' }
type Sample = { type: string, trusted: boolean, goal: string | null, tag: string, child: string, x: number, y: number }
type Carrier = Window & { gpsGoalPress?: Sample[] }

for (const width of [320, 393, 620, 1366]) {
  for (const [region, selector] of Object.entries(surface)) {
    test('Training goal card native hit: ' + width + ' ' + region, async ({ page }) => {
      await page.setViewportSize({ width, height: 890 })
      await page.clock.setFixedTime(new Date(initial + 'T13:00:00Z'))
      await page.route('**/api/**', route => route.fulfill({ status: 404, json: { ok: false } }))
      await mockDashboardApi(page)
      let resolveDay!: () => void
      const pending = new Promise<void>(resolve => { resolveDay = resolve })
      let selectedRequests = 0
      let writes = 0
      await page.route('**/api/dashboard?**', async route => {
        const day = new URL(route.request().url()).searchParams.get('date') || initial
        if (day === selected) {
          selectedRequests++
          if (selectedRequests === 1) {
            await pending
            return route.fulfill({ status: 503, json: { ok: false } })
          }
        }
        await route.fulfill({ json: dashboardPayload(day) })
      })
      await page.route('**/api/analytics/summary-goals', route => {
        if (route.request().method() !== 'GET') writes++
        return route.fulfill({ json: { schemaVersion: 1, revision: 'a'.repeat(32), goals } })
      })
      await page.route('**/api/analytics/training-log?**', route => {
        const day = new URL(route.request().url()).searchParams.get('day') || initial
        const activities = day === initial
          ? [{ id: 136, date: day, type: 'running', name: 'Synthetic confirmation run', isRun: true, durationSeconds: 1200, distanceMeters: 5000 }]
          : []
        const coverage = Object.fromEntries(Array.from({ length: 7 }, (_, i) =>
          [new Date(Date.parse(day) - i * 86400000).toISOString().slice(0, 10), true]))
        return route.fulfill({ json: { date: day, activities, history: [], coverage, ok: true } })
      })
      await page.addInitScript(() => {
        const samples: Sample[] = []
        ;(window as Carrier).gpsGoalPress = samples
        for (const type of ['pointerdown', 'pointerup', 'click']) {
          document.addEventListener(type, ev => {
            if (!(ev.target instanceof Element) || !(ev instanceof MouseEvent)) return
            const hit = ev.target
            samples.push({ type, trusted: ev.isTrusted,
              goal: (hit.closest('.sg-card') as HTMLElement | null)?.dataset.goalId ?? null,
              tag: hit.tagName, child: hit.getAttribute('class') || '', x: ev.clientX, y: ev.clientY })
          }, true)
        }
      })
      const chronology = () => page.evaluate(() => (window as Carrier).gpsGoalPress || [])
      const frame = () => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
      await page.goto('/#training-load')
      const a = page.locator('[data-goal-id="a-run"]')
      const b = page.locator('[data-goal-id="b-ride"]')
      const dialog = page.locator('#training-load-goal-editor')
      const week = page.locator('#training-load-essentials')
      const pane = page.locator('#dashboard-view-performance')
      const amount = a.locator('.sg-amount')
      const verifyName = async () => {
        const name = await a.getAttribute('aria-label')
        expect(name?.trim()).toBeTruthy()
        await expect(a).toHaveAccessibleName(name!)
        await expect(a.locator('button, a, [tabindex], [role="button"], [title]')).toHaveCount(0)
      }
      await expect(amount).toHaveText('1 / 3 dana')
      await verifyName()
      await expect(week).toBeVisible()
      try {
        await page.locator('#date').fill(selected)
        await (region === 'edge' ? a : a.locator(selector)).scrollIntoViewIfNeeded()
        let hit: { x: number, y: number } | null = null
        for (let i = 0; i < 10; i++) {
          const point = await a.evaluate((card, { kind, inner }) => {
            const painted = kind === 'edge' ? card : card.querySelector(inner)!
            const box = painted.getBoundingClientRect()
            const x = Math.floor(box.x + box.width / 2)
            const y = Math.floor(kind === 'edge' ? box.top + 6 : box.y + box.height / 2)
            return x > 0 && y > 0 && x < innerWidth && y < innerHeight ? { x, y } : null
          }, { kind: region, inner: selector })
          if (point) {
            await page.mouse.move(point.x, point.y)
            const aligned = await a.evaluate((card, { point, kind, inner }) => {
              const box = (kind === 'edge' ? card : card.querySelector(inner)!).getBoundingClientRect()
              return point.x >= box.left && point.x < box.right && point.y >= box.top && point.y < box.bottom
                && document.elementFromPoint(point.x, point.y) === card
            }, { point, kind: region, inner: selector })
            if (aligned) { hit = point; break }
          }
          await frame()
        }
        expect(hit, 'painted child/edge still belongs to the single button at the actual pointer').not.toBeNull()
        const previous = await chronology()
        const point = hit!
        await page.mouse.down()
        await expect.poll(() => selectedRequests).toBe(1)
        await expect(pane).toHaveAttribute('aria-busy', 'true')
        await expect(a).toHaveAttribute('data-goal-state', 'unknown')
        await expect(amount).not.toContainText('1 / 3')
        await expect(dialog).toBeHidden()

        resolveDay()
        await expect(pane).toHaveAttribute('aria-busy', 'false')
        await expect(page.locator('.shell')).toHaveAttribute('data-day-load', 'error')
        await expect(week).toHaveCSS('visibility', 'visible')
        await expect(a).toHaveAttribute('data-goal-state', 'unknown')
        await expect(a.locator('.sg-note')).toHaveText(/Nema potvr[đd]enog podatka/)
        await verifyName()
        await frame()
        if (region === 'outside') {
          const outside = await a.evaluate(card => {
            const box = card.getBoundingClientRect()
            return { x: Math.floor(box.left + box.width / 2), y: Math.floor(box.top) - 25 }
          })
          expect(outside.y).toBeGreaterThan(0)
          await page.mouse.move(outside.x, outside.y, { steps: 10 })
        }
        await page.mouse.up()
        await frame()
        const current = (await chronology()).slice(previous.length)
        const down = current.find(sample => sample.type === 'pointerdown')
        const up = current.find(sample => sample.type === 'pointerup')
        const press = { trusted: true, goal: 'a-run', tag: 'BUTTON', child: 'sg-card', x: point.x, y: point.y }
        expect(down).toMatchObject(press)
        if (region === 'outside') {
          expect(up?.trusted).toBe(true)
          expect(up?.goal).toBeNull()
          const targetClick = current.find(sample => sample.type === 'click' && sample.goal === 'a-run')
          expect(targetClick).toBeUndefined()
          await expect(dialog).toBeHidden()
        } else {
          expect(up).toMatchObject(press)
          expect(current.filter(sample => sample.type === 'click')).toEqual([{ type: 'click', ...press }])
          await expect(dialog).toBeVisible()
          await expect(dialog.locator('[name=sport]')).toHaveValue('run')
          await expect(dialog.locator('[name=target]')).toHaveValue('3')
          await page.keyboard.press('Escape')
          await expect(dialog).toBeHidden()
        }
        expect(writes).toBe(0)
        await b.focus()
        await page.keyboard.press('Enter')
        await expect(dialog.locator('[name=sport]')).toHaveValue('ride')
        await expect(dialog.locator('[name=target]')).toHaveValue('2')
        await page.keyboard.press('Escape')
        await expect(dialog).toBeHidden()

        const retry = page.getByRole('button', { name: /Pokušaj ponovno/ }).filter({ visible: true }).first()
        await expect(retry).toBeVisible()
        await retry.click()
        await expect.poll(() => selectedRequests).toBeGreaterThan(1)
        await expect(pane).toHaveAttribute('aria-busy', 'false')
        await expect(week).toBeVisible()
        await expect(amount).toHaveText('0 / 3 dana')
        expect(writes).toBe(0)
      } finally {
        resolveDay()
        await test.info().attach('trusted pointer chronology', {
          body: JSON.stringify(await chronology().catch(() => [])), contentType: 'application/json',
        })
      }
    })
  }
}

