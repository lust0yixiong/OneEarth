import test from 'node:test';
import assert from 'node:assert/strict';
import {isEmbedding,parseEmbedding} from './embedding';
import type {SpatialLayer} from './layers';

const digest="8".repeat(64);
const city:SpatialLayer={id:"1846639",entity_id:"haina:1846639",version:"1",title:"cities",source:"catalog"};
const forest={...city,id:"1846764",entity_id:"haina:1846764"};
const item={id:"beijing-chn",name:"北京",bounds:[116,39,117,41],center:[116.5,40],
  projection:{type:"Azimuthal Equidistant",lon0:116.5,lat0:40},zoom:130,width:1600,height:1264,
  image:"/visualizations/haina/1846639/beijing.webp"};
const info={datasetId:city.entity_id,embedding:{method:"PCA"},version:1,cities:[item]};
test("C40 city snapshots never need a fabricated observation date or selected grid",()=>{
 const [value]=parseEmbedding(city,info,digest);
 assert.equal(value.kind,"city");assert.equal(value.date,undefined);
 assert.equal(value.route,item.image);assert.deepEqual(value.center,item.center);
 assert.equal(isEmbedding({...city,entity_id:"other"}),false);
});
test("embedding metadata cannot redirect, change identity or select a non-geographic raster",()=>{
 for(const patch of [{image:"https://other.invalid/beijing.webp"},{image:"/visualizations/haina/1846639/../x.webp"},
    {id:"beijing"},{width:0},{height:8192},{bounds:[117,41,116,39]},{center:[10,0]},{zoom:1e6}]){
   assert.throws(()=>parseEmbedding(city,{...info,cities:[{...item,...patch}]},digest));
 }
 assert.throws(()=>parseEmbedding(city,{...info,cities:[item,item]},digest));
 assert.throws(()=>parseEmbedding(city,{...info,version:2},digest));
 assert.throws(()=>parseEmbedding(forest,info,digest));
});
test("forest options preserve real acquisition days and bind a unique file to each date",()=>{
 const grid={width:370,height:303,bounds:[117.95,44.96,129.05,54.05]};
 const frame={date:"2023-04-15",image:"/visualizations/haina/1846764/20230415.webp"};
 const data={datasetId:forest.entity_id,version:1,embedding:{method:"PCA"},grid,frames:[frame]};
 const [v]=parseEmbedding(forest,data,digest);
 assert.equal(v.date,"2023-04-15"); assert.equal(v.label,"2023-04");assert.equal(v.center[0],123.5);
 for(const date of ["2023-02-30","2023-05-15","2023-04",""])assert.throws(()=>parseEmbedding(forest,{...data,frames:[{...frame,date}]},digest));
 assert.throws(()=>parseEmbedding(forest,{...data,frames:[frame,frame]},digest));
});
