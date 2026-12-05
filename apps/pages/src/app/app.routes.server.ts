import { RenderMode, ServerRoute } from '@angular/ssr';

/** Every page is rendered to HTML at build time */
export const serverRoutes: ServerRoute[] = [{ path: '**', renderMode: RenderMode.Prerender }];
