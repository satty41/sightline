/**
 * File-format detection by content signature ("magic bytes").
 *
 * Why this exists: a browser sets `Content-Type` on an upload, and a browser is
 * controlled by whoever is using it. A binary renamed to `.pdf` will announce
 * itself as `application/pdf` and an allow-list keyed on the declared type will
 * wave it through. The only trustworthy signal about what a file *is* comes from
 * the bytes themselves.
 *
 * This module is deliberately pure — bytes in, verdict out, no I/O — so it is
 * unit-testable without fixtures on disk or a running server.
 */

/** Formats the ingestion pipeline is willing to accept. */
export type FileFormat =
  | 'pdf'
  | 'ooxml' // .docx / .xlsx / .pptx — all ZIP containers
  | 'ole2' // legacy .doc / .xls / .ppt
  | 'png'
  | 'jpeg'
  | 'gif'
  | 'webp';

interface Signature {
  format: FileFormat;
  /** Byte pattern; `null` entries match any byte at that offset. */
  pattern: readonly (number | null)[];
  offset: number;
}

/**
 * Ordered longest-first so a more specific signature wins over a prefix it
 * shares with a looser one.
 */
const SIGNATURES: readonly Signature[] = [
  // "%PDF"
  { format: 'pdf', offset: 0, pattern: [0x25, 0x50, 0x44, 0x46] },

  // PNG: \x89PNG\r\n\x1a\n — the trailing bytes catch FTP-mangled transfers.
  {
    format: 'png',
    offset: 0,
    pattern: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  },

  // OLE2 compound document — legacy Office.
  {
    format: 'ole2',
    offset: 0,
    pattern: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
  },

  // RIFF....WEBP — four size bytes sit between the two markers.
  {
    format: 'webp',
    offset: 0,
    pattern: [
      0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50,
    ],
  },

  // "GIF8" — covers both 87a and 89a.
  { format: 'gif', offset: 0, pattern: [0x47, 0x49, 0x46, 0x38] },

  // ZIP local file header. OOXML files are ZIP containers.
  { format: 'ooxml', offset: 0, pattern: [0x50, 0x4b, 0x03, 0x04] },
  // Empty and spanned ZIP archives — valid containers, rejected later as empty.
  { format: 'ooxml', offset: 0, pattern: [0x50, 0x4b, 0x05, 0x06] },
  { format: 'ooxml', offset: 0, pattern: [0x50, 0x4b, 0x07, 0x08] },

  // JPEG SOI + marker. Last because it is only three bytes.
  { format: 'jpeg', offset: 0, pattern: [0xff, 0xd8, 0xff] },
];

/** Longest signature we need to see to make any determination. */
export const SIGNATURE_PROBE_BYTES = 12;

function matches(bytes: Uint8Array, sig: Signature): boolean {
  if (bytes.length < sig.offset + sig.pattern.length) return false;
  for (let i = 0; i < sig.pattern.length; i += 1) {
    const expected = sig.pattern[i];
    if (expected === null || expected === undefined) continue; // wildcard
    if (bytes[sig.offset + i] !== expected) return false;
  }
  return true;
}

/**
 * Identify a file from its leading bytes.
 *
 * Returns `null` when nothing matches — which is a rejection, not a fallback.
 * "We could not tell what this is" and "this is fine" are different answers.
 */
export function detectFormat(bytes: Uint8Array): FileFormat | null {
  for (const sig of SIGNATURES) {
    if (matches(bytes, sig)) return sig.format;
  }
  return null;
}

/** Declared MIME types the pipeline accepts, mapped to the format each implies. */
const MIME_TO_FORMAT: Readonly<Record<string, FileFormat>> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'ooxml',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'ooxml',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'ooxml',
  'application/msword': 'ole2',
  'application/vnd.ms-excel': 'ole2',
  'application/vnd.ms-powerpoint': 'ole2',
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

export type VerificationResult =
  | { ok: true; format: FileFormat }
  | { ok: false; reason: VerificationFailure; detail: string };

export type VerificationFailure =
  | 'mime_not_allowed'
  | 'unrecognised_content'
  | 'content_mismatch'
  | 'empty_file';

/**
 * Verify that a file's actual content agrees with the type it claims to be.
 *
 * Both halves are required. An allow-listed MIME type with unrecognised bytes is
 * a rename attack; recognised bytes with a non-allow-listed MIME type is a file
 * we simply do not handle. Neither is permitted through.
 */
export function verifyDeclaredType(
  declaredMime: string,
  bytes: Uint8Array,
): VerificationResult {
  if (bytes.length === 0) {
    return { ok: false, reason: 'empty_file', detail: 'File contains no bytes' };
  }

  const normalised = declaredMime.split(';')[0]?.trim().toLowerCase() ?? '';
  const expected = MIME_TO_FORMAT[normalised];

  if (expected === undefined) {
    return {
      ok: false,
      reason: 'mime_not_allowed',
      detail: `Declared type "${declaredMime}" is not accepted`,
    };
  }

  const actual = detectFormat(bytes);

  if (actual === null) {
    return {
      ok: false,
      reason: 'unrecognised_content',
      detail: 'File content does not match any recognised format',
    };
  }

  if (actual !== expected) {
    return {
      ok: false,
      reason: 'content_mismatch',
      detail: `Declared "${declaredMime}" but content is ${actual}`,
    };
  }

  return { ok: true, format: actual };
}

/**
 * Known limitation, recorded rather than hidden.
 *
 * `.docx`, `.xlsx` and `.pptx` are all ZIP containers and share the same leading
 * bytes, so this module can confirm "a ZIP-based Office container" but cannot
 * distinguish which of the three it is. Telling them apart requires opening the
 * archive and reading `[Content_Types].xml`, which means decompressing
 * attacker-supplied data — a decision with its own risk profile (zip bombs,
 * path traversal on extraction) that belongs in the ingestion layer with
 * resource limits around it, not in a pure byte-inspection function.
 *
 * The security property that matters still holds: an executable cannot pass as
 * an Office document, because it is not a ZIP container at all.
 */
export const OOXML_DISAMBIGUATION_REQUIRES_ARCHIVE_INSPECTION = true;
