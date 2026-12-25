import fs from "node:fs";

async function main() {
  const goFile = process.argv[2];
  const { getSqlite } = await import("../src/lib/db/index");
  for (let i = 0; i < 40; i += 1) {
    try {
      getSqlite();
      break;
    } catch (error) {
      if (i === 39) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  fs.writeSync(1, "ready\n");
  const deadline = Date.now() + 10_000;
  while (!fs.existsSync(goFile) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const { sweepExpiredOffers } = await import("../src/lib/delivery");
  sweepExpiredOffers();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
