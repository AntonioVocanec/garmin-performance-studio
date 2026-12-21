import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'

const KEYS=['aerobicLow','aerobicHigh','anaerobic'] as const
const PALETTE=['rgb(120, 188, 232)','rgb(255, 175, 100)','rgb(185, 162, 250)']
const SHORTAGE=['AEROBIC_LOW_SHORTAGE','AEROBIC_HIGH_SHORTAGE','ANAEROBIC_SHORTAGE']
const TEXT=['Nedostaje niski aerobni load','Nedostaje visoki aerobni load','Nedostaje anaerobni load']
const luminance=(rgb:string)=>{
  const channels=rgb.match(/\d+/g)!.slice(0,3).map(v=>{
    const n=Number(v)/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4
  })
  return .2126*channels[0]+.7152*channels[1]+.0722*channels[2]
}
const contrast=(text:string,bg:string)=>{
  const [a,b]=[luminance(text),luminance(bg)].sort((x,y)=>y-x)
  return (a+.05)/(b+.05)
}

test.use({serviceWorkers:'block',reducedMotion:'reduce'})
for(const [i,width] of [320,390,1366].entries())test('same accessible category palette in Forma and full Load Focus at '+width,async({page})=>{
  await page.setViewportSize({width,height:900})
  await page.emulateMedia({colorScheme:i===2?'light':'dark'})
  await mockDashboardApi(page)
  let mode='shortage'
  await page.route('**/api/dashboard?**', r=>{
    const date=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(date)
    if(mode==='stale')p.sources.garminTraining={...p.sources.garminTraining,freshness:'stale'}
    p.normalized.garminTraining.loadFocus={date,feedback:mode==='balance'?'BALANCED':SHORTAGE[i],bands:Object.fromEntries(KEYS.map((k,j)=>[k,{
      load:i===j?80:150,targetMin:120,targetMax:180,
    }]))}
    return r.fulfill({json:p})
  })
  await page.route('**/api/analytics/training-log?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,coverage:{},activities:[],history:[]}})
  })
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,state:'cached',canStart:false,observations:[]}})
  })
  await page.goto('/#load-focus-summary')
  const compact=page.locator('#load-focus-summary'), full=page.locator('#load-focus-tool')
  const compactTag=compact.locator('#load-focus-summary-feedback')
  const fullTag=full.locator('#garmin-load-focus-feedback')
  const data= (locator:ReturnType<typeof page.locator>) => locator.evaluateAll(els=>els.map(e=>{
    const row=e.closest('.load-focus-band, [data-lf-summary-bucket]')!
    return {text:e.textContent,color:getComputedStyle(e).color,bg:getComputedStyle(row).backgroundColor}
  }))
  const assertColors=(colors:{text:string|null,color:string,bg:string}[])=>{
    expect(colors.map(c=>c.text)).toEqual(['Niski aerobni','Visoki aerobni','Anaerobni'])
    expect(colors.map(c=>c.color)).toEqual(PALETTE)
    expect(colors.every(c=>contrast(c.color,c.bg)>=4.5)).toBe(true)
  }
  await expect(compactTag).toHaveText(TEXT[i])
  await expect(compactTag).toHaveAttribute('data-lf-tone',KEYS[i])
  await expect(compactTag).toHaveCSS('color',PALETTE[i])
  // Dark card gradient's brighter theme stop, unaffected by OS light preference.
  expect(contrast(PALETTE[i],'rgb(21, 35, 42)')).toBeGreaterThanOrEqual(4.5)
  assertColors(await data(compact.locator('[data-lf-summary-bucket] > dt')))
  const day=await page.locator('#date').inputValue()
  await compact.getByRole('link',{name:'Detalji za Load Focus'}).click()
  await expect(page.locator('#date')).toHaveValue(day)
  await expect(fullTag).toHaveText(TEXT[i])
  await expect(fullTag).toHaveAttribute('data-lf-tone',KEYS[i])
  await expect(fullTag).toHaveCSS('color',PALETTE[i])
  assertColors(await data(full.locator('.load-focus-band-head > b')))
  expect(await full.locator('.load-focus-band-head > strong').evaluateAll(elements=>elements.map(e=>getComputedStyle(e).color))).toEqual(Array(3).fill('rgb(227, 251, 245)'))
  const status=full.locator('.load-focus-band-foot > em').nth(i)
  await expect(status).toHaveText('Ispod cilja')
  await expect(status).toHaveCSS('color','rgb(242, 202, 113)')
  await expect(full.locator('.load-focus-marker').nth(i)).toHaveCSS('background-color','rgb(242, 202, 113)')
  await expect(full.locator('#lf-panel-exercise [data-lf-tone],#lf-panel-training [data-lf-tone]')).toHaveCount(0)
  expect(await full.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true)
  if(process.env.GPS_LF_CATEGORY_VISUAL==='1'&&width===390)await full.screenshot({path:'tmp/load-focus-tones-preview-390.png',animations:'disabled'})
  mode='balance'
  await page.locator('#ps-prev').click()
  await expect(fullTag).toHaveText('Raspodjela je uravnotežena')
  await expect(fullTag).not.toHaveAttribute('data-lf-tone',/./)
  await page.evaluate(()=>location.hash='load-focus-summary')
  await expect(compactTag).toHaveText('Raspodjela je uravnotežena')
  await expect(compactTag).not.toHaveAttribute('data-lf-tone',/./)
  mode='stale'
  await page.locator('#ps-prev').click()
  await expect(compactTag).toBeHidden()
  await compact.getByRole('link',{name:'Detalji za Load Focus'}).click()
  await expect(fullTag).toHaveText(TEXT[i])
  await expect(fullTag).not.toHaveAttribute('data-lf-tone',/./)
})

