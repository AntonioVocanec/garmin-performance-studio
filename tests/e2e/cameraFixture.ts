import type {Page} from '@playwright/test';

export async function mockCamera(page:Page){
 await page.addInitScript(()=>{
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async () => {
   const canvas=document.createElement('canvas');
   canvas.width=160;canvas.height=120;
   const context=canvas.getContext('2d')!;
   let frame=0;
   const stream=canvas.captureStream(12);
   const timer=setInterval(()=>{
    if(stream.getVideoTracks()[0].readyState==='ended'){clearInterval(timer);return;}
    context.fillStyle=frame++%2?'#164955':'#165966';
    context.fillRect(0,0,canvas.width,canvas.height);
   },80);
   return stream;
  }});
 });
}
