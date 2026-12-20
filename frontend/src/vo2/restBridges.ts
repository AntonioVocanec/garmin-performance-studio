import type { RestEvidence } from '../economy/restTrend';

// This labels an existing edge, never inserts a day or measurement.
export function confirmedRestBridge(
  days:ReadonlyArray<{date:string}>, from:number, to:number,
  windowEnd:string, today:string, proof:RestEvidence|null
):boolean {
  if(proof?.day!==windowEnd || from<0 || to>=days.length || to-from<=1)return false;
  for(let i=from+1;i<to;i++){
    const date=days[i].date;
    if(date>=today || !proof.complete.has(date) || proof.train.has(date) || proof.uncertainRunDates.has(date))return false;
  }
  return true;
}
