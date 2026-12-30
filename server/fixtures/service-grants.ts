import {after} from "node:test";
import {mkdtempSync,realpathSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {serviceContract,type ServiceGrant} from "../service-access";

export function grant(purpose:string,port:number,caller="workbench",target="spatial"):ServiceGrant{
 return {caller,target,origin:"http://127.0.0.1:"+port,contract:serviceContract,purpose,
   callerVersion:"0.4.3-rc.3",providerVersion:"0.4.3-rc.3",verified:true,resources:"all-authorized",
   expiresAt:Date.now()+600000,token:randomBytes(36).toString("hex"),revision:"fixture-1"};
}
export function accessFixture(role:string,...permissions:ServiceGrant[]){
 const dir=realpathSync(mkdtempSync(join(tmpdir(),"oe-access-")));
 const file=join(dir,"services.json");
 const old=process.env.ONEEARTH_SERVICE_ACCESS_FILE,prior=process.env.ONEEARTH_ROLE;
 const update=(grants:ServiceGrant[])=>writeFileSync(file,JSON.stringify(grants),{mode:0o600});
 update(permissions);
 process.env.ONEEARTH_SERVICE_ACCESS_FILE=file;process.env.ONEEARTH_ROLE=role;
 after(()=>{
  if(old===undefined)delete process.env.ONEEARTH_SERVICE_ACCESS_FILE;else process.env.ONEEARTH_SERVICE_ACCESS_FILE=old;
  if(prior===undefined)delete process.env.ONEEARTH_ROLE;else process.env.ONEEARTH_ROLE=prior;
  rmSync(dir,{recursive:true,force:true});
 });
 return update;
}
