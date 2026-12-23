import * as THREE from 'three/webgpu';
import {uniform,texture,mix,vec2,vec3,float,normalView,positionViewDirection,
  normalWorld,positionWorld,reflectVector,abs,dot,pow,min,max,fract,fwidth,smoothstep,cos,sin} from 'three/tsl';

const finish=(name,en,swatch,metal,rough,coatRough=.035)=>({name,en,swatch,metal,rough,coatRough});
export const AMG_PAINTS={
  livery:finish('原厂赛道涂装','Motorsport Livery','#eeeeee',.08,.29,.095),
  selenite:finish('哑光山灰','Selenite Grey Magno','#676c71',.38,.47,.38),
  green:finish('绿魔哑光绿','Green Hell Magno','#62bd23',.29,.41,.33),
  yellow:finish('太阳黄','Solarbeam Yellow','#ffb000',.25,.26),
  black:finish('曜岩黑','Obsidian Black','#101216',.33,.23),
  blue:finish('海风蓝','Brilliant Blue','#1154a4',.43,.24),
  red:finish('锆石红','Patagonia Red','#ab0a1e',.35,.24),
};

export function createAMGMaterials(){
  const color=uniform(new THREE.Color()),metal=uniform(0),rough=uniform(0),coatRough=uniform(0);
  const livery=uniform(1),lamps=uniform(1),gloss=uniform(1);
  function setPaint(key){
    const p=AMG_PAINTS[key];
    color.value.set(p.swatch);
    metal.value=p.metal;rough.value=p.rough;coatRough.value=p.coatRough;
    livery.value=Number(key==='livery');
    gloss.value=p.coatRough>.2 ? .015 : key === 'livery' ? .35 : .9;
  }
  setPaint('livery');
  const nDotV = abs(dot(normalView.normalize(), positionViewDirection.normalize())).clamp(0.0, 1.0);
  const fresnel = pow(float(1.0).sub(nDotV), 3.4);
  const fresnelSharp = pow(float(1.0).sub(nDotV), 4.5);

  // A finite bank of tubes above the vehicle. Resolve the specular edge
  // analytically to avoid blurring thin lights into blobs in the PMREM.
  const rigAngle = uniform(0);
  const studioOn = uniform(1);
  const ray = reflectVector;
  const hit = positionWorld.xz.add(ray.xz.mul(float(3.68).sub(positionWorld.y).div(max(ray.y, 0.15))));
  const ca = cos(rigAngle), sa = sin(rigAngle);
  const panel = vec2(hit.x.mul(ca).sub(hit.y.mul(sa)), hit.x.mul(sa).add(hit.y.mul(ca)));
  const limit = float(1).sub(smoothstep(1.6, 3.05, abs(panel.x.add(2.72))))
    .mul(float(1).sub(smoothstep(4.0, 5.4, abs(panel.y))))
    .mul(smoothstep(0.22, 0.36, ray.y)).mul(smoothstep(0.54, 0.84, normalWorld.y));
  const tile = vec2(1.17779455, 2.04);
  const grid = panel.yx.div(tile);
  const d0 = abs(fract(grid).sub(0.5).mul(tile));
  const d1 = abs(fract(grid.add(0.5)).sub(0.5).mul(tile));
  const metric = p => max(p.x, p.x.mul(0.5).add(p.y.mul(0.8660254)));
  const dist = float(0.58889727).sub(min(metric(d0),metric(d1)));
  const aa = fwidth(dist).clamp(0.006, 0.08);
  const tube = float(1).sub(smoothstep(float(0.023).sub(aa),float(0.023).add(aa),dist));
  const reflection = vec3(0.965,0.98,1).mul(tube).mul(limit).mul(studioOn)
    .mul(fresnelSharp.mul(0.96).add(0.04)).mul(5.8);
  const cache=new Map();
  function resolve(src){
    const n=src.name;
    if(cache.has(n))return cache.get(n);
    const physical=(color,metalness,roughness,extra={})=>new THREE.MeshPhysicalNodeMaterial({
      color,metalness,roughness,side:src.side,...extra
    });
    let m=src;
    if(src.map)src.map.anisotropy=8;
    if(n.startsWith('EXT_Carpaint')){
      m=physical(0xffffff,.1,.25,{clearcoat:1,ior:1.5});
      m.colorNode=mix(color,texture(src.map).rgb.mul(.72),livery);
      m.roughnessNode=rough;m.metalnessNode=metal;m.clearcoatRoughnessNode=coatRough;
      m.emissiveNode=reflection.mul(gloss);
    } else if(n==='EXT_Windows'||n==='INT_Windows'||n==='INT_Windshield'){
      const outer=n==='EXT_Windows';
      m=physical(0x132026,.04,.085,{transparent:true,depthWrite:false,side:THREE.FrontSide,ior:1.51,envMapIntensity:1.4});
      m.opacityNode=outer?fresnel.mul(.52).add(.4):float(.11);
      if(outer)m.emissiveNode=reflection.mul(.68);
    } else if(n==='EXT_Headlight_Glass'||n==='EXT_Glass_Emissive_Rear'){
      const rear=n.includes('Rear');
      m=physical(rear?0x500407:0x222a32,.1,.064,{transparent:true,depthWrite:false,side:THREE.FrontSide});
      m.opacityNode=fresnel.mul(.46).add(rear ? .32 : .18);
    } else if(n.startsWith('EXT_Emissive_Light')){
      const rear=n.includes('Rear'),mask=texture(src.map||src.emissiveMap).rgb;
      m=physical(0x30343a,.28,.2);
      m.colorNode=mask.mul(.35);
      m.emissiveNode=(rear?vec3(18,.12,.043).mul(pow(mask.r,.84)):vec3(7.2,8,9.25).mul(mask.g)).mul(lamps);
    } else if(n==='EXT_Carbon'||n==='EXT_Mechanics_Carbon'||n==='EXT_Wing_Metal'){
      m=physical(0x202226,.27,.31,{normalMap:src.normalMap,clearcoat:.62,clearcoatRoughness:.16});
      m.normalScale.set(.28,-.28);
    } else if(n==='amg_gt3_tyres'){
      m=physical(0xffffff,0,.74,{normalMap:src.normalMap});
      m.normalScale.set(.48,-.48);
      m.colorNode=texture(src.map).rgb.mul(.85).add(.009);
    } else if(n==='amg_gt3_rims'){
      m=physical(0x51545a,.73,.28,{clearcoat:.48,clearcoatRoughness:.2});
    } else if(n.startsWith('EXT_Calipers')){
      m=physical(0xbc1219,.31,.29,{clearcoat:.7,clearcoatRoughness:.11});
    } else if(['EXT_Grille_Chrome','EXT_Logo','EXT_Chrome'].includes(n)){
      m=physical(n==='EXT_Chrome'?0x44484b:0xd2d5d7,.9,.205);
    } else if(n==='EXT_Grid'||n==='Radiators'){
      m=physical(0x202226,.38,.46);
    }
    m.name=n;cache.set(n,m);return m;
  }
  return {resolve,setPaint,setLights:on=>lamps.value=Number(on),uniforms:{rigAngle,studioOn}};
}
