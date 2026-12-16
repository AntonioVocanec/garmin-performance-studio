import {numberText as fmt} from './analyticsApi';

// A signed route projection is a direction and a speed, unlike a difference between two readings.
export function windText(head:number|null|undefined, unit=true){
 if(head==null||!Number.isFinite(head))return '—';
 const magnitude=Math.abs(head);
 const suffix=unit?' km/h':'';
 if(magnitude<.05)return '0'+suffix;
 return fmt(magnitude)+suffix+(head>0?' u prsa':' u leđa');
}
