import test from "node:test";
import assert from "node:assert/strict";
import {relatedProduct} from "./workspace-discovery-worker";
import type {PaperRecord} from "../src/domain/paper-record";
test("bind a paper and a product only on the same DOI",()=>{
 const paper={dsKey:"doi:10.5281/zenodo.456",assertionCatalogKind:"metadata-with-usage",
  need:{product:"Example velocity",url:"https://doi.org/10.5281/zenodo.456",tabs:[{label:"官方元数据",kind:"table",rows:[["doi","10.5281/zenodo.456"],["constraints","CC BY 4.0"]]}]}} as unknown as PaperRecord;
 assert.equal(relatedProduct(paper).datasetDoi,"10.5281/zenodo.456");
 assert.equal(relatedProduct(paper).license,"CC BY 4.0");
 assert.deepEqual(relatedProduct({...paper,dsKey:"doi:10.5281/zenodo.451"}),{});
 assert.deepEqual(relatedProduct({...paper,need:{...paper.need,url:"https://example.org/other"}}),{});
});

import {explicitDiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {authorizedDiscoveryDelegationQuery} from "./workspace-discovery-action-domain";

test("explicit catalogue scope stays out of web search when proposal drops the restriction",()=>{
 const q="请查 GNSS。只用已有目录，不做网络扩搜。";
 assert.deepEqual(explicitDiscoverySourcePolicy(q),{mode:"restricted",sources:["paper","haina"]});
 assert.equal(authorizedDiscoveryDelegationQuery(q,"GNSS velocity"),q);
 assert.equal(explicitDiscoverySourcePolicy("不要只查目录"),undefined);
 assert.deepEqual(explicitDiscoverySourcePolicy("只查海纳目录"),{mode:"restricted",sources:["haina"]});
});
