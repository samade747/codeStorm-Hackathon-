// Runs the app with invented people, in its own database, apart from any real data.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
spawn(process.execPath, [next, "dev"], {
  stdio: "inherit",
  // Empty values win over .env files, so the demo can never touch a real database or send email.
  env: { ...process.env, DEMO_MODE: "1", DATABASE_URL: "", SMTP_URL: "" },
}).on("exit", (code) => process.exit(code ?? 0));
