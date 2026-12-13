import {fmt} from './day';
import {exactDuration} from './trainingV1';
import type {OverviewPlan} from '../lib/overviewTraining';

type Repeat = { index:number; active:string; rest:string };
export type Phase = {
  instruction:string; start:number; end:number; meters:number;
  fraction:number; explanation:string; repeats:Repeat[]; paced:boolean;
};

const length=(value:string,unit:string)=>Math.round(Number(value.replace(',','.'))*(unit.toLowerCase()==='km'?1000:1));
export const section=(start:number,end:number)=>fmt(start/1000,'',3)+'–'+fmt(end/1000,' km',3);

function paceText(instruction:string,meters:number){
  const pace=instruction.match(/\bat\s+(\d{1,2}):([0-5]\d)\s*\/\s*km\b/i);
  if(!pace)return '';
  const seconds=Number(pace[1])*60+Number(pace[2]);
  return seconds>0?'Ciljani tempo '+pace[1]+':'+pace[2]+'/km · '+exactDuration(meters*seconds/1000):'';
}

/** Parse only distance blocks whose combined distance exactly matches the published total.
 * Unsupported formats still display every original instruction. */
export function distancePhases(run:OverviewPlan):Phase[] {
  if(!run.km||!run.steps.length)return [];
  const total=Math.round(run.km*1000);
  const rows=run.steps.flatMap(step=>step.split(/\s+(?=\d+\s*[×x]\s*\(?\s*\d+(?:[.,]\d+)?\s*(?:km|m)\b)/i));
  let start=0;
  const phases:Phase[]=[];
  for(const instruction of rows){
    const repeat=instruction.match(/^(\d{1,2})\s*[x×]\s*\(?\s*(\d+(?:[.,]\d+)?)\s*(km|m)\b([^+()]*)\+\s*(\d+(?:[.,]\d+)?)\s*(km|m)\b([^+()]*)\)?$/i);
    const single=instruction.match(/^(\d+(?:[.,]\d+)?)\s*(km|m)\b/i);
    const repeats:Repeat[]=[];
    let meters=0;
    let explanation='';
    let paced=false;
    if (repeat) {
      const count=Number(repeat[1]);
      const distance=length(repeat[2],repeat[3]);
      const rest=length(repeat[5],repeat[6]);
      if(!distance||!rest||!count)return [];
      meters=count*(distance+rest);
      const pace=paceText(repeat[4],distance);
      explanation=count+' ponavljanja · '+distance+' m + '+rest+' m'+(pace?' · '+pace:'');
      for(let index=0;index<count;index++){
        const from=start+index*(distance+rest);
        repeats.push({index:index+1,active:section(from,from+distance),rest:section(from+distance,from+distance+rest)});
      }
    } else if (single) {
      meters=length(single[1],single[2]);
      if (/\+|[×x]\s*\d|\b(?:repeat|reps|sets)\b/i.test(instruction))return [];
      explanation=paceText(instruction,meters);
      paced=!!explanation;
      if(!paced)explanation=/warm[\s-]?up/i.test(instruction)?'Zagrijavanje':
        /cool[\s-]?down/i.test(instruction)?'Rastrčavanje':
        /conversational|easy pace/i.test(instruction)?'Lagano trčanje · tempo po osjećaju':'';
    }
    if(!meters||meters>total-start)return [];
    phases.push({instruction,meters,start,end:start+meters,fraction:meters/total,explanation, repeats, paced});
    start+=meters;
  }
  return start===total?phases:[];
}
