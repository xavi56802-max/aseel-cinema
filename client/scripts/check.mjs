import { readFile } from "node:fs/promises";
const required = ["index.html", "game.html", "reset.html", "src/main.js", "src/game.js", "public/manifest.webmanifest", "public/sw.js"];
for (const file of required) await readFile(new URL(`../${file}`, import.meta.url));
console.log("client structure ok");
