import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
for(const width of [390,1366])test('VO2 navigation '+width,async({page})=>{
  await page.setViewportSize({width,height:768})
  const errors:string[]=[]
  page.on('pageerror',err=>errors.push(err.message))
  await mockDashboardApi(page)
  let calls=0
  await page.route('**/api/dashboard?**', r=>{
    const day=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(day)
    if(!calls++){
      const v=p.normalized.garminTraining.vo2Max
      v.history=v.history.filter(x=>x.date!==v.startDate)
    }
    return r.fulfill({json:p})
  })
  await page.goto('/#vo2-max')
  const root=page.locator('#vo2-max-root')
  await expect(root.locator('.vo-value')).toContainText('59,6')
  await expect(root.locator('.vo-change')).toHaveCount(0)
  await root.getByRole('button',{name:'90 dana',exact:true}).click()
  const points=root.locator('svg.vo-data [data-observed]')
  await expect(points).toHaveCount(3)
  await expect(points.last()).toHaveAttribute('cx','100%')
  await expect(page.locator('.quick-nav [data-ps-dest]')).toHaveCount(19)
  await expect(page.locator('#garmin-vo2max-chart')).toHaveCount(0)
  const day=await page.locator('#date').inputValue()
  await root.getByRole('button',{name:'7 dana'}).click()
  await root.getByText('Svi dani').click()
  await expect(root.locator('tbody tr')).toHaveCount(7)
  const go=async (id:string)=>{
    if(width<1041)await page.locator('#ps-more').click()
    await page.locator((width<1041?'#ps-tools':'.quick-nav')+' a[href="#'+id+'"]').click()
  }
  await go('training-load')
  await expect(page.locator('#training-load-form .garmin-vo2max-card')).toBeVisible()
  await expect(page.locator('#garmin-vo2max-value')).toHaveText('59,6')
  await page.locator('.garmin-vo2max-card a').click()
  await expect(root.locator('tbody tr')).toHaveCount(7)
  await expect(page.locator('#date')).toHaveValue(day)
  expect(calls).toBe(1)
  await root.getByRole('button',{name:'90 dana'}).click()
  await page.locator('#ps-prev').click()
  await expect(root.locator('tbody tr')).toHaveCount(90)
  await expect(root.locator('tbody td').filter({hasText:/^\d+,\d$/})).toHaveText(['59,6','58,5','57,4','55,8'])
  await root.getByRole('button',{name:'Prikaži graf',exact:true}).click()
  await expect(points).toHaveCount(4)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
  expect(errors).toEqual([])
})

test('rail stays still while selecting Hill Score',async({page})=>{
  await page.setViewportSize({width:1366,height:740})
  await mockDashboardApi(page)
  await page.goto('/#health-status')
  const rail=page.locator('#ps-rail')
  const hill=rail.locator('[href="#hill-score"]')
  await expect(hill).toBeVisible()
  await rail.evaluate(el=>{el.scrollTop=0})
  const box=(await hill.boundingBox())!
  await page.mouse.move(box.x+25,box.y+box.height/2)
  await page.mouse.down()
  const pos=await rail.evaluate(el=>el.scrollTop)
  expect(pos).toBe(0)
  await page.evaluate(()=>new Promise<void>(resolve=>{
    window.dispatchEvent(new Event('resize'))
    requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))
  }))
  expect(await rail.evaluate(el=>el.scrollTop)).toBe(pos)
  await page.mouse.up()
  await expect(page).toHaveURL(/#hill-score$/)
})

test('Overview links to one accessible VO2 graph without changing the day',async({page})=>{
  await mockDashboardApi(page,{expandedOverview:true})
  await page.goto('/')
  const item=page.locator('#day-measurements')
  await item.getByRole('button',{name:'Kretanje',exact:true}).click()
  const day=await page.locator('#date').inputValue()
  await item.locator('a[href="#vo2-max"]').click()
  await expect(page).toHaveURL(/#vo2-max$/)
  const slider=page.getByRole('slider',{name:'Odaberi dan na grafu'})
  await expect(slider).toBeVisible()
  await slider.press('ArrowLeft')
  await expect(slider).toHaveAttribute('aria-valuetext',/bez zapisa/)
  await expect(page.locator('#date')).toHaveValue(day)
  await page.goBack()
  await expect(item.locator('a[href="#vo2-max"]')).toBeVisible()
})

test('VO2 watch headline preserves the detailed history',async({page})=>{
  await mockDashboardApi(page,{expandedOverview:true})
  await page.route('**/api/dashboard?**', r=>{
    const p=dashboardPayload(new URL(r.request().url()).searchParams.get('date')!)
    Object.assign(p.normalized.garminTraining.vo2Max,{watchValue:61})
    return r.fulfill({json:p})
  })
  await page.goto('/')
  const item=page.locator('#day-measurements')
  await item.getByRole('button',{name:'Kretanje',exact:true}).click()
  await expect(item).toContainText('61 ml/kg/min')
  await item.locator('a[href="#vo2-max"]').click()
  await expect(page.locator('#vo2-max-root .vo-value')).toHaveText('61 ml/kg/min')
  await expect(page.locator('#vo2-max-root .vo-selector strong')).toHaveText('59,6')
  await expect(page.locator('#garmin-vo2max-value')).toHaveText('61')
})
