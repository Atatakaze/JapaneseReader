import { TestBed } from '@angular/core/testing';
import type { ArticleToken, WordLookupResponse } from '../../core/models';
import { WordPopupComponent } from './word-popup.component';

describe('WordPopupComponent', () => {
  const sampleToken: ArticleToken = {
    id: 1,
    tokenIndex: 0,
    surface: '食べ',
    reading: 'たべ',
    dictForm: '食べる',
    pos: '動詞',
    startOffset: 0,
    endOffset: 2,
    segments: [{ text: '食', ruby: 'た' }, { text: 'べ' }],
    dictEntryId: '1358280',
    jlptLevel: 'N5',
  };

  const sampleLookup: WordLookupResponse = {
    term: '食べる',
    reading: 'たべ',
    entry: {
      id: '1358280',
      primaryKanji: '食べる',
      primaryKana: 'たべる',
      common: true,
      jlpt: 'N5',
      kanji: [{ text: '食べる', common: true }],
      kana: [{ text: 'たべる', common: true }],
      senses: [{ pos: ['v1'], glosses: ['to eat'] }],
      jishoUrl: 'https://jisho.org/search/%E9%A3%9F%E3%81%B9%E3%82%8B',
      weblioUrl: 'https://www.weblio.jp/content/%E9%A3%9F%E3%81%B9%E3%82%8B',
      examples: [],
    },
    jishoUrl: 'https://jisho.org/search/%E9%A3%9F%E3%81%B9%E3%82%8B',
    weblioUrl: 'https://www.weblio.jp/content/%E9%A3%9F%E3%81%B9%E3%82%8B',
  };

  it('renders headword, reading, senses, external links, and emits toggleSave', async () => {
    await TestBed.configureTestingModule({
      imports: [WordPopupComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(WordPopupComponent);
    fixture.componentRef.setInput('token', sampleToken);
    fixture.componentRef.setInput('lookup', sampleLookup);
    fixture.componentRef.setInput('isSaved', false);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('食べる');
    expect(el.textContent).toContain('たべる');
    expect(el.textContent).toContain('to eat');
    expect(el.querySelector('a[href*="jisho.org"]')).toBeTruthy();
    expect(el.querySelector('a[href*="weblio.jp"]')).toBeTruthy();

    let toggled = false;
    fixture.componentInstance.toggleSave.subscribe(() => {
      toggled = true;
    });

    const saveBtn = el.querySelector('.save-btn') as HTMLButtonElement;
    saveBtn.click();
    expect(toggled).toBe(true);
  });
});
