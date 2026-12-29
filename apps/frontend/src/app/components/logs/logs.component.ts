import { HlmEmptyImports } from '@spartan-ng/helm/empty';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { DatePipe, JsonPipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideRefreshCw } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';
import { firstValueFrom } from 'rxjs';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { AuditEntry, LogName, LogsService } from './logs.service';

type Tab = LogName | 'audit';

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: 'audit', label: 'Activity', hint: 'Who changed what in the admin UI' },
  { id: 'openjanus', label: 'OpenJanus', hint: 'Engine: configuration, certificates, VPN (today)' },
  { id: 'nginx', label: 'nginx errors', hint: 'Warnings and errors from nginx' },
  { id: 'certbot', label: 'certbot', hint: "Let's Encrypt requests and renewals" },
];

/** Logs and the audit trail, newest at the top / bottom as each source writes them */
@Component({
  selector: 'app-logs',
  imports: [
    DatePipe,
    JsonPipe,
    HlmEmptyImports,
    HlmSkeletonImports,
    HlmTableImports,
    NgIcon,
    PageHeaderComponent,
    HlmButtonImports,
    HlmTabsImports,
  ],
  providers: [provideIcons({ lucideRefreshCw })],
  templateUrl: './logs.component.html',
})
export class LogsComponent implements OnInit {
  private readonly _service = inject(LogsService);
  protected readonly tabs = TABS;
  protected readonly tab = signal<Tab>('audit');
  protected readonly lines = signal<string[]>([]);
  protected readonly audit = signal<AuditEntry[]>([]);
  protected readonly loading = signal(false);

  ngOnInit() {
    void this.load();
  }

  select(tab: string) {
    this.tab.set(tab as Tab);
    void this.load();
  }

  async load() {
    this.loading.set(true);
    try {
      const tab = this.tab();
      if (tab === 'audit') this.audit.set(await firstValueFrom(this._service.audit()));
      else this.lines.set((await firstValueFrom(this._service.lines(tab))).lines);
    } finally {
      this.loading.set(false);
    }
  }

  /** Engine lines start with [time] [LEVEL]: colour errors and warnings */
  protected level(line: string) {
    if (/\[(ERROR|FATAL)\]|\[(emerg|alert|crit|error)\]/.test(line)) return 'text-destructive';
    if (/\[WARN(ING)?\]|\[warn\]/.test(line)) return 'text-amber-600 dark:text-amber-400';
    return '';
  }
}
