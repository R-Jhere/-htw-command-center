export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_MIN_DIM = 32;
export const AVATAR_MAX_DIM = 4096;

export type AllowedAvatarMime = "image/jpeg" | "image/png" | "image/webp";

export type InspectedAvatar = {
  mimeType: AllowedAvatarMime;
  width: number;
  height: number;
  size: number;
};

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_MAGIC)) return null;
  if (buf.readUInt32BE(8) !== 13) return null;
  if (buf.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  const bitDepth = buf[24];
  const compression = buf[26];
  const filter = buf[27];
  if (buf.length >= 29 && (![1, 2, 4, 8, 16].includes(bitDepth) || compression !== 0 || filter !== 0)) {
    return null;
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 12 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null;
  }
  let pos = 2;
  while (pos + 1 < buf.length) {
    if (buf[pos] !== 0xff) return null;
    while (pos < buf.length && buf[pos] === 0xff) pos++;
    if (pos >= buf.length) return null;
    const marker = buf[pos];
    pos++;
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) {
      return null;
    }
    if (pos + 2 > buf.length) return null;
    const segmentLength = buf.readUInt16BE(pos);
    if (segmentLength < 2 || pos + segmentLength > buf.length) return null;
    if (SOF_MARKERS.has(marker)) {
      if (segmentLength < 7 || pos + 7 > buf.length) return null;
      return {
        height: buf.readUInt16BE(pos + 3),
        width: buf.readUInt16BE(pos + 5),
      };
    }
    pos += segmentLength;
  }
  return null;
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (
    buf.length < 30 ||
    buf.subarray(0, 4).toString("ascii") !== "RIFF" ||
    buf.subarray(8, 12).toString("ascii") !== "WEBP"
  ) {
    return null;
  }
  const chunkType = buf.subarray(12, 16).toString("ascii");
  if (chunkType === "VP8 ") {
    if (buf.length < 30) return null;
    if ((buf[20] & 1) !== 0) return null;
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunkType === "VP8L") {
    if (buf.length < 25 || buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  if (chunkType === "VP8X") {
    if (buf.length < 30) return null;
    return {
      width: 1 + buf.readUIntLE(24, 3),
      height: 1 + buf.readUIntLE(27, 3),
    };
  }
  return null;
}

export function inspectAvatarBuffer(
  buffer: Buffer,
  declaredMime?: string,
): InspectedAvatar {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw Object.assign(new Error("Choose a valid image file"), { status: 400 });
  }
  if (buffer.length > AVATAR_MAX_BYTES) {
    throw Object.assign(
      new Error("Profile picture must be 2 MB or smaller"),
      { status: 413 },
    );
  }
  const normalizedDeclared = (declaredMime || "")
    .trim()
    .toLowerCase()
    .split(";")[0]
    .replace("image/jpg", "image/jpeg");
  if (
    normalizedDeclared &&
    normalizedDeclared !== "application/octet-stream" &&
    !["image/jpeg", "image/png", "image/webp"].includes(normalizedDeclared)
  ) {
    throw Object.assign(
      new Error("Only JPEG, PNG, and WebP profile pictures are accepted"),
      { status: 400 },
    );
  }

  let detected: { mimeType: AllowedAvatarMime; width: number; height: number } | null =
    null;

  const png = parsePngDimensions(buffer);
  if (png) {
    detected = { mimeType: "image/png", ...png };
  } else {
    const jpeg = parseJpegDimensions(buffer);
    if (jpeg) {
      detected = { mimeType: "image/jpeg", ...jpeg };
    } else {
      const webp = parseWebpDimensions(buffer);
      if (webp) detected = { mimeType: "image/webp", ...webp };
    }
  }

  if (!detected) {
    throw Object.assign(
      new Error("Only valid JPEG, PNG, and WebP images are accepted"),
      { status: 400 },
    );
  }

  if (
    detected.width < AVATAR_MIN_DIM ||
    detected.height < AVATAR_MIN_DIM ||
    detected.width > AVATAR_MAX_DIM ||
    detected.height > AVATAR_MAX_DIM
  ) {
    throw Object.assign(
      new Error(
        `Profile picture dimensions must be between ${AVATAR_MIN_DIM}x${AVATAR_MIN_DIM} and ${AVATAR_MAX_DIM}x${AVATAR_MAX_DIM} pixels`,
      ),
      { status: 400 },
    );
  }

  return {
    mimeType: detected.mimeType,
    width: detected.width,
    height: detected.height,
    size: buffer.length,
  };
}
