import {test, expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'

test.use({serviceWorkers:'block',reducedMotion:'reduce'})
for(const width of [320,390,1366]) test('readable split deltas, chart selection and real interval pairing '+width,async({page})=>{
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
  const diff=(i:number)=>rows.nth(i).locator('.split-delta')
  await expect(diff(0)).toContainText('18 s/km brži od (B)')
  await expect(diff(0)).toContainText('2 otkucaja/min niži prosječni puls od (B)')
  await expect(rows.nth(0).locator('.confidence-note')).toContainText('prag od 6 s/km')
  await expect(diff(1)).toContainText('15 s/km sporiji')
  await expect(diff(1)).toContainText('3 otkucaja/min viši')
  await expect(diff(2)).toContainText('jednak tempo')
  await expect(diff(2)).toContainText('jednak prosječni puls')
  await expect(diff(3)).toContainText('16 s/km brži')
  await expect(diff(3)).toContainText('Puls: nedostaje mjerenje za (A)')
  await expect(diff(4)).toContainText('Tempo: nedostaje mjerenje za (A)')
  await expect(diff(4)).toContainText('3 otkucaja/min niži')
  await expect(diff(5)).toContainText('5 s/km brži')
  await expect(diff(5)).toContainText('puls nije dovoljno pouzdan')
  await expect(rows.nth(6)).toContainText('Nema obaju punih zapisa')
  await expect(panel.locator('.distance-note')).toContainText('nisu iste duljine')
  await expect(rows.first()).toContainText('4:42/km')
  await expect(rows.first()).toContainText('5:00/km')
  await expect(rows.first()).toContainText('140 bpm')
  await expect(rows.first()).toContainText('142 bpm')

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
  await expect(rows.nth(0).locator('.split-delta')).toHaveCount(0)
  await expect(diff(1)).toContainText('18 s/km brži')
  await expect(diff(1)).toContainText('2 otkucaja/min niži')
  await expect(rows.nth(2).locator('.split-delta')).toHaveCount(0)
  await expect(diff(3)).toContainText('18 s/km brži')
  await expect(diff(3)).toContainText('nedostaje mjerenje za (B)')
  await panel.locator('select').selectOption({index:1})
  await panel.getByRole('button',{name:'Dionice',exact:true}).click()
  await expect(rows).toHaveCount(5)
  await expect(panel.locator('.distance-note')).toContainText('Duljine radnih dionica razlikuju se.')
  await expect(panel.locator('.split-delta')).toHaveCount(0)
  expect([laps,writes,optional]).toEqual([4,0,0])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})
