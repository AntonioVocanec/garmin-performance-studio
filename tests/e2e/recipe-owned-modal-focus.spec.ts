import {test,expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
for(const kind of ['portion','ingredient'])for(const mode of ['key','pointer'])for(const width of [390,1366])test('recipe modal hands back only the actual launching control '+kind+' '+mode+' '+width,async({page,request},info)=>{
 await page.setViewportSize({width,height:844});await mockDashboardApi(page);const food='Local recipe '+crypto.randomUUID();
 if(kind==='ingredient'){const res=await request.post('/api/nutrition/foods',{data:{name:food,source:'QA',nutrients:{kcal:100}},headers:{'Idempotency-Key':crypto.randomUUID()}});expect(res.ok()).toBe(true)}
 const writes:string[]=[];page.on('request',req=>{if(!['GET','OPTIONS','HEAD'].includes(req.method()))writes.push(req.method())});
 await page.goto('/#nutrition-recipes');await page.getByText('Novi recept',{exact:true}).click();
 const name=page.getByRole('textbox',{name:'Naziv',exact:true});await name.click();await name.pressSequentially('Test recipe draft');const op=kind==='portion'?page.getByRole('button',{name:/^Broj porcija/}):page.getByRole('button',{name:'+ Dodaj sastojak',exact:true});
 const dlg=page.getByRole('dialog',{name:kind==='portion'?'Broj porcija':'Dodaj sastojak',exact:true});
 const hit=async(el:any)=>{await el.scrollIntoViewIfNeeded();const p=await el.evaluate((e:Element)=>{const a=e.getBoundingClientRect(),x=a.x+a.width/2,y=a.y+a.height/2;return {x,y,inside:e.contains(document.elementFromPoint(x,y))}});expect(p.inside).toBe(true);await page.mouse.move(p.x,p.y);await page.mouse.down();await page.waitForTimeout(100);await page.mouse.up()};
 if(mode==='pointer')await hit(op);else {for(let i=0;i<80;i++){await page.keyboard.press('Tab');if(await op.evaluate(e=>document.activeElement===e))break};await expect(op).toBeFocused();await page.keyboard.press('Enter')}
 await expect(dlg).toBeVisible();const old=await op.getAttribute('aria-label');
 if(kind==='portion'){await dlg.getByLabel('Broj porcija',{exact:true}).fill('8');if(mode==='pointer')await hit(dlg.getByRole('button',{name:'Odustani'}));else await page.keyboard.press('Escape')}
 else {await dlg.getByRole('searchbox').first().fill(food);await dlg.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button').first().click();await dlg.getByLabel('Količina novog sastojka · g',{exact:true}).fill('37,5');const add=dlg.getByRole('button',{name:'Dodaj sastojak',exact:true});if(mode==='pointer')await hit(add);else{for(let i=0;i<18;i++){await page.keyboard.press('Tab');if(await add.evaluate(e=>document.activeElement===e))break};await expect(add).toBeFocused();await page.keyboard.press('Enter')}}
 await expect(dlg).toBeHidden();await page.waitForTimeout(150);if(kind==='portion')expect(await op.getAttribute('aria-label')).toBe(old);else await expect(page.locator('.recipe-ingredient-name').filter({hasText:food})).toBeVisible();
 const owned=await op.evaluate(e=>e===document.activeElement),after=await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,170));
 await page.keyboard.press('Enter');const again=await dlg.isVisible();if(again){await page.keyboard.press('Escape');await expect(dlg).toBeHidden()}
 await name.click();await name.pressSequentially(' continued');await page.waitForTimeout(180);await expect(name).toBeFocused();await expect(name).toHaveValue('Test recipe draft continued');
 await info.attach('actual return and next real Enter',{body:JSON.stringify({kind,mode,width,owned,after,again,writes}),contentType:'application/json'});
 expect(writes).toEqual([]);expect(owned&&again).toBe(true);
})
