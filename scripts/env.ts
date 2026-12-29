import { existsSync } from "node:fs";
import { resolve } from "node:path";

// .env.local takes precedence over .env, matching Next.js.
// Existing process environment variables take precedence over both files.
for (const name of [".env.local", ".env"]) {
  const path = resolve(process.cwd(), name);
  if (existsSync(path)) process.loadEnvFile(path);
}
