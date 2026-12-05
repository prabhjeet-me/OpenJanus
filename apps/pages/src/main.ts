import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app.component';
import { appConfig } from './app/app.config';

// Only used by `ng serve`: the built pages are static HTML without scripts
bootstrapApplication(App, appConfig).catch((err) => console.error(err));
