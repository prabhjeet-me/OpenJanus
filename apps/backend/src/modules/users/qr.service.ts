import { Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';

/** SVG QR codes via qrencode (installed in the image); null where it's missing (dev) */
@Injectable()
export class QrService {
  svg(text: string): Promise<string | null> {
    return new Promise((resolve) => {
      const child = execFile(
        'qrencode',
        ['-t', 'SVG', '-m', '2', '-o', '-'],
        { timeout: 5000 },
        (err, stdout) => resolve(err ? null : stdout),
      );
      // It may exit without reading: the callback above reports that
      child.stdin?.on('error', () => {});
      child.stdin?.end(text);
    });
  }
}
