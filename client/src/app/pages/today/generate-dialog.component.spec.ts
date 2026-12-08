import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { GenerateDialogComponent, type GenerateDialogData } from './generate-dialog.component';

describe('GenerateDialogComponent', () => {
  const baseData: GenerateDialogData = {
    mode: 'replace',
    estimate: {
      model: 'gemini-3.8-flash',
      realCount: 2,
      llmCount: 2,
      vocabCount: 10,
      grammarCount: 3,
      plannedGeminiCalls: 6,
      estimatedInputTokens: 6600,
      estimatedOutputTokens: 4200,
      estimatedTokens: 10800,
      estimatedCostUsd: 0.0125,
      estimatedCostTwd: 0.4,
      monthCostTwd: 1.2,
      monthlyBudgetTwd: 100,
      estimatedRemainingCreditTwd: 318.8,
      withinBudget: true,
      hasApiKey: true,
    },
  };

  it('displays NT$ estimate and enables Confirm when within budget', async () => {
    const closeSpy = { close: () => {} };
    await TestBed.configureTestingModule({
      imports: [GenerateDialogComponent],
      providers: [
        { provide: MatDialogRef, useValue: closeSpy },
        { provide: MAT_DIALOG_DATA, useValue: baseData },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(GenerateDialogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('NT$0.4');
    expect(el.textContent).toContain('11k tokens');
    const confirmBtn = el.querySelector('.confirm-btn') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);
  });

  it('disables Confirm when estimate exceeds monthly NT$ budget', async () => {
    const overBudgetData: GenerateDialogData = {
      ...baseData,
      estimate: { ...baseData.estimate, withinBudget: false },
    };

    await TestBed.configureTestingModule({
      imports: [GenerateDialogComponent],
      providers: [
        { provide: MatDialogRef, useValue: { close: () => {} } },
        { provide: MAT_DIALOG_DATA, useValue: overBudgetData },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(GenerateDialogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const confirmBtn = el.querySelector('.confirm-btn') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    expect(el.textContent).toContain('exceeds your monthly NT$ budget cap');
  });
});
