import type {Card} from './presentation';

const tail:Card[]=['tijek','ciljevi','mjerenja','vrijeme','opterecenje'];
export function canBalance(visible:Card[],closed:Card[]){
  const start=visible.length-tail.length;
  return start>=0&&tail.every((card,i)=>visible[start+i]===card&&!closed.includes(card));
}

export type Span=2|3|4;

// Compare both endings at the same column width. Otherwise moving the forecast
// to the left or making load full-width changes the next measurement.
export function observeBalance(grid:HTMLElement,apply:(span:Span)=>void){
  const cards=tail.map(key=>grid.querySelector<HTMLElement>(`[data-card="${key}"]`)!);
  const [flow,goals,metrics,weather,load]=cards;
  let frame=0,span:Span=2;
  const measure=()=>{
    frame=0;
    const column=goals.getBoundingClientRect();
    if(!column.width||column.width>=grid.clientWidth)return;
    const gap=parseFloat(getComputedStyle(grid).rowGap);
    const spare=flow.getBoundingClientRect().height-column.height-gap-metrics.getBoundingClientRect().height;
    let next:Span=2;
    if(spare>0){
      // Probe the two responsive cards synchronously before paint, without
      // cloning interactive content, moving focus or changing their DOM order.
      const probe=span===2?weather:span===3?load:null;
      const original=probe?.style.inlineSize;
      if(probe)probe.style.inlineSize=column.width+'px';
      try{
        const third=weather.getBoundingClientRect().height+gap;
        const fourth=load.getBoundingClientRect().height+gap;
        // A small dead band prevents toggling near a rounding boundary.
        if(spare>=third+fourth-(span===4?gap:0))next=4;
        else if(spare>=third/2+(span===2?6:-6))next=3;
      }finally{
        if(probe)probe.style.inlineSize=original??'';
      }
    }
    if(next!==span){span=next;apply(span)}
  };
  const observer=new ResizeObserver(()=>{
    if(!frame)frame=requestAnimationFrame(measure);
  });
  for(const card of cards)observer.observe(card,{box:'border-box'});
  return ()=>{observer.disconnect();cancelAnimationFrame(frame)};
}
