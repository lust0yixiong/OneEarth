import {test} from "node:test";
import assert from "node:assert/strict";
import {day,periods,validComposerContext} from "./composer-context";
import {axisOf,axisHint,clearSubmitted,emptyDraft,grid,inlineText,plainEnter,question,reading,referenceLabel,snapshot,withText,type Draft} from "../components/composer-state";

test("Shanghai 120 Ma stays frozen while Mumbai and 115 Ma become current",()=>{
  const start:Draft={...emptyDraft(),active:true,axis:"geo",geo:{site:"上海",period:"白垩纪",rangeMa:periods.白垩纪}};
  const original=reading(start)!;
  assert.equal(original.detail,"126.0566°E 46.0057°N");
  const next={...start,age:115,geo:{...start.geo,site:"孟买"},items:[original]};
  assert.equal(reading(next)?.detail,"36.6536°E 43.2473°S");
  const sent=snapshot(next)!;
  assert.ok(validComposerContext(sent));
  next.geo.site="珀斯";
  assert.equal(sent.study?.site,"孟买");
  assert.deepEqual(sent.focus,{ageMa:115});
  assert.deepEqual(sent.references,[{type:"paleo",age:120,site:"上海",placement:"rack"}]);
  assert.match(referenceLabel(sent.references[0]),/46.0057°N/);
  assert.equal(reading({...next,age:116}),undefined);
});

test("ERA5 applied day and inline 15–16 reference survive moving the cursor and leaving coverage",()=>{
  const d={...emptyDraft(),active:true,rain:{cell:-1,day}};
  const r=reading(d)!;
  assert.equal(r.detail,"5.95 mm");
  r.ref.placement="inline";
  const next={...d,text:"核对"+inlineText(r),hour:16,items:[r]};
  const sent=snapshot(next)!;
  assert.ok(validComposerContext(sent));
  assert.deepEqual(sent.focus,{hour:16,duration:1});
  assert.match(referenceLabel(sent.references[0]),/15:00–16:00 · 5.95 mm/);
  const outside={...next,date:"2024-09-17"};
  assert.equal(reading(outside),undefined);
  assert.equal(snapshot(outside)?.focus,undefined);
  assert.equal(snapshot(outside)?.references.length,1);
  assert.equal(withText(next,"核对").items.length,0);
  assert.equal(grid(121.47,31.23),19*49+30);
  assert.equal(grid(72.88,19.08),undefined);
});

test("late preparation cannot overwrite the new selection, references, file or draft",()=>{
  const d={...emptyDraft(),text:"原问题",files:[{name:"a.txt",text:"甲"}]};
  assert.equal(question(d),"原问题\n\n附件《a.txt》\n甲");
  assert.equal(snapshot(d),undefined);
  const changed={...d,text:"新问题"};
  assert.equal(clearSubmitted(changed,d),changed);
  const item=reading({...d,rain:{cell:0,day}})!;
  const current={...d,hour:17,items:[item],files:[{name:"b.txt",text:"乙"}]};
  assert.deepEqual(clearSubmitted(current,d),{...current,text:""});
});

test("time policy and IME, touch and multiline input stay independent",()=>{
  assert.equal(axisOf({...emptyDraft(),text:"今上海 120 Ma"}),"geo");
  assert.equal(axisOf({...emptyDraft(),text:"今上海 120 Ma",policy:"calendar"}),"calendar");
  assert.equal(axisHint("2024年采集的白垩纪样本"),"ambiguous");
  const enter={key:"Enter"} as KeyboardEvent;
  assert.ok(plainEnter(enter,false,false));
  for(const mod of [{shiftKey:true},{isComposing:true},{keyCode:229}])
    assert.ok(!plainEnter({...enter,...mod},false,false));
  assert.ok(!plainEnter(enter,true,false));
  assert.ok(!plainEnter(enter,false,true));
});
