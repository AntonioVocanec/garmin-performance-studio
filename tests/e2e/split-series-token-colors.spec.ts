import {test, expect, type Locator} from '@playwright/test'
import {mockDashboardApi} from './fixtures'
const A_ID='141',B_ID='142';
const fixtures=[
 {id:A_ID,date:'2026-12-19',name:'First fixture',type:'running',distanceMeters:7000,paceSecondsPerKm:282.4,trace:[]},
 {id:B_ID,date:'2026-07-11',name:'Second fixture',type:'running',distanceMeters:7000,paceSecondsPerKm:300,trace:[]}
]
async function tokenPaint(pane:Locator,blue:string,violet:string,expectNeutral:RegExp){
 await expect(pane).toBeVisible()
 const phrases=await pane.evaluate(el=>Array.from(el.children).map(ch=>({
  plain:Array.from(ch.childNodes).filter(node=>node.nodeType===Node.TEXT_NODE).map(node=>node.textContent).join(''),
  text:ch.textContent,
  tokens:Array.from(ch.querySelectorAll('strong[data-series]')).map(node=>({
   label:node.textContent, role:node.getAttribute('data-series'), paint:getComputedStyle(node).color
  }))
 })))
 expect(phrases).toHaveLength(2)
 expect(phrases[0].plain).toMatch(expectNeutral)
 for(const line of phrases){
  expect(line.text).toContain('(A)');expect(line.text).toContain('(B)')
  expect(line.tokens).toEqual([{label:'(A)',role:'A',paint:blue},{label:'(B)',role:'B',paint:violet}])
 }
}
for(const width of [390,1366])for(const reverse of [false,true])test.describe('A/B color '+width+' '+(reverse?'swapped pair':'normal pair'),()=>{
 test.use({hasTouch:width===390,serviceWorkers:'block'})
 test('matching series colors from local list through selected graph; values and labels stay, no automatic Garmin',async({page,context,baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',r=>{
   const request=r.request(),url=new URL(request.url())
   return url.origin===origin&&request.method()==='GET'&&!url.pathname.startsWith('/api/')?r.continue():r.abort()
  })
  await page.setViewportSize({width,height:900})
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  const order=reverse?[B_ID,A_ID]:[A_ID,B_ID]
  const points:Record<string,{pace:number,pulse:number}>={[A_ID]:{pace:282.4,pulse:140},[B_ID]:{pace:300,pulse:142}}
  let native=0,local=0
  await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:fixtures,total:2,suggestions:[]}}))
  await page.route('**/api/analytics/running-comparison',r=>{
   const asked=r.request().postDataJSON().activityIds
   expect(asked).toEqual(order)
   return r.fulfill({json:{ok:true,runs:asked.map((id:string)=>fixtures.find(x=>x.id===id)),routeStatus:'Ruta nije provjerena',warnings:[]}})
  })
  await page.route('**/api/analytics/run-review?**',r=>{native++;return r.abort()})
  await page.route('**/api/analytics/run-archive',r=>{native++;return r.abort()})
  await page.route('**/api/analytics/run-duel?**',r=>{
   local++;const q=new URL(r.request().url()).searchParams
   const first=q.get('activityId')!,second=q.get('otherId')!
   expect([first,second]).toEqual(order)
   const side=(activityId:string,day:string|null)=>({activityId,day,sensor:{status:'ok',expected:7,warnings:[]},food:[]})
   const missing={pace:null,pulse:null}
   return r.fulfill({json:{ok:true,first:side(first,q.get('day')),second:side(second,q.get('otherDay')),
     warnings:[],matched:0,lower:0,higher:0,
     km:[{km:1,first:points[first],second:points[second],comparable:false,reason:'tempo'},
         {km:2,first:missing,second:missing,comparable:false,reason:'missing'}]}})
  })
  await page.goto('/#running-comparison')
  for(const id of order)await page.locator('#compare-run-'+id).check()
  await page.getByRole('button',{name:/^Usporedi tr[c\u010d]anja$/}).click()
  const scope=page.getByRole('region',{name:'Splitovi i struktura'})
  const badges=scope.locator('.pair.names b')
  await expect(badges).toHaveCount(2)
  const palette=await badges.evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color))
  expect(palette).toEqual(['rgb(105, 215, 239)','rgb(195, 171, 255)'])
  const expected=reverse?/17,6 s\/km sporiji od/:/17,6 s\/km br.i od/
  const deltas=scope.locator('.split-card-summary')
  const tags=scope.locator('.split').first().locator('thead .series-id')
  expect(await tags.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color))).toEqual(palette)
  await expect(deltas.nth(0).locator(':scope>b')).toHaveText('A u odnosu na B')
  await expect(deltas.nth(0).locator('dd')).toHaveText(reverse?['17,6 s/km sporiji','2 otk/min viši']:['17,6 s/km brži','2 otk/min niži'])
  await expect(deltas.nth(1).locator('dd .dash')).toHaveText(['—','—'])
  const pulse=reverse?/2 otkucaja\/min vi.i/:/2 otkucaja\/min ni.i/
  const chart=page.getByRole('region',{name:'Kontekst usporedbe'}).locator('.chart')
  await chart.locator(':scope > summary').click()
  const picked=chart.locator('.picked')
  const graphColor=await picked.locator(':scope > span').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color))
  expect(graphColor).toEqual(palette)
  await tokenPaint(picked.locator('.split-delta'),graphColor[0],graphColor[1],expected)
  await expect(picked.locator('.split-delta > div').nth(1)).toContainText(pulse)
  await chart.getByRole('button',{name:/Sljede.i kilometar/i}).click()
  await tokenPaint(picked.locator('.split-delta'),graphColor[0],graphColor[1],/nedostaje mjerenje za/)
  expect([local,native]).toEqual([1,0])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 })
})

