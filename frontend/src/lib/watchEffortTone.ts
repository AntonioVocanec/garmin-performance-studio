export type WatchEffortTone='neutral'|'light-blue'|'turquoise'|'green'|'yellow'|'orange'|'red';

type EffortGroup={last:number;tone:WatchEffortTone;name:string;description:string};

// Display palette and short guide based on the Studio reference chart, not a Garmin color claim.
const groups:readonly EffortGroup[]=[
  {last:0,tone:'neutral',name:'Bez napora',description:''},
  {last:1,tone:'light-blue',name:'Vrlo lagano',description:'Malo više od mirovanja.'},
  {last:3,tone:'turquoise',name:'Lagano',description:'Možeš dugo održavati tempo i razgovarati bez napora.'},
  {last:5,tone:'green',name:'Umjereno',description:'Možeš nastaviti dulje i razgovarati u kraćim rečenicama.'},
  {last:7,tone:'yellow',name:'Snažno',description:'Disanje je ubrzano, možeš izgovoriti rečenicu.'},
  {last:9,tone:'orange',name:'Vrlo teško',description:'Tempo je teško održati, izgovaraš tek riječ-dvije.'},
  {last:10,tone:'red',name:'Najveći napor',description:'Ne možeš nastaviti istim tempom niti razgovarati.'},
];

export function watchEffortInfo(value:unknown):EffortGroup|null{
  if(typeof value!=='number'||!Number.isInteger(value)||value<0||value>10)return null;
  return groups.find(group=>value<=group.last)??null;
}
