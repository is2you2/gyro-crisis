import {enemyRounds} from './rounds.js';
import {fireEffects} from './fire.js';
import {motion} from './combat.js';
import {loadPort,placements,stops,relativeToStop,divided,road} from './port.js';
import { SVGRenderer } from 'three/examples/jsm/renderers/SVGRenderer.js';
import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function harbor(canvas:HTMLCanvasElement){
 const context=canvas.getContext('webgl2',{antialias:true});
 const renderer=context?new T.WebGLRenderer({canvas,context}):new SVGRenderer();
 if(renderer instanceof SVGRenderer){
  renderer.domElement.style.cssText='position:fixed;inset:0;pointer-events:none';
  canvas.after(renderer.domElement);
 }
 const scene=new T.Scene(), camera=new T.PerspectiveCamera(52,1,.04,140);
 scene.background=new T.Color(0x83cff6);
 scene.fog=new T.FogExp2(0xc6e2f0,.023);
 const light=new T.DirectionalLight(0xffedd1,2.5);
 light.position.set(20,22,-1);light.target.position.set(6,0,-9);scene.add(light.target);
 if(context&&renderer instanceof T.WebGLRenderer){
  renderer.shadowMap.enabled=true;
  light.castShadow=true;light.shadow.mapSize.set(1024,1024);
  Object.assign(light.shadow.camera,{left:-22,right:22,top:22,bottom:-22,near:1,far:70});
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.normalBias=.027;light.shadow.bias=-.00025;
 }
 scene.add(light,new T.HemisphereLight(0xf2faff,0x85889b,1.85));
 const cube=new T.BoxGeometry(), ball=new T.SphereGeometry(.5,10,8);
 const materials=new Map<number,T.MeshLambertMaterial>();
 function part(parent:T.Object3D,c:number,x:number,y:number,z:number,w:number,h:number,d:number,geo:T.BufferGeometry=cube){
  if(!materials.has(c))materials.set(c,new T.MeshLambertMaterial({color:c,flatShading:true}));
  const mesh=new T.Mesh(geo,materials.get(c));
  mesh.position.set(x,y,z); mesh.scale.set(w,h,d);parent.add(mesh);return mesh;
 }
 const world=new T.Group(), yellow=0xf5aa23, dark=0x172233;
 const block=part.bind(null,world);

 block(0x258eaf,0,-1.4,-25,180,.2,170);
 block(0x777e82,6,-.6,-5,42,1.18,36);
 block(0x777e82,16,-.6,-34,22,1.18,22);
 // Twin piers and the shared loading apron.
 block(0x777e82,32,-.6,-43,36,1.18,8);
 block(0x777e82,32,-.6,-86,36,1.18,28);
 for(const side of [-1,1]){
  const x=32+side*9;
  block(0x777e82,x,-.6,-59.5,17,1.18,25);
  const paint=side<0?0x20bedc:0xf79028;
  for(const edge of [-1,1]){
   block(paint,x+edge*6,.01,-57,.26,.02,31);
   for(let z=-46;z>=-70;z-=6){
    block(dark,x+edge*6,1.85,z,.23,3.7,.23);
    block(paint,x+edge*6,3.6,z,.35,.5,.35);
   }
  }
 }
 // East quay and the loading gantry at the end of the dogleg.
 block(0x777e82,36,-.6,-23,18,1.18,32);
 for(const x of [22,42]){
  block(dark,x,3,-34,1,6,1);
  for(let i=0;i<5;i++)block(yellow,x,.4+i*.55,-34,1.04,.24,1.04);
  block(yellow,x,0,-28,.15,.02,16);
 }
 block(yellow,32,6,-34,21,1.25,1.2);
 for(let i=0;i<28;i++)block(dark,22.5+i*.7,6,-33.38,.27,1.22,.04).rotation.z=-.42;
 block(0x777e82,-7,-.6,-30,16,1.18,14);
 block(0x777e82,4,-.6,-36,6,1.18,5);
 part(scene,0x777e82,-7,-.6,-44,24,1.18,24,new T.CylinderGeometry(.5,.5,1,48));
 for(let i=0;i<stops.length;i++){
  for(const team of divided(i)?[0,1]:[0])for(const x of [-2.6,2.6]){
   const p=relativeToStop(i,x+road(i,team),-6);
   block(yellow,p.x,0,p.z,.09,.01,12).rotation.y=stops[i].yaw;
  }
 }
 for(const [x,z,angle,scale=1,height=0] of placements.barrier)
 {
  block(0x475565,x,height+.002,z,2*scale,.014,.65*scale).rotation.y=angle;
  if(!height)continue;
  function steel(u:number,y:number,v:number,w:number,h:number,d:number,c=0x313e4a){
   const xx=x+u*Math.cos(angle)+v*Math.sin(angle);
   const zz=z-u*Math.sin(angle)+v*Math.cos(angle);
   block(c,xx,y,zz,w,h,d).rotation.y=angle;
  }
  steel(0,height-.11,-1.9,3.9,.21,4.6);
  steel(0,height-.08,.43,3.9,.09,.07,yellow);
  for(const side of [-1,1]){
   for(const v of [0,-4]){
    steel(side*1.72,height/2,v,.21,height,.21);
    steel(side*1.72,.34,v,.25,.66,.25,yellow);
   }
   for(let i=0;i<5;i++)steel(side*1.85,height+.52,-i,.06,1.05,.06,yellow);
   for(const h of [.55,1.05])steel(side*1.85,height+h,-2,.07,.065,4.1,yellow);
  }
 }
 // Slab joints, dock edge stripes and steel drain grates.
 for(let z=-42;z<13;z+=4){
  block(0x52585f,z<-23?16:6,-.003,z,z<-23?22:41,.01,.035);
 }
 for(let i=0;i<stops.length;i++){
  if(divided(i))continue;
  const angle=stops[i].yaw;
  for(const side of [-1,1]){
   const drain=relativeToStop(i,side*3.1,-7);
   block(0x383f46,drain.x,.006,drain.z,.24,.012,11).rotation.y=angle;
   for(let k=0;k<82;k++){
    const slat=relativeToStop(i,side*3.1,-1.6-k*.13);
    block(0x777f82,slat.x,.014,slat.z,.22,.012,.058).rotation.y=angle;
   }
  }
  for(let k=-4;k<=4;k++){
   const tape=relativeToStop(i,k*.37,-5.3);
   block(0xe7aa36,tape.x,.007,tape.z,.18,.012,.6).rotation.y=angle-.5;
  }
 }
 for(let i=-14;i<27;i+=4)block(0x626969,i,-.006,-5,.028,.01,36);
 for(const id of ['cargo','warehouse','crane'] as const){
  const [width,depth]={cargo:[6,3.5],warehouse:[18,21],crane:[7,6]}[id];
  for(const [x,z,yaw] of placements[id]){
   block(0x495461,x-.28,.001,z-.22,width,.015,depth).rotation.y=yaw;
  }
 }
 const fallback=new T.Group();scene.add(fallback);
 for(const [x,z,angle,scale=1,height=0] of placements.barrier){
  part(fallback,0xb9b4a5,x,height+.38*scale,z,1.9*scale,.76*scale,.5*scale).rotation.y=angle;
 }
 for(const [x,z,yaw] of placements.cargo)
  part(fallback,0x146880,x,2.6,z,5.6,5.2,3).rotation.y=yaw;
 for(const [x,z,yaw] of placements.crane){
  part(fallback,yellow,x,6,z,1,12,1);
  part(fallback,yellow,x,12,z,18,.7,1).rotation.y=yaw;
 }
 part(fallback,0x285282,10,4,-39,17,8,20);
 // Batch the static port by material.
 world.updateMatrixWorld();
 const batches=new Map<T.Material,T.BufferGeometry[]>();
 for(const object of world.children){
  const m=object as T.Mesh<T.BufferGeometry,T.Material>;
  if(!batches.has(m.material))batches.set(m.material,[]);
  batches.get(m.material)!.push(cube.clone().applyMatrix4(m.matrixWorld));
 }
 for(const [material,parts] of batches){
  const batch=new T.Mesh(mergeGeometries(parts),material);
  batch.receiveShadow=true;scene.add(batch);
 }
 function soldier(friend:boolean){
  const g=new T.Group(), armor=friend?0x1564dd:0xe72817;
  const add=part.bind(null,g);
  add(dark,0,1.05,0,.48,.69,.33,ball);
  add(armor,0,1.24,0,.51,.44,.35);
  add(dark,0,1.59,0,.34,.43,.34,ball);
  add(armor,0,1.74,0,.39,.27,.39,ball);
  add(friend?0xffb322:0x091423,0,1.65,.15,.31,.115,.094);
  for(const a of [-1,1]){
   add(dark,a*.14,.53,0,.225,.93,.26,ball).rotation.z=a*.12;
   add(dark,a*.2,.12,.06,.21,.22,.36);
   add(armor,a*.17,.46,.12,.15,.17,.1);
   add(armor,a*.29,1.36,0,.21,.27,.28,ball);
   add(dark,a*.25,1.3,.21,.18,.2,.56,ball).rotation.y=-a*.37;
   add(0x552e2c,a*.115,1.13,.19,.19,.22,.1);
  }
  add(0x161b23,0,1.43,.48,.13,.15,.62);
  add(0x424856,0,1.44,.82,.08,.08,.18);
  add(dark,0,1.31,.5,.1,.29,.13);
  scene.add(g);return g;
 }
 const squad=Array.from({length:4},()=>({model:soldier(true),pose:motion()}));
 const targets=Array.from({length:5},()=>{
  const model=soldier(false);

  return {model,pose:motion(),dead:false,down:false};
 });
 const grenade=new T.Group();scene.add(grenade);
 part(grenade,0x283a28,0,0,0,.21,.28,.21,ball);
 part(grenade,dark,0,.14,0,.1,.08,.1);
 part(grenade,0xb6babd,.06,.18,0,.2,.03,.05);
 const band=part(grenade,yellow,0,.015,0,.17,.08,.17);
 const signal=new T.MeshLambertMaterial({color:0xff6100,emissive:0xb13300});
 band.material=signal;
 const blast=new T.Mesh(ball,new T.MeshBasicMaterial({color:0xffbd4c,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
 scene.add(blast);blast.visible=grenade.visible=false;
 const fx=fireEffects(scene),rounds=enemyRounds(scene);
 let disposed=false;
 let port:Awaited<ReturnType<typeof loadPort>>|undefined;
 if(context)loadPort().then(loaded=>{
  if(disposed){loaded.dispose();return}
  port=loaded;scene.add(port.group);fallback.visible=false;
  squad.forEach(({model,pose},i)=>loaded.equip(model,pose,(i+1) as 1|2|3|4));
  for(const {model,pose} of targets)port.equip(model,pose);
 }).catch(error=>console.error('Harbor asset load failed',error));
 function resize(){
  camera.aspect=canvas.clientWidth/canvas.clientHeight;
  camera.fov=Math.max(44,2*Math.atan(.82/camera.aspect)*180/Math.PI);
  camera.updateProjectionMatrix();
  if(renderer instanceof T.WebGLRenderer)renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
 }
 resize();window.addEventListener('resize',resize);
 return {get rigged(){return !!port},grenade,blast,signal,rounds,fx,renderer,scene,camera,targets,squad,update(dt:number){port?.update(camera,dt);fx.step(dt)},dispose(){
  disposed=true;signal.dispose();blast.material.dispose();rounds.dispose();fx.dispose();port?.dispose();
  window.removeEventListener('resize',resize);
  scene.traverse(m=>{if(m instanceof T.Mesh)m.geometry.dispose()});
  materials.forEach(m=>m.dispose());if(renderer instanceof T.WebGLRenderer)renderer.dispose();else renderer.domElement.remove();
 }};
}
