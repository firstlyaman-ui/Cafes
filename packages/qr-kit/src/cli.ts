#!/usr/bin/env node
import { buildGuestUrl, parseGuestPath } from "./url.js";

function usage(): never {
  console.error(`Usage:
  cafeqr-qr-kit --slug <slug> --table <n> [--origin <url>]
  cafeqr-qr-kit --parse <pathname-or-url>

Examples:
  cafeqr-qr-kit --slug velvet-bean --table 4 --origin https://cafeqred.vercel.app
  cafeqr-qr-kit --parse /c/velvet-bean/t/04
`);
  process.exit(1);
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  return args[i + 1];
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) usage();

  const parseArg = flag(args, "--parse");
  if (parseArg !== undefined) {
    const parts = parseGuestPath(parseArg);
    if (!parts) {
      console.error("not a CafeQR guest path");
      process.exit(2);
    }
    console.log(JSON.stringify(parts));
    return;
  }

  const slug = flag(args, "--slug");
  const table = flag(args, "--table");
  const origin = flag(args, "--origin") ?? "https://cafeqred.vercel.app";

  if (!slug || table === undefined) usage();

  const url = buildGuestUrl({
    customerOrigin: origin,
    slug,
    table,
  });
  console.log(url);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
