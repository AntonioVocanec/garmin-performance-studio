import {test, expect, type Page, type Route} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block', reducedMotion:'reduce', hasTouch:true});
const day='2026-12-26';
const best={id:'831',date:'2024-10-12',name:'Jesenska utrka',type:'running',value:1255,source:'garmin',current:true};
const recent={id:'942',date:'2026-12-20',name:'Tempo uz rijeku',type:'track_running',value:1298,source:'fit',current:false};
const five={ok:true,end:day,typeId:3,meters:5000,rows:[
  best,recent,
  {...best,id:'832',name:'Drugo trčanje istog dana',value:1310,source:'km',current:false},
  {...best,id:'707',name:'Samo Garminov zapis',date:'2023-08-01',value:1380,type:null,current:false},
]};
const longest={ok:true,end:day,typeId:7,meters:null,rows:[
  {...recent,id:'818',name:'Dugi krug kroz park',value:24850,source:'garmin',current:true},
  {...recent,id:'816',name:'Dužina uz jezero',value:22150,source:'distance'},
]};
const personalRecords=[
  {typeId:1,label:'Najbrži 1 km',timeSeconds:242,date:day,activityId:'954',activityName:'Kratki intervali'},
  {typeId:2,label:'Najbrža milja',timeSeconds:403,date:recent.date,activityId:recent.id,activityName:recent.name},
  {typeId:3,label:'Najbržih 5 km',timeSeconds:best.value,date:best.date,activityId:best.id,activityName:best.name},
  {typeId:4,label:'Najbržih 10 km',timeSeconds:2649,date:'2026-04-04',activityId:'905',activityName:'Gradska desetka'},
  {typeId:5,label:'Najbrži polumaraton',timeSeconds:6103,date:'2026-05-01',activityId:'912',activityName:'Proljetni polumaraton'},
  {typeId:7,label:'Najdulje trčanje',distanceKm:24.85,date:recent.date,activityId:'818',activityName:'Dugi krug kroz park'},
];

async function openRecords(page:Page,width:number){
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(day+'T11:00Z'));
  await mockDashboardApi(page);
  await page.route('**/api/garmin-profile**',route=>route.fulfill({json:{ok:true,data:{
    date:day,gear:{items:[]},racePredictions:{predictions:[]},ecg:{readings:[]},personalRecords,
  }}}));
  await page.goto('/#garmin-performance-profile');
  const grid=page.locator('#personal-records-grid');
  await expect(grid.locator('button[data-record]')).toHaveCount(6);
  const card=grid.locator('button[data-record="3"]');
  await expect(card).toContainText('20:55');
  return {card,grid,history:page.locator('#record-history')};
}

for(const width of [390,1366])test('Record history opens on demand and transfers the exact archived run '+width,async({page})=>{
  const reads:string[][]=[];
  await page.route('**/api/analytics/run-records?**',route=>{
    const q=new URL(route.request().url()).searchParams;
    reads.push([route.request().method(),q.get('typeId')!,q.get('end')!]);
    return route.fulfill({json:five});
  });
  const {card,history}=await openRecords(page,width);
  expect(reads).toEqual([]);
  if(width===390)await card.tap();
  else {
    // Let WebKit finish the initial fragment navigation before sending keyboard input.
    await page.waitForLoadState('networkidle');
    await card.focus();
    await expect(card).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(history).toContainText('Samo Garminov zapis');
  expect(reads).toEqual([['GET','3',day]]);
  const links=history.getByRole('link',{name:/Usporedi/});
  await expect(links).toHaveCount(3);
  await expect(history).toContainText('21:38');
  await expect(history.locator('li').nth(1)).toContainText('+43 s');
  await expect(history.locator('li').nth(1)).toContainText('4:20/km');
  await expect(history.locator('li').nth(3)).toContainText('Usporedba nije dostupna');
  await expect(history.locator('#record-trend canvas').first()).toBeVisible();
  await page.evaluate(async()=>{
    window.dispatchEvent(new Event('dashboard:content-updated'));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  await expect(history.getByRole('button',{name:'Najnoviji'})).toBeInViewport();
  expect(await history.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await history.getByRole('button',{name:'Najnoviji'}).click();
  await expect(history).toContainText(/Tempo uz rijeku[\s\S]*Jesenska utrka/);
  await history.getByRole('button',{name:'Najbolji'}).click();
  await expect(history).toContainText(/Jesenska utrka[\s\S]*Tempo uz rijeku/);

  await history.locator('#record-trend').press('Home');
  await history.locator('#record-trend').press('Enter');
  await expect(history.locator('li').last()).toBeFocused();
  await expect(page.locator('#date')).toHaveValue(day);
  const requests:string[][]=[];
  await page.route('**/api/analytics/activities?**',route=>{
    const q=new URL(route.request().url()).searchParams;
    requests.push([q.get('reference')!,q.get('end')!]);
    const items=[five.rows[2],best,recent].filter(row=>row.date<=q.get('end')!).map(row=>({...row,distanceMeters:7800,paceSecondsPerKm:280,avgHeartRate:150}));
    return route.fulfill({json:{ok:true,items,total:items.length,suggestions:[]}});
  });
  await links.first().press('Enter');
  await expect(page).toHaveURL(/#running-comparison$/);
  await expect(page.locator('#compare-run-831')).toBeChecked();
  await expect(page.locator('#compare-run-832')).not.toBeChecked();
  expect(requests).toEqual([[best.id,best.date]]);
  await page.route('**/api/analytics/running-comparison',route=>{
    expect(route.request().postDataJSON().activityIds).toEqual([best.id,'832']);
    return route.fulfill({json:{ok:true,runs:[best,five.rows[2]].map(r=>({...r,trace:[]})),routeStatus:'',warnings:[]}});
  });
  const comparison=page.locator('#running-comparison');
  await comparison.locator('#compare-run-832').check();
  await comparison.getByRole('button',{name:'Usporedi trčanja',exact:true}).click();
  await expect(comparison.locator('.summary-table')).toContainText('Tempo');
  await expect(page.locator('#date')).toHaveValue(day);
  await page.locator('#running-comparison').getByRole('link',{name:/rekorde/i}).click();
  await expect(page).toHaveURL(/#garmin-performance-profile$/);
  await expect(history).toBeVisible();
  await expect(history).toContainText(recent.name);
  await expect(history).toBeInViewport();
  await history.getByRole('link',{name:/Usporedi/}).nth(1).click();
  await expect.poll(()=>requests.at(-1)).toEqual([recent.id,recent.date]);
  await expect(page.locator('#compare-run-942')).toBeChecked();
  await expect(page.locator('#compare-run-831')).not.toBeChecked();
});

test('Retry a failed history read and ignore its late result after switching distances',async({page})=>{
  let attempts=0;
  let delayed:Route|undefined;
  await page.route('**/api/analytics/run-records?**',route=>{
    const type=new URL(route.request().url()).searchParams.get('typeId');
    if(type==='7')return route.fulfill({json:longest});
    if(++attempts===1)return route.fulfill({status:503,json:{ok:false}});
    delayed=route;
  });
  const {card,grid,history}=await openRecords(page,390);
  await card.click();
  await history.getByRole('button',{name:'Pokušaj ponovno'}).click();
  await expect.poll(()=>attempts).toBe(2);
  await grid.locator('button[data-record="7"]').click();
  await expect(history).toContainText('Dužina uz jezero');
  await delayed!.fulfill({json:five});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect(history).toContainText('22,15');
  await expect(history).toContainText('−2.700 m');
  await expect(history).not.toContainText('Samo Garminov zapis');
});

test('Small screen shows every run and separates missing results from errors',async({page})=>{
  const rows=Array.from({length:12},(_,i)=>({...recent,id:String(1000+i),value:1298+i,name:'Trčanje '+(i+1)}));
  await page.route('**/api/analytics/run-records?**',route=>{
    const typeId=Number(new URL(route.request().url()).searchParams.get('typeId'));
    return route.fulfill({json:{...five,typeId,meters:typeId===6?42195:5000,rows:typeId===6?[]:rows}});
  });
  const {card,grid,history}=await openRecords(page,320);
  expect(await grid.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await card.click();
  await expect(history.locator('li')).toHaveCount(10);
  await history.getByRole('button',{name:/Prikaži još/}).click();
  await expect(history.locator('li')).toHaveCount(12);
  await expect(history.locator('#record-trend')).toHaveCount(0);
  expect(await history.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await page.locator('#run-records-root [data-record="6"]').click();
  await expect(history).toContainText('nema dovoljno podataka');
  await expect(history.getByRole('link')).toHaveCount(0);
  await history.getByRole('button',{name:'Zatvori povijest'}).click();
  await expect(history).toHaveCount(0);
  await expect(page.locator('#run-records-root [data-record="6"]')).toBeFocused();
});
