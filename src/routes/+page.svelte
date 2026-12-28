<script lang="ts">
 import {onMount} from 'svelte';
 import {Quaternion,Euler,Vector3,Vector2,Raycaster} from 'three';
 import {dangerFlight} from '#lib/rounds.js';
 import {effects} from "#lib/audio.js";
 import {ease,motion} from "#lib/combat.js";
 import {elevation,lanes,stops,relativeToStop} from '#lib/port.js';
 import {harbor} from '#lib/harbor.js';
 let canvas:HTMLCanvasElement, game:ReturnType<typeof harbor>;
 let phase=$state('ready'),stage=$state(0),life=$state(3),ammo=$state(12),score=$state(0);
 let timer=$state(45),covered=$state(false),inverse=$state(false),gain=$state(1);
 let dangerX=$state(50),dangerY=$state(30),hit=$state(false),flash=$state(false),gyro=$state(false);
 let cx=$state(50),cy=$state(50);
 const zones=['크레인 진입로','컨테이너 야적장','03 창고'];
 let elapsed=0,attack=4,move=0,last=0,lastStep=0;
 let attacker=$state(-1),reload=$state(0),posture=$state(0);
 let confirmed=$state(false),confirmTime=0;
 let recoil=0,shock=0,sound:ReturnType<typeof effects>|undefined;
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
  audio??=new AudioContext();void audio.resume();sound??=effects(audio);
  if(touch){
   try{
    const api=window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {requestPermission?:()=>Promise<string>};
    if(!api?.requestPermission||await api.requestPermission()==='granted')window.addEventListener('deviceorientation',sensor);
   }catch{gyro=false}
  }
  life=3;score=stage=0;next();
 }
 function next(){
  game.rounds.clear();held.clear();center();elapsed=reload=0;attack=4;timer=45;ammo=12;attacker=-1;lastStep=0;
  for(const t of game.targets){t.dead=false;t.model.visible=true;t.model.rotation.x=0;Object.assign(t.pose,motion())}
  phase='play';covered=inverse;
 }
 function shoot(){
  if(phase!=='play'||covered||posture>.32||ammo===0||elapsed===0)return;
  ammo--;sound?.fire();recoil=1;flash=true;setTimeout(()=>flash=false,75);
  const ray=new Raycaster();
  ray.setFromCamera(new Vector2(cx/50-1,1-cy/50),game.camera);
  let best=.027,chosen=-1;
  const point=new Vector3();
  game.targets.forEach(({model,dead,pose},i)=>{
   if(dead||!model.visible)return;
   for(const y of [1.1,1.34,1.6,1.73]){
    const p=model.position.clone();
    p.y+=y-.8*pose.duck;
    // Test line of sight at the barrier, including the upward angle to the catwalk.
    const depth=lanes[stage][i][1];
    const range=depth+.9+2.45*(1-ease((elapsed-lanes[stage][i][2])/.78));
    const atCover=ray.ray.origin.y+(p.y-ray.ray.origin.y)*depth/range;
    if(atCover<.92+elevation(stage,i))continue;
    p.sub(ray.ray.origin);
    const distance=p.angleTo(ray.ray.direction)-Math.atan(.16/p.length());
    if(distance<best){best=distance;chosen=i;point.copy(p).add(ray.ray.origin)}
   }
  });
  if(chosen<0)return;
  game.fx.sparks(point);
  confirmed=true;confirmTime=.14;
  game.targets[chosen].dead=true;sound?.hit();score+=100;
  if(attacker===chosen){attacker=-1;attack=elapsed+3}
  finishWave();
 }
 function finishWave(){
  if(life>0&&!game.rounds.incoming&&game.targets.every(t=>t.dead)){
   game.rounds.clear();phase='move';move=0;covered=false;held.clear();
  }
 }
 function stance(){
  const incoming=inverse!==!!held.size;
  if(incoming&&!covered&&phase==='play')sound?.duck();
  covered=incoming;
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
  life--;hit=true;shock=1;sound?.impact();setTimeout(()=>hit=false,250);
  if(!life){phase='over';game.rounds.clear()}
 }
 function frame(now:number){
  const dt=Math.min(.1,(now-last)/1000);last=now;
  const {targets,renderer,scene,camera,ally,fx,rounds}=game;
  confirmTime-=dt;if(confirmTime<=0)confirmed=false;
  if(phase==='play'){
   elapsed+=dt;timer-=dt;
   if(timer<=0){timer=30;damage()}
   if(covered&&ammo<12){
    reload+=dt;
    if(reload>=.52){ammo=12;sound?.load()}
   }
   if(rounds.advance(dt)){
    if(covered){
     const impact=relativeToStop(stage,.1,-.86);impact.y=1.14;
     fx.sparks(impact);sound?.distant();
    }else if(life>0)damage();
    finishWave();
   }
   if(phase==='play'&&!rounds.incoming){
    if(elapsed>=attack-dangerFlight-.65&&attacker<0){
     attacker=targets.findIndex(t=>!t.dead&&!t.down&&t.model.visible&&!t.pose.stride);
     if(attacker>=0)tone(900);
    }
    if(attacker>=0&&elapsed>=attack-dangerFlight){
     const shooter=targets[attacker].pose;
     shooter.kick=1;
     const destination=relativeToStop(stage,0,-1.38);
     destination.y=1.62;
     rounds.launch(shooter.muzzle,destination,true);
     sound?.distant();
     attacker=-1;
     attack=elapsed+dangerFlight+2.8-stage*.32;
    }
   }
  }
  if(phase==='move'){
   move+=dt;
   if(move>(stage===2?1.65:3.25)){
    if(stage===2)phase='clear';
    else{stage++;next()}
   }
  }
  const traveling=phase==='move'&&stage<2;
  const t=traveling?ease((move-.48)/2.77):0;
  const gait=Math.sin(t*Math.PI), steps=t*9*Math.PI;
  if(traveling&&Math.floor(t*9)>lastStep){lastStep=Math.floor(t*9);sound?.step()}
  const a=stops[stage],b=stops[Math.min(2,stage+1)];
  const heading=a.yaw+(b.yaw-a.yaw)*ease((t-.38)/.61);
  const crouch=covered&&phase==='play';
  posture=Math.max(0,Math.min(1,posture+dt*(crouch?4.75:-4.2)));
  const low=ease(posture),dip=Math.sin(Math.PI*posture);
  recoil*=Math.exp(-dt*21);shock*=Math.exp(-dt*8);
  const x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t;
  const lateral=.13*low+.045*dip+.045*Math.sin(steps)*gait;
  const setback=.11*low+.06*dip+recoil*.035;
  // A short vault clears the concrete before the camera turns toward the next lane.
  const vault=.37*Math.exp(-(((t-.59)/.135)**2))*gait;
  camera.position.set(x+Math.cos(heading)*lateral+Math.sin(heading)*setback,
   1.73-.86*low-.055*dip+vault+.05*Math.sin(steps*2)*gait,
   z-Math.sin(heading)*lateral+Math.cos(heading)*setback);
  let yaw=0,pitch=0;
  if(touch&&phase==='play'){
   if(gyro){
    const r=new Euler().setFromQuaternion(relative.multiplyQuaternions(origin,pose),'YXZ');
    yaw=r.y;pitch=r.x;
   }else{yaw=dragX;pitch=dragY}
   cx=cy=50;
  }
  const limit=(v:number,n:number)=>Math.max(-n,Math.min(n,v*gain))*(1-low);
  const q=new Quaternion().setFromEuler(new Euler(
   -.058+limit(pitch,.4)+low*.16-dip*.092+recoil*.052+shock*.08-.05*gait,
   heading+limit(yaw,.72)+shock*.035,
   -.034*low-.052*dip+gait*(Math.sin(steps)*.021+(b.yaw-a.yaw)*.033)+shock*.055,'YXZ'));
  camera.quaternion.slerp(q,1-Math.exp(-dt*(traveling?15:36)));
  camera.updateMatrixWorld();
  targets.forEach((target,i)=>{
   const {model,pose,dead}=target;
   const [lane,depth,delay]=lanes[stage][i];
   const age=phase==='ready'?4:elapsed-delay;
   const entry=ease(age/.78);
   model.visible=age>=0&&(!dead||pose.fall<1.6);
   pose.time=now*.001+i;
   pose.stride=dead?0:1-ease((age-.52)/.26);
   pose.side=i%2?1:-1;
   if(dead)pose.fall+=dt;
   const cycle=(age+i*.79)%4.7;
   const retreat=!dead&&i!==attacker&&age>1&&cycle>3.1&&cycle<4.35;
   pose.duck=Math.max(0,Math.min(1,pose.duck+(retreat?3.9:-3.25)*dt));
   pose.windup=i===attacker?.58+.4*Math.sin(elapsed*27):0;
   pose.kick=Math.max(0,pose.kick-6*dt);
   if(!dead&&!retreat&&i!==attacker&&age>1&&cycle>1.95&&cycle-dt<=1.95&&phase==='play'){
    pose.kick=1;sound?.distant();
    const miss=relativeToStop(stage,pose.side*1.28,-.95);miss.y=1.15;
    rounds.launch(pose.muzzle,miss,false);
   }
   const offset=(1-entry)*pose.side*.83;
   const distance=depth+.9+(1-entry)*2.45;
   model.position.copy(relativeToStop(stage,lane+offset,-distance));
   const fall=ease(pose.fall/.65);
   model.rotation.set(0,a.yaw-Math.atan2(lane+offset,distance),0,'YXZ');
   model.rotateX(-1.4*fall);
   model.rotateZ(pose.side*.39*fall);
   model.position.y=elevation(stage,i)+fall*.14;
   // Simple fallback rigs have no animated weapon attachment.
   if(!game.rigged){
    pose.muzzle.set(0,1.43,.91).applyQuaternion(model.quaternion).add(model.position);
   }
   target.down=!model.visible||pose.duck>.76;
   if(i===attacker){
    const mark=model.position.clone();mark.y+=2;
    mark.project(camera);
    dangerX=Math.min(95,Math.max(5,50+mark.x*50));
    dangerY=Math.min(75,Math.max(20,50-mark.y*50));
   }
  });
  const buddy=game.allyPose;
  buddy.time=now*.001;
  buddy.stride=ease(t*7)*ease((1-t)*7);
  const hiding=elapsed%4.1>3&&!traveling;
  buddy.duck=Math.max(0,Math.min(1,buddy.duck+dt*(hiding?4:-4)));
  buddy.kick=Math.max(0,buddy.kick-7*dt);
  if(phase==='play'&&!hiding&&elapsed%1.34<dt){buddy.kick=1;sound?.distant();
   const impact=relativeToStop(stage,-.34,-lanes[stage][2][1]+.32);
   impact.y=.67;fx.streak(buddy.muzzle,impact)}
  // The partner veers around the outer edge of the barricade on departure.
  const shift=-2.03-1.66*ease(t*14)*(1-ease((t-.32)*3)),lead=3.02;
  ally.position.set(x+Math.cos(heading)*shift-Math.sin(heading)*lead,0,z-Math.sin(heading)*shift-Math.cos(heading)*lead);
  ally.rotation.y=heading+Math.PI-(1-buddy.stride)*(.38+Math.sin(now*.002)*.22);
  game.update(dt);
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
 <div class={['hud',{hit,flash}]}>
  <header><b>P1　{'♥ '.repeat(life)}</b><strong>{Math.ceil(timer)}</strong><b>{String(score).padStart(6,'0')}</b></header>
  {#if phase==='move'}
   <div class="transition"><small>{stage===2?'OPERATION COMPLETE':'SECTOR 0'+(stage+2)}</small>
    <div>{stage===2?'항만 확보':zones[stage+1]}</div></div>
  {:else}
   {#if !covered&&posture<=.32}
    <div class={['aim',{confirmed}]} style:left={cx+'%'} style:top={cy+'%'}>•</div>
    {#if attacker>=0}<div class="alert" style:left={dangerX+'%'} style:top={dangerY+'%'}>!</div>{/if}
    {#if !ammo}<h2>엄폐하여 재장전</h2>{/if}
   {/if}
   <footer><b>{ammo} / 12
    <span class="rounds">{#each Array(12) as _,i}<i class={i<ammo||covered&&i<reload/.52*12?'full':''}></i>{/each}</span>
   </b>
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
 .transition{position:absolute;bottom:10%;left:6%;padding:.45em 1.2em;border-left:5px solid #ffc339;background:linear-gradient(90deg,#0a1528dd,transparent);font:italic 900 clamp(20px,4vh,40px) Arial;animation:enter .4s ease-out both;text-shadow:0 2px 5px #000}
 .transition small{font:700 12px monospace;letter-spacing:.18em}
 @keyframes enter{from{opacity:0;transform:translateX(-22px)}}
 .alert{position:absolute;transform:translate(-50%,-50%);color:white;background:#e52913;box-shadow:0 0 18px #ff4712;border:2px solid white;border-radius:50%;font:900 24px Arial;width:30px;text-align:center}
 .rounds{display:flex;gap:2px;margin-top:4px}
 i{width:5px;height:10px;border-radius:3px 3px 0 0;background:#596470}
 i.full{background:#ffd245}
 @media(max-width:600px){footer label{padding:3px}input[type=range]{width:64px}footer button{font-size:12px;padding:10px}header,footer{font-size:14px}b{padding:6px}i{width:3px}}
 .hit{box-shadow:inset 0 0 15vw red}.flash{background:#fff3}
 header,footer{position:absolute;display:flex;align-items:center;justify-content:space-between;left:3%;right:3%;top:4%;font:italic bold 22px monospace;text-shadow:1px 2px 4px black}
 footer{top:auto;bottom:4%}footer label,footer button{pointer-events:auto}
 b,footer label,strong{background:#071a2cbb;padding:7px 14px}strong{font-size:32px;color:#ffd042}
 .aim.confirmed{border-color:#ffd43a;background:#e683144a;box-shadow:0 0 14px #ffca2f}
 .aim.confirmed::after{content:"×";font:900 38px/26px Arial;position:absolute;inset:0;color:#fff2ba}
 .aim{position:absolute;transform:translate(-50%,-50%);width:26px;line-height:26px;text-align:center;border:2px solid white;border-radius:50%;filter:drop-shadow(0 1px 2px black)}
 h2{position:absolute;top:18%;text-align:center;width:100%;color:#ffd44f;text-shadow:0 2px 4px black}
</style>
