// Keep every name and focus target in document order. Only enrich large lists
// near the viewport. The first and last groups also support Home and End jumps.
const groupSize=10;

export function catalogRows(count:number){
  const groups=Math.ceil(count/groupSize);
  const loaded=$state(Array.from({length:groups},(_,i)=>
    count<=100 || i<2 || i>=groups-2 || typeof IntersectionObserver==='undefined'));
  const ready=(index:number)=>loaded[Math.floor(index/groupSize)];
  const show=(index:number)=>{loaded[Math.floor(index/groupSize)]=true};
  return {ready,show};
}

export function observeRows(node:HTMLElement,rows:ReturnType<typeof catalogRows>){
  let observer:IntersectionObserver|undefined;
  function update(current:typeof rows){
    observer?.disconnect();
    if(typeof IntersectionObserver==='undefined')return;
    const pending=node.querySelectorAll<HTMLElement>(':scope > [data-catalog-pending]');
    if(!pending.length)return;
    const next=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting)continue;
        const index=(entry.target as HTMLElement).dataset.catalogPending;
        if(index!==undefined)current.show(Number(index));
        next.unobserve(entry.target);
      }
    },{rootMargin:'800px 0px'});
    observer=next;
    for(const row of pending)next.observe(row);
  }
  update(rows);
  return {update,destroy:()=>observer?.disconnect()};
}
