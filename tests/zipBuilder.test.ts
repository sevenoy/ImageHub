import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_ZIP_BYTES, ZipBuilder } from '../utils/zipBuilder';

describe('zip builder', () => {
  it('writes an archive the system unzip accepts, with Chinese names and a valid date', async () => {
    const zip = new ZipBuilder();
    await zip.addFile('批量图片水印/一_水印.txt', new Blob(['hello']));
    await zip.addFile('批量图片水印/子/b.txt', new Blob(['world!']));
    const dir = mkdtempSync(join(tmpdir(), 'imagehub-zip-'));
    try {
      const file = join(dir, 'a.zip');
      writeFileSync(file, Buffer.from(await zip.toBlob().arrayBuffer()));
      expect(execFileSync('unzip', ['-t', file]).toString()).toContain('No errors detected');
      expect(execFileSync('unzip', ['-l', file]).toString()).toContain(String(new Date().getFullYear()));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('asks for a new part before 32-bit sizes would overflow', async () => {
    const big = (size: number) => ({ size, arrayBuffer: async () => new ArrayBuffer(0) }) as unknown as Blob;
    const zip = new ZipBuilder();
    expect(zip.canFit(big(MAX_ZIP_BYTES * 2))).toBe(true); // a lone file always goes in
    await zip.addFile('a', big(MAX_ZIP_BYTES - 1000));
    expect(zip.canFit(big(500))).toBe(true);
    expect(zip.canFit(big(2000))).toBe(false);
    expect(MAX_ZIP_BYTES).toBeLessThan(2 ** 32);
  });
});
