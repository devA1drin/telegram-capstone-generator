import "./env";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

async function main() {
  const { generateChapter } = await import("../lib/generator");
  const { buildDocx, chapterBlocks, blockText, chunkBlocks, documentFilename } =
    await import("../lib/document");

  const input = {
    title: "A Web-Based Barangay Document Request and Tracking System",
    description:
      "Residents of a barangay wait in long lines and make repeated visits to request certificates and clearances. The proposed web system allows residents to submit document requests online, receive status updates, and helps barangay staff manage requests.",
    client: "Barangay Dolores, Taytay, Rizal, Philippines",
    users: "Barangay residents, barangay staff, and system administrators",
  };
  const started = Date.now();
  const chapter = await generateChapter(input);
  const blocks = chapterBlocks(input, chapter);
  const text = blocks.map(blockText).join("\n\n");
  const directory = resolve(process.cwd(), "generated");
  await mkdir(directory, { recursive: true });
  const filename = resolve(directory, documentFilename(input.title));
  await writeFile(filename, await buildDocx(input, chapter));
  await writeFile(resolve(directory, "chapter1.txt"), text);
  console.log("Generated " + text.split(/\s+/).length + " words in " + Math.round((Date.now() - started) / 1000) + " seconds.");
  console.log("Telegram chunks: " + chunkBlocks(blocks).map((c) => c.html.length).join(", "));
  console.log("Saved: " + filename);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Demo failed");
  process.exit(1);
});
