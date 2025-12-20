interface ColorStop {
  pos: number;
  r: number;
  g: number;
  b: number;
}

export default function getGradientColor(value: number) {
  const clampedValue = Math.max(0, Math.min(100, value));
  
  const stops: ColorStop[] = [
    { pos: 0, r: 255, g: 0, b: 0 },
    { pos: 25, r: 255, g: 165, b: 0 },
    { pos: 50, r: 255, g: 255, b: 0 },
    { pos: 75, r: 0, g: 255, b: 0 },
    { pos: 100, r: 45, g: 237, b: 255 }
  ] as const;
  
  let lowerStop: ColorStop = stops[0]!;
  let upperStop: ColorStop = stops[stops.length - 1]!;
  
  for (let i = 0; i < stops.length - 1; i++) {
    if (clampedValue >= stops[i]!.pos && clampedValue <= stops[i + 1]!.pos) {
      lowerStop = stops[i]!;
      upperStop = stops[i + 1]!;
      break;
    }
  }
  
  // Calculate interpolation factor
  const range = upperStop.pos - lowerStop.pos;
  const factor = range === 0 ? 0 : (clampedValue - lowerStop.pos) / range;
  
  // Interpolate RGB values
  const r = Math.round(lowerStop.r + (upperStop.r - lowerStop.r) * factor);
  const g = Math.round(lowerStop.g + (upperStop.g - lowerStop.g) * factor);
  const b = Math.round(lowerStop.b + (upperStop.b - lowerStop.b) * factor);
  
  // Convert to hex
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}