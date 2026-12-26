export const cookingTones = [
  {id:'chime',label:'Zvončići',frequencies:[660,880,990],spacing:.24,length:.33},
  {id:'beep',label:'Dvostruki signal',frequencies:[920,920],spacing:.38,length:.23},
  {id:'soft',label:'Blagi signal',frequencies:[440,554,659],spacing:.27,length:.4},
] as const;
export type CookingTone=typeof cookingTones[number]['id'];
const preferenceKey='gps.cooking.timer-tone';
const validTone=(value:unknown):value is CookingTone=>cookingTones.some(t=>t.id===value);
export function readCookingTone():CookingTone{
  try{const value=localStorage.getItem(preferenceKey);return validTone(value)?value:'chime'}catch{return 'chime'}
}
export function saveCookingTone(value:CookingTone){
  try{if(validTone(value))localStorage.setItem(preferenceKey,value)}catch{/* optional local preference */}
}

// Audio is optional. The existing wall-clock timer remains authoritative.
export function cookingChime() {
  let audio:AudioContext|undefined;
  let playing:OscillatorNode[]=[];
  function cancel(){
    for(const node of playing){try{node.stop();node.disconnect()}catch{/* already ended */}}
    playing=[];
  }
  function enable(){
    try {
      if (!audio || audio.state==='closed') audio=new AudioContext();
      if (audio.state!=='running') void audio.resume().catch(()=>{});
    } catch { /* The guide still displays the end of the countdown. */ }
  }
  function play(choice:CookingTone='chime'){
    try{
      if (!audio || audio.state==='closed') return;
      if (audio.state!=='running') void audio.resume().catch(()=>{});
      cancel();
      const pattern=cookingTones.find(t=>t.id===choice)??cookingTones[0];
      const start=audio.currentTime;
      for (const [index,hz] of pattern.frequencies.entries()) {
        const tone=audio.createOscillator();
        const volume=audio.createGain();
        const time=start+index*pattern.spacing;
        tone.frequency.value=hz;
        volume.gain.setValueAtTime(0,time);
        volume.gain.linearRampToValueAtTime(.22,time+.015);
        volume.gain.exponentialRampToValueAtTime(.0001,time+pattern.length-.01);
        tone.connect(volume).connect(audio.destination);
        tone.onended=()=>{playing=playing.filter(node=>node!==tone);tone.disconnect();volume.disconnect()};
        playing.push(tone);
        tone.start(time);
        tone.stop(time+pattern.length);
      }
    } catch { /* Audio may be unavailable even after a user gesture. */ }
  }
  function dispose(){
    cancel();
    if (audio && audio.state!=='closed') void audio.close().catch(()=>{});
    audio=undefined;
  }
  return {enable,play,cancel,dispose};
}
