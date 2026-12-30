export const PRESET_COLORS = [
	{ name: "Red", hex: "#dc2626" },
	{ name: "Orange", hex: "#ea580c" },
	{ name: "Amber", hex: "#d97706" },
	{ name: "Emerald", hex: "#10b981" },
	{ name: "Teal", hex: "#0d9488" },
	{ name: "Sky", hex: "#0284c7" },
	{ name: "Blue", hex: "#2563eb" },
	{ name: "Indigo", hex: "#4f46e5" },
	{ name: "Purple", hex: "#9333ea" },
	{ name: "Pink", hex: "#db2777" },
] as const;

/** A colour for a new bucket, tag or goal to start with, so its preview is what a save would store. */
export function randomPresetColor(): string {
	return PRESET_COLORS[Math.floor(Math.random() * PRESET_COLORS.length)]!.hex;
}
