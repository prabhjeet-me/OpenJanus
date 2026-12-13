/** A page in the sidebar and the command palette */
export interface NavItem {
  title: string;
  url: string;
  icon: string;
  /** Active only on this exact URL */
  exact?: boolean;
}

/** Sidebar "Manage" group */
export const MANAGE_NAV: NavItem[] = [
  { title: 'Dashboard', url: '/', icon: 'lucideLayoutDashboard', exact: true },
  { title: 'Sites', url: '/sites', icon: 'lucideGlobe' },
  { title: 'Certificates', url: '/certificates', icon: 'lucideShieldCheck' },
  { title: 'VPN', url: '/vpn', icon: 'lucideWaypoints' },
  { title: 'Raw nginx', url: '/raw', icon: 'lucideFileCode' },
];

/** Sidebar "System" group */
export const SYSTEM_NAV: NavItem[] = [
  { title: 'Configuration', url: '/configuration', icon: 'lucideSlidersHorizontal' },
  { title: 'System', url: '/system', icon: 'lucideCpu' },
  { title: 'Logs & activity', url: '/logs', icon: 'lucideScrollText' },
  { title: 'Settings', url: '/settings', icon: 'lucideSettings' },
];
