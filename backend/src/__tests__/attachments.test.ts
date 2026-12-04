import path from 'path'
import {
  MAX_ATTACHMENT_BYTES,
  validateUpload,
  sanitizeFilename,
  resolveStoragePath,
} from '../lib/attachments'

const FIVE_MB = 5 * 1024 * 1024

describe('MAX_ATTACHMENT_BYTES', () => {
  it('is exactly 5 MB', () => {
    expect(MAX_ATTACHMENT_BYTES).toBe(FIVE_MB)
  })
})

describe('validateUpload', () => {
  it('accepts a file of exactly 5 MB', () => {
    expect(validateUpload({ size: FIVE_MB, originalname: 'a.pdf' }, 'bdc')).toBeNull()
  })

  it('rejects a file one byte over 5 MB', () => {
    expect(validateUpload({ size: FIVE_MB + 1, originalname: 'a.pdf' }, 'bdc')).toContain('5 MB')
  })

  it('rejects an empty file', () => {
    expect(validateUpload({ size: 0, originalname: 'a.pdf' }, 'bdc')).toContain('empty')
  })

  it('rejects a disallowed extension', () => {
    expect(validateUpload({ size: 10, originalname: 'a.exe' }, 'bdc')).toContain('type')
  })

  it('checks the extension case-insensitively', () => {
    expect(validateUpload({ size: 10, originalname: 'SCAN.PDF' }, 'other')).toBeNull()
  })

  it('rejects a file with no extension', () => {
    expect(validateUpload({ size: 10, originalname: 'README' }, 'other')).toContain('type')
  })

  it('rejects an unknown category', () => {
    expect(validateUpload({ size: 10, originalname: 'a.pdf' }, 'secret')).toContain('category')
  })

  it('rejects a missing category', () => {
    expect(validateUpload({ size: 10, originalname: 'a.pdf' }, undefined)).toContain('category')
  })
})

describe('sanitizeFilename', () => {
  it('strips unix directory traversal', () => {
    expect(sanitizeFilename('../../etc/x.pdf')).toBe('x.pdf')
  })

  it('strips windows paths', () => {
    expect(sanitizeFilename('C:\\a\\b.docx')).toBe('b.docx')
  })

  it('falls back to "file" for blank names', () => {
    expect(sanitizeFilename('   ')).toBe('file')
  })

  it('removes control characters', () => {
    expect(sanitizeFilename('a\u0000b\u001f.pdf')).toBe('ab.pdf')
  })

  it('truncates to 150 characters', () => {
    expect(sanitizeFilename('a'.repeat(300) + '.pdf').length).toBeLessThanOrEqual(150)
  })

  it('keeps the extension when truncating', () => {
    expect(sanitizeFilename('a'.repeat(300) + '.pdf').endsWith('.pdf')).toBe(true)
  })
})

describe('resolveStoragePath', () => {
  it('places files under UPLOAD_DIR/tenantId', () => {
    const prev = process.env.UPLOAD_DIR
    process.env.UPLOAD_DIR = path.join('/data', 'uploads')
    try {
      expect(resolveStoragePath('t1', 'f.pdf')).toBe(path.join('/data', 'uploads', 't1', 'f.pdf'))
    } finally {
      if (prev === undefined) delete process.env.UPLOAD_DIR
      else process.env.UPLOAD_DIR = prev
    }
  })
})
