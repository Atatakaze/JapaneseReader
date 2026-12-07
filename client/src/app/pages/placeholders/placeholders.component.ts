import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { SettingsService } from '../../core/settings.service';
import { formatNtd, formatTokens, UsageService } from '../../core/usage.service';

@Component({
  selector: 'app-today-placeholder',
  standalone: true,
  imports: [MatCardModule, MatButtonModule, RouterLink],
  template: `
    <div class="jr-page">
      <div class="jr-page-header">
        <h1>Today</h1>
        <p>Daily study pack (articles, vocabulary, and grammar) arrives in Milestone 5.</p>
      </div>

      <mat-card appearance="outlined">
        <mat-card-content class="card-body">
          @if (settings.settings(); as s) {
            <p>
              <strong>Target level:</strong> {{ s.level }} &middot;
              <strong>Pack mix:</strong> {{ s.dailyPack.realCount }} real +
              {{ s.dailyPack.llmCount }} AI articles, {{ s.dailyPack.vocabCount }} vocab,
              {{ s.dailyPack.grammarCount }} grammar
            </p>
          }
          @if (usage.summary(); as u) {
            <p>
              <strong>Usage:</strong> Today {{ formatTokens(u.todayTokens) }} tokens ({{
                formatNtd(u.todayCostTwd)
              }}) &middot; This month {{ formatNtd(u.monthCostTwd) }} / budget
              {{ formatNtd(u.monthlyBudgetTwd) }}
            </p>
          }
          <a mat-stroked-button routerLink="/settings">Configure Preferences</a>
        </mat-card-content>
      </mat-card>
    </div>
  `,
  styles: `
    .card-body {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 10px;
      padding: 16px;
    }
  `,
})
export class TodayPlaceholderComponent {
  protected readonly settings = inject(SettingsService);
  protected readonly usage = inject(UsageService);
  protected readonly formatNtd = formatNtd;
  protected readonly formatTokens = formatTokens;
}

@Component({
  selector: 'app-dictionary-placeholder',
  standalone: true,
  imports: [MatCardModule],
  template: `
    <div class="jr-page">
      <div class="jr-page-header">
        <h1>Dictionary</h1>
        <p>Offline JMdict, KANJIDIC, and N5–N1 grammar lookup arrives in Milestone 2.</p>
      </div>
      <mat-card appearance="outlined">
        <mat-card-content>
          <p>Words, Kanji, and Grammar tabs with saved-article examples will appear here.</p>
        </mat-card-content>
      </mat-card>
    </div>
  `,
})
export class DictionaryPlaceholderComponent {}

@Component({
  selector: 'app-archive-placeholder',
  standalone: true,
  imports: [MatCardModule],
  template: `
    <div class="jr-page">
      <div class="jr-page-header">
        <h1>Archive & Saved Words</h1>
        <p>Past daily packs and ☆ saved vocabulary CSV export arrive in Milestones 3 & 6.</p>
      </div>
      <mat-card appearance="outlined">
        <mat-card-content>
          <p>Filter past articles by date, source, category, level, and read status.</p>
        </mat-card-content>
      </mat-card>
    </div>
  `,
})
export class ArchivePlaceholderComponent {}
