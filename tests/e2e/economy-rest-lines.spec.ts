import {mkdir} from 'node:fs/promises'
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
  expect(archive).toBe(0) // source-only chart does not read rest-proof archive
  for(const period of [7,28,90,365]){
   await root.getByRole('button',{name:period+' d',exact:true}).click()
   const measured=relevant.map(shift).filter(date=>date>=shift(1-period))
   const dates=measured
   await expect(plot.locator('i')).toHaveCount(dates.length)
   await expect(plot.locator('i[data-inherited-from]')).toHaveCount(0)
   await expect(plot.locator('.carry-line')).toHaveCount(0)
   await expect(plot.locator('.measured-line')).toHaveCount(1)
   const styles=await plot.evaluate((p)=>{
    const main=getComputedStyle(p.querySelector('.measured-line')!)
    const gap=getComputedStyle(p.querySelector('.visual-gap-line')!)
    const fields=(s:CSSStyleDeclaration)=>[s.stroke,s.strokeWidth,s.strokeDasharray]
    return {main:fields(main),gap:fields(gap)}
   })
   expect(styles.main).toEqual(['rgb(250, 144, 199)','2.5px','none'])
   expect(styles.gap).toEqual(styles.main)
   await expect(root.locator('article > .hint').last()).toContainText('Dionica bez točke nije novo mjerenje')
   await expect(root.locator('article > .hint').last()).not.toContainText('zadnju poznatu vrijednost')
   await expect(root.locator('.stats strong').nth(1)).toContainText(measured.length+' / '+period)
   await expect(plot.locator('polygon[data-economy-fill=visual-gap]').first()).toBeVisible()
   const drawing=await plot.evaluate((p)=>{
    const coords=Array.from(p.querySelectorAll('i')).map(e=>{
     const node=e as HTMLElement;return [parseFloat(node.style.left),parseFloat(node.style.top)]
    })
    const segments=(className:string)=>Array.from(p.querySelectorAll('polyline.'+className)).map(line=>
     line.getAttribute('points')?.trim().split(/\s+/).map(x=>{
      const pos=x.split(',').map(Number)
      return coords.findIndex(c=>Math.abs(pos[0]-c[0])<0.01&&Math.abs(pos[1]-c[1])<0.01)
     }))
    return {gaps:segments('visual-gap-line'),solid:segments('measured-line')}
   })
   const expectedGap:number[][]=[]
   for(let i=1;i<dates.length;i++)if(Date.parse(dates[i])-Date.parse(dates[i-1])>86400000){
    if(expectedGap.at(-1)?.at(-1)===i-1)expectedGap.at(-1)!.push(i)
    else expectedGap.push([i-1,i])
   }
   expect(drawing.gaps).toEqual(expectedGap)
   expect(drawing.solid).toEqual([[dates.indexOf(shift(-4)),dates.indexOf(shift(-3))]])
   if (period===7 && !chain){
    await plot.press('Home');await plot.press('Shift+ArrowRight')
    await expect(root.locator('.headline time')).toHaveAttribute('datetime',shift(-5))
    await expect(root.locator('.headline')).toContainText('Bez Garminove procjene')
    await expect(plot).toHaveAttribute('aria-valuetext',/bez Garminove procjene/)
    await expect(root.locator('.inherited-note')).toHaveCount(0)
    await plot.press('ArrowRight')
    await expect(root.locator('.headline time')).toHaveAttribute('datetime',shift(-4))
   }
   if (period===7 && chain){
    // The old -7 source is outside the visible window. The axis now begins
    // at the actual -4 record, not a local rest placeholder on -6/-5.
    await plot.press('Home');await expect(root.locator('.headline time')).toHaveAttribute('datetime',shift(-4))
   }
  }
  expect(profile).toBe(1)
  expect(archive).toBe(1)
  expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
 })
})




test('harmony: continuous fill, unknown and recorded-without-estimate do not become measurements or chooser links',async({page})=>{
 await page.setViewportSize({width:390,height:900})
 await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
 await mockDashboardApi(page)
 let reads=0
 const real=[shift(-6),shift(-4),shift(-1),day],rest=shift(-5),uncertain=shift(-3)
 await page.route('**/api/garmin-profile**',r=>r.fulfill({json:{ok:true,data:{date:day,runningEconomy:{history:real.map(d=>({date:d,score:201,classification:'TRAINED'}))}}}}))
 await page.route('**/api/analytics/training-log?**',r=>{
  reads++;return r.fulfill({json:{ok:true,date:day,coverage:Object.fromEntries([...real,rest,uncertain].map(d=>[d,true])),
   activities:[{id:'84509',type:'trail_running',name:'Test – isti rezultat',date:real[1],isRun:true},
    {id:'84510',type:'indoor_cycling',name:'Ne otvaraj bicikl',date:real[1],isRun:false},
    {id:'84511',type:'unclassified',name:'Nejasna aktivnost',date:uncertain,isRun:false}]}})
 })
 await page.goto('/#running-economy')
 const root=page.locator('#running-economy-root'),plot=root.locator('.plot'),picker=root.locator('[data-chart-day-activities]')
 await expect(plot.locator('i')).toHaveCount(4)
 await expect(plot.locator('polygon[data-economy-fill=carry]')).toHaveCount(0)
 await expect(plot.locator('polygon[data-economy-fill=measured]')).toHaveCount(1)
 const bridge=plot.locator('polygon[data-economy-fill=visual-gap]')
 await expect(bridge).toHaveCount(1)
 const xs=await bridge.evaluate(p=>p.getAttribute('points')!.split(/\s+/).map(v=>Number(v.split(',')[0])))
 expect(Math.min(...xs)).toBeCloseTo(0)
 expect(Math.max(...xs)).toBeCloseTo(500/6)
 await expect(plot.locator('polyline.visual-gap-line')).toHaveCSS('stroke-dasharray','none')
 expect(reads).toBe(0)
 await plot.press('Home');await plot.press('Shift+ArrowRight')
 await expect(picker).toBeHidden()
 await expect(root.locator('.headline time')).toHaveAttribute('datetime',rest)
 await expect(root.locator('.headline')).toContainText('Bez Garminove procjene')
 await plot.press('ArrowRight')
 await expect(picker.getByRole('button',{name:/isti rezultat/})).toBeVisible()
 await expect(picker).not.toContainText('bicikl')
 // There is no estimate on either day of the visual bridge, even though
 // the archive contains a recorded activity on the first one.
 for(const offset of [3,4]){
  const bounds=await plot.boundingBox()
  if(!bounds)throw Error('Missing economy plot')
  await plot.click({position:{x:bounds.width*offset/6,y:bounds.height/2}})
  await expect(root.locator('.headline')).toContainText('Bez Garminove procjene')
  await expect(root.locator('.headline strong')).toHaveText('Bez Garminove procjene')
  await expect(root.locator('.headline time')).toHaveAttribute('datetime',shift(offset-6))
  await expect(plot).toHaveAttribute('aria-valuetext',/bez Garminove procjene/)
  await expect(picker).toBeHidden()
 }
 // Inspect the earlier measured endpoint again.
 await plot.press('ArrowLeft')
 await expect(picker.getByRole('button',{name:/isti rezultat/})).toBeVisible()
 if(process.env.GPS_HARMONY_PREVIEW==='1'){
  await mkdir('qa-harmony-previews',{recursive:true})
  const frame=plot.locator('..')
  const outside=await root.evaluateHandle(el=>Array.from(document.querySelectorAll('body *')).filter(n=>!el.contains(n)&&!n.contains(el)&&['sticky','fixed'].includes(getComputedStyle(n).position)))
  await outside.evaluate(nodes=>nodes.forEach(n=>n.setAttribute('data-harmony-proof-hide','')))
  const style='[data-harmony-proof-hide]{visibility:hidden!important}'
  try{
    await frame.screenshot({path:'qa-harmony-previews/economy-390.png',animations:'disabled',style})
    await picker.screenshot({path:'qa-harmony-previews/economy-izbor-390.png',animations:'disabled',style})
  }finally{await outside.evaluate(nodes=>nodes.forEach(n=>n.removeAttribute('data-harmony-proof-hide')));await outside.dispose()}
 }
 await plot.press('Shift+ArrowLeft');await expect(root.locator('.headline time')).toHaveAttribute('datetime',rest);await expect(picker).toBeHidden()
 expect(reads).toBe(1);await expect(page.locator('#date')).toHaveValue(day)
})
