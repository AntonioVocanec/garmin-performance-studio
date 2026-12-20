import {test, expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'
const cases=[
 {rpe:0,feel:75,tone:'neutral',label:'(sna\u017eno)',emoji:'\u{1f642}'},
 {rpe:1,feel:null,tone:'light-blue'}, {rpe:2,feel:null,tone:'turquoise'}, {rpe:3,feel:null,tone:'turquoise'},
 {rpe:4,feel:null,tone:'green'}, {rpe:5,feel:100,tone:'green',label:'(vrlo sna\u017eno)',emoji:'\u{1f604}'},
 {rpe:6,feel:null,tone:'yellow'}, {rpe:7,feel:null,tone:'yellow'}, {rpe:8,feel:null,tone:'orange'},
 {rpe:9,feel:null,tone:'orange'}, {rpe:10,feel:null,tone:'red'},
 {rpe:null,feel:0,label:'(vrlo slabo)',emoji:'\u{1f61e}'}, {rpe:null,feel:null},
 {rpe:11,feel:30}
]
for (const width of [320,390,1366])test.describe('native-only effort header at '+width,()=>{
 test.use({hasTouch:width<600,serviceWorkers:'block'})
 test('source date/item scoped, official feeling, Studio palette and separately preserved manual entry',async({page,context,baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   return url.origin===origin&&req.method()==='GET'&&!url.pathname.startsWith('/api/')?r.continue():r.abort()
  })
  await page.setViewportSize({width,height:900})
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  let newReviewReads=0
  await page.route('**/api/analytics/activity-review/**',r=>{newReviewReads++;return r.abort()})
  await page.route(/\/api\/activities\/\d+(?:\?|$)/u,r=>{
   const id=new URL(r.request().url()).pathname.split('/').at(-1)!
   const c=cases[Number(id)-9300]
   const activity={id,date:'2026-10-28T10:00:00',isRun:true,name:'Bjelovar - 6 km Easy Run '+id,
      type:'running',distanceMeters:6100}
   const detail=c?{garminSelfEvaluation:{watchRpe:c.rpe,watchFeel:c.feel}}:{}
   return r.fulfill({json:{ok:true,activity,detail,localRpe:{rpe:6,note:'Manual'},message:null}})
  })
  await page.goto('/#activity-details')
  await expect(page.locator('#activity-list .activity-select').first()).toBeAttached()
  const name=page.locator('#activity-name'),row=page.locator('#activity-watch-summary')
  const button=page.locator('#activity-watch-effort'),feeling=page.locator('#activity-watch-feeling')
  const original=page.locator('#activity-garmin-self-evaluation')
  // The user cannot open an activity with this tool before its route is mounted.
  await expect(page.locator('#activity-details')).toBeVisible()
  const captured:string[]=[]
  for(const [index,c] of cases.entries()){
   const id=String(9300+index)
   const loaded=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/activities/'+id)
   await page.evaluate(id=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:{
      id,date:'2026-10-28T10:00:00',isRun:true,name:'Bjelovar - 6 km Easy Run '+id,type:'running',distanceMeters:6100
   }})),id)
   await loaded
   await expect(name).toHaveText('Bjelovar - 6 km Easy Run '+id)
   await expect(page.locator('#activity-rpe')).toHaveValue('6')
   await expect(page.locator('#activity-rpe-note')).toHaveValue('Manual')
   if(c.tone||c.label)await expect(row).toBeVisible()
   else await expect(row).toBeHidden()
   if(c.tone){
    await expect(button).toHaveAttribute('data-tone',c.tone)
    await expect(button).toHaveText('Napor '+c.rpe+'/10')
    await expect(button).toHaveAttribute('aria-controls','activity-watch-explanation')
    await expect(button).toHaveAttribute('aria-expanded','false')
    await expect(original).toContainText('Napor '+c.rpe+'/10')
    const css=await button.evaluate(e=>{
     const h=(s:string)=>s.match(/[\d.]+/g)!.slice(0,3).map(n=>Number(n)/255)
     const lum=(s:string)=>h(s).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0)
     const x=getComputedStyle(e),ordered=[lum(x.color),lum(x.backgroundColor)].sort((a,b)=>a-b)
     return {ratio:(ordered[1]+.05)/(ordered[0]+.05),fill:x.backgroundColor}
    })
    expect(css.ratio).toBeGreaterThan(4.5)
    if(!captured.includes(css.fill))captured.push(css.fill)
   }else await expect(button).toBeHidden()
   if(c.label){
    await expect(feeling).toContainText(c.label)
    await expect(feeling.locator('#activity-watch-emoji')).toHaveText(c.emoji!)
    await expect(feeling.locator('#activity-watch-emoji')).toHaveAttribute('aria-hidden','true')
   }else await expect(feeling).toBeHidden()
   const explanation=page.locator('#activity-watch-explanation')
   await expect(explanation).toBeHidden()
   if(c.rpe===5){
    {
     if(width<600) await button.tap()
     else await button.hover()
     await expect(button).toHaveAttribute('aria-expanded','true')
     await expect(explanation).toBeVisible()
     await expect(explanation).toContainText('Umjereno:')
     await expect(explanation).toContainText(/kra.im re.enicama/)
     await expect(explanation).toContainText('Boja je oznaka Studija. Broj je Garminova procjena.')
     await expect(feeling).toContainText(c.label!)
     if(width<600)await button.tap()
     else {
      await explanation.hover()
      await page.waitForTimeout(200)
      await expect(explanation).toBeVisible()
      await page.keyboard.press('Escape')
      await name.hover()
     }
     await expect(explanation).toBeHidden()
    }
    await button.focus()
    if(width>=600)await expect(explanation).toBeVisible()
    await button.press('Escape')
    await expect(explanation).toBeHidden()
    await button.press('Enter')
    await expect(explanation).toBeVisible()
    await button.press('Escape')
    await expect(explanation).toBeHidden()
   }
   if(c.tone||c.label){
    const fits=await row.evaluate(el=>{
     const title=document.getElementById('activity-name')!.getBoundingClientRect()
     const r=el.getBoundingClientRect();return r.top>=title.bottom-1&&el.scrollWidth<=el.clientWidth+1;
    })
    expect(fits).toBe(true)
   }
  }
  expect(captured).toHaveLength(7)
  expect(newReviewReads).toBe(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 })
})
