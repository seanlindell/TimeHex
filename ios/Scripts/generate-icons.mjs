// From the repository root, install the renderer outside the project:
// tools=$(mktemp -d)
// npm install --prefix "$tools" sharp@0.34.5
// NODE_PATH="$tools/node_modules" node ios/Scripts/generate-icons.mjs
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const sharp = createRequire(import.meta.url)("sharp");
const ios = "ios/TimeHex/Assets.xcassets/AppIcon.appiconset";
const mac = "ios/TimeHexMac/Assets.xcassets/AppIcon.appiconset";

function artwork(style) {
	const dark = style === "dark";
	const tinted = style === "tinted";
	const inset = style === "mac" ? 3 : 0;
	const radius = style === "mac" ? 6 : style === "browser" ? 7 : 0;
	const background = dark ? "none" : tinted ? "black" : "url(#emerald)";
	const stroke = dark ? "url(#emerald)" : "white";

	return `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
	<defs>
		<linearGradient id="emerald" x2=".3" y2="1">
			<stop stop-color="${dark ? "#67f3c3" : "#0abc87"}"/>
			<stop offset="1" stop-color="${dark ? "#16bd8d" : "#007452"}"/>
		</linearGradient>
	</defs>
	<g transform="translate(${inset} ${inset}) scale(${1 - inset / 16})">
		<rect width="32" height="32" rx="${radius}" fill="${background}"/>
		<g fill="none" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">
			<path d="M16 5.335 25.48 10.6675v10.665L16 26.665 6.52 21.3325V10.6675Z"/>
			<path d="M16 10.65v5.7l4.3 2.5"/>
		</g>
	</g>
</svg>
`;
}

function render(style, size) {
	// Rasterize above target resolution so small diagonal strokes stay smooth.
	return sharp(Buffer.from(artwork(style)), { density: 72 * Math.max(8, size / 16) })
		.resize(size, size)
		.png();
}

await render("default", 1024).removeAlpha().withIccProfile("srgb").toFile(`${ios}/default.png`);
await render("dark", 1024).withIccProfile("srgb").toFile(`${ios}/dark.png`);
await render("tinted", 1024).removeAlpha().toColourspace("b-w").toFile(`${ios}/tinted.png`);
await render("default", 180).removeAlpha().toFile("public/apple-touch-icon.png");
await writeFile("public/favicon.svg", artwork("browser"));

for (const size of [16, 32, 64, 128, 256, 512, 1024]) {
	await render("mac", size).toFile(`${mac}/icon-${size}.png`);
}
for (const size of [16, 32, 48, 96, 128]) {
	await render("browser", size).toFile(`extension/public/icon/${size}.png`);
}

// ICO stores a six-byte header, a directory entry per size, then the PNGs.
const sizes = [16, 32, 48];
const directory = Buffer.alloc(6 + 16 * sizes.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
const images = [];
let offset = directory.length;
for (const [index, size] of sizes.entries()) {
	const png = await render("browser", size).toBuffer();
	const entry = 6 + 16 * index;
	directory[entry] = directory[entry + 1] = size;
	directory.writeUInt16LE(1, entry + 4);
	directory.writeUInt16LE(32, entry + 6);
	directory.writeUInt32LE(png.length, entry + 8);
	directory.writeUInt32LE(offset, entry + 12);
	images.push(png);
	offset += png.length;
}
await writeFile("public/favicon.ico", Buffer.concat([directory, ...images]));
