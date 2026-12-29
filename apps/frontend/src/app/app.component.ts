import { Component } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { inject } from '@angular/core';
import { HlmToasterImports } from '@spartan-ng/helm/sonner';
import { filter, map } from 'rxjs';
import { ShellComponent } from './components/shell/shell.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ShellComponent, HlmToasterImports],
  templateUrl: './app.component.html',
})
export class App {
  private readonly _router = inject(Router);

  /** The sign-in page renders without the sidebar */
  protected readonly bare = toSignal(
    this._router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => /^\/login/.test(this._router.url)),
    ),
    { initialValue: null },
  );
}
