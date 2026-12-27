/**
 * Dot grid behind the map.
 * @schema 2.11
 * @input step: number(min=8, max=96) = 24
 */
let d = "";
const s = pencil.input.step || 24;
for (let y = s / 2; y < pencil.height; y += s)
  for (let x = s / 2; x < pencil.width; x += s) d += "M" + x + " " + y + "h1.5v1.5h-1.5z";
return [{ type: "path", name: "Dots", x: 0, y: 0, width: pencil.width, height: pencil.height,
  viewBox: [0, 0, pencil.width, pencil.height], geometry: d, fill: "$border" }];
