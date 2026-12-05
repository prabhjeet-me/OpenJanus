export interface Environment {
  /** Same origin: nginx serves the UI and proxies /api (proxy.conf.json in development) */
  apiBaseUrl: string;
}
