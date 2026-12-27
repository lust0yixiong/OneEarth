import type {DisplayBinding,spatialStore} from "./spatial-store";
import {current,verifyImergObjects} from "./imerg-display";
import {verifiedScope,uniqueObjects,type DisplayPins} from "./imerg-display-seal";

type Index=Pick<Awaited<ReturnType<typeof spatialStore>>,"assertEmpty"|"publishLayerSet">;
type SealedReader={
  bucket:string; prefix:string;
  // Entire dedicated bucket, with no prefix filter or delimiter.
  list(cursor?:string):Promise<{entries:{key:string;size:number}[];nextCursor:string|null}>;
  read(hash:string):Promise<Buffer>;
  recheckSeal():Promise<void>;
};

/** One-shot post-seal verification. This identity has no object write method.
 * No SQL transaction is opened until the whole sealed bucket has been checked. */
export async function publishSealedDisplay(binding:DisplayBinding,pins:DisplayPins,index:Index,reader:SealedReader) {
  const scope=verifiedScope(binding,pins,reader);
  const verify=async()=>{
    if(!current(binding.expiresAt))throw Error("受限展示已到期。");
    await reader.recheckSeal();
  };
  const list=async()=>{
    const expected=new Map(uniqueObjects(scope));
    const seen=new Set<string>();
    let cursor:string|undefined;
    for(;;){
      await verify();
      const {entries,nextCursor}=await reader.list(cursor);
      if(!entries.length)throw Error("封存清单不完整。");
      for(const row of entries){
        if(!expected.has(row.key)||expected.get(row.key)!==row.size)throw Error("封存对象不一致。");
        expected.delete(row.key);
      }
      if(nextCursor===null)break;
      if(!nextCursor||seen.has(nextCursor))throw Error("封存分页未推进。");
      seen.add(nextCursor);
      cursor=nextCursor;
    }
    if(expected.size)throw Error("封存目录有缺件。");
  };
  await verify();
  await index.assertEmpty();
  await list();
  await verifyImergObjects(scope,row=>reader.read(row.hash));
  await list();
  await verify();
  verifiedScope(binding,pins,reader);
  await index.publishLayerSet([{layer:scope.layer,chunks:[...scope.chunks.values()]}],binding);
}
