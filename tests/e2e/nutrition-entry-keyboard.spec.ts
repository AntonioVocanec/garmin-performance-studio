import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

for(const [width,height,visible,top] of [[320,740,360,0],[390,844,450,28],[430,932,510,0]]) {
 test('entry preview clears the keyboard at '+width+'px', async({page},info)=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width,height});
  const nutrients={sourceKind:'food',kcal:'19.4',protein:'0',carbs:'5',fat:'0',fiber:'0',sugars:'5',addedSugars:'5',saturatedFat:'0'};
  const entries=[{id:'one',meal:'lunch',name:width===430?'Kremasta palenta sa skyrom, šumskim voćem i orasima':'SUGAR',quantity:'5',unit:'g',quantityEditable:true,
    nutrients,operation_id:'example',micronutrients:[{group:'minerals',name:'Kalcij',value:'2',unit:'mg'}]}];
  await page.route('**/api/nutrition/diary?**',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),complete:false,entries,nutrients,targets:{}}}}));
  await page.goto('/#nutrition-overview');
  const trigger=page.getByRole('button',{name:'Detalji unosa · '+entries[0].name});
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Detalji unosa'});
  const input=dialog.getByLabel('Količina · g');
  const value=(label:string)=>dialog.locator('dl div').filter({has:page.getByText(label,{exact:true})}).locator('dd');
  await input.focus();
  const keyboard=(h:number,y:number)=>page.evaluate(([h,y])=>{
    const v=window.visualViewport!;
    for(const [key,val] of [['height',h],['offsetTop',y]] as const){
      if(h)Object.defineProperty(v,key,{configurable:true,value:val});
      else Reflect.deleteProperty(v,key);
    }
    v.dispatchEvent(new Event('resize'));
    v.dispatchEvent(new Event('scroll'));
  },[h,y]);
  const covered=()=>dialog.evaluate(el=>{
    const v=window.visualViewport!, r=el.getBoundingClientRect();
    const nodes=Array.from(el.querySelectorAll('input,.entry-fields > section > dl div')).filter(n=>n.getClientRects().length);
    if(nodes.length!==9)return ['missing values'];
    return nodes.filter(n=>{
      const b=n.getBoundingClientRect();
      return b.top<Math.max(r.top,v.offsetTop)-1 || b.bottom>Math.min(r.bottom,v.offsetTop+v.height)+1 ||
        b.left<r.left-1 || b.right>r.right+1 || !n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }).map(n=>n.querySelector('dt')?.textContent??'Količina');
  });
  await keyboard(visible,top);
  await expect(value('Energija')).toHaveText('19 kcal');
  await input.fill('');
  await expect(value('Energija')).toHaveText('—');
  await input.pressSequentially('10');
  await expect(input).toBeFocused();
  await expect(value('Energija')).toHaveText('39 kcal');
  await expect(value('Ugljikohidrati')).toHaveText('10 g');
  await expect(value('Ukupni šećeri')).toHaveText('10 g');
  await expect(dialog.getByText(/nije spremljeno/)).toBeVisible();
  await page.screenshot({path:info.outputPath('preview.png'),clip:{x:0,y:top,width,height:visible}});
  expect(await covered()).toEqual([]);
  await keyboard(visible,top+18);
  await expect.poll(covered).toEqual([]);
  await keyboard(0,0);
  await expect(input).toHaveValue('10');
  await dialog.getByText('Vitamini i minerali',{exact:true}).click();
  await expect(value('Kalcij')).toHaveText('4 mg');
  // Return to the same input after scrolling to the vitamin details.
  await dialog.evaluate(el=>el.scrollTop=el.scrollHeight);
  await input.focus();
  await keyboard(visible,top);
  await input.fill('7,5');
  await expect(value('Energija')).toHaveText('29 kcal');
  await expect.poll(covered).toEqual([]);
  await keyboard(0,0);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(input).toHaveValue('5');
  // Also cover a browser which resizes the layout viewport itself.
  await input.focus();
  await page.setViewportSize({width,height:visible});
  await input.fill('10');
  await expect.poll(covered).toEqual([]);
  await expect(input).toBeFocused();
  await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  const save=dialog.getByRole('button',{name:'Spremi količinu'});
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
 });
}

for(const cancel of ['Escape','Otkaži'])test('holding a keyboard-focused diary entry keeps the original press before '+cancel,async({page})=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width:1440,height:900});
  const nutrients={sourceKind:'food',kcal:'92',protein:'2',carbs:'10',comparableNutrients:{carbs:'7'},fat:'0',fiber:'3'};
  const entries=['Pečena bundeva s ružmarinom','Krem juha od slanutka'].map((name,i)=>({id:'test'+i,operation_id:'op'+i,meal:'lunch',name,quantity:'100',unit:'g',nutrients}));
  await page.route('**/api/nutrition/diary?**',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),complete:false,entries,nutrients:{kcal:'184',fiber:null},targets:{}}}}));
  const writes:string[]=[];
  page.on('request',req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method()))writes.push(req.method())});
  await page.goto('/#nutrition-overview');
  await expect(page.locator('#startup-status')).toBeHidden();
  await expect(page.getByRole('region',{name:'Ručak',exact:true}).getByText('184 kcal',{exact:true})).toBeVisible();
  const item=page.getByRole('button',{name:'Detalji unosa · '+entries[0].name,exact:true});
  await expect(item).toBeVisible();
  for(let n=0;n<100;n++){
    await page.keyboard.press('Tab');
    if(await page.evaluate(text=>document.activeElement?.getAttribute('aria-label')===text,'Detalji unosa · '+entries[0].name))break;
  }
  await expect(item).toBeFocused();
  // Do not scroll into view via Playwright. This is the button revealed by native Tab.
  await page.waitForTimeout(300);
  const point=await item.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return {x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)};
  });
  await page.mouse.move(point.x,point.y);
  await expect.poll(()=>item.evaluate((el,p)=>el.contains(document.elementFromPoint(p.x,p.y)),point)).toBe(true);
  const remove=page.getByRole('dialog',{name:'Obriši unos',exact:true});
  await page.mouse.down();
  await page.waitForTimeout(750);
  const shown=await remove.isVisible();
  await page.mouse.up();
  expect(shown).toBe(true);
  if(cancel==='Escape')await page.keyboard.press('Escape');
  else await remove.getByRole('button',{name:cancel,exact:true}).click();
  await expect(remove).toBeHidden();
  await expect(item).toBeFocused();
  await expect(item).toBeInViewport({timeout:2200});
  await page.waitForTimeout(300);
  expect(await item.evaluate(el=>{
    const b=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
  })).toBe(true);
  expect(writes).toEqual([]);
});

