import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function motion(){
 return {role:"rifle" as "rifle"|"sniper"|"rush"|"grenadier",cast:0,brace:0,step:0,hand:new T.Vector3(),duck:0, stride:0, kick:0, fall:0, time:0, side:1, windup:0,muzzle:new T.Vector3()};
}
export type Motion = ReturnType<typeof motion>;
export const ease=(v:number)=>T.MathUtils.smoothstep(v,0,1);

export function rifleGeometry(){
 const pieces:T.BufferGeometry[]=[];
 function box(x:number,y:number,z:number,w:number,h:number,d:number,c:number){
  const g=new T.BoxGeometry(w,h,d).translate(x,y,z);
  const rgb=new T.Color(c);
  const data=new Float32Array(g.attributes.position.count*3);
  for(let i=0;i<data.length;i+=3)rgb.toArray(data,i);
  g.setAttribute('color',new T.BufferAttribute(data,3));pieces.push(g);
 }
 box(0,0,0,.085,.104,.35,0x323a43);
 box(0,-.065,-.09,.06,.12,.06,0x181c20);
 box(0,-.095,.08,.066,.15,.085,0x252729);
 box(0,.07,-.06,.05,.05,.115,0x10161a);
 box(0,0,.21,.068,.076,.18,0x192331);
 box(0,0,.34,.037,.037,.15,0x40454d);
 box(0,0,.42,.048,.048,.058,0x19191c);
 for(let i=0;i<6;i++)box(0,.002,.14+i*.025,.075,.08,.01,0x49515b);
 return mergeGeometries(pieces);
}

// Aim bones in character space. The supplied rigs have different local bone axes.
export function combatRig(body:T.Object3D, mesh:T.SkinnedMesh, clip:T.AnimationClip,
 gun:T.Mesh, flame:T.Mesh, pose:Motion){
 const mixer=new T.AnimationMixer(body);
 const run=mixer.clipAction(clip).play();
 const bone=(name:string)=>mesh.skeleton.bones.find(b=>b.name.endsWith(name))!;
 const hips=bone('Hips'),spine=bone('Spine'),neck=bone('Neck');
 const rest=hips.position.clone();
 const base=mesh.skeleton.bones.map(b=>b.quaternion.clone());
 const v=new T.Vector3(),rot=new T.Quaternion(),inv=new T.Quaternion();
 const rootQ=new T.Quaternion(),localQ=new T.Quaternion();
 function aim(b:T.Bone,end:T.Bone,x:number,y:number,z:number){
  b.parent!.getWorldQuaternion(inv).invert();
  v.set(x,y,z).normalize().applyQuaternion(rootQ).applyQuaternion(inv);
  const from=new T.Vector3().copy(end.position).normalize().applyQuaternion(b.quaternion);
  b.quaternion.premultiply(rot.setFromUnitVectors(from,v));
 }
 function bend(b:T.Bone,pitch:number,roll:number){
  b.parent!.getWorldQuaternion(inv).invert();
  localQ.multiplyQuaternions(inv,rootQ);
  rot.setFromEuler(new T.Euler(pitch,0,roll));
  b.quaternion.premultiply(localQ.clone().multiply(rot).multiply(localQ.invert()));
 }
 const limbs=['Left','Right'].map((s,i)=>({
  sign:i?-1:1, thigh:bone(s+'UpLeg'),shin:bone(s+'Leg'),foot:bone(s+'Foot'),
  shoulder:bone(s+'Arm'),elbow:bone(s+'ForeArm'),hand:bone(s+'Hand')
 }));
 const grip=new T.Vector3();
 body.add(gun);gun.add(flame);
 return (dt:number)=>{
  const {cast,brace,step,duck,kick,fall,stride,time,side,windup}=pose;
  const death=ease(fall/.64),flinch=Math.sin(Math.min(1,fall/.24)*Math.PI);
  // Wind up, release at cast=1, then recover with the arm extended.
  const draw=ease(cast/.65)*(1-ease((cast-.72)/.28));
  const sweep=ease((cast-.72)/.28)*(1-ease((cast-1)/.45));
  const lean=-draw*.38+sweep*.46+brace*.18+duck*.79+.12+Math.sin(time*3)*.017-kick*.13-flinch*.52;
  body.getWorldQuaternion(rootQ);
  // Restore bind pose before applying an absolute run weight and additive upper-body pose.
  hips.position.copy(rest);
  mesh.skeleton.bones.forEach((b,i)=>b.quaternion.copy(base[i]));
  if(stride>0){run.setEffectiveWeight(stride);mixer.update(dt*1.15)}
  if(stride<.01){
   // Lower the pelvis according to the bent leg length, keeping the soles grounded.
   const crouch=.28+duck*1.02;
   hips.position.y-=.018+.82*(Math.cos(.28)-Math.cos(crouch))+.35*death;
   hips.position.z-=.16*duck;
   for(const {sign,thigh,shin,foot} of limbs){
    const flex=crouch+death*.53+Math.max(0,sign*step)*.29;
    aim(thigh,shin,sign*.22+step*.31,-Math.cos(flex),Math.sin(flex));
    aim(shin,foot,sign*.11,-Math.cos(flex),-Math.sin(flex));
    bend(foot,-.07-(crouch-.28),0);
   }
  }
  bend(spine,lean,step*.16+draw*.22-sweep*.25+side*(.04+death*.65+flinch*.2));
  bend(neck,-lean*.82-flinch*.2,0);
  for(const {sign,shoulder,elbow,hand} of limbs){
   const left=sign>0;
   if(left && (draw||sweep)){
    const weight=draw+sweep;
    aim(shoulder,elbow,.32+draw*.61,-.82+draw*1.2+sweep*1.45,.92-draw*1.6);
    aim(elbow,hand,-1.15+weight*1.08,.69+draw*.35-sweep*.56,1-draw*1.3);
    continue;
   }
   aim(shoulder,elbow,sign*(.32+death+brace*.18),-.82+brace*.32,left?.92:.5);
   aim(elbow,hand,-sign*(left?1.15:.59),.69-kick*.08-duck*.7-death*1.8,1);
  }
  limbs[0].hand.getWorldPosition(pose.hand);
  // Weapon follows the right wrist, including recoil, cover and hit reactions.
  body.worldToLocal(limbs[1].hand.getWorldPosition(grip));
  gun.position.copy(grip).add(v.set(.025,.075,.085-kick*.045));
  gun.rotation.set(.55*(draw+sweep)+.52*duck+.36*stride-kick*.18+.97*death,-.12,0);
  const size=kick>.36?.117*kick:windup*.085;
  flame.visible=size>.005&&fall===0;
  flame.scale.set(size,size,size*1.65);
  flame.getWorldPosition(pose.muzzle);
 };
}
