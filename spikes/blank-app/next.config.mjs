import path from "node:path";
import { fileURLToPath } from "node:url";

// This app sits inside another repository: keep the build to this folder.
export default { turbopack: { root: path.dirname(fileURLToPath(import.meta.url)) } };
