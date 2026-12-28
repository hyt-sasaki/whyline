import type { BinaryExpression, Expression, SwitchCase } from "oxc-parser";

type Context = {
  options: [{ names: string[] }];
  report(diagnostic: { node: Expression; message: string }): void;
};
const comparisons = new Set(["==", "!=", "===", "!==", "<", "<=", ">", ">="]);
const rule = {
  meta: {
    schema: [{
      type: "object", required: ["names"], additionalProperties: false,
      properties: { names: { type: "array", items: { type: "string" } } },
    }],
  },
  create(context: Context) {
    const names = new Set(context.options[0].names);
    function inspect(node: Expression | null, site: string) {
      if (node?.type === "Literal" && typeof node.value === "string" && names.has(node.value)) {
        context.report({ node, message: site + " " + node.value });
      }
    }
    return {
      SwitchCase(node: SwitchCase) { inspect(node.test, "case"); },
      BinaryExpression(node: BinaryExpression) {
        if (comparisons.has(node.operator)) {
          inspect(node.left, node.operator);
          inspect(node.right, node.operator);
        }
      },
    };
  },
};

export default { meta: { name: "probe" }, rules: { "state-name": rule } };
