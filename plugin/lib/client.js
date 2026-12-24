// Upstream ui-responsive and ui-layout already own drawers, breakpoints and
// touch keyboards. Extend their public seats, never a generated CSS class name.
window.__ModuleLoader__.load({
  id: 'dsh-android-control',
  factory() {
    const css = `
      @media (max-width: 767px), (max-height: 540px) and (pointer: coarse) {
        [data-conversation-content] [data-composer-seat] {
          --dsh-composer-text-max-height: clamp(52px, 30vh, 224px);
          --dsh-composer-text-max-height: clamp(52px, 30dvh, 224px);
        }
        [data-composer-card] [data-input-scroll] {
          overscroll-behavior-y: contain;
        }
        [data-conversation-content] [data-composer-dock] {
          overflow-x: auto;
          scrollbar-width: none;
          justify-content: safe center;
        }
        [data-conversation-content] [data-width-handle] {
          display: none;
        }
        [data-conversation-scroll] pre, [data-conversation-scroll] table {
          max-width: 100%;
          overscroll-behavior-x: contain;
        }
        [data-shell-leading] button, [data-sidebar-right-toggle],
        [data-composer-card] button {
          touch-action: manipulation;
        }
      }
    `;

    function onBack(ctx, event) {
      // Escape belongs to the topmost DSH modal/menu, including its sidebar.
      // Dispatch only with a visible layer: the same key can interrupt a turn.
      const layer = document.querySelector(
        '[aria-modal="true"], [role="menu"]:not([hidden]), [role="listbox"]:not([hidden])'
      );
      if (layer && !layer.closest('[hidden], [inert]')) {
        const key = new KeyboardEvent('keydown', {
          key: 'Escape', code: 'Escape', bubbles: true, cancelable: true
        });
        if (!(document.activeElement || layer).dispatchEvent(key)) {
          event.preventDefault();
          return;
        }
      }

      const right = document.querySelector(
        '[data-sidebar-right-open] [data-sidebar-right-toggle]'
      );
      if (right && right.getClientRects().length) {
        right.click();
        event.preventDefault();
      } else if (ctx.layout.panelInfo?.getSnapshot().activePanelId != null) {
        ctx.layout.selectPanel(null);
        event.preventDefault();
      }
    }

    function apply(ctx) {
      ctx.effect(() => {
        const style = document.createElement('style');
        style.dataset.plugin = 'dsh-android-control';
        style.textContent = css;
        document.head.appendChild(style);
        const back = event => onBack(ctx, event);
        window.addEventListener('dsh-phone:back', back);
        return () => {
          style.remove();
          window.removeEventListener('dsh-phone:back', back);
        };
      }, 'android-control: mobile viewport and back navigation');
    }

    return { inject: ['layout'], apply };
  }
});
