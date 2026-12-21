import {test, expect} from '@playwright/test';
import {dashboardPayload, mockDashboardApi} from './fixtures';

const day='2026-07-26';
const dates=['2026-07-20','2026-07-23',day];
const points=dates.map((date,i)=>({date,score:200+i*5}));

for(const width of [390,1366])for(const start of ['first','last'] as const){
  test('Running Economy navigates from a gap instead of its previous reading: '+width+' '+start,async({page})=>{
    await page.setViewportSize({width,height:844});
    await page.clock.setFixedTime(new Date(day+'T09:00:00Z'));
    const writes:string[]=[];
    page.on('request',r=>{if(!['GET','OPTIONS','HEAD'].includes(r.method()))writes.push(r.method());});
    await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));
    await mockDashboardApi(page);
    await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')||day)}));
    await page.route('**/api/garmin-profile**',r=>r.fulfill({json:{ok:true,data:{date:day,runningEconomy:{date:day,score:210,history:points}}}}));
    await page.goto('/#running-economy');
    const card=page.locator('#running-economy-root');
    const graph=card.getByRole('slider',{name:'Odaberi zapis na grafu',exact:true});
    const controls=card.locator('.controls'), previous=controls.getByRole('button',{name:'Prethodna točka'}),next=controls.getByRole('button',{name:'Sljedeća točka'}),latest=controls.getByRole('button',{name:'Zadnja procjena'});
    const selected=card.locator('.headline time');
    // Use actual keyboard traversal and a visible hit for this user path. Headless WebKit's
    // locator auto-scroll can retarget pointerup after programmatic focus; those historical
    // automation results are not evidence that the first sighted user click succeeded.
    async function toGraph(){
      for(let n=0;n<180;n++){
        const placement=await graph.evaluate(e=>{
          const active=document.activeElement;
          return active===e?'here':active && active!==document.body &&
            Boolean(e.compareDocumentPosition(active)&Node.DOCUMENT_POSITION_FOLLOWING)?'back':'forward';
        });
        if(placement==='here')return;
        await page.keyboard.press(placement==='back'?'Shift+Tab':'Tab');
      }
      throw Error('Chart not reached by natural keyboard traversal');
    }
    async function activate(control:typeof latest){
      await page.mouse.move(width*.48,360);
      for(let i=0;i<20;i++){
        const pos=await control.evaluate(e=>{
          const a=e.getBoundingClientRect(),c=document.querySelector('#app-content')!.getBoundingClientRect();
          const x=a.x+a.width/2,y=a.y+a.height/2;
          return {x,y,inHit:e.contains(document.elementFromPoint(x,y)),scroll:y-(c.y+c.height*.46)};
        });
        if(pos.inHit){
          await page.mouse.move(pos.x,pos.y);await page.mouse.down();await page.waitForTimeout(70);await page.mouse.up();return;
        }
        await page.mouse.wheel(0,pos.scroll||1);await page.waitForTimeout(90);
      }
      throw Error('Visible control not reached by wheel');
    }
    async function gap(){
      await toGraph();await expect(graph).toBeFocused();await page.keyboard.press(start==='first'?'Home':'End');
      await expect(selected).toHaveAttribute('datetime',start==='first'?dates[0]:day);
      await expect(start==='first'?previous:next).toBeDisabled();
      // Dates between points are selectable but are not measurements. Shift moves by day.
      for(let i=0;i<(start==='first'?2:4);i++)await page.keyboard.press(start==='first'?'Shift+ArrowRight':'Shift+ArrowLeft');
      await expect(selected).toHaveAttribute('datetime','2026-07-22');
      await expect(card.locator('.headline')).toContainText('Bez Garminove procjene');
      await expect(card.locator('.headline .measure')).toHaveCount(0);
      await expect(controls.locator('span')).toHaveText('Bez procjene');
      await expect(card.locator('.milestones [aria-pressed=true]')).toHaveCount(0);
      await expect(previous).toBeEnabled();await expect(next).toBeEnabled();await expect(latest).toBeEnabled();
    }
    await gap();await activate(previous);await expect(selected).toHaveAttribute('datetime',dates[0]);await expect(previous).toBeDisabled();
    await gap();await activate(next);await expect(selected).toHaveAttribute('datetime',dates[1]);await expect(controls.locator('span')).toHaveText('2 / 3');
    await gap();await activate(latest);await expect(selected).toHaveAttribute('datetime',day);await expect(next).toBeDisabled();await expect(latest).toBeDisabled();
    await expect(page.locator('#date')).toHaveValue(day);expect(writes).toEqual([]);
  });
}
