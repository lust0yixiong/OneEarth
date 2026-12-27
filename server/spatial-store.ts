import {restrictedImerg,rejectLegacyImerg,requireImergPins} from "./imerg-restriction.mjs";
import type { PoolClient } from "pg";
import { productDatabase } from "./product-database";
import { createHash } from "node:crypto";
import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";

const schema = `
  CREATE EXTENSION IF NOT EXISTS postgis;
  CREATE TABLE IF NOT EXISTS layers (
    id text PRIMARY KEY, entity_id text NOT NULL, version text NOT NULL,
    title text NOT NULL, source text NOT NULL
  );
  CREATE TABLE IF NOT EXISTS layer_chunks (
    route text PRIMARY KEY, layer_id text NOT NULL REFERENCES layers(id),
    starts date, ends date, level integer, geom geometry(Polygon,4326),
    hash text NOT NULL, size integer NOT NULL, media text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS layer_space ON layer_chunks USING gist(geom);
  CREATE INDEX IF NOT EXISTS layer_temporal ON layer_chunks(layer_id,level,starts,ends);
`;
export type Bounds = [number,number,number,number];
export type Layer = {id:string; entity_id:string; version:string; title:string; source:string};
export type Chunk = {route:string; layer_id:string; starts:string|null; ends:string|null; level:number|null;
  bounds:Bounds|null; hash:string; size:number; media:string};
type ObjectRow = Pick<Chunk,"hash"|"size"|"media">;

export type DisplayBinding={revision:string;inventory:Buffer;expiresAt:string;sealRevision:string;seal:Buffer};
export async function spatialStore(pg = productDatabase("SPATIAL"), readOnly=false) {
  async function query<T>(sql:string,values:unknown[]=[]):Promise<T[]> {
    return (await pg.query(sql,values)).rows as T[];
  }
  const guarded=restrictedImerg();
  const denyLegacy=()=>{
    if(guarded)throw Error("受限展示禁止旧写入。");
    rejectLegacyImerg();
  };
  try{if (!readOnly&&!guarded) await pg.query(schema);}
  catch(error){await pg.end();throw error;}
  const writeLayer = async (layer: Layer, target: Pick<PoolClient,"query"> = pg) => {
    await target.query(`INSERT INTO layers SELECT * FROM jsonb_populate_record(null::layers,$1::jsonb)
      ON CONFLICT(id) DO UPDATE SET entity_id=EXCLUDED.entity_id,version=EXCLUDED.version,title=EXCLUDED.title,source=EXCLUDED.source
      WHERE (layers.entity_id,layers.version,layers.title,layers.source)
        IS DISTINCT FROM (EXCLUDED.entity_id,EXCLUDED.version,EXCLUDED.title,EXCLUDED.source)`,[JSON.stringify(layer)]);
  };
  const writeChunks = async (rows: Chunk[], target: Pick<PoolClient,"query"> = pg) => {
    await target.query(`INSERT INTO layer_chunks
      SELECT route,layer_id,starts,ends,level,
        CASE WHEN bounds IS NULL THEN NULL ELSE ST_MakeEnvelope(bounds[1],bounds[2],bounds[3],bounds[4],4326) END,
        hash,size,media
      FROM jsonb_to_recordset($1::jsonb) AS data(route text,layer_id text,starts date,ends date,level integer,
        bounds double precision[],hash text,size integer,media text)
      ON CONFLICT(route) DO UPDATE SET layer_id=EXCLUDED.layer_id,starts=EXCLUDED.starts,ends=EXCLUDED.ends,
      level=EXCLUDED.level,geom=EXCLUDED.geom,hash=EXCLUDED.hash,size=EXCLUDED.size,media=EXCLUDED.media
      WHERE (layer_chunks.layer_id,layer_chunks.starts,layer_chunks.ends,layer_chunks.level,layer_chunks.geom,layer_chunks.hash,layer_chunks.size,layer_chunks.media)
        IS DISTINCT FROM (EXCLUDED.layer_id,EXCLUDED.starts,EXCLUDED.ends,EXCLUDED.level,EXCLUDED.geom,EXCLUDED.hash,EXCLUDED.size,EXCLUDED.media)`,[JSON.stringify(rows)]);
  };
  async function assertEmpty(target:Pick<PoolClient,"query">=pg) {
    const result=await target.query(`SELECT EXISTS(SELECT FROM layers) OR EXISTS(SELECT FROM layer_chunks)
      OR to_regclass('imerg_display_scope') IS NOT NULL AS occupied`);
    if(result.rows[0]?.occupied!==false)throw Error("仅允许独立空图层索引。");
  }
  return {
    engine:"postgresql" as const,
    async version() {return (await query<{version:string}>("SELECT PostGIS_Lib_Version() AS version"))[0].version;},
    layers:() => query<Layer>("SELECT * FROM layers ORDER BY id"),
    async writeLayer(...args:Parameters<typeof writeLayer>){denyLegacy();await writeLayer(...args);},
    async writeChunks(...args:Parameters<typeof writeChunks>){denyLegacy();await writeChunks(...args);},
    assertEmpty,
    async displayBinding():Promise<DisplayBinding|null|undefined> {
      const [schema]=await query<{exists:boolean}>("SELECT to_regclass('imerg_display_scope') IS NOT NULL AS exists");
      if(!schema.exists)return undefined;
      const [scope]=await query<DisplayBinding>(`SELECT revision,inventory,expires_at AS "expiresAt",seal_revision AS "sealRevision",seal
        FROM imerg_display_scope WHERE singleton AND enabled`);
      return scope??null;
    },
    async publishLayerSet(entries: {layer: Layer; chunks: Chunk[]}[],display?:DisplayBinding) {
      if(!display)denyLegacy();
      else if(guarded||restrictedImerg()){
        requireImergPins();
        if(display.revision!==process.env.ONEEARTH_IMERG_DISPLAY_SHA256||display.sealRevision!==process.env.ONEEARTH_IMERG_SEAL_SHA256)
          throw Error("封存绑定与本次受限展示不一致。");
      }
      const client = await pg.connect();
      try {
        await client.query("BEGIN");
        if (display) {
          if(entries.length!==1 || entries[0].layer.id!=="imerg" || entries[0].chunks.length!==506 ||
              createHash("sha256").update(display.inventory).digest("hex")!==display.revision ||
              createHash("sha256").update(display.seal).digest("hex")!==display.sealRevision)
            throw Error("限定发布身份无效。");
          await client.query("LOCK TABLE layers, layer_chunks IN EXCLUSIVE MODE");
          await assertEmpty(client);
          // Created only during the reviewed import. Removing the row revokes
          // the scope; the empty table still prevents legacy route fallback.
          await client.query(`CREATE TABLE imerg_display_scope (
            singleton boolean PRIMARY KEY CHECK(singleton), enabled boolean NOT NULL,
            inventory bytea NOT NULL, revision text NOT NULL, expires_at text NOT NULL,
            seal_revision text NOT NULL, seal bytea NOT NULL
          )`);
          await client.query(`INSERT INTO imerg_display_scope VALUES (true,true,$1,$2,$3,$4,$5)`,
            [display.inventory,display.revision,display.expiresAt,display.sealRevision,display.seal]);
        }
        for (const {layer,chunks} of [...entries].sort((a,b)=>a.layer.id.localeCompare(b.layer.id))) {
          await writeLayer(layer,client);
          // Keep old immutable URLs readable while removing them from active spatial/temporal queries.
          await client.query(`UPDATE layer_chunks SET starts=NULL,ends=NULL,level=NULL,geom=NULL
            WHERE layer_id=$1 AND starts IS NOT NULL AND NOT (route=ANY($2::text[]))`,
            [layer.id,chunks.map(chunk=>chunk.route)]);
          for (let start = 0; start < chunks.length; start += 240) {
            await writeChunks(chunks.slice(start, start + 240), client);
          }
        }
        if(display && !(Date.parse(display.expiresAt)>Date.now()))throw Error("限定发布已过期。");
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    },
    async object(route:string) {
      return (await query<ObjectRow>("SELECT hash,size,media FROM layer_chunks WHERE route=$1",[route]))[0];
    },
    chunks(layer:string, start:string, end:string, level:number, bounds:Bounds) {
      const [w,s,e,n] = bounds;
      return query<Pick<Chunk,"route"|"size"|"hash">>(`SELECT route,size,hash FROM layer_chunks WHERE layer_id=$1 AND level=$2
        AND starts <= $4::date AND ends >= $3::date
        AND (CASE WHEN $5::float8 <= $7::float8 THEN ST_Intersects(geom,ST_MakeEnvelope($5,$6,$7,$8,4326))
          ELSE ST_Intersects(geom,ST_MakeEnvelope($5,$6,180,$8,4326)) OR ST_Intersects(geom,ST_MakeEnvelope(-180,$6,$7,$8,4326)) END)
        ORDER BY starts,route LIMIT 2048`, [layer,level,start,end,w,s,e,n]);
    },
    exportChunks(layer:string) {
      return query<Chunk>(`SELECT route,layer_id,starts::text,ends::text,level,
        CASE WHEN geom IS NULL THEN NULL ELSE ARRAY[ST_XMin(geom),ST_YMin(geom),ST_XMax(geom),ST_YMax(geom)] END AS bounds,
        hash,size,media FROM layer_chunks WHERE layer_id=$1 ORDER BY route`,[layer]);
    },
    close:() => pg.end(),
  };
}

export function layerObjects() {
  const guarded=restrictedImerg();
  if(guarded)requireImergPins();
  const bucket=process.env.ONEEARTH_OBJECT_BUCKET;
  if(!bucket)throw Error("ONEEARTH_OBJECT_BUCKET 缺失，产品图层需要 S3 对象存储。");
  const {AWS_ACCESS_KEY_ID:accessKeyId,AWS_SECRET_ACCESS_KEY:secretAccessKey,AWS_SESSION_TOKEN:sessionToken}=process.env;
  if(guarded&&(!accessKeyId||!secretAccessKey||!process.env.ONEEARTH_OBJECT_ENDPOINT))throw Error("受限展示只允许独立的对象读取配置。");
  const client=new S3Client({
    ...(guarded&&accessKeyId&&secretAccessKey?{credentials:{accessKeyId,secretAccessKey,...(sessionToken?{sessionToken}:{})}}:{}),
    endpoint:process.env.ONEEARTH_OBJECT_ENDPOINT,
    region:process.env.AWS_REGION || "us-east-1",
    forcePathStyle:process.env.ONEEARTH_OBJECT_PATH_STYLE === "1",
  });
  const prefix = (process.env.ONEEARTH_OBJECT_PREFIX || "oneearth/").replace(/\/?$/,"/");
  const checkedKey = (hash:string) => {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("无效的图层对象编号。");
    return hash.slice(0,2) + "/" + hash;
  };
  return {
    backend:"s3" as const,
    bucket,prefix,
    async read(hash:string) {
      if(guarded||restrictedImerg()){
        requireImergPins();
        if(!guarded||bucket!==process.env.ONEEARTH_OBJECT_BUCKET||prefix!=="v21-159/imerg/"+process.env.ONEEARTH_IMERG_DISPLAY_SHA256+"/")
          throw Error("展示对象范围已变化。");
      }
      const key = checkedKey(hash);
      const object = await client.send(new GetObjectCommand({Bucket:bucket,Key:prefix+key}));
      if (!object.Body) throw Error("图层对象无内容。");
      return Buffer.from(await object.Body.transformToByteArray());
    },
    async put(bytes:Buffer) {
      if(guarded)throw Error("受限展示不允许对象写入。");
      rejectLegacyImerg();
      const hash = createHash("sha256").update(bytes).digest("hex");
      const key = checkedKey(hash);
      try {
        await client.send(new PutObjectCommand({Bucket:bucket,Key:prefix+key,Body:bytes,IfNoneMatch:"*"}));
      } catch (error) {
        if ((error as {$metadata?:{httpStatusCode?:number}}).$metadata?.httpStatusCode !== 412) throw error;
      }
      return {hash,size:bytes.length};
    },
  };
}
