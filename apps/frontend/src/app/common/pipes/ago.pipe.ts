import { Pipe, PipeTransform } from '@angular/core';

/** ISO date -> "3 min ago" / "in 12 days" (null -> "never") */
@Pipe({ name: 'ago' })
export class AgoPipe implements PipeTransform {
  private readonly _format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

  transform(value: string | null | undefined, never = 'never'): string {
    if (!value) return never;
    const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
    const steps: [Intl.RelativeTimeFormatUnit, number][] = [
      ['year', 31536000],
      ['month', 2592000],
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60],
    ];
    for (const [unit, size] of steps) {
      if (Math.abs(seconds) >= size) return this._format.format(Math.round(seconds / size), unit);
    }
    return this._format.format(seconds, 'second');
  }
}
