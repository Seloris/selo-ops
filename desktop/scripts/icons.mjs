// Rebuilds src-tauri/icons from ../web/public (app FR-24): the full drawing at rest above 32 px, the simplified ones
// (favicon-{look}.svg) at 32 px and below, for the .ico's small layers, 32x32.png and the tray's tray-{look}.png.
// Run from desktop/: `node scripts/icons.mjs`.
import { execSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PUBLIC = "../web/public";
const ICONS = "src-tauri/icons";
const LOOKS = ["question", "working", "done", "idle"];
const tmp = mkdtempSync(join(tmpdir(), "selo-icons-"));

// `tauri icon -p` writes {size}x{size}.png into the folder.
const render = (svg, sizes, name) => {
  const out = join(tmp, name);
  execSync(`npx tauri icon "${join(PUBLIC, svg)}" -p ${sizes.join(",")} -o "${out}"`, { stdio: "inherit" });
  return (size) => join(out, `${size}x${size}.png`);
};

try {
  const full = render("icon.svg", [48, 64, 128, 256, 512], "full");
  const small = Object.fromEntries(LOOKS.map((look) => [look, render(`favicon-${look}.svg`, [16, 24, 32], look)]));

  copyFileSync(full(128), join(ICONS, "128x128.png"));
  copyFileSync(full(512), join(ICONS, "icon.png"));
  copyFileSync(small.idle(32), join(ICONS, "32x32.png"));
  for (const look of LOOKS) copyFileSync(small[look](32), join(ICONS, `tray-${look}.png`));

  // An .ico of PNG layers (valid since Vista): header, one 16-byte entry per layer, then the PNGs.
  const layers = [16, 24, 32].map((s) => [s, small.idle(s)]).concat([48, 64, 256].map((s) => [s, full(s)]));
  const pngs = layers.map(([, file]) => readFileSync(file));
  const header = Buffer.alloc(6 + 16 * layers.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(layers.length, 4);
  let offset = header.length;
  layers.forEach(([size], i) => {
    const entry = 6 + 16 * i;
    header[entry] = header[entry + 1] = size % 256; // 0 means 256
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(pngs[i].length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += pngs[i].length;
  });
  const ico = Buffer.concat([header, ...pngs]);
  if (ico.readUInt16LE(4) !== 6 || ico.length !== offset) throw new Error("malformed icon.ico");
  writeFileSync(join(ICONS, "icon.ico"), ico);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
