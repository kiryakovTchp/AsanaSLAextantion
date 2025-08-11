class PopupPage {
  private statusDiv: HTMLElement;

  constructor() {
    this.statusDiv = document.getElementById('status') as HTMLElement;
    this.init();
  }

  private async init() {
    await this.checkPAT();
  }

  private async checkPAT() {
    const data = await chrome.storage.local.get(['pat']);
    
    if (!data.pat) {
      this.showStatus('PAT не настроен. Пожалуйста, настройте его в настройках расширения.', false);
    } else {
      this.showStatus('PAT настроен. Расширение активно.', true);
    }
  }

  private showStatus(message: string, success: boolean) {
    this.statusDiv.textContent = message;
    this.statusDiv.className = `status ${success ? 'success' : 'error'}`;
  }
}

// Инициализация всплывающего окна
new PopupPage(); 