import ts from "typescript";

export function uncheckedDeadlines(source) {
  const file = ts.createSourceFile("runtime-map-operation.ts", source, ts.ScriptTarget.Latest, true);
  const lines = [];
  function visit(node) {
    if (ts.isNonNullExpression(node)) {
      let value = node.expression;
      while (ts.isParenthesizedExpression(value)) value = value.expression;
      if ((ts.isPropertyAccessExpression(value) && value.name.text === "expiresAt") ||
          (ts.isElementAccessExpression(value) && ts.isStringLiteralLike(value.argumentExpression) &&
           value.argumentExpression.text === "expiresAt")) {
        lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return lines;
}
