import {test} from "node:test";
import assert from "node:assert/strict";
import {latLngToCell} from "h3-js";
import {bestNetwork,checkedPage,studyAnchors} from "./study-directory";
const head={revision:"a".repeat(64),current:true,notice:"",doiHead:{generation:"published",revision:"one"}};
const a=latLngToCell(30,87,2), b=latLngToCell(32,125,2);
const row={id:"earthnano:"+"d".repeat(64),title:"产品",doi:"10.1123/demo",paper:"论文甲",variables:"温度",usage:"观测",cell:a};
const g={key:"c".repeat(64),topic:"气温",title:"气温是如何变化的？",original:"How does air temperature vary?",uses:[row],total:1};
const page={head:head.doiHead,coverageRevision:head.revision,expiresAt:new Date(Date.now()+600000).toISOString(),total:1,groups:[g]};
test("grid questions cannot be rebound across location, catalogue or permission expiry",()=>{
 assert.ok(checkedPage(page,head,"grid",a));
 assert.ok(!checkedPage(page,head,"grid",b));
 assert.ok(!checkedPage({...page,expiresAt:"2001-01-01"},head,"grid",a));
 assert.ok(!checkedPage({...page,coverageRevision:"b".repeat(64)},head,"grid",a));
 assert.ok(!checkedPage({...page,head:{...head.doiHead,generation:"other"}},head,"grid",a));
 assert.ok(!checkedPage({...page,leads:[{name:"",version:"1"}]},head,"grid",a));
 assert.ok(!checkedPage(page,head,"question","f".repeat(64)));
});
test("gold selection prefers independently usable visible materials and never links two points of one asset",()=>{
 const camera={center:[90,27] as [number,number],zoom:1};
 const one={...g,total:2,uses:[row,{...row,cell:b}]};
 const two={...g,total:2,uses:[row,{...row,cell:b,id:"earthnano:"+"e".repeat(64),doi:"10.1123/second"}]};
 assert.equal(bestNetwork([one],camera,new Set()),undefined);
 assert.equal(bestNetwork([two],camera,new Set()),two);
 assert.equal(bestNetwork([two],camera,new Set([g.key])),undefined);
 assert.equal(studyAnchors({...two,uses:[row,row]}).length,1);
});
