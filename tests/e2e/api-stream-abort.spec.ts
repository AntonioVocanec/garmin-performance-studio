import { test, expect } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import ts from 'typescript';

// Run the real Fetch and streamed body in the browser, on a private-free fixture
// origin. The owner cancels after headers: this is not a request rejected by fetch.
test('an aborted response stream after headers keeps its owner cancellation',async({page})=>{
  const modules=new Map<string,string>();
  for (const name of ['api','dailyNutritionCache','toolFreshness']){
    const source=fs.readFileSync('frontend/src/lib/'+name+'.ts','utf8');
    modules.set('/'+name,ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
  }
  const methods:string[]=[];
  const srv=http.createServer((req,res)=>{
    const u=(req.url||'').split('?')[0];
    if(u==='/hold'){
      methods.push(req.method!);res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      res.write('{"ok":'); // Deliberately incomplete until the browser's own cancellation.
    } else if (modules.has(u)) {res.writeHead(200,{'content-type':'text/javascript'});res.end(modules.get(u));}
    else {res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><title>Synthetic fixture</title>');}
  });
  await new Promise<void>((ok,fail)=>{srv.once('error',fail);srv.listen(0,'127.0.0.1',()=>ok())});
  try {
    await page.goto('http://127.0.0.1:'+((srv.address() as any).port)+'/');
    const actual=await page.evaluate(async () => {
      const moduleUrl='/api';const {requestJson}=await import(moduleUrl);
      const real=window.fetch.bind(window);const results:string[]=[];
      try {
        for(const method of ['GET','POST']) {
          const owner=new AbortController();let headers!:()=>void;
          const ready=new Promise<void>(ok=>{headers=ok});
          window.fetch=async(...args)=>{const response=await real(...args);headers();return response};
          const result=requestJson('/hold',{method,signal:owner.signal}).then(()=>'unexpected-success',(e:Error)=>e.name);
          await ready;await new Promise(ok=>setTimeout(ok,0));owner.abort();results.push(await result);
        }
      } finally {window.fetch=real}
      return results;
    });
    expect(methods).toEqual(['GET','POST']);expect(actual).toEqual(['AbortError','AbortError']);
  } finally {srv.closeAllConnections();await new Promise<void>(ok=>srv.close(()=>ok()))}
});
