/**
 * <cm-filter> toggles the visibility of [data-filter-item] children whose
 * space-separated data-filter-tags contain the value of the pressed button.
 * Without JavaScript every item stays visible and the buttons stay hidden.
 */
if (!customElements.get('cm-filter')) {
  customElements.define(
    'cm-filter',
    class CmFilter extends HTMLElement {
      connectedCallback() {
        this.buttons = [...this.querySelectorAll('[data-filter-value]')];
        this.items = [...this.querySelectorAll('[data-filter-item]')];
        this.status = this.querySelector('[data-filter-status]');
        this.querySelector('[data-filter-controls]')?.removeAttribute('hidden');
        this.buttons.forEach((button) => button.addEventListener('click', () => this.apply(button)));
      }

      apply(activeButton) {
        const value = activeButton.dataset.filterValue;
        let visible = 0;

        this.buttons.forEach((button) => button.setAttribute('aria-pressed', String(button === activeButton)));
        this.items.forEach((item) => {
          const tags = (item.dataset.filterTags || '').split(' ');
          const show = value === 'all' || tags.includes(value);
          item.hidden = !show;
          if (show) visible += 1;
        });

        if (this.status) this.status.textContent = `${visible} ${visible === 1 ? 'result' : 'results'}`;
      }
    }
  );
}
