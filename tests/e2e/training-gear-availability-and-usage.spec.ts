import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [390,1366])for(const kind of ['unknown','empty','usage','exact'])test('R59 durable gear '+kind+' '+width,async({page})=>{
 const day='2026-12-'+(kind==='unknown'?'19':kind==='empty'?'18':'17');
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00Z'));await mockDashboardApi(page);
 const empty=kind==='empty'||kind==='unknown',available=kind!=='unknown';
 const item=(name:string,fields:Record<string,number>)=>({name,status:'active',type:'SHOES',...fields});
 const items=empty?[]:[
  item('Distance threshold only',{maximumDistanceKm:800}),item('Duration usage only',{usedDurationSeconds:5400}),
  item('Duration threshold only',{maximumDurationSeconds:7200}),item('Exact threshold',{totalDistanceKm:800,maximumDistanceKm:800,remainingDistanceKm:0,usagePercent:100}),
  item('Beyond threshold',{totalDistanceKm:802,maximumDistanceKm:800,remainingDistanceKm:0,usagePercent:100.25}),item('No fields',{}),
  item('Under threshold',{totalDistanceKm:400,maximumDistanceKm:800,remainingDistanceKm:400,usagePercent:50}),item('Recorded zero duration',{usedDurationSeconds:0}),
  item('Duration with distance limit',{usedDurationSeconds:3600,maximumDistanceKm:800}),item('Duration measured and limit',{usedDurationSeconds:1200,maximumDurationSeconds:3600,remainingDurationSeconds:2400,usagePercent:100/3})];
 if(!empty)items.push(item('Short duration',{usedDurationSeconds:27}),item('Short time threshold',{maximumDurationSeconds:45}),item('Small distance limit',{maximumDistanceKm:.04}));
 const payload={ok:true,partial:!available,message:null,data:{date:day,gear:{available,items,activeCount:items.length,retiredCount:0,count:items.length},
  racePredictions:{date:day,predictions:[{label:'5K',timeSeconds:1320}]},personalRecords:[],ecg:{readings:[]}}};
 await page.route('**/api/garmin-profile**',r=>r.fulfill({json:payload}));
 await page.goto('/#gear-overview');
 const summary=page.locator('#gear-inventory-summary'),active=page.locator('#gear-active-list');
 const card=(s:string)=>active.locator('.gear-card').filter({has:page.getByRole('heading',{name:s,exact:true})});
 const note=(s:string)=>card(s).locator('.gear-card-note');
 if(kind==='unknown'||kind==='empty'){
   expect(payload.ok).toBe(true);expect(payload.data.gear.available).toBe(kind==='empty');
   await expect(page.locator('#race-predictions-grid')).toContainText('5K'); // other profile components still populate
   if(kind==='unknown'){
     await expect(active).not.toContainText('Nema aktivne opreme');await expect(active).toContainText(/nije dostup|nisu dostup/i);await expect(page.locator('#gear-tabs')).toBeHidden();
   }else{await expect(active).toContainText('Nema aktivne opreme');await expect(page.locator('#gear-active-count')).toHaveText('0');await expect(summary).not.toContainText(/nije dostup/i);}
 }else{
   await expect(page.locator('#gear-active-count')).toHaveText('13'); await expect(summary).toContainText('2 na ili iznad praga');
   await expect(note('No fields')).toContainText('Prag nije zadan');await expect(note('Under threshold')).toContainText(/400 km/);
   if(kind==='usage'){
     await expect(note('Distance threshold only')).toContainText(/800 km/);await expect(note('Duration threshold only')).toContainText(/2 h 00 min/);
     await expect(card('Duration usage only').locator('.gear-wear-meta')).toContainText(/1 h 30 min/);await expect(note('Duration usage only')).toContainText('Prag nije zadan');
     await expect(card('Recorded zero duration').locator('.gear-wear-meta')).toContainText(/0 min/);
     await expect(card('Duration with distance limit').locator('.gear-wear-meta')).toContainText(/1 h 00 min/);await expect(note('Duration with distance limit')).toContainText('800 km');
     await expect(card('Short duration').locator('.gear-wear-meta')).toContainText('00:00:27');await expect(note('Short time threshold')).toContainText('00:00:45');await expect(note('Small distance limit')).toContainText('0,04 km');
     await expect(note('Duration measured and limit')).toContainText(/Preostalo 40 min/);
   }else{ await expect(note('Exact threshold')).not.toContainText(/premašen za 0 km/i);await expect(note('Exact threshold')).toContainText(/dosegnut/i);await expect(note('Beyond threshold')).toContainText(/premašen za 2 km/i); }
 }
});
for(const width of [390,1366])test('R59 durable gear threshold boundary '+width,async({page})=>{
 const day='2026-12-16';await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00Z'));await mockDashboardApi(page);
 const values=[['Just below threshold',799.98,0.02,99.9975],['Exactly at threshold',800,0,100],['Just beyond threshold',800.02,0,100.0025]];
 const items=values.map(([name,totalDistanceKm,remainingDistanceKm,usagePercent])=>({name,totalDistanceKm,remainingDistanceKm,usagePercent,maximumDistanceKm:800,status:'active',type:'SHOES'}));
 const payload={ok:true,data:{date:day,gear:{available:true,items,activeCount:3,retiredCount:0,count:3},racePredictions:{predictions:[]},personalRecords:[],ecg:{readings:[]}}};
 await page.route('**/api/garmin-profile**',r=>r.fulfill({json:payload}));await page.goto('/#gear-overview');
 const list=page.locator('#gear-active-list'),card=(s:string)=>list.locator('.gear-card').filter({has:page.getByRole('heading',{name:s,exact:true})});
 const low=card('Just below threshold'),high=card('Just beyond threshold'),exact=card('Exactly at threshold');
 await expect(page.locator('#gear-inventory-summary')).toContainText('2 na ili iznad praga');
 await expect(low.locator('.gear-card-note')).toContainText('Preostalo do praga 0,02 km');await expect(high.locator('.gear-card-note')).toContainText('0,02 km');await expect(exact.locator('.gear-card-note')).toContainText('Prag je dosegnut');
 await expect(low.locator('.gear-card-top > .badge')).toHaveText('<100%');await expect(high.locator('.gear-card-top > .badge')).toHaveText('>100%');await expect(exact.locator('.gear-card-top > .badge')).toHaveText('100%');
 await expect(low.locator('.gear-wear-meta b')).toContainText('799,98 / 800 km');await expect(high.locator('.gear-wear-meta b')).toContainText('800,02 / 800 km');
});


for(const width of [320,390,1366])test('Garmin gear status groups, retirement date and search '+width,async({page})=>{
 const day='2026-12-25';await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00Z'));await mockDashboardApi(page);
 const items=[{name:'Active above threshold',status:'ACTIVE',usagePercent:110,totalDistanceKm:880,maximumDistanceKm:800,type:'SHOES'},
 {name:'Retired with date',status:'RETIRED',retiredDate:'2026-12-23',type:'SHOES'}, {name:'Retired without date',status:'retired',type:'BIKE'},
 {name:'Unknown status item',status:'unknown',type:'OTHER'}];
 const payload={ok:true,data:{date:day,gear:{available:true,items,activeCount:1,retiredCount:3,count:4},racePredictions:{predictions:[]},personalRecords:[],ecg:{readings:[]}}};
 await page.route('**/api/garmin-profile**',r=>r.fulfill({json:payload}));await page.goto('/#gear-overview');
 const active=page.locator('#gear-active-list'),retired=page.locator('#gear-retired-list'),unknown=page.locator('#gear-unknown-list');
 await expect(page.getByRole('heading',{name:'Aktivna oprema',exact:true})).toBeVisible();await expect(retired).toBeHidden();
 const tab=page.getByRole('tab',{name:'Umirovljena oprema'});
 await page.getByRole('tab',{name:'Aktivna oprema'}).press('ArrowRight');
 await expect(tab).toBeFocused();
 await expect(tab).toHaveAttribute('aria-selected','true');
 await expect(page.getByRole('heading',{name:'Umirovljena oprema',exact:true})).toBeVisible();
 await expect(active).toBeHidden();
 await expect(unknown).toBeHidden();
 const tops=await page.locator('#gear-tabs [role=tab]:visible').evaluateAll(tabs=>tabs.map(t=>t.getBoundingClientRect().top));
 expect(tops).toHaveLength(3);
 expect(Math.max(...tops)-Math.min(...tops)).toBeLessThan(1);
 await tab.press('End');
 await expect(unknown).toBeVisible();
 await page.getByRole('tab',{name:'Nepoznat status'}).press('Home');
 await expect(active).toBeVisible();
 await tab.click();
 await expect(retired).toBeVisible();
 await expect(active.locator('.gear-card')).toHaveCount(1);await expect(retired.locator('.gear-card')).toHaveCount(2);await expect(unknown.locator('.gear-card')).toHaveCount(1);
 await expect(page.locator('#gear-retired-count')).toHaveText('2');await expect(page.locator('#gear-inventory-summary')).toContainText('1 na ili iznad praga');
 await expect(retired.locator('.gear-card').filter({hasText:'Retired with date'}).locator('.gear-card-tags')).toContainText(/Umirovljena.*23/);
 await expect(retired.locator('.gear-card').filter({hasText:'Retired without date'}).locator('.gear-card-tags')).toHaveCount(0);
 await page.getByRole('tab',{name:'Aktivna oprema'}).click();
 await page.getByRole('searchbox',{name:'Pronađi opremu'}).fill('Retired without date');
 await expect(retired.getByRole('heading',{name:'Retired without date'})).toBeVisible();await expect(active.getByRole('heading',{name:'Active above threshold',includeHidden:true})).toBeHidden();await expect(page.locator('#ps-gear [role=status]')).toHaveText('Pronađeno 1');
});
