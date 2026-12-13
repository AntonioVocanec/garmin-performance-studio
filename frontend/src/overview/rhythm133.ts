import {saved,persist} from './vault132';

export const period={first:'2026-12-14',last:'2026-12-20'};
export const reasons={
  wake:'Nakon buđenja · potvrđeno buđenje u jutarnjem prozoru',
  before:'Prije treninga · približava se potvrđeni termin',
  between:'Između treninga · poznat je sljedeći termin',
  after:'Nakon treninga · nedavno završena aktivnost',
  evening:'Večer · prošao je početak večernjeg prikaza',
  rest:'Dan odmora · raspored je potpun i nema treninga',
  day:'Tijekom dana · nema posebne najave'
};
export type Mode=keyof typeof reasons;
export const ratings=['Prerano','Odgovara','Prekasno'] as const;
export type Entry={day:string;mode:Mode;time:string;rating?:typeof ratings[number]};
export const slot='rhythm/'+period.first;
export type Log={paused:boolean;entries:Entry[]};
export async function updateLog(scope:string,edit?:(value:Log)=>void,active=()=>true){
  // One first visible time per mode per day. Re-read on a concurrent tab update.
  for(let n=0;n<2;n++){
    const prev=await saved<Log>(scope,slot);
    const value=prev?.value??{paused:false,entries:[]};
    const before=JSON.stringify(value);
    if(edit&&active())edit(value);
    if(before!==JSON.stringify(value)&&active()){
      try{await persist(scope,slot,value,prev?.token??null)}
      catch(e){if(!n&&active())continue;throw e}
    }
    return value;
  }
  throw Error('Spremanje nije uspjelo.');
}
