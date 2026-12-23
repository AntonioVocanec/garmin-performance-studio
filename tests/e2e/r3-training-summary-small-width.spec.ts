import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('320px Training Summary has no page overflow and its visually hidden details remain keyboard links',async({page,browserName})=>{
  const day='2026-12-23';
  await page.setViewportSize({width:320,height:844});
  await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
  await mockDashboardApi(page);
  await page.route('**/api/analytics/training-log?*',r=>r.fulfill({json:{
    ok:true,date:day,activities:[{id:'1001',date:day,startedAt:day+' 10:00:00',name:'Synthetic easy run',type:'running',isRun:true,isSauna:false,trainingLoad:12,distanceMeters:5000,durationSeconds:1800}],
    olderActivities:[],history:[],coverage:Object.fromEntries(Array.from({length:14},(_,i)=>[new Date(Date.parse(day+'T12:00Z')-i*86400000).toISOString().slice(0,10),true]))}}));
  await page.goto('/#training-load');
  const box=page.locator('#ps-summary');
  const volumes=box.getByRole('link',{name:/^Detalji: Pretr/});
  const load=box.getByRole('link',{name:/^Detalji: Optere/});
  await expect(volumes).toHaveCount(1);await expect(load).toHaveAttribute('href','#lf-panel-exercise');
  const sw=()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  await expect.poll(sw).toBe(0);
  // A native link is excluded by WebKit's default Tab key policy on this platform.
  // Compare with a plain visible native link to distinguish the platform from our CSS.
  const native=await page.evaluateHandle(()=>{const wrap=document.createElement('div');
    wrap.innerHTML='<button>before</button><a href="#r3-native-control">native</a><button>after</button>';
    document.body.append(wrap);wrap.querySelector('button')!.focus();return wrap;});
  await page.keyboard.press('Tab');
  const nativeIncluded=await native.evaluate(el=>document.activeElement===el.querySelector('a'));await native.evaluate(el=>el.remove());
  if(nativeIncluded){await volumes.focus();await page.keyboard.press('Tab');}
  else {expect(browserName).toBe('webkit');await load.focus();}
  await expect(load).toBeFocused();
  await expect.poll(()=>load.evaluate(e=>{const b=e.getBoundingClientRect();return b.width>1&&b.height>1&&getComputedStyle(e).clipPath==='none'})).toBe(true);
  await page.keyboard.press('Enter');await expect(page).toHaveURL(/#lf-panel-exercise$/);
});
