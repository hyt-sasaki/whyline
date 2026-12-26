import product from "./config/dependency-cruiser.cjs";

// 製品と解析方法をそろえ、whyline 自身の層は別の規則で調べる。
const { options } = await product;
export default {
  options,
  forbidden: [
    {
      name: "kernel-independence",
      severity: "error",
      comment: "この import を外し、共通の型や処理を src/kernel/ に移してください。",
      from: { path: "^src/kernel/" },
      to: { path: "^src/(tools/|main\\.ts$)" },
    },
    {
      name: "independent-tools",
      severity: "error",
      comment: "src/tools/ の別のツールへの import を外し、共通の処理を src/kernel/ に移してください。",
      from: { path: "^src/tools/" },
      to: { path: "^src/tools/" },
    },
    {
      name: "no-cycles",
      severity: "error",
      comment: "循環するファイルの共通部分を src/kernel/ の別のファイルに移し、両方からそのファイルを import してください。",
      from: { path: "^src/" },
      to: { path: "^src/", circular: true },
    },
  ],
};
