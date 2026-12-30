import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {glycogenRange} from '../../frontend/src/profile/bodyComposition';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});

const personal = {birthDate:'1996-07-12', sex:'male' as const, heightCm:180};
const latestWeight = {date:'2026-07-11', weightKg:80, source:'manual', measuredAtMs:null};

const muscleEstimate={age:29,low:32.818,high:35.418};
test('Muscle glycogen reference uses mass and never imputes missing values', () => {
  expect(glycogenRange(muscleEstimate)).toEqual({low:656,high:708});
  expect(glycogenRange('outside')).toBeNull();
  expect(glycogenRange('missing')).toBeNull();
});

test('profile distinguishes muscle estimate, dated scale entry and missing bone mass', async({page})=>{
  await mockDashboardApi(page);
  const profile = {revision:'empty',personal,latestWeight,muscleEstimate,age:30,reference:null,legacyReference:null,
    manualHistory:[],weightHistory:[],garminAvailable:true};
  let scaleComposition:{date:string;boneMassKg:number;muscleMassKg:number}|null = null;
  await page.route('**/api/analytics/user-profile',r=>r.fulfill({json:{...profile,scaleComposition}}));
  await page.setViewportSize({width:390,height:900});
  await page.goto('/#view-profile');
  const card = page.locator('#user-profile-root .composition');
  await expect(card).toContainText('32,8–35,4 kg');
  await expect(card).toContainText('Nema podatka s vage');
  const method = page.locator('#user-profile-root .composition-method');
  await method.locator('summary').press('Enter');
  await expect(method).toContainText('2,8 kg');
  await expect(method).toContainText('7 % ≈ 5,6 kg');
  await expect(card).toContainText('≈ 5,6 kg');
  await expect(card).toContainText('Primjer');
  await expect(method.locator('a').first()).toHaveAttribute('href','https://pubmed.ncbi.nlm.nih.gov/10966902/');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1)).toBeTruthy();
  scaleComposition={date:'2026-07-05',boneMassKg:3.34,muscleMassKg:36.5};
  await page.reload();
  await expect(card).toContainText('3,34 kg');
  await expect(card).not.toContainText('5,6 kg');
  await expect(card).toContainText('36,5 kg');
  await expect(card).toContainText(/0?5\.\s*0?7\.\s*2026\./);
  await expect(card).toContainText('32,8–35,4 kg');
});
