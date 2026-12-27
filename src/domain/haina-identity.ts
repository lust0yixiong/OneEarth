import type {HainaRecord} from "./haina-record";
import type {Asset} from "./datasets";

// Identity follows the exact displayed object. Re-registration of a stable
// ID must never change the edition or subjects of an earlier selection.
const identities=new WeakMap<Asset,{version:string;subjects:string[]}>();
export function rememberHainaIdentity(asset:Asset,record:HainaRecord){
  const subjects=[...new Set(record.labels.filter(label=>label.group==="1017").map(label=>label.name))];
  identities.set(asset,{version:record.version,subjects});
}
export const hainaIdentity=(asset:Asset)=>identities.get(asset);
