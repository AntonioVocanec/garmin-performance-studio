import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

test('slow full image keeps thumbnail, geometry and local retry',async({page,request,browserName})=>{
  const day=browserName==='firefox'?'2033-12-17':'2033-12-18';
  const base='/api/nutrition/meal-photos/', endpoint=base+day+'/lunch';
  const jpg=Buffer.from(await page.evaluate(()=>document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]),'base64');
  const ids:string[]=[];
  try {
    for(let i=0;i<2;i++){
      const res=await request.post(endpoint,{data:jpg,headers:{'Content-Type':'image/jpeg','Idempotency-Key':crypto.randomUUID()}});
      expect(res.ok()).toBe(true);ids.push((await res.json()).data.photoId);
    }
    await mockDashboardApi(page);await page.setViewportSize({width:390,height:844});
    await page.goto('/#nutrition-overview');await page.locator('#date').fill(day);
    const thumbs=page.locator('.meal-thumbnail');
    await expect(thumbs).toHaveCount(2);
    let release!:()=>void;
    const wait=new Promise<void>(r=>release=r);
    const full:string[]=[];
    await page.route('**/meal-photos/*',async r=>{
      const u=new URL(r.request().url());if(u.search)return r.continue();
      full.push(u.pathname);if(full.length===1){await wait;return r.abort('failed')}return r.continue();
    });
    try {
      await thumbs.first().click();
      const dlg=page.getByRole('dialog',{name:'Fotografije · Ručak'});
      const preview=dlg.locator('img[src*="thumb=true"]');
      await expect(preview).toBeVisible({timeout:3000});await preview.evaluate((img:HTMLImageElement)=>img.decode());
      const nav=dlg.getByRole('button',{name:'Sljedeća fotografija'});const pos=await nav.boundingBox();
      expect(full).toEqual([base+ids[0]]);
      release();
      await dlg.getByRole('button',{name:'Pokušaj ponovno'}).click();
      await expect(dlg.getByRole('img')).toHaveCSS('opacity','1');
      expect(await nav.boundingBox()).toEqual(pos);
      expect(full).toEqual([base+ids[0],base+ids[0]]);
      await nav.click();await expect(dlg.getByRole('img')).toHaveAttribute('src',base+ids[1]);
    }finally{release()}
  }finally{
    for(const id of ids)await request.delete(endpoint+'/'+id,{headers:{'Idempotency-Key':crypto.randomUUID()}});
  }
});

test('private gallery validators follow the image variant, replacement and deletion',async({page,request,browserName})=>{
  const base='/api/nutrition/meal-photos/';
  const endpoint=base+(browserName==='firefox'?'2033-12-19':'2033-12-20')+'/lunch';
  const jpeg=Buffer.from(await page.evaluate(()=>document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]),'base64');
  const ids:string[]=[];
  async function save(url:string) {
    const response=await request.post(url,{data:jpeg,headers:{'Content-Type':'image/jpeg','Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok()).toBe(true);
    const id=(await response.json()).data.photoId;
    ids.push(id);return id;
  }
  try {
    const id=await save(endpoint);
    const full=await request.get(base+id);
    const thumb=await request.get(base+id+'?thumb=true');
    expect(full.headers()['cache-control']).toBe('private, no-cache');
    const tag=full.headers().etag;
    expect(tag).toBeTruthy();expect(tag).not.toBe(thumb.headers().etag);
    const conditional=(url:string,validator:string)=>request.get(url,{headers:{'If-None-Match':validator}});
    const fresh=await conditional(base+id,'"other", '+tag.replace('W/',''));
    expect(fresh.status()).toBe(304);expect((await fresh.body()).length).toBe(0);
    expect((await conditional(base+id+'?thumb=true',tag)).status()).toBe(200);
    expect((await conditional(base+id+'?thumb=true',thumb.headers().etag)).status()).toBe(304);
    const next=await save(endpoint+'?replace='+id);
    const gone=await conditional(base+id,tag);
    expect(gone.status()).toBe(404);expect(gone.headers()['cache-control']).toContain('no-store');
    expect((await conditional(base+next,tag)).status()).toBe(200);
    expect((await request.delete(endpoint+'/'+next,{headers:{'Idempotency-Key':crypto.randomUUID()}})).ok()).toBe(true);
    expect((await conditional(base+next,'*')).status()).toBe(404);
  }finally{
    for(const id of ids)await request.delete(endpoint+'/'+id,{headers:{'Idempotency-Key':crypto.randomUUID()}});
  }
});
