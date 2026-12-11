// Fictional cover art for the demo, standing in for the picture embedded in each file's tags.

const PALETTES = [
  ["#22305a", "#f2c14e", "#f78154"],
  ["#0f5257", "#e6dfcc", "#d1495b"],
  ["#3d2c8d", "#ffb5c2", "#f9f871"],
  ["#2b2d42", "#8d99ae", "#ef233c"],
  ["#5f0f40", "#fb8b24", "#ffd6a5"],
  ["#006d77", "#83c5be", "#ffddd2"],
  ["#283618", "#dda15e", "#fefae0"],
  ["#432818", "#bb9457", "#ffe6a7"],
] as const;

const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

function shapes(index: number): [string, string][] {
  const [base, light, accent] = PALETTES[(index * 3) % PALETTES.length]!;
  const result: [string, string][] = [["M0 0H100V100H0Z", base]];
  switch (index % 4) {
    case 0:
      result.push([circle(50, 56, 30), light]);
      for (let y = 62; y < 100; y += 8) result.push([`M0 ${y}H100V${y + 3}H0Z`, base]);
      result.push(["M0 92H100V100H0Z", accent]);
      break;
    case 1:
      for (let x = 0; x < 5; x++)
        for (let y = 0; y < 5; y++) result.push([circle(14 + x * 18, 14 + y * 18, 4), light]);
      result.push([circle(68, 32, 13), accent]);
      break;
    case 2:
      result.push(["M0 70L70 0H100V12L12 100H0Z", light]);
      result.push(["M40 100L100 40V64L64 100Z", accent]);
      break;
    default:
      [92, 74, 56, 38, 20].forEach((r, j) =>
        result.push([`M0 ${100 - r}A${r} ${r} 0 0 1 ${r} 100H0Z`, j % 2 ? accent : light]),
      );
  }
  return result;
}

/** A data address for the cover of the demo track at `index`; every seventh has none. */
export function demoCover(index: number): string | null {
  if (index % 7 === 3) return null;
  const paths = shapes(index)
    .map(([d, fill]) => `<path d="${d}" fill="${fill}"/>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none">${paths}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
