import type { SLASection, SettingsV1 } from './shared/types';
import { getSettings, setSettings } from './shared/storage';

class OptionsPage {
  private patInput: HTMLInputElement;
  private slaSectionsContainer: HTMLElement;
  private addSectionButton: HTMLButtonElement;
  private saveButton: HTMLButtonElement;
  private showPatBtn: HTMLButtonElement | null = null;
  private patIndicator: HTMLElement | null = null;
  private warnThresholdInput: HTMLInputElement | null = null;
  private okColorInput: HTMLInputElement | null = null;
  private warnColorInput: HTMLInputElement | null = null;
  private overdueColorInput: HTMLInputElement | null = null;
  // Board View removed
  private importInput: HTMLInputElement | null = null;
  private exportButton: HTMLButtonElement | null = null;
  private resetButton: HTMLButtonElement | null = null;
  private languageSelect: HTMLSelectElement | null = null;
  private projectUrlInput: HTMLInputElement | null = null;
  private addProjectButton: HTMLButtonElement | null = null;
  private projectsListDiv: HTMLElement | null = null;
  private allowedProjectIds: string[] = [];

  constructor() {
    this.patInput = document.getElementById('pat') as HTMLInputElement;
    this.slaSectionsContainer = document.getElementById('sla-sections') as HTMLElement;
    this.addSectionButton = document.getElementById('add-section') as HTMLButtonElement;
    this.saveButton = document.getElementById('save') as HTMLButtonElement;
    this.showPatBtn = document.getElementById('toggle-pat-visibility') as HTMLButtonElement | null;
    this.patIndicator = document.getElementById('pat-indicator') as HTMLElement | null;
    this.warnThresholdInput = document.getElementById('warn-threshold') as HTMLInputElement | null;
    this.okColorInput = document.getElementById('ok-color') as HTMLInputElement | null;
    this.warnColorInput = document.getElementById('warn-color') as HTMLInputElement | null;
    this.overdueColorInput = document.getElementById('overdue-color') as HTMLInputElement | null;
    // Board View removed from UI
    this.importInput = document.getElementById('import-json') as HTMLInputElement | null;
    this.exportButton = document.getElementById('export-json') as HTMLButtonElement | null;
    this.resetButton = document.getElementById('reset-config') as HTMLButtonElement | null;
    this.languageSelect = document.getElementById('ui-language') as HTMLSelectElement | null;
    this.projectUrlInput = document.getElementById('project-url') as HTMLInputElement | null;
    this.addProjectButton = document.getElementById('add-project') as HTMLButtonElement | null;
    this.projectsListDiv = document.getElementById('projects-list') as HTMLElement | null;

    this.init();
  }

  private async init() {
    await this.loadSettings();
    this.setupEventListeners();
  }

  private async loadSettings() {
    const s = await getSettings();
    this.patInput.value = s.pat || '';
    await this.checkPatValidity();
    this.slaSectionsContainer.innerHTML = '';
    (s.slaSections || []).forEach((section) => this.addSLAField(section));
    if (this.warnThresholdInput) this.warnThresholdInput.value = String(s.warnThresholdPercent);
    if (this.okColorInput) this.okColorInput.value = s.okColor;
    if (this.warnColorInput) this.warnColorInput.value = s.warnColor;
    if (this.overdueColorInput) this.overdueColorInput.value = s.overdueColor;
    // Board View removed from settings
    if (this.languageSelect) this.languageSelect.value = s.uiLanguage || 'auto';
    this.allowedProjectIds = Array.isArray(s.allowedProjectIds) ? s.allowedProjectIds : [];
    this.renderProjects();
  }

  private setupEventListeners() {
    this.addSectionButton.addEventListener('click', () => {
      this.addSLAField({ name: '', days: 0 });
      this.setSaveStatus(false);
    });

    this.saveButton.addEventListener('click', () => { this.saveSettings(); });

    if (this.showPatBtn) {
      this.showPatBtn.addEventListener('click', () => {
        this.patInput.type = this.patInput.type === 'password' ? 'text' : 'password';
        this.showPatBtn!.textContent = this.patInput.type === 'password' ? 'Показать' : 'Скрыть';
      });
    }
    this.patInput.addEventListener('input', () => this.setSaveStatus(false));
    this.patInput.addEventListener('blur', () => this.checkPatValidity());

    if (this.importInput) {
      this.importInput.addEventListener('change', (e) => this.handleImport(e));
    }
    if (this.exportButton) {
      this.exportButton.addEventListener('click', () => this.handleExport());
    }
    if (this.resetButton) {
      this.resetButton.addEventListener('click', () => {
        if (confirm('Вы уверены? Правила будут очищены.')) this.resetConfig();
      });
    }
    const importBtn = document.getElementById('import-json-btn') as HTMLButtonElement | null;
    if (importBtn && this.importInput) {
      importBtn.addEventListener('click', () => this.importInput!.click());
    }
    if (this.addProjectButton) {
      this.addProjectButton.addEventListener('click', () => this.addProject());
    }

    // dynamic preview of colors
    const preview = () => {
      const ok = document.querySelectorAll('.sla-indicator')[0] as HTMLElement | undefined;
      const warn = document.querySelectorAll('.sla-indicator')[1] as HTMLElement | undefined;
      const overdue = document.querySelectorAll('.sla-indicator')[2] as HTMLElement | undefined;
      if (ok && this.okColorInput) {
        ok.style.border = `1px solid ${this.okColorInput.value}`;
        ok.style.color = this.okColorInput.value;
      }
      if (warn && this.warnColorInput) {
        warn.style.border = `1px solid ${this.warnColorInput.value}`;
        warn.style.color = this.warnColorInput.value;
      }
      if (overdue && this.overdueColorInput) {
        overdue.style.border = `1px solid ${this.overdueColorInput.value}`;
        overdue.style.color = this.overdueColorInput.value;
      }
    };
    this.okColorInput?.addEventListener('input', preview);
    this.warnColorInput?.addEventListener('input', preview);
    this.overdueColorInput?.addEventListener('input', preview);

    // mark unsaved changes
    const markUnsaved = () => this.setSaveStatus(false);
    [
      this.patInput,
      this.warnThresholdInput,
      this.okColorInput,
      this.warnColorInput,
      this.overdueColorInput,
      this.languageSelect,
      this.projectUrlInput,
    ].forEach((el) => el?.addEventListener('input', markUnsaved));
  }

  private addSLAField(section: SLASection) {
    const div = document.createElement('div');
    div.className = 'sla-section';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.placeholder = 'Section name (case-insensitive match)';
    nameInput.value = section.name;

    const daysInput = document.createElement('input');
    daysInput.type = 'number';
    daysInput.placeholder = 'Days (number) — 0 means no SLA limit';
    daysInput.value = section.days === null ? '' : String(section.days);
    daysInput.min = '0';

    const deleteButton = document.createElement('button');
    deleteButton.textContent = '🗑';
    deleteButton.title = 'Удалить правило';
    deleteButton.style.background = '#f44336';
    deleteButton.addEventListener('click', () => {
      div.remove();
      this.setSaveStatus(false);
    });

    div.appendChild(nameInput);
    div.appendChild(daysInput);
    div.appendChild(deleteButton);
    this.slaSectionsContainer.appendChild(div);
  }

  private async saveSettings() {
    const pat = this.patInput.value.trim();
    if (!pat) {
      this.showToast('Укажите PAT, иначе расширение не сможет получать историю задач', 'error');
      return;
    }
    const sections: SLASection[] = [];
    const sectionDivs = this.slaSectionsContainer.querySelectorAll('.sla-section');
    
    sectionDivs.forEach(div => {
      const nameInput = div.querySelector('input[type="text"]') as HTMLInputElement;
      const daysInput = div.querySelector('input[type="number"]') as HTMLInputElement;
      
      const name = nameInput.value.trim();
      const rawDays = daysInput.value.trim();
      const days = rawDays === '' ? null : Math.max(0, Math.trunc(Number(rawDays)));

      if (name && (days === null || Number.isFinite(days))) {
        sections.push({ name, days: days as number | null });
      }
    });

    try {
      const next: Partial<SettingsV1> = {
        pat,
        slaSections: sections,
        warnThresholdPercent: this.warnThresholdInput ? Number(this.warnThresholdInput.value) : undefined,
        okColor: this.okColorInput ? this.okColorInput.value : undefined,
        warnColor: this.warnColorInput ? this.warnColorInput.value : undefined,
        overdueColor: this.overdueColorInput ? this.overdueColorInput.value : undefined,
        uiLanguage: this.languageSelect ? (this.languageSelect.value as SettingsV1['uiLanguage']) : undefined,
        allowedProjectIds: this.allowedProjectIds,
      };
      await setSettings(next);
      this.showToast('Сохранено', 'success');
      this.setSaveStatus(true);
      await this.checkPatValidity();
      const feedback = document.getElementById('save-feedback');
      if (feedback) {
        feedback.classList.remove('error');
        feedback.textContent = '✅ Все изменения сохранены';
        setTimeout(() => { if (feedback) feedback.textContent = ''; }, 3000);
      }
    } catch (error) {
      this.showToast('Ошибка при сохранении настроек', 'error');
      console.error('Error saving settings:', error);
      const feedback = document.getElementById('save-feedback');
      if (feedback) {
        feedback.classList.add('error');
        feedback.textContent = '❌ Не удалось сохранить изменения. Попробуйте снова';
        setTimeout(() => { if (feedback) feedback.textContent = ''; }, 3000);
      }
    }
  }

  private showToast(message: string, type: 'success' | 'error' = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    if (type === 'error') toast.style.background = '#ef4444';
    toast.textContent = message;
    container.appendChild(toast);
    // force reflow for transition
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    (toast as HTMLElement).offsetHeight;
    toast.classList.add('show');
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 200);
    }, 2000);
  }

  private async handleImport(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      // primitive schema validation
      if (!Array.isArray(json)) throw new Error('Ожидался массив секций');
      const sections: SLASection[] = json.map((x) => ({
        name: String((x as any).name || '').trim(),
        days: ((): number | null => {
          const v = (x as any).days;
          if (v === null) return null;
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0) return null;
          return Math.trunc(n);
        })(),
      })).filter((s) => s.name.length > 0);
      await setSettings({ slaSections: sections });
      await this.loadSettings();
      this.showToast('Импорт выполнен', 'success');
      this.setSaveStatus(false);
    } catch (e: any) {
      this.showToast(`Ошибка импорта: ${e?.message || e}`, 'error');
    } finally {
      if (this.importInput) this.importInput.value = '';
    }
  }

  private async handleExport() {
    const s = await getSettings();
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(s.slaSections, null, 2));
    const a = document.createElement('a');
    a.href = dataStr;
    a.download = 'sla.config.json';
    a.click();
  }

  private async resetConfig() {
    await setSettings({ slaSections: [] });
    await this.loadSettings();
    this.showToast('Конфигурация сброшена', 'success');
    this.setSaveStatus(false);
  }

  private addProject() {
    if (!this.projectUrlInput) return;
    const url = this.projectUrlInput.value.trim();
    const id = this.extractProjectId(url);
    if (!id) {
      this.showToast('Не удалось извлечь projectId из ссылки', 'error');
      return;
    }
    if (!this.allowedProjectIds.includes(id)) {
      this.allowedProjectIds.push(id);
      this.renderProjects();
      this.showToast('Проект добавлен', 'success');
      this.setSaveStatus(false);
    }
    this.projectUrlInput.value = '';
  }

  private extractProjectId(url: string): string | null {
    try {
      const u = new URL(url);
      const m = u.pathname.match(/project\/(\d+)/);
      return m ? m[1] : null;
    } catch {
      const m = url.match(/project\/(\d+)/);
      return m ? m[1] : null;
    }
  }

  private renderProjects() {
    if (!this.projectsListDiv) return;
    this.projectsListDiv.innerHTML = '';
    this.allowedProjectIds.forEach((id, idx) => {
      const chip = document.createElement('span');
      chip.textContent = id;
      chip.style.border = '1px solid #d1d5db';
      chip.style.borderRadius = '4px';
      chip.style.padding = '2px 6px';
      chip.style.display = 'inline-flex';
      chip.style.alignItems = 'center';
      chip.style.gap = '6px';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '×';
      btn.style.background = '#f44336';
      btn.style.color = '#fff';
      btn.style.border = 'none';
      btn.style.borderRadius = '2px';
      btn.addEventListener('click', () => {
        this.allowedProjectIds.splice(idx, 1);
        this.renderProjects();
        this.setSaveStatus(false);
      });
      chip.appendChild(btn);
      (this.projectsListDiv as HTMLElement).appendChild(chip);
    });
  }

  private setSaveStatus(saved: boolean) {
    const el = document.getElementById('save-status');
    const text = document.getElementById('save-status-text');
    const feedback = document.getElementById('save-feedback');
    if (!el || !text) return;
    el.classList.toggle('saved', saved);
    el.classList.toggle('unsaved', !saved);
    text.textContent = saved ? 'Все изменения сохранены' : 'Изменения не сохранены';
    if (feedback) feedback.textContent = '';
  }

  private async checkPatValidity() {
    if (!this.patIndicator) return;
    const token = this.patInput.value.trim();
    this.patIndicator.classList.remove('valid', 'invalid');
    if (!token) return;
    try {
      // Лёгкая проверка: запрос к me с минимальными полями
      const response = await fetch('https://app.asana.com/api/1.0/users/me?opt_fields=name', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) this.patIndicator.classList.add('valid');
      else this.patIndicator.classList.add('invalid');
    } catch {
      this.patIndicator.classList.add('invalid');
    }
  }
}

// Инициализация страницы настроек
new OptionsPage(); 