import {test} from "node:test";
import assert from "node:assert/strict";
import {day,periods,validComposerContext} from "./composer-context";
import {appliedConditions,removeCondition,changeContext,linkHourly,hourSelection,axisOf,axisHint,clearSubmitted,emptyDraft,grid,inlineText,plainEnter,question,reading,referenceLabel,snapshot,withText,type Draft} from "../components/composer-state";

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

test("a background result supplies neither implicit study nor cursor, and switching back restores both",()=>{
  const draft=linkHourly({...emptyDraft(),text:"请概括当前表中各站点的气温差异。"},hourSelection(-1,15,1));
  const original=snapshot(draft);
  assert.equal(original?.study?.cell,-1);
  assert.deepEqual(original?.focus,{hour:15,duration:1});
  assert.equal(snapshot(draft,true),undefined);
  const moved=linkHourly(draft,hourSelection(0,16,2));
  assert.equal(snapshot(moved,true),undefined);
  assert.deepEqual(snapshot(draft),original);
});

test("background submission keeps only explicit references when there is no independent context",()=>{
  const draft=linkHourly(emptyDraft(),hourSelection(-1,15,1));
  const ref=reading(draft)!;
  const paleo=reading({...emptyDraft(),axis:"geo",geo:{site:"上海"}})!;
  paleo.ref.placement="inline";
  for(const items of [[ref],[paleo,ref]]){
    const sent=snapshot({...draft,items},true)!;
    assert.ok(validComposerContext(sent));
    assert.equal(sent.study,undefined);
    assert.equal(sent.focus,undefined);
    assert.deepEqual(sent.references,items.map(i=>i.ref));
    assert.equal(sent.browse.axis,items[0]===ref?"calendar":"geo");
  }
});

test("independent choices survive a linked result and remain distinct from its updates",()=>{
  const geo=changeContext(emptyDraft(),{axis:"geo",geo:{site:"孟买"},age:115});
  const calendar=changeContext(emptyDraft(),{hour:8,duration:2,rain:{cell:0,day}});
  for(const manual of [geo,calendar]){
    const original=snapshot(manual);
    assert.deepEqual(snapshot(manual,true),original);
    const linked=linkHourly(manual,hourSelection(-1,15,1));
    assert.deepEqual(snapshot(linkHourly(linked,hourSelection(5,17,1)),true),original);
  }
  const linked=linkHourly(emptyDraft(),hourSelection(-1,15,1));
  const changed=changeContext(linked,{policy:"geo",geo:{site:"孟买"},age:115});
  assert.deepEqual(snapshot(changed,true)?.focus,{ageMa:115});
  const offDay=changeContext(linked,{date:"2024-10-12"});
  assert.deepEqual(snapshot(offDay,true),{browse:{axis:"calendar",policy:"auto",window:"2024-10-12",cursor:"2024-10-12"},references:[]});
});

test("manual conditions clear independently without losing submitted references or leaving a cursor",()=>{
  const original=changeContext(emptyDraft(),{axis:"geo",geo:{period:"白垩纪",rangeMa:periods.白垩纪,site:"上海"}});
  const ref=reading(original)!;
  const d={...original,text:"保留问题",items:[ref]};
  assert.deepEqual(appliedConditions(d),{time:"白垩纪",space:"今上海"});
  const placeOnly=removeCondition(d,"time");
  assert.deepEqual(snapshot(placeOnly)?.study,{site:"上海"});
  assert.deepEqual(snapshot(removeCondition(d,"space"))?.study,{period:"白垩纪",rangeMa:periods.白垩纪});
  const cleared=removeCondition(placeOnly,"space");
  assert.equal(cleared.text,d.text);
  assert.equal(snapshot(cleared)?.focus,undefined);
  assert.deepEqual(snapshot(cleared)?.references,[ref.ref]);
  assert.equal(snapshot({...cleared,items:[]}),undefined);
  const linked=linkHourly(emptyDraft(),hourSelection(0,15,1));
  assert.deepEqual(snapshot(removeCondition(linked,"time"))?.study,{cell:0});
  assert.deepEqual(snapshot(removeCondition(linked,"space"))?.study,{day});
});

test("ordinary calendar and place requests carry no sample identity or implied reading",()=>{
  const blank={...emptyDraft(),active:true,text:"研究北京夏季气温"};
  assert.equal(snapshot(blank),undefined);
  for(const location of ["上海","北京","-3.7,40.4"]){
    const onlyPlace=changeContext(blank,{calendar:{location}});
    const sent=snapshot(onlyPlace)!;
    assert.ok(validComposerContext(sent));
    assert.deepEqual(sent.study,{location});
    assert.equal(sent.browse.cursor,"");
    assert.equal(sent.focus,undefined);
    for(const date of ["2025-06-20",day]){
      const generic=changeContext(onlyPlace,{calendar:{location,date}});
      assert.equal(reading(generic),undefined);
      assert.equal(snapshot(generic)?.focus,undefined);
      assert.deepEqual(appliedConditions(generic),{space:location,time:date});
      assert.deepEqual(snapshot(removeCondition(generic,"space"))?.study,{date});
      assert.deepEqual(snapshot(removeCondition(generic,"time"))?.study,{location});
      const linked=linkHourly(generic,hourSelection(0,8,2));
      assert.deepEqual(snapshot(linked,true),snapshot(generic));
      assert.deepEqual(snapshot(linked)?.focus,{hour:8,duration:2});
    }
  }
});
