import {onDestroy} from 'svelte';

// Svelte delegates the bubbling events. Attach the other two only to the active press.
export function catalogPress<T extends {id:string}>(open:(item:T)=>void,disabled:()=>boolean) {
  let press:{trigger:HTMLButtonElement;id:number;x:number;y:number;timer:ReturnType<typeof setTimeout>}|undefined;
  let suppress='';

  function cancel(){
    if(!press)return;
    clearTimeout(press.timer);
    press.trigger.removeEventListener('pointercancel',cancel);
    press.trigger.removeEventListener('pointerleave',cancel);
    press=undefined;
  }
  onDestroy(cancel);

  function down(event:PointerEvent,item:T){
    cancel();
    if(event.button!==0||!event.isPrimary||disabled())return;
    suppress='';
    const trigger=event.currentTarget as HTMLButtonElement;
    const timer=setTimeout(()=>{
      cancel();
      if(!trigger.isConnected||disabled())return;
      suppress=item.id;
      open(item);
    },550);
    press={trigger,id:event.pointerId,x:event.clientX,y:event.clientY,timer};
    trigger.addEventListener('pointercancel',cancel);
    trigger.addEventListener('pointerleave',cancel);
  }
  function move(event:PointerEvent){
    if(press?.id===event.pointerId&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>12)cancel();
  }
  function context(event:Event,item:T){
    event.preventDefault();
    cancel();
    open(item);
  }
  function key(event:KeyboardEvent,item:T){
    if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')){
      suppress='';
      context(event,item);
    }
  }
  function toggle(event:MouseEvent,item:T){
    const fromHold=suppress===item.id&&event.detail!==0;
    suppress='';
    return !fromHold;
  }
  return {down,move,cancel,context,key,toggle};
}
