import { ApplicationConfig } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  // Route data (heading, lines, home) binds to the page component's inputs
  providers: [provideRouter(routes, withComponentInputBinding())],
};
