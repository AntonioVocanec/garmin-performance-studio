import {test,expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';import {writeFileSync} from 'node:fs';
for(const gesture of ['continue-down','actually-up','up-then-return'])test('restored real end and next visible wheel '+gesture+', height-only window then preserves chosen reading',async({page,context,baseURL},i)=>{
let marks:any[]=[];await context.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());await page.setViewportSize({width:768,height:960});await mockDashboardApi(page);await page.goto('/?height-reading=1#overview-today');
const root=page.locator('#app-content'),date=page.locator('#date'),dock=page.locator('.navigation-dock'),ov=dock.getByRole('tab',{name:'Pregled',exact:true}),perf=dock.getByRole('tab',{name:'Trening & Load',exact:true});
// page.goto can finish before the date control is initialized under the startup gate.
await expect(page.locator('#startup-status')).toHaveCount(0);
await expect(date).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
const value=await date.inputValue();
const read=()=>root.evaluate(r=>{const cards=Array.from(document.querySelectorAll<HTMLElement>('#overview-sections [data-card]')).filter(e=>e.getBoundingClientRect().height>0),dock=document.querySelector('.navigation-dock')!.getBoundingClientRect(),last=cards.sort((a,b)=>a.getBoundingClientRect().bottom-b.getBoundingClientRect().bottom).at(-1)!,b=last.getBoundingClientRect();return {size:[innerWidth,innerHeight],key:last?.dataset.card,visible:b.top<dock.top&&b.bottom>r.getBoundingClientRect().top,lastBottom:b.bottom,dock:dock.top,top:r.scrollTop,max:r.scrollHeight-r.clientHeight,gap:r.scrollHeight-r.clientHeight-r.scrollTop,body:scrollY,date:(document.querySelector('#date') as HTMLInputElement).value,hash:location.hash}});
try{
await expect(ov).toHaveAttribute('aria-selected','true');await page.mouse.move(240,360);for(let n=0;n<36;n++){await page.mouse.wheel(0,600);await page.waitForTimeout(100);if((await read()).gap<2)break}await expect.poll(async()=>(await read()).gap).toBeLessThan(2);marks.push({firstEnd:await read()});expect(marks[0].firstEnd.max).toBeGreaterThan(50);
await perf.click();await expect(perf).toHaveAttribute('aria-selected','true');await page.setViewportSize({width:1024,height:690});await ov.click();await expect(ov).toHaveAttribute('aria-selected','true');await expect.poll(async()=>(await read()).gap).toBeLessThan(2);await page.waitForTimeout(650);marks.push({restored:await read()});expect(marks[1].restored.visible).toBe(true);
const owner=await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,100));await page.mouse.move(240,320);
if(gesture!=='continue-down'){await page.mouse.wheel(0,-195);await expect.poll(async()=>(await read()).gap).toBeGreaterThan(90);marks.push({away:await read()})}
if(gesture!=='actually-up'){await page.mouse.wheel(0,280);await page.waitForTimeout(350);const last=await read();marks.push({continuedDown:last,owner,ownerAfter:await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,100))});expect(last.gap).toBeLessThan(2);expect(last.visible).toBe(true)}
await page.setViewportSize({width:1024,height:460});await page.waitForTimeout(850);const r=await read();marks.push({sameWidthShorter:r});expect(r.date).toBe(value);expect(r.body).toBe(0);
if(gesture==='actually-up')expect(r.gap).toBeGreaterThan(80);else{expect(r.visible,'bottom card must still be in the reading viewport when height changes without input').toBe(true);expect(r.gap,'a followed end should remain the actual end').toBeLessThan(2)}
}finally{writeFileSync(i.outputPath('witness.json'),JSON.stringify(marks,null,2))}
})
