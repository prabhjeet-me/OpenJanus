import { formatDate } from '@angular/common';
import { Component, inject, LOCALE_ID, OnInit, signal } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideRefreshCw } from '@ng-icons/lucide';
import { HlmButtonImports } from '@hyperultima/ui/button';
import { HlmTabsImports } from '@hyperultima/ui/tabs';
import { firstValueFrom } from 'rxjs';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { AuditEntry, LogName, LogsService } from './logs.service';
import { DataTableColumn, HlmDataTableImports } from '@hyperultima/ui/data-table';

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
  imports: [HlmDataTableImports, NgIcon, PageHeaderComponent, HlmButtonImports, HlmTabsImports],
  providers: [provideIcons({ lucideRefreshCw })],
  templateUrl: './logs.component.html',
})
export class LogsComponent implements OnInit {
  private readonly _service = inject(LogsService);
  protected readonly tabs = TABS;
  protected readonly tab = signal<Tab>('audit');
  protected readonly lines = signal<string[]>([]);
  protected readonly audit = signal<AuditEntry[]>([]);
  /** Columns of the audit table */
  protected readonly columns: DataTableColumn<AuditEntry>[] = [
    {
      key: 'at',
      header: 'When',
      value: (e) => formatDate(e.at, 'medium', this._locale),
      class: 'whitespace-nowrap',
    },
    { key: 'actor', header: 'Who' },
    { key: 'what', header: 'What' },
    {
      key: 'details',
      header: 'Details',
      value: (e) => (e.details ? JSON.stringify(e.details) : ''),
      hideBelow: 'md',
      class: 'text-muted-foreground max-w-96 truncate font-mono text-xs',
    },
  ];
  /** Entries have no id: time and action together are unique enough to track rows */
  protected readonly auditId = (e: AuditEntry) => `${e.at} ${e.actor} ${e.action} ${e.target}`;
  private readonly _locale = inject(LOCALE_ID);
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
