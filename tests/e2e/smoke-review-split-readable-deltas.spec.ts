import {test, expect} from './smoke-review-static-guard'
import {mockDashboardApi} from './fixtures'

test.use({serviceWorkers:'block',reducedMotion:'reduce'})
for(const width of [320,390,1366]) test('readable split deltas, chart selection and real interval pairing '+width,async({page},info)=>{
  await page.setViewportSize({width,height:900})
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  const runs=[{id:'141',date:'2026-12-19',name:'A fixture',distanceMeters:7000},
              {id:'142',date:'2026-07-11',name:'B fixture',distanceMeters:7300},
              {id:'143',date:'2026-07-10',name:'Different structured distance',distanceMeters:7000}]
    .map(r=>({...r,type:'running',paceSecondsPerKm:300,trace:[]}))
  let locals=0,laps=0,writes=0,optional=0
  await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:3,suggestions:[]}}))
  await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,routeStatus:'Ruta nije provjerena',warnings:[]}}))
  await page.route('**/api/analytics/run-review?**',r=>{
    laps++
    const q=new URL(r.request().url()).searchParams,id=q.get('activityId')
    const steps=['warmup','active','recovery','active','cooldown']
    let offset=0
    const actual=steps.map((kind,i)=>{
      const startMeters=offset,d=kind==='active'?(id==='143'?420:400):200
      offset+=d
      const pace=id==='141'?282:300,pulse=i===3&&id==='142'?null:id==='141'?140:142
      return {kind,startMeters,endMeters:offset,pace,pulse,seconds:d*pace/1000}
    })
    return r.fulfill({json:{ok:true,activityId:id,day:q.get('day'),sourceStatus:'ready',actual}})
  })
  await page.route('**/api/analytics/run-duel?**',r=>{
    locals++
    const q=new URL(r.request().url()).searchParams
    const side=(activityId:string|null,day:string|null)=>({activityId,day,sensor:{status:'ok',expected:7,warnings:[]},food:[]})
    const pm=(pace:number|null,pulse:number|null)=>({pace,pulse,power:200})
    return r.fulfill({json:{ok:true,first:side(q.get('activityId'),q.get('day')),second:side(q.get('otherId'),q.get('otherDay')),
      warnings:[],matched:1,lower:0,higher:0,
      km:[
        {km:1,first:pm(282,140),second:pm(300,142),comparable:false,reason:'tempo'},
        {km:2,first:pm(315,145),second:pm(300,142),comparable:false,reason:'tempo'},
        {km:3,first:pm(300,142),second:pm(300,142),comparable:true},
        {km:4,first:pm(284,null),second:pm(300,142),comparable:false,reason:'pulse'},
        {km:5,first:pm(null,139),second:pm(300,142),comparable:false,reason:'pace'},
        {km:6,first:pm(295,137),second:pm(300,142),comparable:false,reason:'sensor'},
        {km:7,first:pm(297,138),second:null,comparable:false,reason:'short'},
      ]}})
  })
  await page.route('**/api/analytics/run-archive',r=>{writes++;return r.abort()})
  await page.route(/\/api\/analytics\/(run-halves|run-route-match)\?/u,r=>{optional++;return r.abort()})
  await page.goto('/#running-comparison')
  for(const run of runs)await page.locator('#compare-run-'+run.id).check()
  await page.getByRole('button',{name:/^Usporedi tr[čc]anja$/}).click()
  const panel=page.getByRole('region',{name:'Splitovi i struktura'})
  const rows=panel.locator('.split')
  await expect(rows).toHaveCount(7)
  const diff=(i:number)=>rows.nth(i).locator('.split-card-summary')
  const paceDiff=(i:number)=>diff(i).locator('dd').first()
  const pulseDiff=(i:number)=>diff(i).locator('dd').last()
  await expect(diff(0).locator(':scope > b')).toHaveText('A u odnosu na B')
  await expect(paceDiff(0)).toHaveText('18 s/km brži')
  await expect(pulseDiff(0)).toHaveText('2 otk/min niži')
  await expect(rows.nth(0).locator('.confidence-note')).toContainText('prag od 6 s/km')
  expect(await rows.nth(0).locator('.confidence-note').evaluate(e=>e.nextElementSibling?.classList.contains('split-card-summary'))).toBe(true)
  await expect(paceDiff(1)).toHaveText('15 s/km sporiji')
  await expect(pulseDiff(1)).toHaveText('3 otk/min viši')
  await expect(diff(2).locator('dd')).toHaveText(['jednak','jednak'])
  await expect(paceDiff(3)).toHaveText('16 s/km brži')
  await expect(pulseDiff(3).locator('.dash')).toHaveText('—')
  await expect(paceDiff(4).locator('.dash')).toHaveText('—')
  await expect(pulseDiff(4)).toHaveText('3 otk/min niži')
  await expect(paceDiff(5)).toHaveText('5 s/km brži')
  await expect(pulseDiff(5)).toHaveText('nepouzdan za usporedbu')
  await expect(rows.nth(6)).toContainText('Nema obaju punih zapisa')
  await expect(diff(6)).toHaveCount(0)
  await expect(panel.locator('.distance-note')).toContainText('nisu iste duljine')
  await expect(rows.first().locator('tbody th')).toHaveText(['Tempo','Puls'])
  await expect(rows.first().locator('tr[data-split-metric=pace] td')).toHaveText(['4:42/km','5:00/km'])
  await expect(rows.first().locator('tr[data-split-metric=pulse] td')).toHaveText(['140 bpm','142 bpm'])
  await expect(panel.getByRole('checkbox')).toHaveCount(0)
  await expect(rows.first()).not.toContainText('200 W')

  const chart=page.getByRole('region',{name:'Kontekst usporedbe'}).locator('.chart')
  await chart.locator(':scope > summary').click()
  const picker=chart.locator('.picked')
  await expect(picker.locator('.split-delta')).toContainText('18 s/km brži')
  await expect(picker.locator('.split-delta')).toContainText('2 otkucaja/min niži')
  await expect(chart.locator('.distance-note')).toContainText('nisu iste duljine')
  await chart.getByRole('button',{name:/Sljede.i kilometar/i}).click()
  await expect(picker.locator('.split-delta')).toContainText('15 s/km sporiji')
  await expect(picker.locator('.split-delta')).toContainText('3 otkucaja/min viši')
  await chart.getByRole('combobox',{name:/Pokazatelj za oba tr[čc]anja/}).selectOption('power')
  await expect(picker.locator('.split-delta')).toContainText('15 s/km sporiji')
  await expect(picker).toContainText('200 W')
  expect([locals,laps,writes,optional]).toEqual([1,0,0,0])

  await panel.getByRole('button',{name:'Dionice',exact:true}).click()
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(1).locator('tbody th')).toHaveText(['Tempo','Puls'])
  await expect(rows.nth(0).locator('.split-card-summary')).toHaveCount(0)
  await expect(diff(1)).toContainText('18 s/km brži')
  await expect(pulseDiff(1)).toHaveText('2 otk/min niži')
  await expect(rows.nth(2).locator('.split-card-summary')).toHaveCount(0)
  await expect(diff(3)).toContainText('18 s/km brži')
  await expect(pulseDiff(3).locator('.dash')).toHaveText('—')
  if(width===390)await rows.nth(3).screenshot({path:info.outputPath('split-interval-390.png'),animations:'disabled'})
  await panel.locator('select').selectOption({index:1})
  await panel.getByRole('button',{name:'Dionice',exact:true}).click()
  await expect(rows).toHaveCount(5)
  await expect(panel.locator('.distance-note')).toContainText('Duljine radnih dionica razlikuju se.')
  await expect(panel.locator('.split-card-summary')).toHaveCount(0)
  expect([laps,writes,optional]).toEqual([4,0,0])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})


