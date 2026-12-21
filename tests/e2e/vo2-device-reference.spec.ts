import {test,expect} from './vo2-offline-guard';
import {mockDashboardApi,dashboardPayload} from './fixtures';
const anchor='2026-12-20',older='2026-12-19';
const key='performance-studio.vo2.current-reference.v1';
async function setup(page:any, options:{rating?:boolean,value?:number,day?:string}={}){
  await page.clock.setFixedTime(new Date(anchor+'T11:00:00Z'));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',(r:any)=>{
    const day=new URL(r.request().url()).searchParams.get('date')??anchor;
    const p=dashboardPayload(day);
    if(options.rating)Object.assign(p.normalized,{vo2RatingProfile:{sex:'male',bands:[{from:day,to:day,band:30}]}});
    const v=options.value??60.7;
    Object.assign(p.normalized.garminTraining.vo2Max,{history:[{date:'2026-12-18',value:v-1},{date:older,value:v},{date:anchor,value:v}],date:day,watchValue:Math.round(v)});
    return r.fulfill({json:p});
  });
}
for(const width of [390,1366])test.describe('profile '+width,()=>{
  test.use({viewport:{width,height:900},hasTouch:width===390});
  test('reference preview is not a profile; save, persist, edit and remove only the two allowed fields',async({page})=>{
    page.setDefaultTimeout(7500); await setup(page);
    await page.goto('/#vo2-max');
    const root=page.locator('#vo2-max-root'), aside=root.locator('.vo-ratings');
    const line=root.locator('line[data-join]').first(), area=root.locator('polygon[data-vo-area]').first();
    await expect(aside.locator('[data-actual-class]')).toHaveCount(0);
    await expect(line).toHaveAttribute('stroke','#9bb7c8');
    await aside.getByRole('slider').press('Home');
    await expect(aside.locator('.sample-grade')).toHaveText('Slabo');
    expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
    await aside.getByRole('combobox').selectOption('30');
    await aside.locator('.switch button').first().click();
    await aside.getByRole('button',{name:'Spremi kao moj profil'}).click();
    await expect(aside.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');
    await expect(aside.locator('.sample-grade')).toHaveText('Slabo');
    await expect(line).toHaveAttribute('stroke','#c4a0ff');
    await expect(area).toHaveAttribute('fill','#c4a0ff');
    expect(JSON.parse((await page.evaluate(k=>localStorage.getItem(k),key))!)).toEqual({sex:'male',band:30});
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(aside.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');
    await aside.locator('.switch button').last().click();
    await aside.getByRole('combobox').selectOption('70');
    expect(JSON.parse((await page.evaluate(k=>localStorage.getItem(k),key))!)).toEqual({sex:'male',band:30});
    await aside.getByRole('button',{name:'Spremi promjenu profila'}).click();
    expect(JSON.parse((await page.evaluate(k=>localStorage.getItem(k),key))!)).toEqual({sex:'female',band:70});
    await aside.getByRole('button',{name:'Ukloni lokalni profil'}).click();
    await expect(aside.locator('[data-actual-class]')).toHaveCount(0);
    await expect(line).toHaveAttribute('stroke','#9bb7c8');
    expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
  });
  test('fresh Garmin classification outranks a local profile',async({page})=>{
    await page.addInitScript(({key})=>localStorage.setItem(key,JSON.stringify({sex:'female',band:70})),{key});
    await setup(page,{rating:true,value:48});
    await page.goto('/#vo2-max');
    const root=page.locator('#vo2-max-root'),aside=root.locator('.vo-ratings');
    await expect(aside.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','good');
    await expect(root.locator('line[data-join]').first()).toHaveAttribute('stroke','#7ddc9e');
    await expect(aside.locator('header')).not.toContainText('Lokalni profil');
  });
  test('saved manual age group does not classify an older selected date',async({page})=>{
    await page.addInitScript(({key})=>localStorage.setItem(key,JSON.stringify({sex:'male',band:30})),{key});
    page.setDefaultTimeout(7500); await setup(page);
    await page.goto('/#vo2-max');
    const root=page.locator('#vo2-max-root'),aside=root.locator('.vo-ratings');
    await expect(aside.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');
    await page.locator('#ps-prev').click();
    await expect(page.locator('#date')).toHaveValue(older);
    await expect(aside.locator('[data-actual-class]')).toHaveCount(0);
    await expect(root.locator('line[data-join]').first()).toHaveAttribute('stroke','#9bb7c8');
    await expect(aside.getByRole('button',{name:'Spremi promjenu profila'})).toHaveCount(0);
  });
});



test.describe("Zagreb midnight",()=>{
  test.use({timezoneId:"America/Los_Angeles"});
  test("current-date rule uses Zagreb even on another browser timezone",async({page})=>{
    page.setDefaultTimeout(7500); await setup(page);
    await page.clock.setFixedTime(new Date("2026-12-20T23:30:00Z"));
    await page.addInitScript(({key})=>localStorage.setItem(key,JSON.stringify({sex:"male",band:30})),{key});
    await page.goto("/#vo2-max");
    const root=page.locator("#vo2-max-root"),aside=root.locator(".vo-ratings");
    await expect(page.locator("#date")).toHaveValue("2026-12-21");
    await expect(aside.locator("[data-actual-class]")).toHaveAttribute("data-actual-class","superior");
    await page.locator("#ps-prev").click();
    await expect(page.locator("#date")).toHaveValue("2026-12-20");
    await expect(root.locator("line[data-join]").first()).toHaveAttribute("stroke","#9bb7c8");
  });
});
