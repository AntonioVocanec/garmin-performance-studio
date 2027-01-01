import {test, expect, type Page, type TestInfo} from '@playwright/test'
import {mockDashboardApi} from './fixtures'

test.use({serviceWorkers:'block',reducedMotion:'reduce'})
const day='2026-12-20'
async function setup(page:Page, baseURL:string|undefined,width:number) {
  const origin=new URL(baseURL!).origin
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url())
    return url.origin===origin && route.request().method()==='GET' && !url.pathname.startsWith('/api/')
      ? route.continue() : route.abort()
  })
  await page.setViewportSize({width,height:900})
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
}
async function shot(section:ReturnType<Page['locator']>,info:TestInfo,name:string) {
  await section.evaluate(el=>{
    // A component capture excludes fixed global navigation, not any content of the card itself.
    for(const node of document.querySelectorAll('body *')) if(!el.contains(node)&&!node.contains(el)&&['sticky','fixed'].includes(getComputedStyle(node).position))node.setAttribute('data-qa-cover','')
  })
  try { await section.screenshot({path:info.outputPath(name+'.png'),animations:'disabled',style:'[data-qa-cover]{visibility:hidden!important}'}) }
  finally {await section.page().evaluate(()=>document.querySelectorAll('[data-qa-cover]').forEach(node=>node.removeAttribute('data-qa-cover')))}
  await info.attach(name,{path:info.outputPath(name+'.png'),contentType:'image/png'})
}

for (const width of [320,390,1366]) test('split legend sits between caveat and kilometre at '+width,async({page,baseURL},info)=>{
  await setup(page,baseURL,width)
  const reverse=width===1366
  const runs=[{id:'781',date:reverse?'2026-07-26':day,name:'Jutarnje trčanje',type:'running',distanceMeters:7000,paceSecondsPerKm:304,trace:[]},
    {id:'782',date:reverse?day:'2026-07-26',name:'Dugo nedjeljno trčanje',type:'running',distanceMeters:7000,paceSecondsPerKm:316,trace:[]}]
  await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:2,suggestions:[]}}))
  await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,warnings:[]}}))
  await page.route('**/api/analytics/run-duel?**',r=>{
    const side=(i:number)=>({activityId:runs[i].id,day:runs[i].date,sensor:{status:'ok',expected:7,warnings:[]},food:[]})
    return r.fulfill({json:{ok:true,first:side(0),second:side(1),warnings:[],matched:0,lower:0,higher:0,
      km:[{km:1,first:{pace:304,pulse:141},second:{pace:316,pulse:146},comparable:false,reason:'task'},
          {km:2,first:{pace:308,pulse:144},second:{pace:321,pulse:149},comparable:false,reason:'task'}]}})
  })
  await page.goto('/#running-comparison')
  for(const run of runs)await page.locator('#compare-run-'+run.id).check()
  await page.getByRole('button',{name:/^Usporedi tr[cč]anja$/}).click()
  const scope=page.getByRole('region',{name:'Splitovi i struktura'}),legend=scope.locator('.task-note + .names')
  await expect(legend).toHaveCount(1)
  await expect(scope.locator('.names')).toHaveCount(1)
  await expect(legend.locator('time')).toHaveCount(2)
  const labels=reverse?['Raniji trening','Danas']:['Danas','Raniji trening']
  await expect(legend.locator('.identity strong')).toHaveText(labels)
  const columns=scope.locator('.split').first().locator('.column-id')
  await expect(columns.nth(reverse?1:0)).toContainText('Danas')
  await expect(columns.nth(reverse?0:1)).toContainText('26.07.2026.')
  expect(await legend.locator('time').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('datetime')))).toEqual(runs.map(run=>run.date))
  const row=scope.locator('.names + .split')
  await expect(row.locator('.split-title')).toHaveText('1. km')
  const heading=await row.locator('.split-title').boundingBox(), firstReading=await row.locator('.split-readings tbody').boundingBox(), summary=await row.locator('.split-card-summary').boundingBox()
  // Gecko reports adjacent edges with slightly different floating point precision.
  const rounding=0.001
  expect(firstReading!.y+rounding).toBeGreaterThanOrEqual(heading!.y+heading!.height)
  expect(summary!.y+rounding).toBeGreaterThanOrEqual(firstReading!.y+firstReading!.height)
  expect(firstReading!.width).toBeGreaterThan((await row.boundingBox())!.width*.83)
  const rows=scope.locator('.split .split-readings')
  for(const readings of await rows.all()){
    await expect(readings.locator('tbody th')).toHaveText(['Tempo','Puls'])
    await expect(readings.locator('thead .series-id')).toHaveText(['A','B'])
    const colors=await readings.locator('tbody tr:first-child strong').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color))
    expect(colors[0]).toBe(colors[1])
    expect(await readings.locator('thead .series-id').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color))).toEqual(['rgb(149, 199, 245)','rgb(196, 181, 252)'])
    const cells=await readings.locator('tbody td').evaluateAll(nodes=>nodes.map(node=>({x:node.getBoundingClientRect().x,text:node.textContent})))
    expect(cells[0].x).toBe(cells[2].x);expect(cells[1].x).toBe(cells[3].x);expect(cells[0].x).toBeLessThan(cells[1].x)
  }
  await expect(row.locator('tr[data-split-metric=pace] td')).toHaveText(['5:04/km','5:16/km'])
  await expect(row.locator('tr[data-split-metric=pulse] td')).toHaveText(['141 bpm','146 bpm'])
  await expect(row.locator('.split-card-summary>b')).toHaveText('A u odnosu na B')
  await expect(row.locator('.split-card-summary dd')).toHaveText(['12 s/km brži','5 otk/min niži'])
  await expect(scope.getByRole('checkbox',{name:/Dinamika|snaga|uspon/i})).toHaveCount(0)
  await expect(scope.locator('.split details')).toHaveCount(0)
  expect(await scope.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  if(width!==320) await shot(scope,info,'splitovi-'+width)
})
