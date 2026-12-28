import {loadPort,placements,stops,relativeToStop} from './port.js';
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
 light.position.set(6,10,4);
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
 const positions=[-4,-2,0,2,4];
 block(0x258eaf,0,-1.4,-25,180,.2,170);
 block(0x777e82,6,-.6,-5,42,1.18,36);
 block(0x777e82,16,-.6,-34,22,1.18,22);
 block(0x777e82,-7,-.6,-30,16,1.18,14);
 block(0x777e82,4,-.6,-36,6,1.18,5);
 part(scene,0x777e82,-7,-.6,-44,24,1.18,24,new T.CylinderGeometry(.5,.5,1,48));
 for(let i=0;i<3;i++){
  for(const x of [-2.6,2.6]){
   const p=relativeToStop(i,x,-6);
   block(yellow,p.x,0,p.z,.09,.01,12).rotation.y=stops[i].yaw;
  }
  for(const x of positions){
   const p=relativeToStop(i,x,x===0?-10:-8);
   block(0x475565,p.x,0,p.z,2.1,.012,.84).rotation.y=stops[i].yaw;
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
 for(let i=0;i<3;i++)for(const x of positions){
  const p=relativeToStop(i,x,x===0?-10:-8);
  part(fallback,0xb9b4a5,p.x,.46,p.z,1.85,.92,.6).rotation.y=stops[i].yaw;
 }
 for(const [x,z,yaw] of placements.cargo)
  part(fallback,0x146880,x,2.6,z,5.6,5.2,3).rotation.y=yaw;
 for(const [x,z,yaw] of placements.crane){
  part(fallback,yellow,x,6,z,1,12,1);
  part(fallback,yellow,x,12,z,18,.7,1).rotation.y=yaw;
 }
 part(fallback,0x285282,15,4,-33,17,8,20);
 // Batch the static port by material.
 world.updateMatrixWorld();
 const batches=new Map<T.Material,T.BufferGeometry[]>();
 for(const object of world.children){
  const m=object as T.Mesh<T.BufferGeometry,T.Material>;
  if(!batches.has(m.material))batches.set(m.material,[]);
  batches.get(m.material)!.push(cube.clone().applyMatrix4(m.matrixWorld));
 }
 for(const [material,parts] of batches)scene.add(new T.Mesh(mergeGeometries(parts),material));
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
 const ally=soldier(true);ally.rotation.y=Math.PI;
 const targets=positions.map(x=>{
  const model=soldier(false);
  model.rotation.y=-Math.atan2(x,8);
  return {model,x,dead:false,down:false};
 });
 let disposed=false;
 let port:Awaited<ReturnType<typeof loadPort>>|undefined;
 if(context)loadPort().then(loaded=>{
  if(disposed){loaded.dispose();return}
  port=loaded;scene.add(port.group);fallback.visible=false;
  port.equip(ally,1);
  for(const {model} of targets)port.equip(model);
 }).catch(error=>console.error('Harbor asset load failed',error));
 function resize(){
  camera.aspect=canvas.clientWidth/canvas.clientHeight;
  camera.fov=Math.max(44,2*Math.atan(.82/camera.aspect)*180/Math.PI);
  camera.updateProjectionMatrix();
  if(renderer instanceof T.WebGLRenderer)renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
 }
 resize();window.addEventListener('resize',resize);
 return {renderer,scene,camera,targets,ally,update(dt:number,moving:boolean){port?.update(camera,dt,moving)},dispose(){
  disposed=true;port?.dispose();
  window.removeEventListener('resize',resize);
  scene.traverse(m=>{if(m instanceof T.Mesh)m.geometry.dispose()});
  materials.forEach(m=>m.dispose());if(renderer instanceof T.WebGLRenderer)renderer.dispose();else renderer.domElement.remove();
 }};
}
