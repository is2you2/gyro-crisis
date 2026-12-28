import * as T from 'three';
import {GLTFLoader, type GLTF} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {clone} from 'three/examples/jsm/utils/SkeletonUtils.js';

const half = Math.PI/2;
export const stops = [
 {x:0,z:8,yaw:0}, {x:0,z:-6,yaw:-half}, {x:14,z:-6,yaw:0}
];
export function relativeToStop(stage:number,x:number,z:number){
 const a=stops[stage];
 return new T.Vector3(a.x,0,a.z).add(new T.Vector3(x,0,z).applyAxisAngle(new T.Vector3(0,1,0),a.yaw));
}
const names=['cargo','warehouse','barrier','crane','player','enemy'] as const;
type Asset=typeof names[number];
type Prop=Exclude<Asset,'player'|'enemy'>;
type Placement=[number,number,number]; // world x, z, heading
// Modular interpretation of the pier: west crane apron, eastern warehouse, north bridge.
export const placements:Record<Prop,Placement[]>={
 cargo:[[-8,6,half],[8,9,-half],[-9,-2,half],[8,3,0],[16,4,0],[23,0,half],
  [-4,-15,0],[2,-15,0],[6,-19,half],[22,-12,half],[25,-19,0],[-2,-33,0]],
 warehouse:[[15,-33,0]],crane:[[-11,-10,-.38],[-6,-42,.35]],barrier:[]
};
for(let stage=0;stage<stops.length;stage++){
 for(const x of [-4,-2,0,2,4]){
  const p=relativeToStop(stage,x,x===0?-10:-8);
  placements.barrier.push([p.x,p.z,stops[stage].yaw]);
 }
}

// Rotate blue pigment only. All squad members share the same texture and geometry.
export function squadMaterial(source:T.MeshStandardMaterial,slot:1|2|3|4){
 const m=source.clone();
 const angle=[0,2.09,-2.09,Math.PI][slot-1];
 m.onBeforeCompile=shader=>{
  shader.uniforms.hue={value:angle};
  shader.fragmentShader='uniform float hue;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
   #include <map_fragment>
   vec3 rgb=diffuseColor.rgb;
   float mask=smoothstep(.015,.105,rgb.b-max(rgb.r,rgb.g));
   vec3 axis=vec3(.577350269);
   vec3 rotated=rgb*cos(hue)+cross(axis,rgb)*sin(hue)+axis*dot(axis,rgb)*(1.-cos(hue));
   diffuseColor.rgb=mix(rgb,max(vec3(0.),rotated),mask);
  `);
 };
 return m;
}

export async function loadPort(){
 const assets={} as Record<Asset,GLTF>;
 const loader=new GLTFLoader();
 const materials=new Set<T.Material>(), geometries=new Set<T.BufferGeometry>();
 const batches:T.InstancedMesh[]=[];
 const skeletons=new Set<T.Skeleton>();
 function dispose(){
  const textures=new Set<T.Texture>();
  for(const m of materials){
   for(const t of Object.values(m))if(t instanceof T.Texture)textures.add(t);
   m.dispose();
  }
  textures.forEach(t=>{t.dispose();(t.image as ImageBitmap)?.close?.()});
  geometries.forEach(g=>g.dispose());
  batches.forEach(b=>b.dispose());
  skeletons.forEach(s=>s.dispose());
 }
 const loads=await Promise.allSettled(names.map(async id=>{
  const gltf=assets[id]=await loader.loadAsync('./models/'+id+'.glb');
  gltf.scene.traverse(obj=>{
   if(obj instanceof T.Mesh){materials.add(obj.material);geometries.add(obj.geometry)}
  });
 }));
 for(const result of loads)if(result.status==='rejected'){dispose();throw result.reason}
 const group=new T.Group();
 const updates:((cam:T.Camera,f:T.Frustum,dt:number,moving:boolean)=>void)[]=[];
 const frustum=new T.Frustum(),vp=new T.Matrix4();
 // Width in metres, then distance to switch to the lower mesh.
 const dimensions={barrier:[1.92,14],cargo:[5.6,16],warehouse:[17,32],crane:[18,26]};
 for(const id of Object.keys(placements) as Prop[]){
  const [width,cutoff]=dimensions[id];
  const lods=[0,1].map(level=>{
   const source=assets[id].scene.getObjectByName(id+'_LOD'+level) as T.Mesh;
   const geometry=source.geometry;
   geometry.computeBoundingBox();
   const box=geometry.boundingBox!,center=box.getCenter(new T.Vector3());
   geometry.translate(-center.x,-box.min.y,-center.z);
   const scale=width/(box.max.x-box.min.x);
   geometry.scale(scale,scale,scale);
   geometry.computeBoundingSphere();
   const batch=new T.InstancedMesh(geometry,source.material,placements[id].length);
   // Individual instances are culled below, before submitting either batch.
   batch.frustumCulled=false;
   batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
   group.add(batch);batches.push(batch);return batch;
  });
  const items=placements[id].map(([x,z,angle])=>{
   const matrix=new T.Matrix4().makeRotationY(angle).setPosition(x,0,z);
   const sphere=lods[0].geometry.boundingSphere!.clone().applyMatrix4(matrix);
   return {matrix,sphere};
  });
  updates.push((cam,f)=>{
   for(const b of lods)b.count=0;
   for(const {matrix,sphere} of items){
    if(!f.intersectsSphere(sphere))continue;
    const b=lods[cam.position.distanceTo(sphere.center)>cutoff?1:0];
    b.setMatrixAt(b.count++,matrix);
   }
   for(const b of lods){b.visible=b.count>0;if(b.visible)b.instanceMatrix.needsUpdate=true}
  });
 }
 function equip(parent:T.Group,slot?:1|2|3|4){
  const id=slot?'player':'enemy',asset=assets[id],body=clone(asset.scene);
  const parts=[0,1,2].map(i=>body.getObjectByName(id+'_LOD'+i) as T.SkinnedMesh);
  if(slot){
   const mat=squadMaterial(parts[0].material as T.MeshStandardMaterial,slot);
   materials.add(mat);parts.forEach(p=>p.material=mat);
  }
  for(const part of parts)skeletons.add(part.skeleton);
  const mixer=new T.AnimationMixer(body);
  const action=(name:string)=>mixer.clipAction(asset.animations.find(a=>a.name===name)!);
  const idle=action('Walking'),run=action('Running');
  // No idle clip in the enemy file. Hold one frame of its walk.
  idle.paused=true;idle.play();mixer.update(0);
  parent.children.forEach(m=>m.visible=false);parent.add(body);
  const point=new T.Vector3();
  let running=false;
  updates.push((cam,_,dt,moving)=>{
   const d=parent.getWorldPosition(point).distanceTo(cam.position);
   const level=d<7?0:d<14?1:2;
   parts.forEach((p,i)=>p.visible=i===level);
   if(slot&&moving!==running){
    running=moving;
    (moving?idle:run).stop();(moving?run:idle).reset().play();
   }
   if(running)mixer.update(dt);else if(slot)mixer.update(0);
  });
 }
 return {group,equip,dispose,update(cam:T.Camera,dt:number,moving:boolean){
  cam.updateMatrixWorld();
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));
  for(const update of updates)update(cam,frustum,dt,moving);
 }};
}
