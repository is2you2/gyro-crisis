import * as T from 'three';

// Short-lived tracers and ricochets share one draw call.
export function fireEffects(scene:T.Scene){
 const capacity=80;
 const particles=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial({toneMapped:false}),capacity);
 particles.frustumCulled=false;
 scene.add(particles);
 const pool=Array.from({length:capacity},()=>({
  from:new T.Vector3(),velocity:new T.Vector3(),age:1,ttl:0,color:new T.Color(),
  width:0,length:0,gravity:0
 }));
 let index=0;
 const cursor=new T.Object3D(),forward=new T.Vector3(0,0,1);
 const velocity=new T.Vector3();
 function streak(from:T.Vector3,to:T.Vector3,hot:boolean){
  const p=pool[index++%capacity];
  p.age=0;p.ttl=hot?.22:.095;
  p.from.copy(from);p.velocity.subVectors(to,from).divideScalar(p.ttl);
  p.width=hot?.045:.017;p.length=hot?.73:.48;p.gravity=0;
  p.color.setHex(hot?0xff5120:0xffde82);
 }
 function sparks(at:T.Vector3){
  for(let i=0;i<10;i++){
   const p=pool[index++%capacity];
   p.age=0;p.ttl=.17+Math.random()*.18;p.gravity=11;
   p.from.copy(at);p.velocity.set(Math.random()*5-2.5,Math.random()*3,Math.random()*4-1);
   p.width=.019;p.length=.085;p.color.setHex(i%2?0xffb124:0xfff7c0);
  }
 }
 function step(dt:number){
  particles.count=0;
  for(const p of pool){
   if(p.age>=p.ttl)continue;
   const t=p.age,scale=1-t/p.ttl;
   cursor.position.copy(p.from).addScaledVector(p.velocity,t);
   cursor.position.y-=.5*p.gravity*t*t;
   velocity.copy(p.velocity);velocity.y-=p.gravity*t;
   cursor.quaternion.setFromUnitVectors(forward,velocity.normalize());
   cursor.scale.set(p.width*scale,p.width*scale,p.length);
   cursor.updateMatrix();
   particles.setColorAt(particles.count,p.color);
   particles.setMatrixAt(particles.count++,cursor.matrix);
   p.age+=dt;
  }
  particles.visible=particles.count>0;
  particles.instanceMatrix.needsUpdate=true;
  if(particles.instanceColor)particles.instanceColor.needsUpdate=true;
 }
 return {streak,sparks,step,dispose(){particles.dispose();particles.material.dispose()}};
}
