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
 block(0x697480,0,-.11,-20,44,.2,70);
 block(0x258eaf,0,-.4,-52,170,.3,80);
 for(let i=0;i<65;i++){
  const x=i%2? -1:1,z=9-i;
  block(yellow,x*2,0,z,.09,.01,1.7);
  block(0x505e66,0,-.003,z,33,.01,.02);
  if(i%4===0)block(0xe6dfc2,0,0,z,.13,.01,1.8);
 }
 for(const s of [-1,1]){
  for(let i=0;i<8;i++){
   const x=s*(7.4+i%3),z=7-6.3*i;
   for(let j=0;j<1+(i%3===1?1:0);j++){
    const y=1.31+j*2.65,c=[0x146880,0xe05529,0x285282,0xb53524][(i+j+(s+1)/2)%4];
    block(c,x,y,z,3,2.6,6);
    for(let k=-14;k<=14;k++)block(c,x-s*1.51,y,z+k*.2,.09,2.4,.084);
    for(const a of [-1,1]){
     block(0x83939a,x+a*.75,y,z+3.04,.06,2.48,.07);
     block(dark,x,y+a*1.26,z,3.08,.09,6.1);
    }
    block(0xffefcf,x+.28,y+.6,z+3.02,.4,.25,.05);
   }
  }
  for(let i=0;i<3;i++){
   const x=s*(7+i*6),z=-31-i*6;
   for(const a of [-1,1]){
    block(yellow,x+a*3,6,z,.56,12,.7).rotation.z=a*.13;
    block(dark,x+a*3.7,.5,z,1.2,1,2);
    block(dark,x+a*3,15,z,.06,10,.06).rotation.z=-a*.72;
   }
   block(yellow,x,12,z,14,.75,1);
   block(yellow,x,15,z,.57,6,1);
   for(let j=-6;j<7;j++)block(dark,x+j,12.76,z,.04,.8,.04);
   block(dark,x,13.15,z,14,.04,.04);
   block(dark,x+4,9,z,.08,6,.08);
   block(yellow,x+4,6,z,2,.4,.6);
  }
 }
 const positions=[-4,-2,0,2,4];
 for(let stage=0;stage<3;stage++){
  for(const x of positions){
   const z=-stage*12+(x===0?-2:0);
   block(0xb9b4a5,x,.46,z,1.68,.92,.6);
   block(0x888b89,x,.14,z,1.79,.28,.83);
   for(let i=-2;i<=2;i++)block(i%2?yellow:dark,x+i*.29,.77,z+.31,.28,.19,.03).rotation.z=-.3;
   block(0x475565,x-.25,0,z,2.25,.012,1.3);
  }
 }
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
 function resize(){
  camera.aspect=canvas.clientWidth/canvas.clientHeight;
  camera.fov=Math.max(44,2*Math.atan(.82/camera.aspect)*180/Math.PI);
  camera.updateProjectionMatrix();
  if(renderer instanceof T.WebGLRenderer)renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
 }
 resize();window.addEventListener('resize',resize);
 return {renderer,scene,camera,targets,ally,dispose(){
  window.removeEventListener('resize',resize);
  scene.traverse(m=>{if(m instanceof T.Mesh)m.geometry.dispose()});
  materials.forEach(m=>m.dispose());if(renderer instanceof T.WebGLRenderer)renderer.dispose();else renderer.domElement.remove();
 }};
}
