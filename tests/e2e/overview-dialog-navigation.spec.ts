import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

const day='2025-03-23';
const overview=(p:Page)=>p.locator('#dashboard-tab-overview');
const lab=(p:Page)=>p.locator('#dashboard-tab-lab');
const menu=(p:Page)=>p.getByRole('button',{name:'Odjeljci Pregleda',exact:true});
async function start(p:Page,width:number){
  await p.setViewportSize({width,height:844});await p.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(p,{expandedOverview:true});
  await p.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(day)}));
  await p.goto('/#overview-today');await lab(p).click();await overview(p).click();
  await expect(overview(p)).toHaveAttribute('aria-selected','true');
}
async function back(p:Page){
  await p.goBack();await expect(lab(p)).toHaveAttribute('aria-selected','true');
  await expect(p.locator('dialog:modal')).toHaveCount(0);
  await lab(p).focus();await expect(lab(p)).toBeFocused();
  // Native mouse and keyboard interactions must reach the newly active foreground.
  await p.locator('#dashboard-tab-performance').click();await expect(p.locator('#dashboard-tab-performance')).toHaveAttribute('aria-selected','true');
}
async function preferences(p:Page){
  await menu(p).click();await p.locator('dialog:modal').getByRole('button',{name:'Prilagodi Pregled'}).click();
}
for(const width of [390,1366]){
 for(const mode of ['opened','pending-failure','pending-success'] as const){
  test('navigation releases journal without changing save intent: '+mode+' '+width,async({page})=>{
    await start(page,width);
    let writes=0,stored=false,release!:()=>void;
    const pending=new Promise<void>(r=>release=r);
    const record={date:day,notes:'synthetic journal',mood:null,fatigue:null,updatedAt:day+'T12:00:00Z'};
    await page.route('**/api/journal**',async r=>{
      if(r.request().method()==='GET')return r.fulfill({json:{ok:true,date:day,entry:stored?record:null}});
      writes++;await pending;
      if(mode==='pending-failure')return r.fulfill({status:422,json:{ok:false,error:'Synthetic validation failure.'}});
      stored=true;return r.fulfill({json:{ok:true,date:day,entry:record}});
    });
    const input=page.locator('#v1-note');await page.locator('#v1-write').click();await input.fill(record.notes);
    if(mode!=='opened'){await page.locator('#v1-save-entry').click();await expect.poll(()=>writes).toBe(1)}
    try{await back(page)}finally{release()}
    await expect(page.locator('#v1-entry [data-day-saving="true"]')).toHaveCount(0);
    await overview(page).click();await page.locator('#v1-write').click();await expect(input).toHaveValue(record.notes);
    expect(stored).toBe(mode==='pending-success');expect(writes).toBe(mode==='opened'?0:1);
    await page.keyboard.press('Escape');await expect(page.locator('dialog:modal')).toHaveCount(0);
  });
 }
 for(const sheet of ['week','day','menu','preferences','summary','goal','signal'] as const){
  test('Back dismisses only Overview-owned '+sheet+' '+width,async({page})=>{
    await start(page,width);let desired='';
    if(sheet==='summary')await page.locator('#v13-about').click();
    if(sheet==='goal')await page.locator('[data-goal="0"]').click();
    if(sheet==='signal')await page.locator('[data-health="hrv"]').first().click();
    if(sheet==='week')await page.locator('[data-wk-info]').click();
    if(sheet==='day')await page.locator('[data-wk-day]').first().click();
    if(sheet==='menu')await menu(page).click();
    if(sheet==='preferences'){
      await preferences(page);const control=page.locator('#v1-preferences [data-mode][aria-pressed=false]').first();
      desired=(await control.getAttribute('data-mode'))!;await control.click();
    }
    await expect(page.locator('dialog:modal')).toHaveCount(1);await back(page);
    await overview(page).click();await expect(page.locator('dialog:modal')).toHaveCount(0);
    if(sheet==='preferences'){await preferences(page);await expect(page.locator('#v1-preferences [data-mode="'+desired+'"]')).toHaveAttribute('aria-pressed','true')}
  });
 }
 for(const changed of [false,true]){
  test('detached RPE draft requires same activity and base: '+changed+' '+width,async({page})=>{
    await start(page,width);let revision=0,writes=0;
    await page.route('**/api/activities/123/rpe',async r=>{
      if(r.request().method()!=='GET')writes++;
      return r.fulfill({json:{ok:true,date:day,activityId:'123',entry:revision?{rpe:8,note:'other session'}:null}});
    });
    const open=()=>page.evaluate(d=>window.dispatchEvent(new CustomEvent('overview:rpe',{detail:{id:'123',date:d,name:'Synthetic activity'}})),day);
    await open();const note=page.locator('#v1-note');await note.fill('my effort');
    await back(page);revision=changed?1:0;await lab(page).click();await overview(page).click();await open();await expect(note).toHaveValue('my effort');
    if(changed){
      await expect(page.locator('#v1-save-entry')).toBeDisabled();
      // Back a second time must not convert the stale draft to an unconditional write.
      await back(page);await overview(page).click();await open();await expect(note).toHaveValue('my effort');await expect(page.locator('#v1-save-entry')).toBeDisabled();
      await page.getByRole('button',{name:/Odbaci ovu skicu/}).click();await expect(note).toHaveValue('other session');
    }
    await expect(page.locator('#v1-save-entry')).toBeEnabled();expect(writes).toBe(0);
  });
 }
}
for(const width of [390,1366])for(const mode of ['saved','clear','failure','foreign-ack','mismatched-value'] as const){
 test('RPE Back during ACK settles only the matching committed draft: '+mode+' '+width,async({page})=>{
  await start(page,width);
  let authoritative:{rpe:number;note:string}|null={rpe:1,note:'base'},writes=0,siblingWrites=0,release!:()=>void;
  const gate=new Promise<void>(r=>release=r);
  await page.route(/\/api\/activities\/(321|322)\/rpe$/,async route=>{
   const id=route.request().url().split('/').at(-2);
   if(id==='322'){
    if(route.request().method()!=='GET')siblingWrites++;
    return route.fulfill({json:{ok:true,date:day,activityId:id,entry:null}});
   }
   if(route.request().method()==='GET')return route.fulfill({json:{ok:true,date:day,activityId:id,entry:authoritative}});
   const body=route.request().postDataJSON();expect(body).toMatchObject({expectedRpe:1,expectedNote:'base',expectedDate:day});
   writes++;await gate;
   if(mode==='failure')return route.fulfill({status:422,json:{ok:false,error:'Synthetic validation failure.'}});
   const entry=body.rpe===null?null:{rpe:body.rpe,note:body.note.trim()};
   if(mode==='saved'||mode==='clear')authoritative=entry;
   return route.fulfill({json:{ok:true,date:day,activityId:mode==='foreign-ack'?'999':id,entry:mode==='mismatched-value'?{rpe:8,note:'other'}:entry}});
  });
  const open=(id:string)=>page.evaluate(([date,id])=>window.dispatchEvent(new CustomEvent('overview:rpe',{detail:{id,date,name:'Synthetic activity'}})),[day,id]);
  const note=page.locator('#v1-note'),rating=page.locator('#v1-rpe'),save=page.locator('#v1-save-entry');
  await open('322');await note.fill('sibling unsaved');await page.goBack();await expect(lab(page)).toHaveAttribute('aria-selected','true');await overview(page).click();
  await open('321');await expect(note).toHaveValue('base');await rating.selectOption({label:mode==='clear'?'Bez ocjene':'7 / 10'});await note.fill(mode==='clear'?'':'  acknowledged first  ');
  await page.evaluate(()=>window.addEventListener('overview:rpe-saved',()=>document.body.dataset.rpeAck='yes',{once:true}));
  await save.click();await expect.poll(()=>writes).toBe(1);
  try{await back(page)}finally{release()}
  await expect(page.locator('#v1-entry [data-day-saving="true"]')).toHaveCount(0);
  const success=mode==='saved'||mode==='clear';
  if(success)await expect(page.locator('body')).toHaveAttribute('data-rpe-ack','yes');
  else await expect(page.locator('body')).not.toHaveAttribute('data-rpe-ack','yes');
  if(mode!=='failure')authoritative={rpe:8,note:'latest peer'};
  await overview(page).click();await open('321');
  await expect(note).toHaveValue(success?'latest peer':'  acknowledged first  ');
  if(success||mode==='failure')await expect(save).toBeEnabled();else await expect(save).toBeDisabled();
  await page.keyboard.press('Escape');await open('322');await expect(note).toHaveValue('sibling unsaved');await expect(save).toBeEnabled();
  expect(writes).toBe(1);expect(siblingWrites).toBe(0);
 });
}
for(const width of [390,1366])for(const resolution of ['keep','discard'] as const){
 test('journal edited during conflict stays bound to original revision until explicit '+resolution+' '+width,async({page})=>{
  await start(page,width);
  const rec=(notes:string,updatedAt:string)=>({date:day,notes,mood:null,fatigue:null,updatedAt});
  const base=resolution==='keep'?null:rec('original saved','2025-03-23T09:00:00Z');
  let authoritative=base,writes=0;
  const beforeFirstConflict='my wording before conflict',afterFirst='amended while resolving',afterSecond='amended again';
  const after=(s:string)=>rec(s,'2025-03-23T'+(s==='peer newest'?'12':'11')+':00:00Z');
  await page.route('**/api/journal**',async r=>{
    const d=new URL(r.request().url()).searchParams.get('date');
    if(r.request().method()==='GET')return r.fulfill({json:{ok:true,date:d??day,entry:!d||d===day?authoritative:null}});
    writes++;const input=r.request().postDataJSON();expect(input.date).toBe(day);
    if(writes===1){expect(input.expectedUpdatedAt).toBe(base?.updatedAt??null);authoritative=after('peer prior');
      return r.fulfill({status:409,json:{detail:'Dnevnik je promijenjen.'}})}
    expect(resolution).toBe('keep');expect(input.expectedUpdatedAt).toBe(after('peer newest').updatedAt);expect(input.notes).toBe(afterSecond);
    authoritative=rec(input.notes,'2025-03-23T13:00:00Z');return r.fulfill({json:{ok:true,date:day,entry:authoritative}});
  });
  const note=page.locator('#v1-note'),save=page.locator('#v1-save-entry'),keep=page.getByRole('button',{name:/moje za provjeru/});
  const reopen=async()=>{await page.goBack();await expect(lab(page)).toHaveAttribute('aria-selected','true');await expect(page.locator('dialog:modal')).toHaveCount(0);await lab(page).focus();await expect(lab(page)).toBeFocused();await overview(page).click();await page.locator('#v1-write').click();await expect(note).toBeVisible()};
  await page.locator('#v1-write').click();await note.fill(beforeFirstConflict);await save.click();await expect(keep).toBeVisible();
  await note.fill(afterFirst);await reopen();await expect(note).toHaveValue(afterFirst);await expect(keep).toBeVisible();await expect(save).toBeDisabled();expect(writes).toBe(1);
  await reopen();await expect(note).toHaveValue(afterFirst);await expect(keep).toBeVisible();await expect(save).toBeDisabled();expect(writes).toBe(1);
  authoritative=after('peer newest');
  await note.fill(afterSecond);await reopen();await expect(note).toHaveValue(afterSecond);await expect(save).toBeDisabled();await expect(page.locator('#v1-entry')).toContainText('peer newest');expect(writes).toBe(1);
  if(resolution==='discard'){
    await page.getByRole('button',{name:/Odbaci ovu skicu/}).click();await expect(note).toHaveValue('peer newest');await expect(keep).toHaveCount(0);expect(writes).toBe(1);
  }else{
    await keep.click();await expect(save).toBeEnabled();await expect(note).toHaveValue(afterSecond);expect(writes).toBe(1);await save.click();await expect(page.locator('dialog:modal')).toHaveCount(0);expect(writes).toBe(2);expect(authoritative?.notes).toBe(afterSecond);
  }
 });
}

for(const width of [390,1366])for(const changedMood of [false,true])test('native Forward after rebase retires only an exactly reverted journal edit '+changedMood+' '+width,async({page})=>{
  await start(page,width);
  const rec=(notes:string,mood:number,updatedAt:string)=>({date:day,notes,mood,fatigue:null,updatedAt});
  let authority=rec('baseline',1,'2025-03-23T09:00:00Z'),writes=0;
  await page.route('**/api/journal**',async r=>{
    if(r.request().method()==='GET')return r.fulfill({json:{ok:true,date:day,entry:authority}});
    writes++;const input=r.request().postDataJSON();expect(input.expectedUpdatedAt).toBe('2025-03-23T09:00:00Z');
    authority=rec('peer accepted note',3,'2025-03-23T11:00:00Z');
    return r.fulfill({status:409,json:{detail:'Dnevnik je promijenjen.'}});
  });
  const note=page.locator('#v1-note'),keep=page.getByRole('button',{name:/moje za provjeru/}),save=page.locator('#v1-save-entry');
  await page.locator('#v1-write').click();await expect(note).toHaveValue('baseline');
  await note.fill('my first rejected wording');await save.click();await expect(keep).toBeVisible();await keep.click();
  await note.fill('peer accepted note');await page.locator('[data-mood="'+(changedMood?4:3)+'"]').click();
  await page.goBack();await expect(lab(page)).toHaveAttribute('aria-selected','true');await expect(page.locator('dialog:modal')).toHaveCount(0);
  authority=rec('peer newer revision',3,'2025-03-23T12:00:00Z');
  await page.goForward();await expect(overview(page)).toHaveAttribute('aria-selected','true');await page.locator('#v1-write').click();
  await expect(note).toHaveValue(changedMood?'peer accepted note':'peer newer revision');
  await expect(page.locator('[data-mood="'+(changedMood?4:3)+'"]')).toHaveAttribute('aria-pressed','true');
  if(changedMood){await expect(keep).toBeVisible();await expect(save).toBeDisabled()}else{await expect(keep).toHaveCount(0);await expect(save).toBeEnabled()}
  expect(writes).toBe(1);
});

for(const width of [390,1366])for(const intent of ['restored','different','fatigue-zero','explicit-session','cancel'] as const){
 test('ordinary journal navigation honors last edit without discarding explicitly saved draft: '+intent+' '+width,async({page})=>{
  await start(page,width);
  const original='Saved assessment.',temporary='Initial draft.',different='Different closing assessment.',declared='Draft explicitly kept.';
  let writes=0;await page.route('**/api/journal**',r=>{if(r.request().method()!=='GET')writes++;return r.fulfill({json:{ok:true,date:day,entry:{date:day,notes:original,mood:null,fatigue:null,updatedAt:day+'T12:00:00Z'}}})});
  const note=page.locator('#v1-note'),open=async()=>{await page.locator('#v1-write').click();await expect(note).toBeVisible()};
  const depart=async()=>{await page.goBack();await expect(lab(page)).toHaveAttribute('aria-selected','true');await expect(page.locator('dialog:modal')).toHaveCount(0);await page.goForward();await expect(overview(page)).toHaveAttribute('aria-selected','true');await open()};
  await open();await expect(note).toHaveValue(original);await note.fill(temporary);await depart();await expect(note).toHaveValue(temporary);
  if(intent==='explicit-session'||intent==='cancel'){
   await note.fill(declared);await page.getByRole('button',{name:/^Sa.uvaj skicu$/}).click();await expect(page.locator('#v1-entry [role="alert"]')).toContainText('sesiji');
  }
  await note.fill(intent==='different'?different:original);
  if(intent==='fatigue-zero')await page.getByRole('button',{name:/0.*Bez umora/}).click();
  if(intent==='cancel'){await page.getByRole('button',{name:'Odustani',exact:true}).click();await expect(page.locator('dialog:modal')).toHaveCount(0);await open()}else await depart();
  await expect(note).toHaveValue(intent==='explicit-session'||intent==='cancel'?declared:intent==='different'?different:original);
  await expect(page.locator('#v1-fatigue')).toHaveAttribute('aria-valuetext',intent==='fatigue-zero'?'0 od 10':'Bez odgovora');expect(writes).toBe(0);
 });
}
