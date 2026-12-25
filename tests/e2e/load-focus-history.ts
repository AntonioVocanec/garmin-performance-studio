import type {Page} from '@playwright/test'

// Cover the long archive and the partial chronic snapshot with dated local fixtures.
export async function mockLoadHistory(page:Page,origin:string,day:string,chronicDays:28|365){
  await page.route(/\/api\/analytics\/(training-log|garmin-load-ratio-history)\?/u,route=>{
    const req=route.request(),url=new URL(req.url()),date=url.searchParams.get('day')
    if(req.method()!=='GET'||url.origin!==origin||date!==day)return route.abort()
    const days=Array.from({length:365},(_,i)=>new Date(Date.parse(day)-(364-i)*86400000).toISOString().slice(0,10))
    if(url.pathname==='/api/analytics/garmin-load-ratio-history'){
      const observations=days.slice(-28).map((date,i)=>({date,ratio:1+i%9/100}))
      return route.fulfill({json:{ok:true,date,state:'cached',observations}})
    }
    const history=days.slice(-150).map((date,i)=>({date,acuteLoad:500+i%17}))
    const chronicObservations=days.slice(-chronicDays).map((date,i)=>({date,sourceDate:date,chronicLoad:350+i%14,
      source:'garmin-primary-chronic-load-v1',primaryDeviceVerified:true}))
    return route.fulfill({json:{ok:true,date,coverage:{},activities:[],history,chronicObservations}})
  })
}
