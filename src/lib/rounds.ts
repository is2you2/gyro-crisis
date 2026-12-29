import * as T from 'three';

// A fixed flight time gives the same dodge window at every firing position.
// The path is locked at launch, including when the player ducks or turns.
export const dangerFlight = .5;
const normalFlight = .52 / 1.5;

function halo(color: string) {
 const canvas = document.createElement('canvas');
 canvas.width = canvas.height = 96;
 const ctx = canvas.getContext('2d')!;
 const glow = ctx.createRadialGradient(48,48,0,48,48,48);
 glow.addColorStop(0,'#ffffff');
 glow.addColorStop(.085,'#fffed8');
 glow.addColorStop(.18,color);
 glow.addColorStop(.33,color);
 glow.addColorStop(.36,color+'ef');
 glow.addColorStop(.59,color+'7a');
 glow.addColorStop(1,color+'00');
 ctx.fillStyle = glow;
 ctx.fillRect(0,0,96,96);
 const map = new T.CanvasTexture(canvas);
 map.colorSpace = T.SRGBColorSpace;
 return new T.SpriteMaterial({map,depthWrite:false,toneMapped:false,fog:false});
}

export function enemyRounds(scene:T.Scene) {
 const sphere = new T.SphereGeometry(1,12,8);
 // Tip points back along the path.
 const taper = new T.ConeGeometry(1,1,10).translate(0,.5,0).rotateX(-Math.PI/2);
 const up = new T.Vector3(0,0,1);
 const direction = new T.Vector3();
 const red=halo('#ff0010'),gold=halo('#ffaf10');
 function create(danger:boolean) {
  const color = danger ? 0xff0619 : 0xffac0a;
  const head = new T.Mesh(sphere,new T.MeshBasicMaterial({
   color:danger?0xff3627:0xffe587,toneMapped:false,fog:false,depthWrite:false
  }));
  const tail = new T.Mesh(taper,new T.MeshBasicMaterial({
   color,transparent:true,opacity:.78,depthWrite:false,toneMapped:false,fog:false
  }));
  const aura = new T.Sprite(danger?red:gold);
  aura.renderOrder=danger?3:2;
  const group = new T.Group();
  group.add(head,tail,aura);
  group.visible=false;
  scene.add(group);
  return {danger,group,head,tail,aura,start:new T.Vector3(),end:new T.Vector3(),
   age:0,duration:danger?dangerFlight:normalFlight,distance:0};
 }
 // The single damaging shot has its own slot, independent of cosmetic fire.
 const hot=create(true);
 const pool=[hot,...Array.from({length:5},()=>create(false))];
 function place(p:typeof hot) {
  const t=p.age/p.duration;
  p.group.position.lerpVectors(p.start,p.end,t);
  const r=p.danger ? .155 : .095;
  // Keep a readable silhouette at launch without filling the screen on arrival.
  const radius=r*(1-.63*t*t);
  p.head.scale.setScalar(radius);
  p.tail.scale.set(radius*.85,radius*.85,Math.min(t*p.distance,p.danger?2.8:1.65));
  p.aura.scale.setScalar(radius*6);

 }
 function launch(from:T.Vector3,to:T.Vector3,danger:boolean,age=0) {
  const p=danger?hot:pool.find(r=>!r.danger&&!r.group.visible);
  if(!p||p.group.visible)return;
  p.start.copy(from);p.end.copy(to);
  p.distance=from.distanceTo(to);
  p.tail.quaternion.setFromUnitVectors(up,direction.subVectors(to,from).normalize());
  p.age=age;p.group.visible=true;
  place(p);
 }
 function advance(dt:number) {
  let impact=false;
  for(const p of pool){
   if(!p.group.visible)continue;
   p.age+=dt;
   if(p.age>=p.duration){
    p.group.visible=false;
    if(p.danger)impact=true;
   }else place(p);
  }
  return impact;
 }
 return {
  launch,advance,
  get incoming(){return hot.group.visible},
  clear(){for(const p of pool)p.group.visible=false},
  dispose(){
   sphere.dispose();taper.dispose();
   for(const m of [red,gold]){m.map?.dispose();m.dispose()}
   for(const p of pool){
    p.head.material.dispose();p.tail.material.dispose();

    scene.remove(p.group);
   }
  }
 };
}
