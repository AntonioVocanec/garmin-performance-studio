export async function prepareMealImage(file:File):Promise<Blob>{
  const image=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  try{
    const factor=Math.min(1,1024/Math.max(image.width,image.height));
    canvas.width=Math.max(1,Math.round(image.width*factor));
    canvas.height=Math.max(1,Math.round(image.height*factor));
    const context=canvas.getContext('2d');
    if(!context)throw new Error();
    context.fillStyle='white';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
  }finally{image.close()}
  const jpeg=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
  if(!jpeg||jpeg.size>1024*1024)throw new Error();
  return jpeg;
}
