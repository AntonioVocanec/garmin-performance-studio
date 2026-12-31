import {test as base,expect} from '@playwright/test';
export {expect};
// These tests may run only against a static loopback build. No page reads an
// unmocked API, follows external navigation, or opens a production websocket.
export const test=base.extend<{vo2NetworkGuard:void}>({serviceWorkers:'block',vo2NetworkGuard:[async({context,page,baseURL},use)=>{
  const origin=new URL(baseURL!);
  if(!['127.0.0.1','localhost'].includes(origin.hostname)||['','80','443','8787','5173'].includes(origin.port))throw Error('Use an isolated static build');
  await context.routeWebSocket('**/*',ws=>ws.close());
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    return url.origin===origin.origin&&route.request().method()==='GET'&&!url.pathname.startsWith('/api/')
      ?route.continue():route.abort();
  });
  await page.route('**/api/**',route=>route.fulfill({status:503,json:{ok:false}}));
  await use();
},{auto:true}]});
