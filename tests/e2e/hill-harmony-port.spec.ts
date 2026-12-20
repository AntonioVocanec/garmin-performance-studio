import {test, expect, type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {mockDashboardApi} from './fixtures'

// No network server. Only this candidate's static build or an in-memory synthetic
// API fixture may satisfy a request, including requests made by background views.
const origin='http://chart-harmony.invalid'
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true})
async function prepare(page:Page){
  const root=path.resolve(process.env.HARMONY_STATIC_DIR||'dist')
  const mime: Record<string,string>={'.html':'text/html','.js':'application/javascript','.css':'text/css',
    '.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.woff2':'font/woff2'}
  await page.context().setOffline(true)
  await page.route('**/*',async r=>{
    const url=new URL(r.request().url())
    if(url.origin!==origin)return r.abort()
    if(url.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{error:'No synthetic fixture'}})
    const file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname))
    if(!file.startsWith(root+path.sep))return r.abort()
    try{return await r.fulfill({body:await readFile(file),contentType:mime[path.extname(file)]||'application/octet-stream'})}
    catch{return r.fulfill({status:404,body:''})}
  })
  await mockDashboardApi(page)
  await page.route('**/api/analytics/training-log?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!, prev=shift(date,-1)
    return r.fulfill({json:{ok:true,date,coverage:{[date]:true,[prev]:true,[shift(date,-2)]:true},history:[],
      activities:[
        {id:'4001',date:prev,type:'running',isRun:true,name:'Ogledni uspon',trainingLoad:14},
        {id:'4002',date:prev,type:'cycling',name:'Ogledna vožnja',trainingLoad:29},
        {id:'4008',date:shift(date,-2),type:'running',isRun:true,name:'Trčanje na dan bez mjerenja',trainingLoad:11},
        {id:'4005',date,type:'running',isRun:true,name:'Današnja aktivnost',trainingLoad:20},
      ]}})
  })
  await page.addInitScript(()=>{(window as any).activityPicks=[]
    document.addEventListener('analytics:activity-select',event=>{(window as any).activityPicks.push((event as CustomEvent).detail)})
  })
}
for (const width of [390,1366]) test('Izvedba: Hill Score opens only a measured day and never selects a bike at '+width,async({page})=>{
  await page.setViewportSize({width,height:860});await prepare(page)
  // End is deliberately independent of the dashboard date; no matching by display labels.
  const end='2026-03-30'
  const days=Array.from({length:90},(_,i)=>({date:shift(end,i-89),score:i===87?null:60,strength:40,endurance:30,vo2:50}))
  await page.route('**/api/analytics/hill-score**',r=>r.fulfill({json:{ok:true,refreshing:false,stale:false,
    progress:null,retryAfter:0,issues:[],updated:'2026-03-30T10:00:00Z',snapshot:{start:days[0].date,end,days,activities:[]}}}))
  await page.goto(origin+'/#hill-score')
  const tool=page.locator('#hill-score-root'), slider=tool.getByRole('slider',{name:'Odaberi dan na grafu'})
  await expect(slider).toBeVisible()
  const periods=tool.getByRole('group',{name:'Razdoblje',exact:true})
  const buttons=periods.getByRole('button')
  await expect(buttons).toHaveText(['7 dana','28 dana','90 dana'])
  await periods.getByRole('button',{name:'28 dana',exact:true}).click()
  await expect(slider).toHaveAttribute('max','27')
  await periods.getByRole('button',{name:'90 dana',exact:true}).click()
  await expect(slider).toHaveAttribute('max','89')
  await periods.getByRole('button',{name:'7 dana',exact:true}).click()
  await expect(slider).toHaveAttribute('max','6')
  const plot=tool.locator('.hill-plot'), trace=plot.locator('.hill-series-line'), area=plot.locator('.hill-series-area')
  await expect(trace).toHaveCount(1)
  await expect(trace).not.toHaveAttribute('stroke-dasharray',/.+/)
  await expect(area).toHaveCount(1)
  await expect(area).toHaveAttribute('fill',/^url/)
  await expect(plot.locator('.hill-day-dot')).toHaveCount(6)
  await expect(plot.locator('.hill-day-dot[data-i="4"]')).toHaveCount(0)
  await expect(plot.locator('.hill-gap')).toHaveCount(1)
  await expect(tool.getByText('Crta povezuje dostupna mjerenja', {exact:false})).toBeVisible()
  const day=await page.locator('#date').inputValue(),links=tool.locator('.chart-day-activity')
  await expect(links).toHaveCount(0)
  if(width===390){
    const bounds=(await slider.boundingBox())!
    await slider.tap({position:{x:Math.floor(bounds.width)-2,y:Math.floor(bounds.height/2)}})
    await expect(links).toHaveText([/Današnja aktivnost/])
  }
  await slider.press('ArrowLeft')
  await expect(links).toHaveCount(1);await expect(links).toContainText('Ogledni uspon')
  await slider.press('ArrowLeft')
  await expect(links).toHaveCount(0)
  await expect(slider).toHaveAttribute('aria-valuetext',/Bez mjerenja/)
  await expect(plot.locator('.hill-cursor i')).toHaveCount(0)
  await slider.press('ArrowRight')
  expect(await page.evaluate(()=>(window as any).activityPicks)).toEqual([])
  await slider.blur()
  const opened=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/activities/4001')
  await links.click()
  await opened
  await expect(page).toHaveURL(/#activity-details$/)
  await expect.poll(()=>page.evaluate(()=>(window as any).activityPicks.at(-1)?.id)).toBe('4001')
  expect(await page.evaluate(()=>(window as any).activityPicks.at(-1)?.detailOnly)).toBe(true)
  await expect(page.locator('#date')).toHaveValue(day)
})
