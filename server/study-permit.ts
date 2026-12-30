import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import type {PaperCurrentHead} from "./discovery-materials-contract";

// Operator scope is deployed with the two services, never shipped to browsers.
// Re-read on each transaction so withdrawal also invalidates warm indexes.
export function browsePermit(input:{head:PaperCurrentHead;scopeId:string;sourceVersion:string;authorizationRevision:string;expiresAt:string;digest?:string}){
 const scope=JSON.parse(readFileSync(new URL("./study-scope.json",import.meta.url),"utf8"));
 if(createHash("sha256").update(JSON.stringify(scope)).digest("hex")!== "8c4f861ab62b5334c55e5c108dd1fdc7efe94764fd6505e3a5edc2dd98e2b91a" ||
    scope.purpose!=="study-center-browse"||scope.audience!=="public"||scope.precision!=="h3-r2"||
    scope.head.generation!==input.head.generation||scope.head.revision!==input.head.revision||
    scope.scopeId!==input.scopeId||scope.authorizationRevision!==input.authorizationRevision||
    scope.sourceVersion!==input.sourceVersion||scope.expiresAt!==input.expiresAt||
    !(Date.parse(scope.expiresAt)>Date.now())||input.digest!==undefined&&scope.digest!==input.digest)throw Error("按格浏览未授权或版本已变更");
 return scope as {memberDigest:string;members:number};
}
