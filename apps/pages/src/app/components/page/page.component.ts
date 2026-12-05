import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** One static page: a large heading, a few lines of text and an optional homepage link */
@Component({
  selector: 'app-page',
  templateUrl: './page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageComponent {
  /** Heading lines (route data) */
  readonly heading = input<string[]>([]);

  /** Paragraph lines; an empty one leaves a blank line (route data) */
  readonly lines = input<string[]>([]);

  /** Show a link to the homepage (route data) */
  readonly home = input(false);
}
