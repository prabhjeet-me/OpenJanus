import { Component, input } from '@angular/core';

/** Page title row with an actions slot; wraps on small screens */
@Component({
  selector: 'app-page-header',
  templateUrl: './page-header.component.html',
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly description = input<string>();
}
