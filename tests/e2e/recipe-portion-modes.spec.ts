import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for(const width of [390,1366]) test('measured meal mass calculates full portions and remainder '+width,async({page})=>{
 await page.setViewportSize({width,height:844});await mockDashboardApi(page);
 await page.goto('/#nutrition-recipes');await page.getByText('Novi recept',{exact:true}).click();
 const trigger=page.getByRole('button',{name:/^Broj porcija/});await trigger.click();
 const dlg=page.getByRole('dialog',{name:'Broj porcija',exact:true});
 await dlg.getByLabel('Način određivanja porcija').selectOption('mass');
 await dlg.getByLabel('Masa gotovog jela (g)').fill('1600');await dlg.getByLabel('Masa jedne porcije (g)').fill('300');
 await expect(dlg.getByText(/5 punih porcija.*100 g ostatka/)).toBeVisible();
 await dlg.getByRole('button',{name:'Primijeni broj porcija'}).click();await expect(dlg).toBeHidden();
 await expect(trigger).toHaveAttribute('aria-label',/5[,.]333$/);
 await trigger.click();await expect(dlg.getByLabel('Masa jedne porcije (g)')).toHaveValue('300');
 await dlg.getByLabel('Masa jedne porcije (g)').fill('1700');await expect(dlg.getByRole('button',{name:'Primijeni broj porcija'})).toBeDisabled();
});
test('AI portion choice submits only chosen mode and retains the returned draft',async({page})=>{
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/ai/preview',async route=>{const brief=route.request().postDataJSON();expect(brief.portionMode).toBe('ai');expect(brief).not.toHaveProperty('portions');await route.fulfill({json:{ok:true,data:{previewId:'fixture',brief,staticInstructions:'Test'}}})});
 await page.goto('/#nutrition-ai-recipes');await page.getByRole('button',{name:'Postavke recepta'}).click();
 await page.getByLabel('Način određivanja porcija').selectOption('ai');
 await page.getByRole('button',{name:'Tekst',exact:true}).click();
 await page.getByRole('button',{name:/Prikaži sadržaj za slanje/}).click();await expect(page.getByText(/AI prijedlog porcija/)).toBeVisible();
});
