import {expect,test} from '@playwright/test'
import {mockDashboardApi} from './fixtures'
const day='2026-12-19',shift=(n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
for (const width of [390,1366]) for(const chain of [false,true]) test.describe('rest link '+width+' '+(chain?'clipped chain':'single Dec 14'),()=>{
 test.use({hasTouch:width===390})
 test('actual neighbors, exact gaps and provenance at 7/28/90/365 days',async({page,context,baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   return url.origin===origin&&req.method()==='GET'&&!url.pathname.startsWith('/api/')?r.continue():r.abort()
  })
  await page.setViewportSize({width,height:900})
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  const relevant=[-364,-89,-27,chain?-7:-6,-4,-3,0]
  const activityNoEconomy=shift(-2),unknown=shift(-1),rest=[shift(-5),...(chain?[shift(-6)]:[])]
  let profile=0,archive=0
  await page.route('**/api/garmin-profile**',r=>{
   profile++
   return r.fulfill({json:{ok:true,data:{date:day,runningEconomy:{history:relevant.map((d,i)=>({date:shift(d),score:179+i,classification:'ELITE'}))}}}})
  })
  await page.route('**/api/analytics/training-log?**', r=>{
   archive++
   return r.fulfill({json:{ok:true,date:day,coverage:{...Object.fromEntries(rest.map(d=>[d,true])),[activityNoEconomy]:true,[unknown]:false},
    activities:[{id:'run no economy',date:activityNoEconomy,type:'running',isRun:true}],history:[]}})
  })
  await page.goto('/#running-economy')
  const root=page.locator('#running-economy-root'),plot=root.locator('.plot')
  await expect(root.getByRole('button',{name:'7 d',exact:true})).toHaveAttribute('aria-pressed','true')
  for(const period of [7,28,90,365]){
   await root.getByRole('button',{name:period+' d',exact:true}).click()
   const measured=relevant.map(shift).filter(date=>date>=shift(1-period))
   const dates=[...measured,...rest].sort()
   await expect(plot.locator('i')).toHaveCount(dates.length)
   await expect(plot.locator('i[data-inherited-from]')).toHaveCount(rest.length)
   await expect(plot.locator('.carry-line')).toHaveCount(1)
   await expect(plot.locator('.measured-line')).toHaveCount(1)
   const styles=await plot.evaluate((p)=>{
    const main=getComputedStyle(p.querySelector('.measured-line')!)
    const rest=getComputedStyle(p.querySelector('.carry-line')!)
    const point=getComputedStyle(p.querySelector('i[data-inherited-from]')!)
    const fields=(s:CSSStyleDeclaration)=>[s.stroke,s.strokeWidth,s.strokeDasharray]
    return {main:fields(main),rest:fields(rest), carriedPointBorder:point.borderTopStyle}
   })
   expect(styles.main).toEqual(['rgb(135, 232, 203)','2.5px','none'])
   expect(styles.rest).toEqual(styles.main)
   expect(styles.carriedPointBorder).toBe('dashed')
   await expect(root.locator('article > .hint').last()).toContainText('zadnju poznatu vrijednost, ne novo mjerenje')
   await expect(root.locator('article > .hint').last()).not.toContainText('Isprekidana linija')
   await expect(root.locator('.stats strong').nth(1)).toContainText(measured.length+' / '+period)
   const drawing=await plot.evaluate((p)=>{
    const coords=Array.from(p.querySelectorAll('i')).map(e=>{
     const node=e as HTMLElement;return [parseFloat(node.style.left),parseFloat(node.style.top)]
    })
    const segments=(className:string)=>Array.from(p.querySelectorAll('polyline.'+className)).map(line=>
     line.getAttribute('points')?.trim().split(/\s+/).map(x=>{
      const pos=x.split(',').map(Number)
      return coords.findIndex(c=>Math.abs(pos[0]-c[0])<0.01&&Math.abs(pos[1]-c[1])<0.01)
     }))
    return {carry:segments('carry-line'),solid:segments('measured-line')}
   })
   const positions=(...ds:string[])=>ds.map(d=>dates.indexOf(d))
   const leading=chain?(period===7?[]:[shift(-7)]):[shift(-6)]
   expect(drawing.carry).toEqual([positions(...leading,...rest.toSorted(),shift(-4))])
   expect(drawing.solid).toEqual([positions(shift(-4),shift(-3))])
   if (period===7){
    const target=plot.locator('i').nth(dates.indexOf(shift(-5)))
    await target.scrollIntoViewIfNeeded()
    const dot=await target.boundingBox()
    expect(dot).not.toBeNull()
    if(width===390)await page.touchscreen.tap(dot!.x+dot!.width/2,dot!.y+dot!.height/2)
    else await page.mouse.click(dot!.x+dot!.width/2,dot!.y+dot!.height/2)
    await expect(root.locator('.headline time')).toHaveAttribute('datetime',chain?shift(-7):shift(-6))
    await expect(root.locator('.inherited-note')).toContainText('14. 12. 2026')
    await expect(plot).toHaveAttribute('aria-valuetext',/Zadnja poznata/)
    await expect(root.locator('.stats strong').first()).toHaveText(/^(?:-|—)$/)
    await plot.press('ArrowRight')
    await expect(root.locator('.headline time')).toHaveAttribute('datetime',shift(-4))
    await expect(root.locator('.inherited-note')).toHaveCount(0)
   }
  }
  expect(profile).toBe(1)
  expect(archive).toBe(1)
  expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
 })
})
