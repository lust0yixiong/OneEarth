import {productDatabase} from "./product-database";
import {migrateTranslations,saveTranslations,readTranslations,enqueueTranslations,type Source} from "./translation-store";
import {terminology} from "./translation-check";
import {guardBatch,runTranslationJobs} from "./translation-engine";
import {readFileSync} from "node:fs";
const db=productDatabase("DISCOVERY");
const log=(x:unknown)=>console.log(JSON.stringify(x));
const action=process.argv[2],path=process.argv[3];
async function execute(){
 await guardBatch(db);
 if(action==="migrate"){
  const client=await db.connect();
  try{
   await client.query('BEGIN');
   await migrateTranslations(client);
   await client.query('INSERT INTO scientific_terminology(source_term,zh_term,version) SELECT source,zh,$2 FROM jsonb_to_recordset($1) AS r(source text,zh text) ON CONFLICT DO NOTHING',[JSON.stringify(terminology),"earth-1"]);
   await saveTranslations(client,JSON.parse(readFileSync(path,"utf8")));
   await client.query("COMMIT");
  }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
 }else if(action==="enqueue"){
  const all:Source[]=JSON.parse(readFileSync(path,'utf8'));
  log({pending:await enqueueTranslations(db,all,Number(process.argv[4]??5))});
 }else if(action==="import"){
  const rows=JSON.parse(readFileSync(path,'utf8'));
  for(let i=0;i<rows.length;i+=500)await saveTranslations(db,rows.slice(i,i+500));
 }else if(action==="work"){
  let remaining=Number(path),size=Number(process.argv[4]??8);
  const concurrency=process.env.ONEEARTH_CLAUDE_GLM_DEFAULT==="true"?1:Number(process.argv[5]??2);
  await Promise.all(Array.from({length:concurrency},async()=>{
    while(remaining>0){
     const limit=Math.min(size,remaining);remaining-=limit;
     const n=await runTranslationJobs(db,limit,AbortSignal.timeout(118000),log);
     if(!n)break;
    }
  }));
 }else if(action!=="status")throw Error("Unexpected action");
 log({available:(await db.query("SELECT status,count(*)::int AS n FROM content_translations GROUP BY status")).rows,
 queue:(await db.query("SELECT status,count(*)::int AS n FROM translation_jobs GROUP BY status")).rows});
}
try{await execute()}catch(e){log({error:(e as Error).name,code:(e as {code?:string}).code});process.exitCode=1}
finally{await db.end()}
