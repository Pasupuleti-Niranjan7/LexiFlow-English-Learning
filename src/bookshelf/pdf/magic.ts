// Format sniffing that does not need pdf.js, so the library can recognise a PDF without loading
// the PDF engine.

export function isPdfBytes(bytes: Uint8Array): boolean {
  // PDF readers are expected to tolerate a small preamble: real-world files sometimes
  // contain a BOM or a few bytes before the header even though the common case starts at 0.
  const limit = Math.min(bytes.length - 4, 1024);
  for (let index = 0; index <= limit; index += 1) {
    if (bytes[index] === 0x25 && bytes[index + 1] === 0x50 && bytes[index + 2] === 0x44 && bytes[index + 3] === 0x46 && bytes[index + 4] === 0x2d) return true;
  }
  return false;
}
