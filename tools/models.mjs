import {NodeIO} from '@gltf-transform/core';
import {compactPrimitive} from '@gltf-transform/functions';
import {MeshoptSimplifier as opt} from 'meshoptimizer';
import sharp from 'sharp';
import {validateBytes} from 'gltf-validator';
import {readdir,writeFile,mkdir} from 'node:fs/promises';

const source='works/models', out='static/models';
const files=await readdir(source);
const io=new NodeIO();
await opt.ready;
await mkdir(out,{recursive:true});
const assets={
 player:['Blue',1024,10000,6100,4300],
 enemy:['Red',1024,10000,6100,4300],
 barrier:['Concrete',512,1600,450],
 cargo:['Cargo',1024,10500,3200],
 crane:['Seaport',1024,24000,8000],
 warehouse:['Harbor',2048,34000,11000]
};
async function build(id,[prefix,size,...budgets]){
 const path=files.find(f=>f.startsWith('Meshy_AI_'+prefix+'_')&&f.endsWith('.glb'));
 const doc=await io.read(source+'/'+path);
 const root=doc.getRoot(), node=root.listNodes().find(n=>n.getMesh());
 const mesh=node.getMesh(), primitive=mesh.listPrimitives()[0], mat=primitive.getMaterial();
 const pos=primitive.getAttribute('POSITION'), uv=primitive.getAttribute('TEXCOORD_0');
 const indices=new Uint32Array(primitive.getIndices().getArray());
 const count=indices.length/3;
 const levels=[];
 // Simplify independently from the source to avoid compounding error.
 for(const [level,target] of budgets.entries()){
  let reduced=indices.slice(),error=0;
  if(target<count){
   [reduced,error]=opt.simplifyWithAttributes(indices,pos.getArray(),3,uv.getArray(),2,[.12,.12],null,target*3,1,node.getSkin()||id==='barrier'?['RegularizeLight']:['Permissive','RegularizeLight']);
  }
  const p=doc.createPrimitive().setMaterial(mat);
  p.setIndices(primitive.getIndices().clone().setArray(reduced));
  for(const key of primitive.listSemantics())p.setAttribute(key,primitive.getAttribute(key).clone());
  compactPrimitive(p);
  if(p.getAttribute('POSITION').getCount()<65536)p.getIndices().setArray(new Uint16Array(p.getIndices().getArray()));
  const name=id+'_LOD'+level;
  if(!level){mesh.removePrimitive(primitive).addPrimitive(p).setName(name);node.setName(name)}
  else{
   const copy=doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)).setSkin(node.getSkin());
   (node.getParentNode()??root.listScenes()[0]).addChild(copy);
  }
  levels.push({triangles:reduced.length/3,vertices:p.getAttribute('POSITION').getCount(),error});
  console.log(id,levels.at(-1));
 }
 for(const a of [...primitive.listAttributes(),primitive.getIndices()])a.dispose();
 primitive.dispose();
 for(const tex of root.listTextures()){
  const color=tex===mat.getBaseColorTexture(),normal=tex===mat.getNormalTexture();
  const width=color?size:normal?Math.min(1024,size):Math.min(512,size);
  const image=await sharp(tex.getImage()).resize({width}).removeAlpha()
   .jpeg({quality:color?88:90,chromaSubsampling:'4:4:4'}).toBuffer();
  tex.setImage(image).setMimeType('image/jpeg');
 }
 const bytes=await io.writeBinary(doc);
 const {issues}=await validateBytes(bytes,{maxIssues:10});
 if(issues.numErrors)throw Error(JSON.stringify(issues));
 const check=(await io.readBinary(bytes)).getRoot();
 if(check.listAnimations().length!==root.listAnimations().length||check.listMeshes().length!==levels.length)throw Error(id);
 await writeFile(out+'/'+id+'.glb',bytes);
 return {path,count,levels,bytes:bytes.length,animations:root.listAnimations().map(a=>a.getName()),joints:node.getSkin()?.listJoints().length,warnings:issues.numWarnings};
}
const results={};
for(const [id,settings] of Object.entries(assets))results[id]=await build(id,settings);
await writeFile('assets-src/model-stats.json',JSON.stringify(results,null,2)+'\n');
