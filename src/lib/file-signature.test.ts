import { describe, expect, it } from 'vitest';
import {
  detectFormat,
  verifyDeclaredType,
  type FileFormat,
} from './file-signature';

/** Build a byte array from a leading signature plus filler. */
function file(...leading: number[]): Uint8Array {
  const body = new Uint8Array(64);
  body.set(leading, 0);
  return body;
}

const PDF = file(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37);
const DOCX = file(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00);
const OLE2 = file(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const PNG = file(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = file(0xff, 0xd8, 0xff, 0xe0);
const GIF = file(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
const WEBP = file(
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
);
/** Windows PE executable — "MZ". The thing we most want to keep out. */
const EXE = file(0x4d, 0x5a, 0x90, 0x00);

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('detectFormat', () => {
  const cases: [string, Uint8Array, FileFormat][] = [
    ['PDF', PDF, 'pdf'],
    ['OOXML (ZIP container)', DOCX, 'ooxml'],
    ['legacy OLE2 Office', OLE2, 'ole2'],
    ['PNG', PNG, 'png'],
    ['JPEG', JPEG, 'jpeg'],
    ['GIF', GIF, 'gif'],
    ['WEBP', WEBP, 'webp'],
  ];

  it.each(cases)('identifies %s', (_label, bytes, expected) => {
    expect(detectFormat(bytes)).toBe(expected);
  });

  it('returns null for an unrecognised format rather than guessing', () => {
    expect(detectFormat(EXE)).toBeNull();
  });

  it('returns null for an empty buffer', () => {
    expect(detectFormat(new Uint8Array(0))).toBeNull();
  });

  it('returns null for a truncated signature', () => {
    // "%PD" — one byte short of a PDF header.
    expect(detectFormat(new Uint8Array([0x25, 0x50, 0x44]))).toBeNull();
  });

  it('matches WEBP regardless of the size bytes in between', () => {
    const other = file(
      0x52, 0x49, 0x46, 0x46, 0xff, 0xee, 0xdd, 0xcc, 0x57, 0x45, 0x42, 0x50,
    );
    expect(detectFormat(other)).toBe('webp');
  });

  it('does not match RIFF containers that are not WEBP', () => {
    // RIFF....WAVE — a real format, but not one we accept.
    const wav = file(
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
    );
    expect(detectFormat(wav)).toBeNull();
  });
});

describe('verifyDeclaredType', () => {
  it('accepts a PDF that is genuinely a PDF', () => {
    const result = verifyDeclaredType('application/pdf', PDF);
    expect(result).toEqual({ ok: true, format: 'pdf' });
  });

  it('tolerates charset parameters and casing in the declared type', () => {
    const result = verifyDeclaredType('APPLICATION/PDF; charset=binary', PDF);
    expect(result.ok).toBe(true);
  });

  // The attack this module exists to stop.
  it('rejects an executable renamed to .pdf', () => {
    const result = verifyDeclaredType('application/pdf', EXE);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('unrecognised_content');
  });

  it('rejects a PNG masquerading as a Word document', () => {
    const result = verifyDeclaredType(DOCX_MIME, PNG);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('content_mismatch');
    expect(result.detail).toContain('png');
  });

  it('rejects a type that is not on the allow-list even if valid', () => {
    const result = verifyDeclaredType('application/x-msdownload', EXE);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('mime_not_allowed');
  });

  it('rejects an empty file before anything else', () => {
    const result = verifyDeclaredType('application/pdf', new Uint8Array(0));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('empty_file');
  });

  it('accepts any OOXML MIME type for a ZIP container', () => {
    const xlsx =
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    expect(verifyDeclaredType(xlsx, DOCX).ok).toBe(true);
    expect(verifyDeclaredType(DOCX_MIME, DOCX).ok).toBe(true);
  });

  it('does not accept a legacy Office file declared as OOXML', () => {
    const result = verifyDeclaredType(DOCX_MIME, OLE2);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('content_mismatch');
  });
});
