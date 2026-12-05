/**
 * Keeps content above the on-screen keyboard.
 *
 * Publishes the area the keyboard covers as CSS variables on <html>:
 *   --kb      height hidden by the keyboard at the bottom of the layout viewport
 *   --vv-top  how far the visible area is scrolled down inside the layout viewport
 * and toggles the `kb-open` class. Sheets and dialogs are positioned inside
 * that visible area (see .overlay in styles.css) and screens get extra bottom
 * padding so every field can be scrolled into view.
 *
 * Sources, in order: the browser's visualViewport (iOS Safari/WKWebView when
 * the web view is not resized, Android Chrome), and on native builds the
 * keyboard height reported by @capacitor/keyboard, used only when the web
 * view itself did not shrink (so it is never counted twice).
 */
import { Capacitor } from '@capacitor/core';

const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=range]), textarea, select, [contenteditable="true"]';

export function installKeyboardInsets(): void {
  const root = document.documentElement;
  let nativeKb = 0;
  let baseHeight = window.innerHeight;
  let kbNow = 0;
  let topNow = 0;

  const apply = () => {
    const vv = window.visualViewport;
    let kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    if (kb < 40) kb = 0; // browser chrome / rounding, not a keyboard
    if (nativeKb > 0 && kb === 0 && window.innerHeight > baseHeight - nativeKb / 2) kb = nativeKb;
    if (nativeKb === 0 && kb === 0) baseHeight = window.innerHeight;
    kbNow = Math.round(kb);
    topNow = vv && kb > 0 ? Math.round(vv.offsetTop) : 0;
    root.style.setProperty('--kb', `${kbNow}px`);
    root.style.setProperty('--vv-top', `${topNow}px`);
    root.classList.toggle('kb-open', kb > 0 || nativeKb > 0);
  };

  /** Scrolls the focused field into the visible area once the keyboard has settled. */
  const reveal = () => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || !el.matches(FIELD)) return;
    const r = el.getBoundingClientRect();
    if (r.top < topNow + 16 || r.bottom > window.innerHeight - kbNow - 16) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  window.visualViewport?.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('scroll', apply);
  window.addEventListener('resize', apply);
  document.addEventListener('focusin', (e) => {
    if (e.target instanceof HTMLElement && e.target.matches(FIELD)) setTimeout(reveal, 350);
  });

  if (Capacitor.isNativePlatform()) {
    void import('@capacitor/keyboard').then(({ Keyboard }) => {
      void Keyboard.addListener('keyboardWillShow', (info) => {
        nativeKb = info.keyboardHeight;
        apply();
      });
      void Keyboard.addListener('keyboardDidShow', (info) => {
        nativeKb = info.keyboardHeight;
        apply();
        reveal();
      });
      void Keyboard.addListener('keyboardWillHide', () => {
        nativeKb = 0;
        apply();
      });
    });
  }
  apply();
}
