import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchComposer, retainEditorOnMouseDown } from "./WorkbenchComposer";
import { composerControls } from "../composer";
import { WorkbenchAddMenu } from "./WorkbenchAddMenu";

test("only an enabled composer control with the editor focused retains focus on primary mousedown", () => {
  const press = { editing: true, editorFocused: true, button: 0, disabled: false, control: true, cancelled: false };
  assert.equal(retainEditorOnMouseDown(press), true);
  for (const patch of [{ editing: false }, { editorFocused: false }, { button: 1 }, { button: 2 },
    { disabled: true }, { control: false }, { cancelled: true }])
    assert.equal(retainEditorOnMouseDown({ ...press, ...patch }), false);
});

test("the existing writer keeps one native submit and a separate non-submit menu control in both modes", () => {
  const noop = () => {};
  const plain = { homeGlobe: true, embedded: false, hasScope: false, hasTime: false, trayOpen: false };
  for (const editing of [false, true]) {
    for (const [state, menu, shelf] of [
      [plain, false, false], [{ ...plain, trayOpen: true }, false, false],
      [{ ...plain, hasScope: true }, false, true], [{ ...plain, hasTime: true }, false, true],
      [{ ...plain, homeGlobe: false }, true, false], [{ ...plain, homeGlobe: false, trayOpen: true }, true, true],
      [{ ...plain, embedded: true }, true, false],
    ] as const) {
      const controls = composerControls(state);
      const markup = renderToStaticMarkup(<WorkbenchComposer autoSize={!controls.landing} editing={editing} onEditingChange={noop}
        onActiveActionChange={noop} draftPreview={"第一行\n第二行"}
        actions={controls.shelf ? [{ id: "scope", label: "空间条件", panel: <button>重新核对待用资料</button> }] : []}
        activeAction="scope" input={<form data-workspace-input-row>
          {controls.menu && <WorkbenchAddMenu open onOpenChange={noop} onSelect={noop} actions={[{ id: "time", label: "时空条件" }]} />}
          <textarea data-workspace-editor defaultValue={"第一行\n第二行"} />
          <button type="submit" data-workspace-input-control="send">发送或查找</button>
        </form>} />);
      assert.equal(markup.match(/type="submit"/g)?.length, 1);
      assert.equal(markup.includes("oe-workspace-add-trigger"), menu);
      assert.equal(markup.includes('role="menu"'), menu);
      assert.equal(markup.includes("oe-workspace-shelf"), shelf);
      assert.equal(markup.includes("重新核对待用资料"), shelf);
      assert.equal(markup.includes("oe-workspace-draft-preview"), !editing);
      assert.ok(markup.includes("第一行\n第二行"));
    }
    const html = renderToStaticMarkup(<WorkbenchComposer editing={editing} onEditingChange={noop}
      onActiveActionChange={noop} input={<form data-workspace-input-row>
        <WorkbenchAddMenu open={false} onOpenChange={noop} onSelect={noop} actions={[{ id: "time", label: "时空条件" }]} />
        <textarea data-workspace-editor defaultValue="test" />
        <button type="submit" data-workspace-input-control="send">发送或查找</button>
      </form>} />);
    assert.equal(html.match(/type="submit"/g)?.length, 1);
    assert.match(html, /type="button"[^>]*aria-label="更多操作"/);
    assert.match(html, new RegExp(`data-editing="${editing}"`));
  }

  // Run the menu's real handlers with a focus target supplied by the test.
  let open = false;
  const events: string[] = [];
  function capture() {
    let tree: ReturnType<typeof WorkbenchAddMenu> = null;
    function MenuProbe() {
      tree = WorkbenchAddMenu({ open, onOpenChange: value => { open = value; },
        onSelect: id => events.push(id), actions: [{ id: "time", label: "时空条件" }] });
      return tree;
    }
    renderToStaticMarkup(<MenuProbe />);
    return tree as ReturnType<typeof WorkbenchAddMenu>;
  }
  const trigger = capture()!.props.children[0];
  trigger.props.onClick();
  assert.ok(open);
  const [button, menu] = capture()!.props.children;
  button.props.ref.current = { focus: () => events.push("trigger") };
  menu.props.onKeyDown({ key: "Escape", preventDefault: () => events.push("prevent"), stopPropagation: () => events.push("stop") });
  assert.equal(open, false);
  assert.deepEqual(events, ["prevent", "stop", "trigger"]);
  assert.equal(capture()!.props.children[1], false);
});
