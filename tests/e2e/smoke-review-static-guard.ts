import {test as base,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

export {expect};
const assets=JSON.parse(readFileSync('review/release-candidate.json','utf8')).candidateAssets as Record<string,string>;
export const test=base.extend<{verifiedStatic:void}>({
 verifiedStatic:[async({context,page,baseURL},use)=>{
   const origin=new URL(baseURL!).origin;
   const bad:string[]=[];
   await context.routeWebSocket('**/*',ws=>ws.close());
   await context.route('**/*',async r=>{
     const u=new URL(r.request().url()), name=u.pathname==='/'?'index.html':u.pathname.slice(1);
     if(u.origin!==origin || r.request().method()!=='GET' || u.search || !Object.hasOwn(assets,name))return r.abort();
     try{
       const reply=await r.fetch({maxRedirects:0,timeout:12000});
       const data=await reply.body(), digest=createHash('sha256').update(data).digest('hex');
       if(reply.status()!==200 || digest!==assets[name]){
         bad.push(name); return r.abort();
       }
       return r.fulfill({response:reply,body:data});
     }catch{
       bad.push(name); return r.abort();
     }
   });
   await page.route('**/api/**',r=>r.fulfill({status:503,json:{ok:false}}));
   await use();
   expect(bad).toEqual([]);
 },{auto:true}]
});

