// Upstream ui-responsive and ui-layout already own drawers, breakpoints and
// touch keyboards. Extend their public seats, never a generated CSS class name.
window.__ModuleLoader__.load({
  id: 'dsh-android-control',
  factory(require) {
    const h = require('react').createElement;
    const css = `
      @media (max-width: 767px), (max-height: 540px) and (pointer: coarse) {
        [data-conversation-content] [data-composer-seat] {
          --dsh-composer-text-max-height: clamp(52px, 30vh, 224px);
          --dsh-composer-text-max-height: clamp(52px, 30dvh, 224px);
        }
        [data-composer-card] [data-input-scroll] {
          overscroll-behavior-y: contain;
        }
        [data-voice-activity="feedback"] [role="status"] {
          white-space: normal;
          overflow-wrap: anywhere;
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
        /* Keep the floating diagnostics launcher off Send and the console. */
        body:has([data-conversation-content][data-content-phase="active"])
        [data-plugin="@deepseek-ai/dsh-experimental-inspector"] button[aria-haspopup="menu"] {
          top: 52px;
          bottom: auto;
        }
        body:has([data-inspector-panel]:not([hidden]))
        [data-plugin="@deepseek-ai/dsh-experimental-inspector"] button[aria-haspopup="menu"] {
          display: none;
        }
      }
    `;

    function visible(selector) {
      return Array.from(document.querySelectorAll(selector)).filter(el =>
        !el.closest('[hidden], [inert], [aria-hidden="true"]') && el.getClientRects().length
      );
    }

    const home = '[data-conversation-content][data-content-phase="hero"], [data-conversation-variant="hero"]';

    function onBack(ctx, event) {
      // Sending Escape outside an overlay can cancel a running turn.
      const layer = visible('[data-menu-popup], [role="menu"], [role="listbox"], [aria-modal="true"], dialog[open]').at(-1);
      if (layer && !layer.matches('[data-shortcut-modal="sidebar"]')) {
        event.preventDefault();
        const target = layer.contains(document.activeElement) ? document.activeElement : layer;
        target.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Escape', code: 'Escape', bubbles: true, cancelable: true
        }));
        return;
      }
      if (visible('[data-sidebar-drawer]:not([data-sidebar-collapsed])').length) {
        event.preventDefault();
        ctx.layout.toggleSidebar();
        return;
      }
      const right = visible('[data-sidebar-right-open] [data-sidebar-right-toggle]')[0];
      // DSH puts Cancel first, immediately before the waveform or status.
      // Never fall through to Stop, which submits the recording for ASR.
      const cancelVoice = visible('[data-voice-activity] > button:first-child:has([data-icon="dsw-icon-close-outline-regular"])')[0];
      const closeInspector = visible('[data-inspector-panel]:not([hidden]) header button[aria-label]:not([role="tab"])')[0];
      const tabs = visible('[data-conversation-tabs] [role="tab"]');
      if (right) {
        event.preventDefault();
        right.click();
      } else if (cancelVoice || closeInspector) {
        event.preventDefault();
        (cancelVoice || closeInspector).click();
      } else if (ctx.layout.panelInfo?.getSnapshot().activePanelId != null) {
        event.preventDefault();
        ctx.layout.selectPanel(null);
      } else if (tabs.length && tabs[0].getAttribute('aria-selected') === 'false') {
        event.preventDefault();
        tabs[0].click();
      } else if (tabs.length && !visible(home).length) {
        event.preventDefault();
        ctx.get('uiWorkspace').startSession();
      }
    }

    function PhoneActions({ wide }, ctx) {
      // The narrow desktop rail already has fixed buttons for search and
      // workspaces. Only the expanded sidebar has room for phone controls.
      if (!wide) return null;
      const link = (action, title, path) => h('a', {
        href: 'dsh-phone://' + action, title, 'aria-label': title,
        onClick: () => {
          if (visible('[data-sidebar-drawer]:not([data-sidebar-collapsed])').length) {
            ctx.layout.toggleSidebar();
          }
        },
        style: {
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          gap: 7, minHeight: 44, whiteSpace: 'nowrap', flex: 1, fontSize: 14, textDecoration: 'none',
          color: 'inherit', borderRadius: 10
        }
      }, h('svg', {
        viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': true,
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round'
      }, h('path', { d: path })), title);
      return h('div', { style: { display: 'flex', flex: 1 } },
        link('manage', '手机管理', 'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2M11 18h2'),
        link('refresh', '刷新', 'M20 5v6h-6M20 11a8 8 0 1 0-1 5'));
    }

    // Only a launcher cold start requests the composer. Switching apps or
    // dismissing settings must preserve the current session and its draft.
    function openComposer(ctx) {
      if (window.location?.hash !== '#dsh-home') return () => {};
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      const observer = new MutationObserver(check);
      const timeout = setTimeout(stop, 15000);
      function stop() {
        observer.disconnect();
        clearTimeout(timeout);
      }
      function check() {
        if (visible(home).length) {
          stop();
        } else if (visible('[data-conversation-tabs]').length) {
          stop();
          ctx.get('uiWorkspace').startSession();
        }
      }
      observer.observe(document.body, { childList: true, subtree: true });
      check();
      return stop;
    }

    function apply(ctx) {
      if (/; wv\)/.test(navigator.userAgent)) {
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action', id: 'dsh-phone-actions'
        }, props => PhoneActions(props, ctx)));
      }
      ctx.effect(() => {
        // dshmarket delegates restart to its host shell when present. Its
        // standalone relaunch loses the app's process and login tracking.
        const host = { restart: () => window.location.assign('dsh-phone://restart') };
        if (/; wv\)/.test(navigator.userAgent) && window.__dshHostShell == null) {
          window.__dshHostShell = host;
        }
        const style = document.createElement('style');
        style.dataset.plugin = 'dsh-android-control';
        style.textContent = css;
        document.head.appendChild(style);
        const stop = openComposer(ctx);
        const back = event => onBack(ctx, event);
        window.addEventListener('dsh-phone:back', back);
        return () => {
          if (window.__dshHostShell === host) delete window.__dshHostShell;
          stop();
          style.remove();
          window.removeEventListener('dsh-phone:back', back);
        };
      }, 'android-control: mobile viewport and back navigation');
    }

    return { inject: ['layout', 'slots', 'uiWorkspace'], apply };
  }
});
