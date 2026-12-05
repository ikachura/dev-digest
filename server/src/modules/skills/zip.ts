import { crc32, inflateRawSync } from 'node:zlib';
import { AppError } from '../../platform/errors.js';
import {
  SkillErrorCode,
  ZIP_MAX_ENTRIES,
  ZIP_MAX_ENTRY_UNCOMPRESSED,
  ZIP_MAX_TOTAL_UNCOMPRESSED,
} from './constants.js';

/**
 * Minimal, defensive in-memory ZIP reader (no deps, no disk). Reads the central
 * directory, supports only `stored` (0) and `deflate` (8) entries, rejects
 * zip64 and encrypted archives, and enforces entry-count / size limits before
 * anything is inflated. Entries are only ever returned as bytes to the caller —
 * never written to disk, never executed.
 */

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const EOCD_MIN = 22;
const CENTRAL_MIN = 46;
const LOCAL_MIN = 30;
const MAX_COMMENT = 0xffff;

const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const FLAG_ENCRYPTED = 0x1;

export interface ZipEntry {
  /** Path inside the archive, as stored (forward slashes). */
  name: string;
  isDirectory: boolean;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export interface ZipLimits {
  maxEntries: number;
  maxTotalUncompressed: number;
  maxEntryUncompressed: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: ZIP_MAX_ENTRIES,
  maxTotalUncompressed: ZIP_MAX_TOTAL_UNCOMPRESSED,
  maxEntryUncompressed: ZIP_MAX_ENTRY_UNCOMPRESSED,
};

function invalid(message: string): AppError {
  return new AppError(SkillErrorCode.invalidArchive, message, 422);
}
function tooLarge(message: string): AppError {
  return new AppError(SkillErrorCode.archiveTooLarge, message, 413);
}
function unsupported(message: string): AppError {
  return new AppError(SkillErrorCode.unsupportedArchive, message, 422);
}

/** Locate the End Of Central Directory record (scanning back over a comment). */
function findEocd(buf: Buffer): number {
  if (buf.length < EOCD_MIN) throw invalid('Not a zip archive');
  const stop = Math.max(0, buf.length - EOCD_MIN - MAX_COMMENT);
  for (let i = buf.length - EOCD_MIN; i >= stop; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  throw invalid('Not a zip archive (no end of central directory)');
}

/**
 * Parse the central directory and validate it against `limits`. Throws an
 * AppError (422/413) for anything malformed, zip64, encrypted, using an
 * unsupported compression method, or over the limits.
 */
export function listZipEntries(buf: Buffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipEntry[] {
  const eocd = findEocd(buf);
  if (eocd >= 20 && buf.readUInt32LE(eocd - 20) === SIG_ZIP64_LOCATOR) {
    throw unsupported('Zip64 archives are not supported');
  }
  const diskNo = buf.readUInt16LE(eocd + 4);
  const cdDisk = buf.readUInt16LE(eocd + 6);
  const entriesOnDisk = buf.readUInt16LE(eocd + 8);
  const totalEntries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw unsupported('Zip64 archives are not supported');
  }
  if (diskNo !== 0 || cdDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw unsupported('Multi-disk archives are not supported');
  }
  if (totalEntries > limits.maxEntries) {
    throw tooLarge(`Archive has ${totalEntries} entries (max ${limits.maxEntries})`);
  }
  if (cdOffset + cdSize > eocd) throw invalid('Corrupt central directory');

  const entries: ZipEntry[] = [];
  let total = 0;
  let p = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (p + CENTRAL_MIN > cdOffset + cdSize) throw invalid('Corrupt central directory');
    if (buf.readUInt32LE(p) !== SIG_CENTRAL) throw invalid('Corrupt central directory');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compressedSize = buf.readUInt32LE(p + 20);
    const uncompressedSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localHeaderOffset = buf.readUInt32LE(p + 42);
    const nameEnd = p + CENTRAL_MIN + nameLen;
    if (nameEnd > cdOffset + cdSize) throw invalid('Corrupt central directory');
    const name = buf.toString('utf8', p + CENTRAL_MIN, nameEnd);

    if (flags & FLAG_ENCRYPTED) {
      throw new AppError(SkillErrorCode.encryptedArchive, 'Encrypted archives are not supported', 422);
    }
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw unsupported('Zip64 archives are not supported');
    }
    const isDirectory = name.endsWith('/');
    if (!isDirectory && method !== METHOD_STORED && method !== METHOD_DEFLATE) {
      throw unsupported(`Unsupported compression method ${method} in "${name}"`);
    }
    if (uncompressedSize > limits.maxEntryUncompressed) {
      throw tooLarge(`"${name}" is larger than ${limits.maxEntryUncompressed} bytes`);
    }
    total += uncompressedSize;
    if (total > limits.maxTotalUncompressed) {
      throw tooLarge(`Archive expands to more than ${limits.maxTotalUncompressed} bytes`);
    }
    if (localHeaderOffset + LOCAL_MIN > cdOffset) throw invalid(`Corrupt entry "${name}"`);

    entries.push({
      name,
      isDirectory,
      method,
      crc32: crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    p = nameEnd + extraLen + commentLen;
  }
  return entries;
}

/**
 * Decompress one entry into memory. Inflate output is capped at the per-entry
 * limit (zip-bomb guard even when the declared size lies), and the result must
 * match the declared size and CRC-32.
 */
export function readZipEntry(
  buf: Buffer,
  entry: ZipEntry,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Buffer {
  const lh = entry.localHeaderOffset;
  if (lh + LOCAL_MIN > buf.length || buf.readUInt32LE(lh) !== SIG_LOCAL) {
    throw invalid(`Corrupt entry "${entry.name}"`);
  }
  const nameLen = buf.readUInt16LE(lh + 26);
  const extraLen = buf.readUInt16LE(lh + 28);
  const start = lh + LOCAL_MIN + nameLen + extraLen;
  const end = start + entry.compressedSize;
  if (end > buf.length) throw invalid(`Corrupt entry "${entry.name}"`);
  const data = buf.subarray(start, end);

  let out: Buffer;
  if (entry.method === METHOD_STORED) {
    out = Buffer.from(data);
  } else if (entry.method === METHOD_DEFLATE) {
    try {
      out = inflateRawSync(data, { maxOutputLength: limits.maxEntryUncompressed });
    } catch (err) {
      if (err instanceof RangeError || (err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') {
        throw tooLarge(`"${entry.name}" expands beyond ${limits.maxEntryUncompressed} bytes`);
      }
      throw invalid(`Corrupt deflate data in "${entry.name}"`);
    }
  } else {
    throw unsupported(`Unsupported compression method ${entry.method}`);
  }
  if (out.length !== entry.uncompressedSize) {
    throw invalid(`Size mismatch in "${entry.name}"`);
  }
  if (crc32(out) >>> 0 !== entry.crc32 >>> 0) {
    throw invalid(`CRC mismatch in "${entry.name}"`);
  }
  return out;
}
