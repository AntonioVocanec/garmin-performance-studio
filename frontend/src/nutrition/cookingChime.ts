// Create the audio context in the user's start/resume gesture, including timed AI steps.
// The existing wall-clock timer is authoritative. Audio is optional on restricted devices.
export function cookingChime() {
  let audio:AudioContext|undefined;
  function enable(){
    try {
      if (!audio || audio.state==='closed') audio=new AudioContext();
      if (audio.state!=='running') void audio.resume().catch(()=>{});
    } catch { /* The guide still displays the end of the countdown. */ }
  }
  function play(){
    if (!audio || audio.state==='closed') return;
    if (audio.state!=='running') void audio.resume().catch(()=>{});
    const start=audio.currentTime;
    for (const [index,hz] of [660,880,990].entries()) {
      const tone=audio.createOscillator();
      const volume=audio.createGain();
      const time=start+index*.24;
      tone.frequency.value=hz;
      volume.gain.setValueAtTime(0,time);
      volume.gain.linearRampToValueAtTime(.22,time+.015);
      volume.gain.exponentialRampToValueAtTime(.0001,time+.32);
      tone.connect(volume).connect(audio.destination);
      tone.start(time);
      tone.stop(time+.33);
    }
  }
  function dispose(){
    if (audio && audio.state!=='closed') void audio.close().catch(()=>{});
    audio=undefined;
  }
  return {enable,play,dispose};
}
