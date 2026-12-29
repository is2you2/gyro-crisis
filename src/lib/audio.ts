// Short local Foley cues, generated once per audio context.
export function effects(ctx:AudioContext){
 const noise=ctx.createBuffer(1,ctx.sampleRate*.5,ctx.sampleRate);
 const samples=noise.getChannelData(0);
 for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
 function pulse(hz:number,duration:number,volume:number,delay=0,rumble=false){
  const t=ctx.currentTime+delay;
  const gain=ctx.createGain();
  gain.gain.setValueAtTime(volume,t);
  gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
  gain.connect(ctx.destination);
  if(rumble){
   const o=ctx.createOscillator();
   o.frequency.setValueAtTime(hz,t);o.frequency.exponentialRampToValueAtTime(hz*.21,t+duration*.64);
   o.connect(gain);o.start(t);o.stop(t+duration);
  }else{
   const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter();
   src.buffer=noise;filter.type='bandpass';filter.frequency.value=hz;
   src.connect(filter).connect(gain);src.start(t);src.stop(t+duration);
  }
 }
 return {
  fire(){pulse(3400,.13,.65);pulse(580,.36,.85);pulse(175,.22,.45,0,true);pulse(1600,.27,.15,.08)},
  distant(){pulse(1200,.2,.23);pulse(200,.15,.18,0,true)},
  toss(){pulse(750,.24,.35);pulse(3900,.09,.3,.03)},
  blast(){pulse(135,.75,.84,0,true);pulse(900,.48,.86);pulse(240,.48,.8,.06)},
  duck(){pulse(550,.28,.22);pulse(2300,.09,.24,.065)},
  load(){pulse(1500,.085,.48);pulse(4300,.09,.33,.085);pulse(860,.1,.65,.12)},
  step(){pulse(380,.17,.28);pulse(130,.1,.14,0,true)},
  impact(){pulse(180,.3,.52,0,true);pulse(720,.23,.55)},
  hit(){pulse(3200,.13,.32,.035);pulse(1250,.075,.1,.05,true)}
 };
}
