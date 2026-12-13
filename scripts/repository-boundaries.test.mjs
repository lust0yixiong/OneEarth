import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {posix} from "node:path";
import {test} from "node:test";
import {fromMarkdown} from "mdast-util-from-markdown";
import ts from "typescript";
import {uncheckedDeadlines} from "./check-map-deadlines.mjs";

const git = (...args) => execFileSync("git", args, {encoding: "utf8", maxBuffer: 8 * 1024 * 1024});
const files = git("ls-files", "--stage", "-z").split("\0").filter(Boolean).map(row => {
  const i = row.indexOf("\t");
  return {mode: row.slice(0, 6), path: row.slice(i + 1)};
});
const local = path => /(?:^|\/)(?:\.local|node_modules|\.env(?:\..+)?|[^/]+\.(?:sqlite3?|db)(?:-wal|-shm)?)($|\/)/i.test(path)
  && posix.basename(path) !== ".env.example";

test("tracked files exclude machine state and use non-executable style sheets", () => {
  for (const path of [".env.local", "server/.env", "x/data.sqlite-wal", ".local/a", "client/node_modules/a.js"])
    assert.equal(local(path), true, path);
  assert.equal(local(".env.example"), false);
  assert.deepEqual(files.filter(f => local(f.path) || f.path.endsWith(".css") && f.mode !== "100644"), []);
});

function forbiddenImports(path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const violations = [];
  function visit(node) {
    const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
      : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        ts.isIdentifier(node.expression) && node.expression.text === "require") ? node.arguments[0] : undefined;
    if (specifier && ts.isStringLiteralLike(specifier)) {
      const raw = specifier.text.split(/[?#]/, 1)[0];
      const resolved = posix.resolve("/", posix.dirname(path), raw);
      if ((raw.startsWith(".") || raw.startsWith("/")) && (resolved === "/server" || resolved.startsWith("/server/")))
        violations.push([path, specifier.text]);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return violations;
}

test("browser production modules do not import server implementations", () => {
  const sample = 'import {x} from "../../server/x"; export * from "../../server/a"; import("../../server/b"); require("../../server/c"); import "/server/runtime-map-operation.ts";';
  assert.equal(forbiddenImports("src/domain/a.ts", sample).length, 5);
  const modules = files.filter(({path}) => /^src\/.*\.[cm]?[jt]sx?$/.test(path) && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path));
  assert.ok(modules.length);
  assert.deepEqual(modules.flatMap(({path}) => forbiddenImports(path, readFileSync(path, "utf8"))), []);
});

test("map receipts use a typed or narrowed deadline without non-null assertions", () => {
  assert.deepEqual(uncheckedDeadlines("const end = step.expiresAt!;"), [1]);
  assert.deepEqual(uncheckedDeadlines("items.some(i => i.observedAt > (step['expiresAt'])!)"), [1]);
  assert.deepEqual(uncheckedDeadlines("if (step.expiresAt !== undefined) use(step.expiresAt)"), []);
  const lines = uncheckedDeadlines(readFileSync("server/runtime-map-operation.ts", "utf8"));
  assert.deepEqual(lines, [], "Unchecked expiresAt in server/runtime-map-operation.ts on lines " + lines.join(", "));
});

function missingLinks(path, source, targets) {
  const broken = [];
  function visit(node) {
    if (["definition", "link", "image"].includes(node.type)) {
      const [relative] = node.url.split(/[?#]/);
      if (relative && !/^(?:[\w+.-]+:|\/\/)/.test(relative)) {
        const target = posix.resolve("/", posix.dirname(path), decodeURIComponent(relative)).slice(1);
        if (!targets.has(target)) broken.push({path, href: node.url});
      }
    }
    node.children?.forEach(visit);
  }
  visit(fromMarkdown(source));
  return broken;
}

test("local Markdown links, images and reference definitions resolve in the tracked tree", () => {
  const sample = "[link][ref] ![](gone.png) [ok](../ok.md) [remote](https://example.org)\n\n[ref]: missing.md#section";
  const missing = missingLinks("docs/a.md", sample, new Set(["ok.md"]));
  assert.deepEqual(missing.map(item => item.href), ["gone.png", "missing.md#section"]);
  const deleted = new Set(git("ls-files", "--deleted", "-z").split("\0"));
  const paths = files.map(f => f.path).filter(path => !deleted.has(path));
  const targets = new Set(["", ...paths]);
  for (const path of paths) {
    for (let dir = posix.dirname(path); dir !== "."; dir = posix.dirname(dir)) targets.add(dir);
  }
  const broken = paths.filter(path => path.endsWith(".md"))
    .flatMap(path => missingLinks(path, readFileSync(path, "utf8"), targets));
  assert.deepEqual(broken, []);
});

test("the root is the only tracked instruction entry and has no document imports", () => {
  const entries = [
    /(?:^|\/)(?:AGENTS(?:\.override)?\.md|CLAUDE\.md|GEMINI\.md|\.cursorrules)$/i,
    /(?:^|\/)\.(?:cursor|claude)\/rules\/.+\.(?:md|mdc)$/i,
    /(?:^|\/)\.(?:agents|claude|codex)\/skills\/.+\/SKILL\.md$/i,
    /^\.github\/(?:copilot-instructions\.md|instructions\/.+\.instructions\.md)$/i,
  ];
  const paths = files.map(f => f.path).filter(path => entries.some(entry => entry.test(path)));
  assert.deepEqual(paths, ["AGENTS.md"]);
  const root = readFileSync("AGENTS.md", "utf8");
  assert.doesNotMatch(root, /\]\(|(?:^|\s)@\S+|\.mdc?\b/im);
});

test("documented npm run commands exist in package.json", () => {
  const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
  for (const {path} of files) {
    if (!/^(?:AGENTS|README|CONTRIBUTING|docs\/部署与恢复|docs\/spec\/[^/]+)\.md$/.test(path)) continue;
    for (const [, name] of readFileSync(path, "utf8").matchAll(/\bnpm run ([\w:-]+)/g)) {
      assert.ok(Object.hasOwn(scripts, name), path + " → npm run " + name);
    }
  }
});
