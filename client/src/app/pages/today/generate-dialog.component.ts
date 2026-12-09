import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import type { PackEstimate } from '../../core/models';
import { formatNtd, formatTokens } from '../../core/usage.service';

export interface GenerateDialogData {
  mode: 'replace' | 'add-one';
  estimate: PackEstimate;
}

@Component({
  selector: 'app-generate-dialog',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>
      {{ data.mode === 'add-one' ? 'Add One AI Article' : "Generate Today's Pack" }}
    </h2>

    <mat-dialog-content class="dialog-body">
      <div class="plan-box">
        <div><strong>Model:</strong> {{ data.estimate.model }}</div>
        <div>
          <strong>Planned content:</strong>
          {{ data.estimate.realCount }} real + {{ data.estimate.llmCount }} AI-generated
          @if (data.estimate.songCount > 0) {
            + {{ data.estimate.songCount }} song(s)
          }
        </div>
        @if (data.mode === 'replace') {
          <div>
            <strong>Study items:</strong>
            {{ data.estimate.vocabCount }} vocabulary words
          </div>
        }
      </div>

      <div class="cost-box">
        <div>
          <strong>Estimated usage:</strong>
          ≈ {{ formatTokens(data.estimate.estimatedTokens) }} tokens (≈
          {{ formatNtd(data.estimate.estimatedCostTwd) }})
        </div>
        <div class="muted">
          This month: {{ formatNtd(data.estimate.monthCostTwd) }} / Budget cap:
          {{ formatNtd(data.estimate.monthlyBudgetTwd) }} &middot; Est. remaining credit:
          {{ formatNtd(data.estimate.estimatedRemainingCreditTwd) }}
        </div>
      </div>

      @if (!data.estimate.hasApiKey && data.estimate.llmCount > 0) {
        <div class="warn-box">
          Gemini API key is not configured. Configure it in Settings first (or set AI articles to 0
          to fetch real sources only).
        </div>
      }

      @if (!data.estimate.withinBudget) {
        <div class="warn-box">
          This estimate exceeds your monthly NT$ budget cap ({{
            formatNtd(data.estimate.monthlyBudgetTwd)
          }}). Raise your cap in Settings or reduce AI article count.
        </div>
      }
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="dialogRef.close(false)">Cancel</button>
      <button
        mat-flat-button
        color="primary"
        type="button"
        class="confirm-btn"
        [disabled]="(!data.estimate.hasApiKey && data.estimate.llmCount > 0) || !data.estimate.withinBudget"
        (click)="dialogRef.close(true)"
      >
        Confirm &amp; Generate
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .dialog-body {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 320px;
    }

    .plan-box,
    .cost-box {
      padding: 12px;
      border-radius: 8px;
      background: #f6f8fc;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 0.92rem;
    }

    .muted {
      font-size: 0.82rem;
      color: var(--jr-muted);
    }

    .warn-box {
      padding: 10px 12px;
      border-radius: 8px;
      background: #fdecea;
      color: #b3261e;
      font-size: 0.88rem;
    }
  `,
})
export class GenerateDialogComponent {
  protected readonly dialogRef = inject(MatDialogRef<GenerateDialogComponent, boolean>);
  protected readonly data = inject<GenerateDialogData>(MAT_DIALOG_DATA);
  protected readonly formatNtd = formatNtd;
  protected readonly formatTokens = formatTokens;
}
