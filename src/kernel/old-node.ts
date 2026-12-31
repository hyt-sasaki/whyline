import { canStart } from "./check-node.ts";

// guard.sh runs only this file, without the hook's permissions, after Node.js rejects an option.
const [entry, status] = process.argv.slice(2);
// If the version is sufficient, leave the original option error visible.
if (await canStart(entry === "edit-feedback" ? entry : "guard")) process.exitCode = Number(status);
