import type { RuleTester } from "oxlint/plugins-dev";

// Oxlint does not export the type of a rule by name.
type Rule = Parameters<RuleTester["run"]>[1];

const names = new Set(["test", "it", "describe", "suite"]);
const japanese = /[\p{sc=Hira}\p{sc=Kana}\p{sc=Han}]/u;

const rule: Rule = {
  create(context) {
    return {
      CallExpression({ callee, arguments: args }) {
        const name = callee.type === "Identifier" ? callee.name
          : callee.type === "MemberExpression" && callee.property.type === "Identifier" ? callee.property.name : "";
        // The function argument tells t.test(title, fn) from regex.test(text).
        if (!names.has(name) || !/Function/.test(args.at(-1)?.type ?? "")) return;
        const title = context.sourceCode.getText(args[0]);
        // A title held in a variable has no text here. Its table is checked in review.
        if (/["'`]/.test(title) && !japanese.test(title)) {
          context.report({ node: args[0], message: "テストの題名を、日本語で「どんなとき、どうなるか」に書き直す。--suppress-all は使わない" });
        }
      },
    };
  },
};

export default { meta: { name: "whyline" }, rules: { "japanese-test-title": rule } };
