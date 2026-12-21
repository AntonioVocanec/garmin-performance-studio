import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Real same-document Back must release the top layer; hidden dialogs still make the rest of the document inert.
for(const w of [390,1366])for(const resume of ['same','other-meal','other-day'] as const) test('Add-entry Back releases Lab and only an explicit matching reopen may restore search: '+w+' '+resume,async({page})=>{
 await page.setViewportSize({width:w,height:820});await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));await mockDashboardApi(page);
 const writes:string[]=[];page.on('request',req=>{if(req.method()!=='GET'&&new URL(req.url()).pathname.includes('/api/nutrition'))writes.push(req.method())});
 await page.goto('/?scope=meal-leave#blood-labs');const lab=page.locator('#dashboard-tab-lab'),daily=page.locator('#dashboard-tab-nutrition'),performance=page.locator('#dashboard-tab-performance');
 await expect(lab).toHaveAttribute('aria-selected','true');await daily.click();const adds=page.getByRole('button',{name:/^Dodaj unos/}),modal=page.locator('dialog[aria-labelledby="nutrition-meal-dialog-title"]'),query=modal.locator('input[type="search"]').first();
 await adds.first().click();await query.fill('oats');await page.goBack({waitUntil:'commit'});await expect(lab).toHaveAttribute('aria-selected','true');await expect(page.locator('dialog:modal')).toHaveCount(0);await performance.click();await expect(performance).toHaveAttribute('aria-selected','true');await daily.click();await expect(adds.first()).toBeEnabled();await expect(page.locator('dialog:modal')).toHaveCount(0);
 if(resume==='other-day'){const date=page.locator('#date');await date.fill('2026-12-10');await date.dispatchEvent('change');await expect(date).toHaveValue('2026-12-10');}
 const open=resume==='other-meal'?adds.nth(1):adds.first();await open.click();await expect(query).toHaveValue(resume==='same'?'oats':'');
 await query.fill('manual cancel');await modal.getByRole('button',{name:'Zatvori',exact:true}).click();await expect(modal).toBeHidden();await open.click();await expect(query).toHaveValue('');expect(writes).toEqual([]);
});
