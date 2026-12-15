import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ChatService } from '../../core/chat.service';
import type { PracticeChatResponse, PracticeChatTurn, PublicSettings } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { UsageService } from '../../core/usage.service';
import { ConversationComponent } from './conversation.component';

describe('ConversationComponent', () => {
  let sendPracticeChatImpl: (
    message: string,
    history: PracticeChatTurn[],
  ) => Promise<PracticeChatResponse>;
  let usageLoads = 0;

  async function setup() {
    usageLoads = 0;
    await TestBed.configureTestingModule({
      imports: [ConversationComponent],
      providers: [
        {
          provide: ChatService,
          useValue: {
            sendPracticeChat: (message: string, history: PracticeChatTurn[]) =>
              sendPracticeChatImpl(message, history),
          },
        },
        {
          provide: SettingsService,
          useValue: {
            settings: signal({ level: 'N3' } as PublicSettings),
          },
        },
        {
          provide: UsageService,
          useValue: {
            load: async () => {
              usageLoads += 1;
            },
          },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ConversationComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('sends a turn, renders Japanese reply + English coaching note, hides null coaching, and clears scratchpad', async () => {
    let call = 0;
    sendPracticeChatImpl = async () => {
      call += 1;
      if (call === 1) {
        return {
          reply: 'いいですね！どこへ行きましたか？',
          coaching: 'Try 「カフェに行きました」 instead of 「カフェで行きました」.',
          level: 'N3',
        };
      }
      return {
        reply: '渋谷のカフェはおしゃれですよね！',
        coaching: null,
        level: 'N3',
      };
    };

    const fixture = await setup();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector('.composer-input') as HTMLTextAreaElement;
    const form = el.querySelector('.conv-composer') as HTMLFormElement;

    input.value = '昨日カフェで行きました。';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.textContent).toContain('いいですね！どこへ行きましたか？');
    expect(el.querySelectorAll('.coaching-note')).toHaveLength(1);
    expect(el.textContent).toContain('カフェに行きました');
    expect(usageLoads).toBe(1);

    // Second turn with coaching: null does not add a second coaching note
    input.value = '渋谷のカフェに行きました。';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.textContent).toContain('渋谷のカフェはおしゃれですよね！');
    expect(el.querySelectorAll('.coaching-note')).toHaveLength(1);
    expect(usageLoads).toBe(2);

    // Clear resets scratchpad
    const clearBtn = el.querySelector('.clear-btn') as HTMLButtonElement;
    clearBtn.click();
    fixture.detectChanges();

    expect(el.querySelectorAll('.bubble')).toHaveLength(0);
    expect(el.querySelector('.empty-state')).not.toBeNull();
  });

  it('restores draft message and displays inline error when sending fails', async () => {
    sendPracticeChatImpl = async () => {
      throw new Error('Monthly NT$ budget cap exceeded');
    };

    const fixture = await setup();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector('.composer-input') as HTMLTextAreaElement;
    const form = el.querySelector('.conv-composer') as HTMLFormElement;

    input.value = 'テストメッセージ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('.conv-error')?.textContent).toContain('Monthly NT$ budget cap');
    expect(input.value).toBe('テストメッセージ');
    expect(el.querySelectorAll('.bubble')).toHaveLength(0);
  });
});
