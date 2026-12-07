import {createElement} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {ToastContainer,toast,type CloseButtonProps} from 'react-toastify';

let host:HTMLElement|undefined;
let root:Root|undefined;

function placeHost(){
  if(!host)return;
  const dialogs=document.querySelectorAll('dialog:modal');
  const target=dialogs[dialogs.length-1]??document.body;
  if(host.parentElement!==target)target.append(host);
  if(!host.matches(':popover-open'))host.showPopover();
}

function closeButton({closeToast}:CloseButtonProps){
  return createElement('button',{
    type:'button',className:'nutrition-toast-close','aria-label':'Zatvori obavijest',onClick:()=>closeToast(),
  },'×');
}

document.addEventListener('close',event=>{
  if(host&&event.target instanceof HTMLDialogElement&&event.target.contains(host))placeHost();
},true);

export function showNutritionToast(message:string){
  if(!host){
    host=document.createElement('div');
    host.className='nutrition-toast-host';
    host.popover='manual';
    placeHost();
    root=createRoot(host);
    root.render(createElement(ToastContainer,{
      position:'top-right',theme:'dark',autoClose:3500,pauseOnFocusLoss:false,
      role:'status','aria-label':'Obavijesti o prehrani',closeButton,newestOnTop:true,
    }));
  }else placeHost();
  toast.dismiss();
  toast.success(message);
}

export function dismissNutritionToasts(){
  toast.dismiss();
  root?.unmount();
  host?.remove();
  root=host=undefined;
}
