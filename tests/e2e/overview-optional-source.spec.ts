import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

for(const outcome of ['failed','empty'] as const) test('Overview keeps useful measured sources when standalone skin history is '+outcome, async({page})=>{
 const today='2026-03-19';await page.clock.setFixedTime(new Date(today+'T12:00:00Z'));await mockDashboardApi(page);
 let release!:()=>void,requested=false;const waiting=new Promise<void>(r=>release=r);
 await page.route('**/api/skin-temperature?**',async r=>{
  requested=true;await waiting;
  await r.fulfill(outcome==='failed'?{status:503,json:{ok:false}}:{json:{ok:true,data:{date:today,history:[],currentDeviationC:null}}});
 });
 try{
  await page.goto('/');await expect(page.locator('.v1-date time')).toHaveAttribute('datetime',today);await expect.poll(()=>requested).toBe(true);
  await expect(page.locator('#day-summary')).toBeVisible();
  const sec=page.locator('#day-movement');const toggle=sec.locator('button.v1-fold');
  if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
  await sec.locator('.additional summary').click();
  await sec.getByRole('button',{name:'Oporavak',exact:true}).click();
  const row=sec.locator('dt').filter({hasText:'Odstupanje temperature'}).locator('+ dd');
  const rest=sec.locator('dt').filter({hasText:'Puls u mirovanju'}).locator('+ dd');
  await expect(row).toHaveText('—');await expect(rest).toContainText('bpm');
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/skin-temperature');release();await response;
  await expect(row).toHaveText('—');await expect(rest).toContainText('bpm');await expect(page.locator('#day-summary')).toBeVisible();
 }finally{release()}
});
