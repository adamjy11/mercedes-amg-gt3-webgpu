// Static GT3 asset. Keep the original topology, tangent frames, livery UVs and attribution.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {MeshoptEncoder} from 'meshoptimizer';
import {Matrix4,Vector3,Box3} from 'three';
await MeshoptEncoder.ready;
const src=fs.readFileSync('assets/source_mercedes_amg_gt3.glb');
const n=src.readUInt32LE(12), j=JSON.parse(src.subarray(20,20+n)), bin=src.subarray(28+n);
const nodes=[],meshes=[],accessors=[],views=[],chunks=[],bounds=new Box3(),wheels=[];
let offset=0,virtual=0;
function append(b) {
 const start=offset,pad=(4-b.length%4)%4;
 chunks.push(b,Buffer.alloc(pad));offset+=b.length+pad;
 return start;
}
function data(a) {
 const v=j.bufferViews[a.bufferView],start=(v.byteOffset||0)+(a.byteOffset||0),size=4*({SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type]);
 if((v.byteStride||size)!==size)throw Error('Unexpected vertex stride');
 return [bin.subarray(start,start+a.count*size),size];
}
function encode(i) {
 const a=j.accessors[i],[bytes,size]=data(a),mode=a.type==='SCALAR'?'TRIANGLES':'ATTRIBUTES';
 const encoded=MeshoptEncoder.encodeGltfBuffer(bytes,a.count,size,mode);
 const ext={buffer:0,byteOffset:append(encoded),byteLength:encoded.length,byteStride:size,count:a.count,mode,filter:'NONE'};
 const bufferView=views.push({buffer:1,byteOffset:virtual,byteLength:bytes.length,target:mode==='TRIANGLES'?34963:34962,extensions:{EXT_meshopt_compression:ext}})-1;
 virtual+=bytes.length;
 return accessors.push({...a,bufferView,byteOffset:0})-1;
}
function visit(id,parent) {
 const node=j.nodes[id], mat=parent.clone();
 if(node.matrix)mat.multiply(new Matrix4().fromArray(node.matrix));
 if(node.translation||node.rotation||node.scale)throw Error('Expected matrix transform');
 for(const c of node.children||[])visit(c,mat);
 if(node.mesh==null)return;
 const mesh=j.meshes[node.mesh],p=mesh.primitives[0],name=j.materials[p.material].name;
 if(mesh.primitives.length!==1)throw Error('Expected one primitive');
 if(name==='amg_gt3_rims_blur')return;
 const a=j.accessors[p.attributes.POSITION],[bytes]=data(a),pt=new Vector3(),box=new Box3();
 for(let i=0;i<a.count;i++){
   pt.set(bytes.readFloatLE(i*12),bytes.readFloatLE(i*12+4),bytes.readFloatLE(i*12+8));
   box.expandByPoint(pt.applyMatrix4(mat));
 }
 bounds.union(box);
 if(name==='amg_gt3_tyres')wheels.push({box,mat});
 for(const key of Object.keys(p.attributes)){
   if(/^TEXCOORD_[123]$/.test(key))delete p.attributes[key];
   else p.attributes[key]=encode(p.attributes[key]);
 }
 p.indices=encode(p.indices);
 nodes.push({name:node.name,mesh:meshes.push(mesh)-1,matrix:mat.elements});
}
for(const id of j.scenes[0].nodes)visit(id,new Matrix4().makeScale(99.5,99.5,99.5));
const center=bounds.getCenter(new Vector3()),floor=bounds.min.y;
console.log('Extents',bounds.getSize(new Vector3()),center,floor);
for(const {matrix} of nodes){matrix[12]-=center.x; matrix[13]-=floor;matrix[14]-=center.z}
for(const {box,mat} of wheels){
 mat.elements[13]+=floor-box.min.y;
 const pt=box.getCenter(new Vector3());console.log('Tire',pt.x-center.x,pt.y-box.min.y,pt.z-center.z,box.min.y);
}
if(wheels.length!==4) throw Error('Unexpected tire set');
j.scenes=[{nodes:nodes.map((_,i)=>i)}];j.scene=0;
Object.assign(j,{nodes,meshes,accessors});
j.images.forEach((img,i)=>{
 const v=j.bufferViews[img.bufferView],bytes=bin.subarray(v.byteOffset,v.byteOffset+v.byteLength);
 const args=[3,4,6,7,9,15,35].includes(i)||bytes.length<80000?['-lossless']:['-q','93','-sharp_yuv'];
 const webp=execFileSync('cwebp',['-quiet',...args,'-m','5','-o','-','--','-'],{input:bytes,maxBuffer:32<<20});
 img.mimeType='image/webp';
 img.bufferView=views.push({buffer:0,byteOffset:append(webp),byteLength:webp.length})-1;
});
for(const t of j.textures){t.extensions={EXT_texture_webp:{source:t.source}};delete t.source}
j.bufferViews=views;
j.buffers=[{byteLength:offset},{byteLength:virtual,extensions:{EXT_meshopt_compression:{fallback:true}}}];
j.extensionsRequired=['EXT_meshopt_compression','EXT_texture_webp'];j.extensionsUsed.push(...j.extensionsRequired);
const json=Buffer.from(JSON.stringify(j)),len=(json.length+3)&~3;
const header=Buffer.alloc(28+len,32);
[0x46546c67,2,header.length+offset,len,0x4e4f534a].forEach((v,i)=>header.writeUInt32LE(v,i*4));
json.copy(header,20);header.writeUInt32LE(offset,20+len);header.writeUInt32LE(0x004e4942,24+len);
fs.writeFileSync('assets/mercedes_amg_gt3.glb',Buffer.concat([header,...chunks]));
console.log('Compressed GLB bytes',header.length+offset);
