import type {Series} from '../analytics/RunRepeats.svelte';

export type Review={ok:boolean;activityId:string;day:string;sourceStatus:string;series?:Series|null};
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;

// Use the same verified active laps and ±5 s/km comparison as Run Analysis.
export function workSummary(review:Review,id:string,day:string){
  const series=review?.series,work=series?.work;
  if(!review?.ok||review.sourceStatus!=='ready'||review.activityId!==id||review.day!==day||
    !Array.isArray(work)||work.length<2||work.some((lap,i)=>lap?.number!==i+1||
    !positive(lap.meters)||!positive(lap.seconds)||!positive(lap.pace)))return null;
  let meters=0,seconds=0,hits=0,targets=0,planned=0;
  for(const lap of work){
    meters+=lap.meters;
    seconds+=lap.seconds;
    if(series?.planState==='ready'&&positive(lap.target)&&positive(lap.planned)){
      targets++;
      planned+=lap.meters*lap.target;
      if(Math.abs(lap.pace-lap.target)<=5)hits++;
    }
  }
  return {count:work.length,meters,pace:1000*seconds/meters,hits,targets,
    target:targets===work.length?planned/meters:null};
}
