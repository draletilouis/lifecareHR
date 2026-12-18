// Runs the Next.js CLI. If the native compiler cannot load (for example when Windows
// Application Control blocks it), it switches to the WebAssembly compiler and webpack.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import path from "node:path";

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const env = { ...process.env };

function nativeLoads() {
  try {
    const pkg = `@next/swc-${process.platform}-${process.arch}${process.platform === "win32" ? "-msvc" : process.platform === "linux" ? "-gnu" : ""}`;
    require(pkg);
    return true;
  } catch {
    return false;
  }
}

if (!env.NEXT_TEST_WASM && !nativeLoads()) {
  env.NEXT_TEST_WASM = "1";
  env.NEXT_TEST_WASM_DIR ??= path.dirname(require.resolve("@next/swc-wasm-nodejs/package.json"));
  if ((args[0] === "dev" || args[0] === "build") && !args.includes("--webpack")) args.push("--webpack");
  console.log("Native Next.js compiler is unavailable here; using the WebAssembly compiler with webpack.");
}

const bin = require.resolve("next/dist/bin/next");
const child = spawn(process.execPath, [bin, ...args], { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 1));
