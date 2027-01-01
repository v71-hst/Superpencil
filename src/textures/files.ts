// Where the library's picture files are. Only the app is built with them: the extension is built with an empty stand-in
// for this module (vite.config.ts), and the MCP server never reads them.
export const HAS_FILES = true;
export const textureFile = (key: string): string => new URL(`./files/${key}.webp`, import.meta.url).href;
export const sheetFile = (name: string): string => new URL(`./sheets/${name}.webp`, import.meta.url).href;
