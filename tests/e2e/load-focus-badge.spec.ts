import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'

const liveBaseline=process.env.GPS_BADGE_LIVE_BASELINE==='1'
const exactLabel='Nedostaje visoki aerobni load'
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
for(const width of [320,360,390,1366])test('Load Focus status pill geometry at '+width,async({page,baseURL})=>{
  await page.setViewportSize({width,height:800})
  const addr=liveBaseline?'http://127.0.0.1:8787':new URL(baseURL!).origin
  if(!liveBaseline)expect(addr).toMatch(/^http:\/\/127\.0\.0\.1:(?:8878|18[12][0-9]{2})$/)
  let writes=0
  await page.route('**/*',r=>{
    const url=new URL(r.request().url())
    if(r.request().method()!=='GET'){writes++;return r.abort()}
    if(url.origin!==addr)return r.abort()
    if(url.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{ok:false}})
    return r.continue()
  })
  await mockDashboardApi(page)
  await page.route('**/api/dashboard?**', r=>{
    if(r.request().method()!=='GET'){writes++;return r.abort()}
    const date=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(date)
    p.normalized.garminTraining.loadFocus={date,feedback:'AEROBIC_HIGH_SHORTAGE',
      bands:{aerobicLow:{load:170,targetMin:160,targetMax:220},aerobicHigh:{load:100,targetMin:145,targetMax:180},anaerobic:{load:50,targetMin:40,targetMax:75}}}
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
  await page.goto((liveBaseline?'http://127.0.0.1:8787':'')+'/#load-focus-tool')
  const tool=page.locator('#load-focus-tool')
  const heading=tool.locator(':scope > .panel-title')
  const badge=heading.locator('#garmin-load-focus-feedback')
  await expect(badge).toHaveText(exactLabel)
  await expect(tool.getByRole('heading',{name:'Load Focus',exact:true})).toBeVisible()
  await page.evaluate(()=>document.fonts.ready)
  const metrics=()=>badge.evaluate(el=>{
    const style=getComputedStyle(el), box=el.getBoundingClientRect()
    const heading=el.parentElement!.getBoundingClientRect()
    const title=el.parentElement!.querySelector('h3')!.getBoundingClientRect()
    const text=el.firstChild!, range=document.createRange()
    const rows=new Map<number,{left:number,right:number,top:number,bottom:number}>()
    for(let i=0;i<text.textContent!.length;i++){
      if(!text.textContent![i].trim())continue
      range.setStart(text,i);range.setEnd(text,i+1)
      for(const r of range.getClientRects()){
        if(!r.width)continue
        const k=Math.round(r.top)
        const old=rows.get(k)
        rows.set(k,{left:Math.min(r.left,old?.left??Infinity),right:Math.max(r.right,old?.right??-Infinity),
          top:Math.min(r.top,old?.top??Infinity),bottom:Math.max(r.bottom,old?.bottom??-Infinity)})
      }
    }
    const lines=[...rows.values()]
    const centerErrors=lines.map(r=>Math.abs((r.left+r.right-box.left-box.right)/2))
    const yCenter=Math.abs((Math.min(...lines.map(r=>r.top))+Math.max(...lines.map(r=>r.bottom))-box.top-box.bottom)/2)
    return {textAlign:style.textAlign,justify:style.justifyContent,lineCount:lines.length,centerErrors,yCenter,
      contained:lines.every(r=>r.left>=box.left+3&&r.right<=box.right-3&&r.top>=box.top&&r.bottom<=box.bottom),
      noOverlap:box.left>=title.right+5 && box.right<=heading.right+.5,
      noDocOverflow:document.documentElement.scrollWidth<=innerWidth+1}
  })
  const baseline=await metrics()
  if(liveBaseline){
    if(width<600){
      expect(baseline.lineCount).toBeGreaterThan(1)
      expect(baseline.textAlign).toBe('right')
      expect(Math.max(...baseline.centerErrors)).toBeGreaterThan(4)
    }
  }else{
    expect(baseline.textAlign).toBe('center')
    expect(baseline.justify).toBe('center')
    expect(baseline.contained&&baseline.noOverlap&&baseline.noDocOverflow).toBe(true)
    expect(baseline.yCenter).toBeLessThanOrEqual(2)
    expect(Math.max(...baseline.centerErrors)).toBeLessThanOrEqual(1)
    if(width<600)expect(baseline.lineCount).toBeGreaterThan(1)
    if(width===1366)expect(baseline.lineCount).toBe(1)
  }
  console.log((liveBaseline?'before':'after'),width,JSON.stringify(baseline))
  if(process.env.GPS_BADGE_VISUAL==='1'&&width===390)await heading.screenshot({path:'tmp/pill-'+(liveBaseline?'before':'after')+'-390.png',animations:'disabled'})
  if(!liveBaseline){
    await badge.evaluate(el=>{el.textContent='Nedostaje vrlo visoki aerobni load zbog trenutačne raspodjele OPTEREĆENJADUGALOKALIZIRANAOZNAKA'})
    const long=await metrics()
    expect(long.lineCount).toBeGreaterThan(width===1366?0:2)
    expect(long.contained&&long.noOverlap&&long.noDocOverflow).toBe(true)
    expect(Math.max(...long.centerErrors)).toBeLessThanOrEqual(1)
    const training=tool.getByRole('tab',{name:'Training Load'})
    await training.click()
    await expect(badge).toBeHidden()
    const focus=tool.getByRole('tab',{name:'Load Focus',exact:true})
    await focus.click()
    await expect(badge).toHaveText(exactLabel)
    expect(await tool.evaluate(el=>[...el.querySelectorAll('*')].every(e=>!['auto','scroll'].includes(getComputedStyle(e).overflowY)))).toBe(true)
    expect(writes).toBe(0)
  }
})

