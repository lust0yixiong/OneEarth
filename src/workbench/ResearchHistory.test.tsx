import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { filterResearchHistory, ResearchHistory } from "./ResearchHistory";

const buttons = (home: boolean, busy = false) => renderToStaticMarkup(
  <ResearchHistory conversation="not-a-ui-label" home={home} busy={busy}
    onNew={() => assert.fail("render must not create a conversation")}
    onOpen={() => assert.fail("render must not open a conversation")} />,
);

test("history is available before the first question without rendering a transcript or duplicate start action", () => {
  const html = buttons(true);
  assert.match(html,/aria-label="历史研究" aria-haspopup="dialog" aria-expanded="false"/);
  assert.doesNotMatch(html,/新建研究|not-a-ui-label|<dialog/);
  assert.match(html,/width="17" height="17".+stroke-width="1.7"/);
});

test("a busy workspace leaves history accessible and blocks new research", () => {
  assert.match(buttons(false),/aria-label="新建研究">/);
  const pending = buttons(false, true);
  assert.match(pending,/aria-label="新建研究" disabled/);
  assert.doesNotMatch(pending, /aria-label="历史研究"[^>]*disabled/);
});

test("history search combines title and turn text, normalizes width/case and never mixes archived entries", () => {
  const rows = [
    {id:"1", title:"青藏高原", searchText:"我想研究形变机制\nGNSS 形变速率有吗", turns:2, updatedAt:5, archived:false},
    {id:"2", title:"长江流域", searchText:"我想研究降水", turns:1, updatedAt:4, archived:false},
    {id:"3", title:"青藏高原", searchText:"GNSS 资料", turns:1, updatedAt:2, archived:true},
  ];
  assert.deepEqual(filterResearchHistory(rows,false,"ＧＮＳＳ 青藏"),[rows[0]]);
  assert.deepEqual(filterResearchHistory(rows,true,"gnss"),[rows[2]]);
  assert.deepEqual(filterResearchHistory(rows,false,"降水"),[rows[1]]);
  assert.deepEqual(filterResearchHistory(rows,false,"青藏 降水"),[]);
  assert.deepEqual(filterResearchHistory(rows,false,"  "),rows.slice(0,2));
  assert.deepEqual(filterResearchHistory(rows,false,"2"),[]);
});
