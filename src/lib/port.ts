import {combatRig,rifleGeometry,type Motion} from './combat.js';
import * as T from 'three';
import {GLTFLoader, type GLTF} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {clone} from 'three/examples/jsm/utils/SkeletonUtils.js';

const half = Math.PI/2;
export const stops = [
 {x:0,z:8,yaw:0}, {x:0,z:-6,yaw:-half}, {x:14,z:-6,yaw:0},
 {x:14,z:-22,yaw:-half}, {x:32,z:-22,yaw:0}
];
export function relativeToStop(stage:number,x:number,z:number){
 const a=stops[stage];
 return new T.Vector3(a.x,0,a.z).add(new T.Vector3(x,0,z).applyAxisAngle(new T.Vector3(0,1,0),a.yaw));
}
const names=['cargo','warehouse','barrier','crane','player','enemy'] as const;
type Asset=typeof names[number];
type Prop=Exclude<Asset,'player'|'enemy'>;
type Placement=[number,number,number,number?,number?]; // world x, z, heading
// Modular interpretation of the pier: west crane apron, eastern warehouse, north bridge.
export const placements:Record<Prop,Placement[]>={
 cargo:[[-8,6,half],[8,9,-half],[-9,-2,half],[8,3,0],[16,4,0],[23,0,half],
  [-4,-15,0],[2,-15,0],[6,-19,half],[21,-10,half],[40,-35,0],[25,-11,0],[24,-33,half],[39,-26,half],[34,-37,0],[40,-16,0],[-2,-33,0]],
 warehouse:[[14,-39,0]],crane:[[-11,-10,-.38],[-6,-42,.35]],barrier:[]
};
// Per-encounter lanes: lateral offset, distance and time of arrival.
export const lanes=[
 [[-4,8,0],[-2,9,.58],[0,11,1.25],[1.95,7,.28],[4.7,10,1.9]],
 [[-4.9,10,1.3],[-2.4,7,0],[.1,8,.75],[2.55,11,1.85],[4.1,7,.36]],
 [[-5.6,11,.7],[-2.8,8,1.45],[0,6,0],[2.7,9,.45],[4.7,7,2]],
 [[-4.6,10,.4],[-2.2,7,1.1],[0,9,0],[2.5,8,.85],[4.9,11,1.4]],
 [[-3.8,8,1.2],[-1.9,10,.4],[.3,12,0],[2.6,6,.75],[5.2,10,1.6]]
];
export function elevation(stage:number,index:number){
 if(stage===3&&index===0)return 1.8;
 if(stage===4&&index===2)return 2.35;
 if(stage===1&&index===3)return 2.1;
 if(stage===2&&index===0)return 2.55;
 if(stage===2&&index===4)return 1.75;
 return 0;
}
for(let stage=0;stage<stops.length;stage++){
 for(const [x,depth,scale,height] of [...lanes[stage].map(([x,d],i)=>[x,d,1.19,elevation(stage,i)]),[0,1.17,1.58],[-3,1.17,1.58],[3,1.17,1.58],[-2.03,3.95,1.23]]){
  const p=relativeToStop(stage,x,-depth);
  placements.barrier.push([p.x,p.z,stops[stage].yaw,scale,height]);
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
 const updates:((cam:T.Camera,f:T.Frustum,dt:number)=>void)[]=[];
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
   batch.frustumCulled=false;batch.receiveShadow=true;batch.castShadow=true;
   batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
   group.add(batch);batches.push(batch);return batch;
  });
  const items=placements[id].map(([x,z,angle,scale=1,height=0])=>{
   const matrix=new T.Matrix4().makeRotationY(angle).scale(new T.Vector3(scale,scale,scale)).setPosition(x,height,z);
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
 const rifle=rifleGeometry(),paint=new T.MeshStandardMaterial({vertexColors:true});
 const burst=new T.OctahedronGeometry(1),glow=new T.MeshBasicMaterial({color:0xffc43e});
 geometries.add(rifle);geometries.add(burst);materials.add(paint);materials.add(glow);
 // Reuse the enemy texture and recolor only the red armor panels.
 const armor=new Map<Motion['role'],T.Material>();
 function roleArmor(source:T.MeshStandardMaterial,role:Motion['role']){
  if(role==='rifle')return source;
  const cached=armor.get(role);
  if(cached)return cached;
  const mat=source.clone();
  const tint=new T.Color({sniper:0xb486ff,rush:0xff526f,grenadier:0xffaa20}[role]);
  mat.onBeforeCompile=shader=>{
   shader.uniforms.armorTint={value:tint};
   shader.fragmentShader='uniform vec3 armorTint;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
    #include <map_fragment>
    vec3 baseArmor=diffuseColor.rgb;
    float weight=smoothstep(.02,.12,baseArmor.r-max(baseArmor.g,baseArmor.b));
    diffuseColor.rgb=mix(baseArmor,armorTint*baseArmor.r,weight);
   `);
  };
  materials.add(mat);armor.set(role,mat);return mat;
 }
 function equip(parent:T.Group,pose:Motion,slot?:1|2|3|4){
  const id=slot?'player':'enemy',asset=assets[id],body=clone(asset.scene);
  const parts=[0,1,2].map(i=>body.getObjectByName(id+'_LOD'+i) as T.SkinnedMesh);
  const source=parts[0].material as T.MeshStandardMaterial;
  if(slot){
   const mat=squadMaterial(parts[0].material as T.MeshStandardMaterial,slot);
   materials.add(mat);parts.forEach(p=>p.material=mat);
  }
  for(const part of parts)skeletons.add(part.skeleton);
  const flame=new T.Mesh(burst,glow);flame.position.z=.49;
  const animate=combatRig(body,parts[0],asset.animations.find(a=>a.name==='Running')!,new T.Mesh(rifle,paint),flame,pose);
  parent.children.forEach(m=>m.visible=false);parent.add(body);
  const point=new T.Vector3();

  updates.push((cam,_,dt)=>{
   const d=parent.getWorldPosition(point).distanceTo(cam.position);
   const level=d<7?0:d<14?1:2;
   parts.forEach((p,i)=>{p.visible=i===level;p.castShadow=true});
   if(!slot)parts[level].material=roleArmor(source,pose.role);
   if(parent.visible)animate(dt);
  });
 }
 return {group,equip,dispose,update(cam:T.Camera,dt:number){
  cam.updateMatrixWorld();
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));
  for(const update of updates)update(cam,frustum,dt);
 }};
}
