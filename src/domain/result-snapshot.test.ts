import assert from "node:assert/strict";
import test from "node:test";
import {sameResultSnapshotContent, validResultSnapshot} from "./result-snapshot";

// Public, synthetic diagnostic-06 request bodies. IDs are fixed test identities,
// not access/page keys; retain their actual insertion-order difference.
const before = {
  "version": 1,
  "view": "earth",
  "batch": {
    "resultBatch": {
      "kind": "catalogue",
      "query": "读取原授权范围目录：印度",
      "status": "complete",
      "taskId": "4f191921-6ba8-4765-9c0b-2979cb43945b",
      "turnId": "82d7ebdd-3e5a-4b2b-a350-f7da5cd55b80",
      "batchId": "ad3523b6-b5b3-492b-adb1-adafdc6090c1",
      "itemIds": [
        "haina:1"
      ],
      "channels": [
        {
          "count": 1,
          "source": "authoritative-grid-catalogue",
          "status": "done"
        }
      ],
      "conditions": [
        "权威覆盖修订：dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        "目录定位；没有新发现委托或原文读取"
      ],
      "conversationId": "90bcf36e-e67b-486f-9ef6-fe0b20fdffed"
    },
    "answerId": "4f191921-6ba8-4765-9c0b-2979cb43945b",
    "title": "读取原授权范围目录：印度",
    "ids": [
      "haina:1"
    ],
    "caseId": null,
    "filters": {
      "need": -1,
      "type": "",
      "depth": null,
      "place": "",
      "maxDem": null,
      "period": null,
      "source": ""
    },
    "selection": {
      "id": "823d97fffffffff",
      "grid": {
        "n": 2,
        "key": "h2",
        "label": "H3 R2",
        "system": "h3"
      },
      "point": [
        76.98310014615339,
        22.24393381509733
      ]
    },
    "layer": "all",
    "camera": {
      "center": [
        76.48191088603971,
        23.30976838755242
      ],
      "zoom": 20.22805618125939,
      "reason": "定位网格 · H3 R2 · 823d97fffffffff"
    },
    "gridSystem": "h3",
    "originKind": "chat",
    "catalogConditions": [
      "权威覆盖修订：dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
      "目录定位；没有新发现委托或原文读取"
    ],
    "researchRecord": {
      "sessionId": "90bcf36e-e67b-486f-9ef6-fe0b20fdffed",
      "messageId": "4f191921-6ba8-4765-9c0b-2979cb43945b",
      "question": "读取原授权范围目录：印度",
      "notes": []
    }
  },
  "scope": {
    "caseId": null,
    "filters": {
      "need": -1,
      "type": "",
      "depth": null,
      "place": "",
      "maxDem": null,
      "period": null,
      "source": ""
    },
    "selection": {
      "id": "823d97fffffffff",
      "grid": {
        "n": 2,
        "key": "h2",
        "label": "H3 R2",
        "system": "h3"
      },
      "point": [
        76.98310014615339,
        22.24393381509733
      ]
    },
    "gridSystem": "h3",
    "layer": "all",
    "camera": {
      "center": [
        76.48191089251564,
        23.30924554297991
      ],
      "zoom": 20.228055956437125,
      "reason": "定位网格 · H3 R2 · 823d97fffffffff"
    }
  },
  "catalog": {
    "query": "",
    "type": "",
    "source": "",
    "kind": "all",
    "savedOnly": false,
    "compare": []
  },
  "editions": [
    [
      "[\"haina:1\",null,\"haina:1\"]",
      null
    ]
  ]
};
const after = {
  "version": 1,
  "view": "earth",
  "batch": {
    "ids": [
      "haina:1"
    ],
    "layer": "all",
    "title": "读取原授权范围目录：印度",
    "camera": {
      "zoom": 20.22805618125939,
      "center": [
        76.48191088603971,
        23.30976838755242
      ],
      "reason": "定位网格 · H3 R2 · 823d97fffffffff"
    },
    "caseId": null,
    "filters": {
      "need": -1,
      "type": "",
      "depth": null,
      "place": "",
      "maxDem": null,
      "period": null,
      "source": ""
    },
    "answerId": "4f191921-6ba8-4765-9c0b-2979cb43945b",
    "selection": {
      "id": "823d97fffffffff",
      "grid": {
        "n": 2,
        "key": "h2",
        "label": "H3 R2",
        "system": "h3"
      },
      "point": [
        76.98310014615339,
        22.24393381509733
      ]
    },
    "gridSystem": "h3",
    "originKind": "chat",
    "resultBatch": {
      "kind": "catalogue",
      "query": "读取原授权范围目录：印度",
      "status": "complete",
      "taskId": "4f191921-6ba8-4765-9c0b-2979cb43945b",
      "turnId": "82d7ebdd-3e5a-4b2b-a350-f7da5cd55b80",
      "batchId": "ad3523b6-b5b3-492b-adb1-adafdc6090c1",
      "itemIds": [
        "haina:1"
      ],
      "channels": [
        {
          "count": 1,
          "source": "authoritative-grid-catalogue",
          "status": "done"
        }
      ],
      "conditions": [
        "权威覆盖修订：dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        "目录定位；没有新发现委托或原文读取"
      ],
      "conversationId": "90bcf36e-e67b-486f-9ef6-fe0b20fdffed"
    },
    "researchRecord": {
      "notes": [],
      "question": "读取原授权范围目录：印度",
      "messageId": "4f191921-6ba8-4765-9c0b-2979cb43945b",
      "sessionId": "90bcf36e-e67b-486f-9ef6-fe0b20fdffed"
    },
    "catalogConditions": [
      "权威覆盖修订：dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
      "目录定位；没有新发现委托或原文读取"
    ]
  },
  "scope": {
    "caseId": null,
    "filters": {
      "need": -1,
      "type": "",
      "depth": null,
      "place": "",
      "maxDem": null,
      "period": null,
      "source": ""
    },
    "selection": {
      "id": "823d97fffffffff",
      "grid": {
        "n": 2,
        "key": "h2",
        "label": "H3 R2",
        "system": "h3"
      },
      "point": [
        76.98310014615339,
        22.24393381509733
      ]
    },
    "gridSystem": "h3",
    "layer": "all",
    "camera": {
      "zoom": 20.228055956437125,
      "center": [
        76.48191089251564,
        23.30924554297991
      ],
      "reason": "定位网格 · H3 R2 · 823d97fffffffff"
    }
  },
  "catalog": {
    "query": "",
    "type": "",
    "source": "",
    "kind": "all",
    "savedOnly": false,
    "compare": []
  },
  "editions": [
    [
      "[\"haina:1\",null,\"haina:1\"]",
      null
    ]
  ]
};
const wire = (value:unknown) => JSON.stringify(value);
function reverseKeys(value:any):any {
  if(Array.isArray(value))return value.map(reverseKeys);
  return value && typeof value==="object"
    ? Object.fromEntries(Object.keys(value).reverse().map(key=>[key,reverseKeys(value[key])])) : value;
}
function pair() {
  const value:any=structuredClone(before);
  value.batch.ids.push("haina:2");
  value.batch.resultBatch.itemIds.push("haina:2");
  value.editions.push(["haina:2","original-2"]);
  value.catalog.compare=["haina:1","haina:2"];
  value.batch.catalogConditions=["first","second","second"];
  (value.scope.filters as any).utcWindow=null;
  assert.ok(validResultSnapshot(value));
  return value;
}
test("actual diagnostic bodies differ as strings, but all snapshot comparisons preserve their identity",()=>{
  assert.notEqual(wire(before),wire(after));assert.ok(validResultSnapshot(before));assert.ok(validResultSnapshot(after));
  assert.equal(sameResultSnapshotContent(wire(before),wire(after)),true);
  assert.equal(sameResultSnapshotContent(wire(before),wire(reverseKeys(before))),true);
  const a=pair();assert.equal(sameResultSnapshotContent(wire(a),wire(reverseKeys(a))),true);
});
for(const [label,change] of [
  ["query",(v:any)=>{v.catalog.query+=" changed";}],
  ["filter",(v:any)=>{v.scope.filters.type="another";}],
  ["source",(v:any)=>{v.batch.filters.source="haina";}],
  ["version",(v:any)=>{v.editions[0][1]="original-2";}],
  ["camera",(v:any)=>{v.scope.camera.zoom+=1;}],
  ["compare order",(v:any)=>{v.catalog.compare.reverse();}],
  ["edition order",(v:any)=>{v.editions.reverse();}],
  ["candidate order",(v:any)=>{v.batch.ids.reverse();}],
  ["array duplicate",(v:any)=>{v.batch.catalogConditions.push("second");}],
  ["array length",(v:any)=>{v.batch.catalogConditions.pop();}],
  ["null versus missing",(v:any)=>{delete v.scope.filters.utcWindow;}],
] as const) test("retains "+label+" semantics",()=>{
  const a=pair(),b=structuredClone(a);change(b);
  assert.ok(validResultSnapshot(b),"Positive control should remain a legal snapshot");
  assert.equal(sameResultSnapshotContent(wire(a),wire(b)),false);
});
test("wire omission is limited to object undefined; array undefined and holes become null",()=>{
  const a=structuredClone(before) as any;
  a.catalog.capability=undefined;
  const omitted=structuredClone(a);delete omitted.catalog.capability;
  assert.equal(sameResultSnapshotContent(wire(a),wire(omitted)),true);
  const empty=structuredClone(a);empty.catalog.capability="";
  assert.equal(sameResultSnapshotContent(wire(a),wire(empty)),false);
  const n=structuredClone(before);n.editions[0][1]=null;
  const u=structuredClone(n) as any;u.editions[0][1]=undefined;
  const hole=structuredClone(n);delete hole.editions[0][1];
  assert.equal(sameResultSnapshotContent(wire(n),wire(u)),true);
  assert.equal(sameResultSnapshotContent(wire(n),wire(hole)),true);
  const versioned=structuredClone(before);versioned.editions[0][1]="original-1";
  assert.equal(sameResultSnapshotContent(wire(versioned),wire(n)),false);
});
test("invalid JSON and snapshots never compare equal, including to themselves",()=>{
  const bad=[undefined,null,"","{","undefined","null","[]","{}",
    wire({...before,version:2}),wire({...before,unexpected:1}),
    wire({...before,editions:[["haina:1",1]]})];
  for(const raw of bad){
    assert.equal(sameResultSnapshotContent(raw as any,raw as any),false,String(raw).slice(0,80));
    assert.equal(sameResultSnapshotContent(wire(before),raw as any),false);
  }
  const overflow=wire(before).replace(/"zoom":[0-9.]+/,'"zoom":1e400');
  assert.notEqual(overflow,wire(before));assert.equal(sameResultSnapshotContent(overflow,overflow),false);
});
test("unknown object undefined is absent on the wire; concrete extra fields and wrong types remain invalid",()=>{
  assert.equal(sameResultSnapshotContent(wire(before),wire({...before,unknown:undefined})),true);
  const wrong=structuredClone(before) as any;wrong.version="1";
  assert.equal(sameResultSnapshotContent(wire(before),wire(wrong)),false);
});
