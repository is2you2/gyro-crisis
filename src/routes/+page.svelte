<script lang="ts">
 import {onMount} from 'svelte';
 import {Quaternion,Euler,Vector3,Vector2,Raycaster} from 'three';
 import {stops,relativeToStop} from '#lib/port.js';
 import {harbor} from '#lib/harbor.js';
 let canvas:HTMLCanvasElement, game:ReturnType<typeof harbor>;
 let phase=$state('ready'),stage=$state(0),life=$state(3),ammo=$state(12),score=$state(0);
 let timer=$state(45),covered=$state(false),inverse=$state(false),gain=$state(1);
 let warning=$state(''),hit=$state(false),flash=$state(false),gyro=$state(false);
 let cx=$state(50),cy=$state(50);
 let elapsed=0,attack=4,move=0,reload=0,last=0,attacker=-1;
 let touch=false,dragX=0,dragY=0,held=new Set<number>();
 const rad=Math.PI/180,pose=new Quaternion(),origin=new Quaternion(),relative=new Quaternion();
 let sample=false,calibrated=false;
 function center(){
  origin.copy(pose).invert();calibrated=sample;dragX=dragY=0;
 }
 function sensor(e:DeviceOrientationEvent){
  if(e.beta==null||e.gamma==null)return;
  pose.setFromEuler(new Euler(e.beta*rad,(e.alpha??0)*rad,-e.gamma*rad,'YXZ'))
   .multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),-Math.PI/2))
   .multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),-(screen.orientation?.angle||0)*rad));
  sample=true;
  if(!calibrated)center();
  gyro=true;
 }
 let audio:AudioContext|undefined;
 function tone(freq:number){
  if(!audio)return;
  const o=audio.createOscillator(),v=audio.createGain(),t=audio.currentTime;
  o.type='triangle';o.frequency.value=freq;o.frequency.exponentialRampToValueAtTime(45,t+.12);
  v.gain.value=.32;v.gain.exponentialRampToValueAtTime(.001,t+.16);
  o.connect(v).connect(audio.destination);o.start();o.stop(t+.18);
 }
 async function start(){
  touch=matchMedia('(pointer:coarse)').matches;
  audio??=new AudioContext();void audio.resume();
  if(touch){
   try{
    const api=window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {requestPermission?:()=>Promise<string>};
    if(!api?.requestPermission||await api.requestPermission()==='granted')window.addEventListener('deviceorientation',sensor);
   }catch{gyro=false}
  }
  life=3;score=stage=0;next();
 }
 function next(){
  held.clear();center();elapsed=reload=0;attack=4;timer=45;ammo=12;attacker=-1;warning='';
  for(const t of game.targets){t.dead=false;t.model.visible=true;t.model.rotation.x=0}
  phase='play';covered=inverse;
 }
 function shoot(){
  if(phase!=='play'||covered||ammo===0)return;
  ammo--;tone(270);flash=true;setTimeout(()=>flash=false,75);
  const ray=new Raycaster();
  ray.setFromCamera(new Vector2(cx/50-1,1-cy/50),game.camera);
  let best=.027,chosen=-1;
  game.targets.forEach(({model,dead,down},i)=>{
   if(dead||down)return;
   for(const y of [1.1,1.34,1.6,1.73]){
    const p=model.position.clone();p.y+=y;p.sub(ray.ray.origin);
    const distance=p.angleTo(ray.ray.direction)-Math.atan(.16/p.length());
    if(distance<best){best=distance;chosen=i}
   }
  });
  if(chosen<0)return;
  game.targets[chosen].dead=true;score+=100;
  if(attacker===chosen){warning='';attacker=-1;attack=elapsed+3}
  if(game.targets.every(t=>t.dead)){phase='move';move=0;warning='';held.clear()}
 }
 function stance(){
  covered=inverse!==!!held.size;
  if(!covered)reload=0;
 }
 function pointer(e:PointerEvent){
  if(phase!=='play')return;
  canvas.setPointerCapture(e.pointerId);
  if(e.pointerType==='mouse'){
   aim(e);if(e.button===0){shoot();return}
   if(e.button!==2)return;
  }else{
   touch=true;cx=cy=50;
   if(e.clientX>=innerWidth/2){shoot();return}
  }
  held.add(e.pointerId);stance();
 }
 function aim(e:PointerEvent){
  if(e.pointerType==='mouse'){touch=false;cx=e.clientX/innerWidth*100;cy=e.clientY/innerHeight*100}
  else if(!gyro&&phase==='play'){
   dragX-=e.movementX*.005;dragY-=e.movementY*.005;
  }
 }
 function release(e:PointerEvent){held.delete(e.pointerId);stance()}
 function key(e:KeyboardEvent){
  if(phase!=='play'||e.code!=='Space')return;
  e.preventDefault();if(e.type==='keydown')held.add(-1);else held.delete(-1);stance();
 }
 function damage(){
  life--;hit=true;tone(100);setTimeout(()=>hit=false,250);
  if(!life)phase='over';
 }
 function frame(now:number){
  const dt=Math.min(.1,(now-last)/1000);last=now;
  const {targets,renderer,scene,camera,ally}=game;
  if(phase==='play'){
   elapsed+=dt;timer-=dt;
   if(timer<=0){timer=30;damage()}
   if(covered&&(reload+=dt)>.5)ammo=12;
   if(elapsed>attack-1.35&&attacker<0){
    attacker=targets.findIndex(t=>!t.dead&&!t.down);
    if(attacker>=0){warning='위험 · 엄폐하세요';tone(900)}
   }
   if(elapsed>=attack){
    if(attacker>=0&&!covered&&life>0)damage();
    attacker=-1;warning='';attack=elapsed+3;
   }
  }
  if(phase==='move'){
   move+=dt;
   if(move>2.4){
    if(stage===2)phase='clear';
    else{stage++;next()}
   }
  }
  const t=phase==='move'&&stage<2?Math.max(0,(move-.45)/1.95):0;
  const progress=t*t*(3-2*t);
  const a=stops[stage],b=stops[Math.min(2,stage+1)];
  const heading=a.yaw+(b.yaw-a.yaw)*progress;
  camera.position.set(a.x+(b.x-a.x)*progress,2.05+.48*Math.sin(Math.PI*progress),a.z+(b.z-a.z)*progress);
  let yaw=0,pitch=0;
  if(touch&&phase==='play'){
   if(gyro){
    const r=new Euler().setFromQuaternion(relative.multiplyQuaternions(origin,pose),'YXZ');
    yaw=r.y;pitch=r.x;
   }else{yaw=dragX;pitch=dragY}
   cx=cy=50;
  }
  const limit=(v:number,n:number)=>Math.max(-n,Math.min(n,v*gain));
  const q=new Quaternion().setFromEuler(new Euler(-.095+limit(pitch,.4),heading+limit(yaw,.72),0,'YXZ'));
  camera.quaternion.slerp(q,1-Math.exp(-dt*(phase==='move'?10:32)));
  targets.forEach((target,i)=>{
   const {model,x,dead}=target;
   target.down=i!==attacker&&(elapsed+i*1.1)%4.6>3.5;
   model.position.copy(relativeToStop(stage,x,x===0?-10.62:-8.62));
   model.rotation.y=a.yaw-Math.atan2(x,8);
   model.position.y=dead?0:target.down?-1.15:Math.sin(now*.004+i)*.025;
   if(dead)model.rotation.x=Math.max(-1.55,model.rotation.x-dt*6);
   model.scale.setScalar(i===attacker&&!dead?1.06:1);
  });
  ally.position.copy(camera.position).add(new Vector3(-2.35,0,-4).applyAxisAngle(new Vector3(0,1,0),heading));
  ally.position.y=Math.sin(now*.007)*.04;
  ally.rotation.y=heading+Math.PI+Math.sin(now*.002)*.32;
  game.update(dt,phase==='move');
  renderer.render(scene,camera);
 }
 onMount(()=>{
  game=harbor(canvas);let id=0;function draw(now:number){frame(now);id=requestAnimationFrame(draw)}id=requestAnimationFrame(draw);
  const reset=()=>{held.clear();stance()};
  window.addEventListener('blur',reset);
  return ()=>{window.removeEventListener('blur',reset);window.removeEventListener('deviceorientation',sensor);cancelAnimationFrame(id);game.dispose();audio?.close()};
 });
</script>
<svelte:head><title>Gyro Rail Shooter · 항만 침투</title></svelte:head>
<svelte:window onkeydown={key} onkeyup={key}/>
<canvas bind:this={canvas} onpointerdown={pointer} onpointermove={aim} onpointerup={release} onpointercancel={release} oncontextmenu={e=>e.preventDefault()}></canvas>
{#if phase==='play'||phase==='move'}
 <div class={['hud',{hit,flash,cover:covered&&phase==='play'}]}>
  <header><b>P1　{'♥ '.repeat(life)}</b><strong>{Math.ceil(timer)}</strong><b>{String(score).padStart(6,'0')}</b></header>
  {#if phase==='move'}<h2>{stage===2?'지역 확보':'전진 중'}</h2>
  {:else}
   <div class="aim" style:left={cx+'%'} style:top={cy+'%'}>•</div>
   <h2>{covered?'엄폐 중':warning||(!ammo?'엄폐하여 재장전':'')}</h2>
   <footer><b>{ammo} / 12</b>
   <label>감도 <input type="range" min=".1" max="2.5" step=".1" bind:value={gain}/> {gain.toFixed(1)}</label>
   <button onclick={center}>◎ 재정렬</button></footer>
  {/if}
 </div>
{:else}
 <main>
  <small>01　/　BREAKWATER　 ·　 항만 침투</small>
  <h1>{phase==='over'?'GAME OVER':phase==='clear'?'ALL CLEAR':'GYRO'}<br/><em>{phase==='ready'?'RAIL SHOOTER':score+' PTS'}</em></h1>
  <p>모바일　기울여 조준 · 왼쪽 엄폐 · 오른쪽 사격<br/>PC　마우스 조준 · 우클릭 엄폐 · 좌클릭 사격</p>
  <label><input type="checkbox" bind:checked={inverse}/> 기본 엄폐 · 누르는 동안 노출</label>
  <button onclick={start}>{phase==='ready'?'작전 시작':'다시 도전'}　　 ▶</button>
 </main>
{/if}
<style>
 :global(body){margin:0;background:#122232;color:white;font:600 16px Arial,sans-serif;user-select:none}
 canvas,main,.hud{position:fixed;inset:0;width:100%;height:100%;touch-action:none}
 main{display:flex;flex-direction:column;justify-content:center;align-items:start;padding-left:7vw;background:linear-gradient(90deg,#061325ed,#0b1d3099 45%,transparent 82%)}
 small{letter-spacing:2px;color:#ffcc45}h1{font:italic 1000 min(12vw,19vh)/.85 Arial;letter-spacing:-.06em;margin:.22em 0 0}em{font-size:.53em;color:#ffc339}
 p,label{font-size:clamp(12px,2vh,17px);line-height:1.8}
 button{border:0;color:#101d27;background:#ffc339;font:bold 16px Arial;padding:12px 20px;cursor:pointer}
 main button{margin-top:3vh;padding:16px 38px;transform:skew(-6deg)}button:hover{background:white}
 .hud{pointer-events:none;box-shadow:inset 0 0 8vw #12233688}
 .cover{background:linear-gradient(transparent 40%,#0a1827f5 75%)}
 .hit{box-shadow:inset 0 0 15vw red}.flash{background:#fff3}
 header,footer{position:absolute;display:flex;align-items:center;justify-content:space-between;left:3%;right:3%;top:4%;font:italic bold 22px monospace;text-shadow:1px 2px 4px black}
 footer{top:auto;bottom:4%}footer label,footer button{pointer-events:auto}
 b,footer label,strong{background:#071a2cbb;padding:7px 14px}strong{font-size:32px;color:#ffd042}
 .aim{position:absolute;transform:translate(-50%,-50%);width:26px;line-height:26px;text-align:center;border:2px solid white;border-radius:50%;filter:drop-shadow(0 1px 2px black)}
 h2{position:absolute;top:18%;text-align:center;width:100%;color:#ffd44f;text-shadow:0 2px 4px black}
</style>
