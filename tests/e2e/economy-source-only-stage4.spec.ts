import {test,expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'
const day='2026-12-24',shift=(n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
for(const width of [390,1366])test(`Garmin Economy only actual source dates and exact activity ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));await mockDashboardApi(page)
 let reads=0,source=0
 const actual=[shift(-6),shift(-2),shift(-1)]
 await page.route('**/api/garmin-profile**',r=>{source++;return r.fulfill({json:{ok:true,data:{date:day,runningEconomy:{history:actual.map((date,i)=>({date,score:180+i,classification:'ELITE'}))}}}})})
 await page.route('**/api/analytics/training-log?**',r=>{reads++;return r.fulfill({json:{ok:true,date:day,coverage:Object.fromEntries(Array.from({length:365},(_,i)=>[shift(-i),true])),activities:[{id:'321',date:actual[1],name:'Sinteticki trening',type:'running',isRun:true},{id:'322',date:shift(-3),name:'Bez mjerenja',type:'running',isRun:true}]}})})
 await page.goto('/#running-economy');const root=page.locator('#running-economy-root'),plot=root.locator('.plot'),picker=root.locator('[data-chart-day-activities]')
 await expect(plot.locator('i')).toHaveCount(3);await expect(plot.locator('i[data-inherited-from]')).toHaveCount(0)
 await expect(plot.locator('polyline.visual-gap-line')).toHaveCount(1);await expect(plot.locator('polyline.visual-gap-line')).toHaveCSS('stroke-dasharray','none')
 await expect(root.locator('.headline time')).toHaveAttribute('datetime',actual[2]);expect(reads).toBe(0)
 await plot.press('Home');await plot.press('Shift+ArrowRight')
 await expect(root.locator('.headline time')).toHaveAttribute('datetime',shift(-5));await expect(root.locator('.headline')).toContainText('Bez Garminove procjene');await expect(picker).toBeHidden()
 await plot.press('ArrowRight');await expect(root.locator('.headline time')).toHaveAttribute('datetime',actual[1]);await expect(picker.getByRole('button',{name:/Sinteticki trening/})).toBeVisible();await expect(picker).not.toContainText('Bez mjerenja')
 expect(source).toBe(1);expect(reads).toBe(1);await expect(page.locator('#date')).toHaveValue(day)
})
