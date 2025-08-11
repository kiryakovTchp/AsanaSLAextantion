import './content.css';
import type { TaskStory } from './src/shared/types';
import { getSettings, onSettingsChanged } from './src/shared/storage';

const MS_PER_DAY = 1000 * 60 * 60 * 24;

// Селекторы DOM
const SELECTORS = {
  GRID: '.SpreadsheetGridContents, .ProjectPage-list, .PotListPage',
  SECTION: '.PotColumnName',
  SECTION_NAME: '.PotColumnName-nameButton',
  TASK_CELL: '.SpreadsheetTaskRow-nameOrDetailsCell',
  TASK_LABEL: 'label.SpreadsheetTaskName',
  SLA_INDICATOR: '.sla-indicator'
} as const;

type InMemorySettings = {
  pat: string;
  warnThresholdPercent: number;
  okColor: string;
  warnColor: string;
  overdueColor: string;
  enableBoardView: boolean;
  allowedProjectIds: string[];
  slaMap: Map<string, number | null>; // normalized section name -> days
};

let settings: InMemorySettings = {
  pat: '',
  warnThresholdPercent: 80,
  okColor: '#22c55e',
  warnColor: '#f59e0b',
  overdueColor: '#ef4444',
  enableBoardView: false,
  allowedProjectIds: [],
  slaMap: new Map(),
};

function normalizeSectionKey(name: string): string {
  return (name || '').trim().toLowerCase();
}

class AsanaSLAExtension {
  private observer: MutationObserver | null = null;
  private taskCache: Map<string, { stories: TaskStory[], timestamp: number }> = new Map();
  private processingQueue: Set<string> = new Set();
  private readonly CACHE_DURATION = 5 * 60 * 1000; // 5 минут
  private readonly REQUEST_DELAY = 1000; // 1 секунда между запросами
  private projectId: string | null = null;

  constructor() {
    this.init();
  }

  private async init() {
    await this.loadSettings();
    console.log('[SLA EXT] PAT загружен:', settings.pat ? 'да' : 'нет');
    if (!settings.pat) {
      console.error('[SLA EXT] PAT не установлен! Пожалуйста, установите его в настройках расширения.');
      return;
    }
    this.projectId = this.extractProjectIdFromUrl();
    if (!this.projectId) {
      console.error('[SLA EXT] Не удалось определить projectId из URL');
      return;
    }
    if (settings.allowedProjectIds && settings.allowedProjectIds.length > 0) {
      if (!settings.allowedProjectIds.includes(this.projectId)) {
        console.log('[SLA EXT] Проект не в списке разрешённых, плагин бездействует');
        return;
      }
    }
    this.setupObserver();
    onSettingsChanged(async () => {
      await this.loadSettings();
      // if project restriction changed to exclude current project, skip reprocess
      if (settings.allowedProjectIds && settings.allowedProjectIds.length > 0 && this.projectId) {
        if (!settings.allowedProjectIds.includes(this.projectId)) return;
      }
      this.processTasks();
    });
    this.processTasks();
    setInterval(() => this.processTasks(), 10000);
  }

  private async loadSettings() {
    const s = await getSettings();
    settings = {
      pat: s.pat || '',
      warnThresholdPercent: s.warnThresholdPercent,
      okColor: s.okColor,
      warnColor: s.warnColor,
      overdueColor: s.overdueColor,
      enableBoardView: false,
      allowedProjectIds: s.allowedProjectIds || [],
      slaMap: new Map((s.slaSections || []).map((sec) => [normalizeSectionKey(sec.name), sec.days])),
    };
  }

  private extractProjectIdFromUrl(): string | null {
    // Пример: https://app.asana.com/1/123456789/project/987654321/list/111222333
    const match = window.location.href.match(/project\/(\d+)/);
    return match ? match[1] : null;
  }

  private findGridContainer(): Element | null {
    return document.querySelector(SELECTORS.GRID) || document.body;
  }

  private setupObserver() {
    const grid = this.findGridContainer();
    if (!grid) {
      console.warn('[SLA EXT] Не найден подходящий контейнер для MutationObserver');
      return;
    }
    this.observer = new MutationObserver(() => { this.processTasks(); });
    this.observer.observe(grid, { childList: true, subtree: true });
    console.log('[SLA EXT] MutationObserver запущен на', (grid as HTMLElement).className || grid.nodeName);
  }

  private async processTasks() {
    const { slaext_stop } = await chrome.storage.local.get(['slaext_stop']);
    if (slaext_stop) {
      console.log('[SLA EXT] Плагин остановлен пользователем');
      return;
    }
    if (!settings.pat) {
      console.warn('Asana SLA Extension: PAT not set. Please set it in options.');
      return;
    }

    const taskCells = document.querySelectorAll('.SpreadsheetTaskRow-nameOrDetailsCell');
    for (const cell of taskCells) {
      if (cell.hasAttribute('data-sla-processed')) continue;
      const taskId = cell.id;
      if (!taskId) continue;
      if (this.processingQueue.has(taskId)) continue;
      this.processingQueue.add(taskId);
      await new Promise(resolve => setTimeout(resolve, this.REQUEST_DELAY));
      try {
        // Получаем секцию и определяем дату входа с фолбэком
        const { section } = await this.getTaskSectionAndCreatedAt(taskId);
        if (!section) {
          this.addInfoBadge(cell as HTMLElement, 'не настроено', 'Не удалось определить дату входа в этап');
          cell.setAttribute('data-sla-processed', '1');
          continue;
        }
        const slaDays = settings.slaMap.get(normalizeSectionKey(section));
        if (slaDays === null || slaDays === undefined) {
          cell.setAttribute('data-sla-processed', '1');
          this.addInfoBadge(cell as HTMLElement, 'не настроено', 'Не удалось определить дату входа в этап');
          continue;
        }

        const resolved = await this.resolveSectionEntryDate(taskId, section);
        if (!resolved) {
          this.addInfoBadge(cell as HTMLElement, 'не настроено', 'Не удалось определить дату входа в этап');
          cell.setAttribute('data-sla-processed', '1');
          continue;
        }

        const start = resolved.when;
        const now = new Date();
        const passed = this.getBusinessDaysCount(start, now);
        // Цвет по порогу: ok < warn%, warn >= warn% && <= limit, overdue > limit
        const percent = slaDays > 0 ? (passed / slaDays) * 100 : 0;
        let state: 'ok' | 'warn' | 'overdue' = 'ok';
        if (passed > slaDays) state = 'overdue';
        else if (percent >= settings.warnThresholdPercent) state = 'warn';
        const title = resolved.reason === 'created_at_fallback'
          ? 'Дата входа взята по дате создания задачи (фолбэк)'
          : undefined;
        this.addSlaBadge(cell as HTMLElement, `${passed}/${slaDays} дн.`, state, title);
        cell.setAttribute('data-sla-processed', '1');
      } catch (e) {
        const err: any = e;
        const msg = err?.status === 429 ? '⚠️ лимит API' : '⚠️ ошибка данных';
        this.addErrorBadge(cell as HTMLElement, msg);
        cell.setAttribute('data-sla-processed', '1');
      } finally {
        this.processingQueue.delete(taskId);
      }
    }
  }

  private async getTaskSectionAndCreatedAt(taskId: string): Promise<{section: string, createdAt: string}> {
    try {
      const response = await fetch(`https://app.asana.com/api/1.0/tasks/${taskId}?opt_fields=memberships.section.name,created_at`, {
        headers: { 'Authorization': `Bearer ${settings.pat}` }
      });
      if (!response.ok) return { section: '', createdAt: '' };
      const data = await response.json();
      return {
        section: data.data?.memberships?.[0]?.section?.name || '',
        createdAt: data.data?.created_at || ''
      };
    } catch {
      return { section: '', createdAt: '' };
    }
  }

  // Счётчик рабочих дней (5/2)
  private getBusinessDaysCount(start: Date, end: Date): number {
    let count = 0;
    let cur = new Date(start);
    while (cur <= end) {
      const day = cur.getDay();
      if (day !== 0 && day !== 6) count++; // 0 - воскресенье, 6 - суббота
      cur.setDate(cur.getDate() + 1);
    }
    return count - 1; // не включаем текущий день
  }

  // superseded by overload with optional title

  private addErrorBadge(cell: HTMLElement, text: string) {
    const container = document.createElement('div');
    container.className = 'sla-indicator-container';
    const span = document.createElement('span');
    span.className = 'sla-indicator';
    span.textContent = text;
    span.style.color = 'red';
    container.appendChild(span);
    cell.appendChild(container);
  }

  private async fetchTaskStories(taskId: string): Promise<TaskStory[]> {
    // Проверяем кэш
    const cached = this.taskCache.get(taskId);
    if (cached && Date.now() - cached.timestamp < this.CACHE_DURATION) {
      console.log('[SLA EXT] Используем кэшированные данные для задачи:', taskId);
      return cached.stories;
    }

    console.log('[SLA EXT] Отправка запроса к API для задачи:', taskId);
    try {
      const response = await fetch(`https://app.asana.com/api/1.0/tasks/${taskId}/stories`, {
        headers: {
          'Authorization': `Bearer ${settings.pat}`
        }
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('[SLA EXT] Ошибка API:', errorText);
        throw new Error(`HTTP error! status: ${response.status}, body: ${errorText}`);
      }

      const data = await response.json();
      const stories = data.data;

      // Сохраняем в кэш
      this.taskCache.set(taskId, {
        stories,
        timestamp: Date.now()
      });

      return stories;
    } catch (error) {
      console.error('[SLA EXT] Ошибка при запросе к API:', { message: (error as any)?.message });
      throw error;
    }
  }

  /**
   * Фикс: фолбэк для первого этапа без события перехода в stories.
   * Сначала ищем последнее событие перехода в текущую секцию; если не найдено —
   * используем created_at задачи как дату входа в секцию.
   */
  private async resolveSectionEntryDate(
    taskId: string,
    sectionName: string
  ): Promise<{ when: Date; reason: 'story' | 'created_at_fallback' } | null> {
    const sectionPattern = sectionName.replace(/["'«»]/g, '').replace(/\s+/g, '\\s*').toLowerCase();
    const regexes = [
      new RegExp(`этап_акции.*на.*${sectionPattern}`, 'i'),
      new RegExp(`stage.*to.*${sectionPattern}`, 'i'),
      new RegExp(`moved.*to.*${sectionPattern}`, 'i'),
      new RegExp(`переместил[а]? задачу.*${sectionPattern}`, 'i'),
      new RegExp(`column.*to.*${sectionPattern}`, 'i'),
      new RegExp(`.*на.*${sectionPattern}`, 'i'),
      new RegExp(`${sectionPattern}`, 'i'),
    ];

    try {
      const stories = await this.fetchTaskStories(taskId);
      const moveStory = stories
        .slice()
        .reverse()
        .find((story) =>
          story.type === 'system' &&
          regexes.some((r) => r.test(story.text.replace(/["'«»]/g, '').replace(/\s+/g, ' ').toLowerCase()))
        );
      if (moveStory) return { when: new Date(moveStory.created_at), reason: 'story' };
    } catch {
      // ignore and try fallback
    }

    try {
      const details = await this.getTaskSectionAndCreatedAt(taskId);
      if (details.createdAt) return { when: new Date(details.createdAt), reason: 'created_at_fallback' };
    } catch {
      // ignore
    }
    return null;
  }

  private addInfoBadge(cell: HTMLElement, text: string, title?: string) {
    const container = document.createElement('div');
    container.className = 'sla-indicator-container';
    const span = document.createElement('span');
    span.className = 'sla-indicator';
    span.textContent = text;
    if (title) span.title = title;
    span.style.color = '#6b7280';
    span.style.border = '1px dashed #9ca3af';
    container.appendChild(span);
    cell.appendChild(container);
  }

  private addSlaBadge(cell: HTMLElement, text: string, state: 'ok' | 'warn' | 'overdue', title?: string) {
    const container = document.createElement('div');
    container.className = 'sla-indicator-container';
    const span = document.createElement('span');
    span.className = 'sla-indicator';
    span.textContent = text;
    if (title) span.title = title;
    const color = state === 'ok' ? settings.okColor : state === 'warn' ? settings.warnColor : settings.overdueColor;
    span.style.color = color;
    span.style.border = `1px solid ${color}`;
    container.appendChild(span);
    cell.appendChild(container);
  }

}

// Инициализация расширения
new AsanaSLAExtension(); 