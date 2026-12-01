import assert from "node:assert/strict";
import https from "node:https";
import http from "node:http";
import {syncBuiltinESMExports} from "node:module";
import {appendFileSync} from "node:fs";
import {join} from "node:path";

assert.equal(process.env.ONEEARTH_PRODUCT_FIXTURE,"loopback-only");
https.request=(options,callback)=>{
  assert.equal(options.protocol,"https:");assert.equal(options.hostname,"api.deepseek.com");
  assert.equal(options.port,443);assert.equal(options.path,"/responses");assert.equal(options.method,"POST");
  assert.equal(options.headers.authorization,"Bearer ONEEARTH_PRODUCT_FIXTURE_ONLY");
  appendFileSync(join(process.env.ONEEARTH_PRODUCT_EVIDENCE,"transport.ndjson"),JSON.stringify({at:Date.now(),pid:process.pid,
    role:process.env.ONEEARTH_PRODUCT_ROLE,target:{protocol:options.protocol,hostname:options.hostname,port:options.port,path:options.path,method:options.method}})+"\n");
  return http.request({...options,protocol:"http:",hostname:"127.0.0.1",port:11905,path:"/model",
    headers:{...options.headers,"x-oneearth-fixture-role":process.env.ONEEARTH_PRODUCT_ROLE}},callback);
};
syncBuiltinESMExports();
