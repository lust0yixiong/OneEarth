// Discovery operator only. The digest must come from the separately reviewed
// publication, never from an untrusted search result or a public HTTP request.
import {readFile} from "node:fs/promises";
import {isAbsolute,join} from "node:path";
import {readFileSync} from "node:fs";
import {hainaConfig} from "../server/haina-api";
import {validHainaCatalog} from "../src/domain/haina-record";
import {createHash} from "node:crypto";
import {productDatabase} from "../server/product-database";
import {prepareAuthorizedBatch} from "../server/authorized-paper-batch";
import {publishAuthorizedCatalogChange, ControlledPublicationError} from "../server/controlled-paper-publication";

async function run() {
  const [action,file,approved,...extra]=process.argv.slice(2);
  if (!file || !isAbsolute(file) || extra.length || !["--check","--apply"].includes(action) ||
      !/^[a-f0-9]{64}$/.test(approved??"")) {
    throw Error("Invalid arguments");
  }
  const bytes=await readFile(file);
  if (createHash("sha256").update(bytes).digest("hex")!==approved) throw Error("Unapproved input");
  const batch=prepareAuthorizedBatch(JSON.parse(bytes.toString("utf8")));
  const counts={add:batch.additions.length, change:batch.changes.length,
    revoke:batch.revocations.length, restore:batch.restorations.length,
    ...(batch.spatialGrants?{spatialGrants:batch.spatialGrants.length}:{}),
    ...(batch.comparisonEntry?{comparisonEntry:true}:{})};
  if(action==="--check"){
    console.log(JSON.stringify({validated:true,applied:false,counts}));
    return;
  }
  const pool=productDatabase("DISCOVERY");
  try {
    const result=await publishAuthorizedCatalogChange(pool,batch,()=>{
      const current=JSON.parse(readFileSync(join(process.env.ONEEARTH_STATE_DIR || ".local/state","haina-catalog.json"),"utf8"));
      const config=hainaConfig();
      if(validHainaCatalog(current) && current.endpoint===config.endpoint && current.areaId===config.areaId) return current;
    });
    console.log(JSON.stringify({state:result.state,head:result.head,requested:counts}));
  } finally { await pool.end(); }
}

run().catch(error=>{
  console.error("受控发布未确认，重试前请核对当前发布头。",error instanceof ControlledPublicationError?error.code:"请检查授权清单、摘要及产品目录连接。");
  process.exitCode=1;
});
