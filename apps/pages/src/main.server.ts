import { BootstrapContext, bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app.component';
import { serverConfig } from './app/app.config.server';

/** Renders one page at build time (prerendering) */
const bootstrap = (context: BootstrapContext) => bootstrapApplication(App, serverConfig, context);

export default bootstrap;
