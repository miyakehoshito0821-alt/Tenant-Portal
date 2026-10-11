// WebP の幅と高さをヘッダーから読む（API-31 の手順 3）。画像は展開しない。読めなければ null。
// レイアウトは https://developers.google.com/speed/webp/docs/riff_container 、
// VP8 のフレームヘッダーは RFC 6386 §9.1、VP8L は WebP Lossless Bitstream Specification §3

export function readWebpSize(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (bytes.length < 30) return null;
  if (ascii(bytes, 0) !== "RIFF" || ascii(bytes, 8) !== "WEBP") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (ascii(bytes, 12)) {
    case "VP8 ": {
      // 開始コード 9d 01 2a のあとに、幅と高さが 14 ビットずつ（上の 2 ビットは拡大率）
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
        return null;
      }
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    }
    case "VP8L": {
      if (bytes[20] !== 0x2f) return null;
      const bits = view.getUint32(21, true);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    case "VP8X":
      return {
        width: uint24(bytes, 24) + 1,
        height: uint24(bytes, 27) + 1,
      };
    default:
      return null;
  }
}

function ascii(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

function uint24(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}
