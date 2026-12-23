import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {forecastDay,hourAt} from '../../frontend/src/overview/trainingV1Weather';
const day='2026-12-31';
const at=(t:string)=>day+'T'+t;
function source(){
  const days=Array.from({length:8},(_,i)=>{const date=new Date(Date.parse(day+'T12:00Z')+i*86400000).toISOString().slice(0,10);
    return {date,low:-2,high:6,rainChance:0,hours:i?[]:[{time:at('09:00'),temp:null,wind:null},{time:at('12:00'),temp:0,rain:0}]}});
  return {days,updatedAt:day+'T04:30:00Z',stale:false,current:{time:at('06:15'),temp:null,wind:null}};
}
test('a provider timestamp without readings is not a forecast; measured zero and ambiguous DST remain distinct',()=>{
 const f=source(),d=forecastDay(f,day);expect(d).not.toBeNull();
 expect(d?.current).toBeNull();expect(hourAt(d,'09:00')).toBeNull();
 expect(hourAt(d,'12:00')).toMatchObject({temp:0,rain:0});
 const autumn='2026-10-25';
 const repeated=forecastDay({days:[{date:autumn,hours:[{time:autumn+'T02:00'},{time:autumn+'T02:00',temp:5}]}]},autumn);
 expect(hourAt(repeated,'02:00')).toBeNull();
});
test('Weather section does not offer a timestamp-only slot or present that as a current observation',async({page})=>{
 await page.clock.setFixedTime(new Date(day+'T06:25:00+01:00'));
 await mockDashboardApi(page, {expandedOverview:true});
 await page.route('**/api/weather/forecast',r=>r.fulfill({json:source()}));
 await page.goto('/#day-weather');
 const weather=page.locator('[data-card="vrijeme"]');
 const fold=weather.locator('button.v1-fold');await expect(fold).toBeVisible();
 if(await fold.getAttribute('aria-expanded')==='false')await fold.click();
 const previous=weather.locator('[data-hour="9"]'),noon=weather.locator('[data-hour="12"]');
 await expect(noon).toBeEnabled();await expect(previous).toBeDisabled();
 await expect(weather.locator('.reading')).not.toContainText('06:15');
 await noon.click();await expect(weather.locator('.reading')).toContainText('12:00');await expect(weather.locator('.reading strong')).toContainText('0');
});
