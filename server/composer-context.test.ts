import assert from "node:assert/strict";
import test from "node:test";
import {day,periods,type ComposerContext} from "../src/domain/composer-context";
import {validBrowserTurnFrame} from "../src/domain/turn-context";
import {describeComposerContext} from "./composer-context";

function snapshot():ComposerContext {
  return {
    browse:{axis:"geo",policy:"auto",window:"晚白垩世",cursor:115},
    study:{site:"孟买",period:"白垩纪",rangeMa:[143.1,66]},focus:{ageMa:115},
    references:[{type:"paleo",site:"上海",age:120,placement:"rack"},
      {type:"hour",cell:-1,hour:15,duration:1,placement:"inline"}],
  };
}
const accepts=(composer:unknown)=>validBrowserTurnFrame({version:1,composer});

test("frozen reconstruction and hourly references keep their own source across changes of axis, location and cursor",()=>{
  const draft=snapshot();
  assert.ok(accepts(draft));
  const deep=describeComposerContext(draft);
  draft.browse={axis:"calendar",policy:"calendar",cursor:day,window:day};
  draft.study={cell:-1,day};
  draft.focus={hour:16,duration:1};
  const hourly=describeComposerContext(draft);
  draft.references.length=0;
  assert.deepEqual(hourly.references,deep.references);
  const [point,interval]=deep.references.map(item=>item.value);
  assert.ok("reconstructedLonLat" in point);
  assert.deepEqual(point.reconstructedLonLat,[126.0566,46.0057]);
  assert.ok(deep.focus && "reconstructedLonLat" in deep.focus);
  assert.deepEqual(deep.focus.reconstructedLonLat,[36.6536,-43.2473]);
  assert.equal(deep.browse.window,"晚白垩世");
  assert.deepEqual(deep.study?.rangeMa,periods["白垩纪"]);
  assert.ok("totalMm" in interval);
  assert.deepEqual([interval.startHour,interval.endHourExclusive,interval.totalMm],[15,16,5.95]);
  assert.ok(hourly.focus && "totalMm" in hourly.focus);
  assert.deepEqual([hourly.focus.startHour,hourly.focus.endHourExclusive,hourly.focus.totalMm],[16,17,5.38]);
});

test("browsing unsupported times never fabricates a frame or a rainfall measurement",()=>{
  const draft=snapshot();
  draft.browse.cursor=117;
  draft.focus={ageMa:117};
  const view=describeComposerContext(draft);
  assert.ok(view.focus && "reconstructedLonLat" in view.focus);
  assert.equal(view.focus.reconstructedLonLat,null);
  draft.browse={axis:"calendar",policy:"auto",cursor:"2024-09-17",window:"2024-09-17"};
  draft.study={cell:0,day};
  delete draft.focus;
  assert.equal(describeComposerContext(draft).focus,null);
  assert.ok(!accepts({...draft,focus:{hour:15,duration:1}}));
});

test("only covered source locators travel in references, with bounded study and browse fields",()=>{
  const draft=snapshot();
  const [geo,hour]=draft.references;
  for(const bad of [{...geo,site:"未知"},{...geo,age:117},{...geo,point:[0,1]},{...hour,cell:-2},
    {...hour,totalMm:10},{...hour,cell:49*45},{...hour,duration:10},{...hour,placement:"other"},
    {type:"study",study:{period:"白垩纪",rangeMa:[120,100]},placement:"inline"}])
    assert.ok(!accepts({...draft,references:[bad]}));
  assert.ok(!accepts({...draft,references:Array(25).fill(geo)}));
  assert.ok(!accepts({...draft,focus:{ageMa:120}}));
  assert.ok(!accepts({...draft,study:{cell:-1}}));
  assert.ok(!accepts({...draft,browse:{...draft.browse,window:"constructor"}}));
  assert.ok(accepts({...draft,references:[{type:"study",study:{day,cell:100},placement:"inline"}]}));
  assert.ok(validBrowserTurnFrame({version:1}));
});

test("requested coordinates and dates never assert a covered hourly locator",()=>{
  const draft:ComposerContext={browse:{axis:"calendar",policy:"auto",cursor:day,window:day},
    study:{date:day,location:"北京"},references:[]};
  assert.ok(accepts(draft));
  assert.deepEqual(describeComposerContext(draft).study,{requestedDate:day,requestedLocation:"北京"});
  assert.equal(describeComposerContext(draft).focus,null);
  assert.ok(!accepts({...draft,focus:{hour:0,duration:1}}));
  for(const study of [{location:"181,31"},{date:"2025-02-29"},{location:"北京",cell:0},{date:day,site:"上海"},{location:" "}]){
    assert.ok(!accepts({...draft,study}));
  }
});
