import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('weight goal cancellation stays bound to the goal the user chose, including through refresh',async({page})=>{
 test.setTimeout(110000);await mockDashboardApi(page);
 const a={id:'goal-a',startedOn:'2026-10-25',startMeasurementOn:'2026-10-24',startKg:'80',targetKg:'75',completedOn:null,completedKg:null,cancelledOn:null};
 const b={...a,id:'goal-b',targetKg:'72',startedOn:'2026-11-02'};
 let replaced=false,closed=false,syncs=0;const cancelled:string[]=[];let release!:()=>void;const hold=new Promise<void>(resolve=>{release=resolve});
 const rows=()=>replaced?[{...b,cancelledOn:closed?'2026-11-03':null},{...a,cancelledOn:'2026-11-01'}]:[a];
 await page.route('**/api/nutrition/trends/weight?**', r=>r.fulfill({json:{ok:true,data:{status:'available',history:[{date:'2026-10-25',weightKg:80}]}}}));
 await page.route('**/api/nutrition/trends/weight-goals',r=>r.fulfill({json:{ok:true,data:rows()}}));
 await page.route('**/api/nutrition/trends/weight-goals/sync',r=>{syncs++;return r.fulfill({json:{ok:true,data:rows()}})});
 await page.route('**/api/nutrition/trends/weight-goals/*/cancel',async r=>{const id=new URL(r.request().url()).pathname.split('/').at(-2)!;cancelled.push(id);await hold;closed=true;return r.fulfill({json:{ok:true,data:{...b,cancelledOn:'2026-11-03'}}})});
 await page.goto('/#nutrition-trends');await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false',{timeout:30000});
 const card=page.getByRole('button',{name:/Tjelesna masa/});await expect(card).toBeVisible({timeout:30000});await card.press('Enter');
 const box=page.getByRole('region',{name:'Cilj tjelesne mase'}),prompt=box.getByRole('button',{name:'Potvrdi prekid cilja'}),ask=box.getByRole('button',{name:'Prekini cilj',exact:true});
 await expect(box).toContainText('75 kg');await expect.poll(()=>syncs).toBeGreaterThan(0);await ask.press('Enter');await expect(prompt).toBeVisible();
 const refresh=page.getByRole('button',{name:/^Osvje.i podatke$/});const first=syncs;
 await refresh.press('Enter');await expect.poll(()=>syncs).toBeGreaterThan(first);await expect(prompt).toBeVisible();
 replaced=true;await refresh.press('Enter');await expect(box.locator('p strong').first()).toHaveText('72 kg');
 if(await prompt.isVisible()){await prompt.click();await expect.poll(()=>cancelled.length).toBe(1);release()}
 expect(cancelled,'intent to cancel A must not submit cancellation against B').toEqual([]);
 await expect(prompt).toBeHidden();await ask.press('Enter');await prompt.dblclick();await expect.poll(()=>cancelled).toEqual(['goal-b']);await expect(prompt).toBeDisabled();release();await expect(ask).toBeHidden();await expect(box.getByText(/Povijest ciljeva/)).toContainText('2');expect(cancelled).toEqual(['goal-b']);
});
