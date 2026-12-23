import { readFile, writeFile } from "node:fs/promises";
import { renderToString } from "react-dom/server";
import { Site } from "./site.tsx";

const html = await readFile("dist/index.html", "utf8");
await writeFile("dist/index.html", html.replace("<!--app-html-->", renderToString(<Site />)));
