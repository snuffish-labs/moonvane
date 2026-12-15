// Writes an Apple .icns file from PNGs, so the icon builds on any OS (iconutil is macOS only).
// Each entry is a four-letter type and PNG bytes; the format is a big-endian length-prefixed list.

export const ICNS_TYPES = {
  icp4: 16,
  ic11: 32, // 16@2x
  icp5: 32,
  ic12: 64, // 32@2x
  ic07: 128,
  ic13: 256, // 128@2x
  ic08: 256,
  ic14: 512, // 256@2x
  ic09: 512,
  ic10: 1024, // 512@2x
} as const;

export function icns(entries: { type: string; png: Uint8Array }[]): Buffer {
  const chunks = entries.map(({ type, png }) => {
    if (!/^[\w]{4}$/.test(type)) throw new Error(`icns type must be four characters: ${type}`);
    const head = Buffer.alloc(8);
    head.write(type, 0, "latin1");
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(8);
  head.write("icns", 0, "latin1");
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}
