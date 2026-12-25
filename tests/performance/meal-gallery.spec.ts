import fs from 'node:fs';
import {test,expect} from '@playwright/test';
import {mockDashboardApi} from '../e2e/fixtures';

test('gallery opening and image transfer',async({browser,baseURL,request})=>{
  test.setTimeout(240000);
  const old=process.env.BENCH_VERSION==='before-photo';
  const date='2033-06-05',endpoint='/api/nutrition/meal-photos/'+date+'/breakfast';
  const seed=await browser.newPage();
  const data=await seed.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=900;canvas.height=600;
    const c=canvas.getContext('2d')!,im=c.createImageData(900,600);
    let random=7;for(let i=0;i<im.data.length;i+=4){random=(1664525*random+1013904223)>>>0;im.data.set([random&255,random>>>8&255,random>>>16&255,255],i)}
    c.putImageData(im,0,0);return canvas.toDataURL('image/jpeg',.72).split(',')[1];
  });
  await seed.close();
  expect((await request.put(endpoint,{headers:{'Content-Type':'image/jpeg'},data:Buffer.from(data,'base64')})).ok()).toBe(true);
  for(const width of [390,1440])for(let n=0;n<20;n++){
    const page=await browser.newPage({baseURL,viewport:{width,height:820}});
    try{
      await mockDashboardApi(page);await page.goto('/#nutrition-overview');
      await page.locator('#date').fill(date);
      const thumb=page.locator('.meal-thumbnail').first();
      await thumb.scrollIntoViewIfNeeded();
      await thumb.locator('img').evaluate((img:HTMLImageElement)=>img.decode());
      const transferred=()=>page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/nutrition/meal-photos/')).reduce((n,r)=>n+(r as PerformanceResourceTiming).encodedBodySize,0));
      const diaryImageBytes=await transferred();
      const start=performance.now();await thumb.dispatchEvent('click');
      await page.locator('dialog[open]').getByRole('img').evaluate((img:HTMLImageElement)=>img.decode());
      const galleryMs=performance.now()-start;
      await page.keyboard.press('Escape');
      let menuMs=null;
      if(!old){
        const more=page.getByRole('button',{name:'Radnje obroka · Doručak'});
        const started=performance.now();await more.dispatchEvent('click');
        await page.getByRole('button',{name:'Pregledaj fotografije',exact:true}).waitFor();menuMs=performance.now()-started;
      }
      fs.appendFileSync('tmp/'+process.env.BENCH_VERSION+'.jsonl',JSON.stringify({width,n,diaryImageBytes,galleryMs,menuMs,allImageBytes:await transferred()})+'\n');
    }finally{await page.close()}
  }
});
