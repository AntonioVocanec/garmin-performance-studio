import { expect,test,type APIRequestContext,type Page } from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({viewport:{width:320,height:710},serviceWorkers:'block'});

async function listenForChime(page:Page){
  await page.addInitScript(()=>{
    const tones:number[]=[];
    const start=OscillatorNode.prototype.start;
    OscillatorNode.prototype.start=function(at){
      start.call(this,at);
      tones.push(this.frequency.value);
    };
    Object.assign(window,{tones});
  });
  return ()=>page.evaluate(()=>(window as Window & {tones?:number[]}).tones);
}

async function startGuide(page:Page,request:APIRequestContext, stepMinutes?:number[]){
  const name='Proba mjerača '+crypto.randomUUID();
  const food=await request.post('/api/nutrition/foods',{data:{name,source:'Testna deklaracija',nutrients:{kcal:100}}});
  expect(food.ok()).toBe(true);
  const {id}= (await food.json()).data;
  const recipe=await request.post('/api/nutrition/recipes',{data:{name,portions:2,ingredients:[{foodId:id,quantity:100}],
    steps:['Zagrij pećnicu.','Dodaj sastojak i ispeci.'],stepIngredients:[[],[1]],stepMinutes}});
  expect(recipe.ok()).toBe(true);
  await mockDashboardApi(page);
  await page.goto('/#nutrition-recipes');
  await page.getByLabel('Pretraži recepte').fill(name);
  const card=page.getByRole('article').filter({has:page.getByRole('heading',{name,exact:true})});
  await card.getByText('Sastojci, izvori cijena i priprema',{exact:true}).click();
  const start=card.getByRole('button',{name:'Pokreni kuhanje'});
  await start.click();
  return {start,guide:page.getByRole('dialog',{name:'Vodič za kuhanje · '+name})};
}

test('countdown pauses, survives step changes and shows elapsed time at completion', async ({page,request})=>{
  await page.clock.install();
  const tones=await listenForChime(page);
  const {start,guide}=await startGuide(page,request);
  const elapsed=guide.getByRole('timer',{name:'Ukupno vrijeme kuhanja'});
  await expect(elapsed).toBeVisible();
  await guide.getByLabel('Minute',{exact:true}).fill('0');
  await guide.getByLabel('Sekunde',{exact:true}).fill('45');
  await guide.getByRole('button',{name:'Pokreni odbrojavanje'}).click();
  const countdown=guide.getByRole('timer',{name:'Preostalo vrijeme'});
  await expect(countdown).toBeVisible();
  await page.clock.fastForward(10_000);
  await guide.getByRole('button',{name:'Pauziraj',exact:true}).click();
  expect(await tones()).toEqual([]);
  const paused=await countdown.textContent();
  await page.clock.fastForward(20_000);
  await expect(countdown).toHaveText(paused!);
  await guide.getByRole('button',{name:'Dovrši korak i nastavi'}).click();
  await expect(guide.getByRole('heading',{name:'Korak 2 od 2'})).toBeVisible();
  await expect(countdown).toHaveText(paused!);
  expect(await tones()).toEqual([]);
  await guide.getByRole('button',{name:'Nastavi odbrojavanje'}).click();
  await page.clock.fastForward(50_000);
  await expect(countdown).toHaveText('00:00');
  await expect(guide.getByRole('status')).toContainText('Vrijeme je isteklo.');
  await page.clock.fastForward(2_000);
  expect(await tones()).toEqual([660,880,990]);
  await guide.getByRole('button',{name:'Poništi odbrojavanje'}).click();
  await expect(countdown).toHaveCount(0);
  await guide.getByRole('button',{name:'Završi pripremu'}).click();
  await expect(guide.getByRole('heading',{name:'Priprema je gotova'})).toBeVisible();
  await expect(elapsed).toHaveText(/^01:/);
  const finalTime=await elapsed.textContent();
  await page.clock.fastForward(10_000);
  await expect(elapsed).toHaveText(finalTime!);
  await guide.getByRole('button',{name:'Gotovo',exact:true}).click();
  await expect(start).toBeFocused();
  await start.click();
  await expect(elapsed).toHaveText(/^00:0[0-2]$/);
});

test('screen wake lock is reacquired after visibility changes and released on exit', async ({page,request})=>{
  await page.addInitScript(()=>{
    const state={requests:0,releases:0,hidden:false};
    Object.defineProperty(window,'testWake',{value:state});
    Object.defineProperty(document,'hidden',{get:()=>state.hidden});
    Object.defineProperty(navigator,'wakeLock',{value:{request:async(type:string)=>{
      if(type!=='screen')throw new Error('Unexpected lock type');
      state.requests++;
      const lock=Object.assign(new EventTarget(),{released:false});
      return Object.assign(lock,{release:async()=>{
        if(lock.released)return;
        state.releases++;
        lock.released=true;
        lock.dispatchEvent(new Event('release'));
      }});
    }}});
  });
  const {guide,start}=await startGuide(page,request);
  const wake=guide.getByRole('switch',{name:'Zadrži zaslon uključenim'});
  const read=()=>page.evaluate(()=>{
    const {requests,releases}=Reflect.get(window,'testWake');
    return {requests,releases};
  });
  const visibility=(hidden:boolean)=>page.evaluate(value=>{
    Reflect.get(window,'testWake').hidden=value;
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await expect(wake).not.toBeChecked();
  await wake.check();
  await expect(guide.getByRole('status')).toContainText('Zaslon ostaje uključen');
  await visibility(true);
  await expect(guide.getByRole('status')).toContainText('privremeno prekinuto');
  await visibility(false);
  await expect(guide.getByRole('status')).toContainText('Zaslon ostaje uključen');
  await expect.poll(read).toEqual({requests:2,releases:1});
  await page.keyboard.press('Escape');
  await expect(start).toBeFocused();
  await expect.poll(read).toEqual({requests:2,releases:2});
  await start.click();
  await expect(wake).not.toBeChecked();
});

test('countdown remains usable when the browser lacks screen wake lock', async ({page,request})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'wakeLock',{value:undefined}));
  const {guide}=await startGuide(page,request);
  await expect(guide.getByRole('switch',{name:'Zadrži zaslon uključenim'})).toBeDisabled();
  await expect(guide.getByText(/podržanim preglednicima preko sigurne veze/)).toBeVisible();
  await guide.getByRole('button',{name:'Pokreni odbrojavanje'}).click();
  await expect(guide.getByRole('timer',{name:'Preostalo vrijeme'})).toBeVisible();
});

test('starts each estimated step automatically at its own duration', async ({page,request})=>{
  await page.clock.install();
  const tones=await listenForChime(page);
  const {guide}=await startGuide(page,request,[2,7]);
  const countdown=guide.getByRole('timer',{name:'Preostalo vrijeme'});
  await expect(countdown).toHaveText(/^0[12]:/);
  await page.clock.fastForward(30_000);
  await expect(countdown).toHaveText(/^01:2[89]|01:30$/);
  await guide.getByRole('button',{name:'Dovrši korak i nastavi'}).click();
  await expect(guide.getByText('AI procjena · 7 min')).toBeVisible();
  await expect(countdown).toHaveText(/^0[67]:/);
  expect(await tones()).toEqual([]);
  await page.clock.fastForward(420_000);
  await expect.poll(tones).toEqual([660,880,990]);
  await expect(countdown).toHaveText('00:00');
});

test('reset and closing the guide cancel the sound, blocked audio keeps the visual alert',async({page,request})=>{
  await page.clock.install();
  const tones=await listenForChime(page);
  const {guide,start}=await startGuide(page,request,[1,1]);
  await guide.getByRole('button',{name:'Poništi odbrojavanje'}).click();
  await page.clock.fastForward(61_000);
  expect(await tones()).toEqual([]);
  await guide.getByRole('button',{name:'Pokreni odbrojavanje'}).click();
  await guide.getByRole('button',{name:'Zatvori'}).click();
  await page.clock.fastForward(61_000);
  expect(await tones()).toEqual([]);
  await page.evaluate(()=>Object.defineProperty(window,'AudioContext',{value:undefined}));
  await start.click();
  await page.clock.fastForward(61_000);
  await expect(guide.getByRole('status')).toContainText('Vrijeme je isteklo.');
  expect(await tones()).toEqual([]);
});

test('select and preview the saved tone without altering timer or advancing the step', async({page,request})=>{
  await page.clock.install();
  const tones=await listenForChime(page);
  const {guide,start}=await startGuide(page,request);
  await guide.getByRole('button',{name:'Promijeni zvuk'}).click();
  const select=guide.getByLabel('Zvuk alarma');
  await expect(select).toHaveValue('chime');
  await select.selectOption('beep');
  await guide.getByRole('button',{name:/Poslu/}).click();
  await expect.poll(tones).toEqual([920,920]);
  await expect(guide.getByRole('timer',{name:'Preostalo vrijeme'})).toHaveCount(0);
  await expect(guide.getByRole('heading',{name:'Korak 1 od 2'})).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('gps.cooking.timer-tone'))).toBe('beep');
  await guide.getByRole('button',{name:'Zatvori'}).click();
  await start.click();
  await guide.getByRole('button',{name:'Promijeni zvuk'}).click();
  await expect(select).toHaveValue('beep');
  await guide.getByLabel('Minute',{exact:true}).fill('0');
  await guide.getByLabel('Sekunde',{exact:true}).fill('3');
  await guide.getByRole('button',{name:'Pokreni odbrojavanje'}).click();
  await page.clock.fastForward(4_000);
  await expect(guide.getByRole('status')).toContainText('Vrijeme je isteklo.');
  await expect.poll(tones).toEqual([920,920,920,920]);
  await page.clock.fastForward(5_000);
  expect(await tones()).toEqual([920,920,920,920]);
  await expect(guide.getByRole('heading',{name:'Korak 1 od 2'})).toBeVisible();
});

test('expired countdown has a persistent visual cue even with reduced motion and blocked audio',async({page,request})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1366,height:900});
  await page.clock.install();
  await page.addInitScript(()=>{
    Object.defineProperty(window,'AudioContext',{value:undefined});
    localStorage.setItem('gps.cooking.timer-tone','invalid');
  });
  const {guide}=await startGuide(page,request);
  await guide.getByRole('button',{name:'Promijeni zvuk'}).click();
  await expect(guide.getByLabel('Zvuk alarma')).toHaveValue('chime');
  await guide.getByRole('button',{name:/Poslu/}).click();
  await guide.getByLabel('Minute',{exact:true}).fill('0');
  await guide.getByLabel('Sekunde',{exact:true}).fill('1');
  await guide.getByRole('button',{name:'Pokreni odbrojavanje'}).click();
  await page.clock.fastForward(2_000);
  const status=guide.locator('.timer-finished');
  await expect(status).toBeVisible();
  await expect(status).toHaveCSS('animation-name','none');
  await expect(guide.locator('.cooking-countdown')).toHaveClass(/countdown-expired/);
  await page.clock.fastForward(10_000);
  await expect(status).toBeVisible();
  await guide.getByRole('button',{name:'Poništi odbrojavanje'}).click();
  await expect(status).toHaveCount(0);
  await expect(guide.locator('.cooking-countdown')).not.toHaveClass(/countdown-expired/);
});

for(const width of [320,390,1366]){
 test('expiry keeps all visible controls in place at '+width+'px',async({page,request})=>{
   await page.setViewportSize({width,height:width<500?710:900});
   await page.clock.install();
   const {guide}=await startGuide(page,request);
   await guide.getByRole('button',{name:'Promijeni zvuk'}).click();
   await guide.getByLabel('Minute',{exact:true}).fill('0');
   await guide.getByLabel('Sekunde',{exact:true}).fill('10');
   await guide.getByRole('button',{name:'Pokreni odbrojavanje'}).click();
   const layout=()=>guide.evaluate(el=>{
     const select=['header','h3','.duration-fields','.countdown-readout','.timer-actions','footer'];
     return {scrollTop:el.scrollTop,full:el.scrollHeight,box:[el.getBoundingClientRect().top,el.getBoundingClientRect().height],controls:select.map(s=>{const r=el.querySelector(s)!.getBoundingClientRect();return [r.top,r.height]})};
   });
   await expect(guide.getByLabel('Minute',{exact:true})).toBeDisabled();
   await page.clock.fastForward(8000);
   const before=await layout();
   await page.clock.fastForward(3000);
   await expect(guide.locator('.timer-finished')).toBeVisible();
   expect(await layout()).toEqual(before);
   await expect(guide.getByLabel('Minute',{exact:true})).toBeEnabled();
   await expect(guide.getByRole('heading',{name:'Korak 1 od 2'})).toBeVisible();
 });
}
