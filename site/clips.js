/* The two clips near the end of the page: they play by themselves, muted and looping, while
   on screen, and stand still under reduced motion until someone presses play. Without
   JavaScript they keep the browser's own controls. */
(() => {
  'use strict';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  for (const frame of document.querySelectorAll('.clip-frame')) {
    const video = frame.querySelector('video');
    const button = frame.querySelector('.clip-toggle');
    if (!video || !button) continue;
    const name = button.getAttribute('aria-label').replace(/^Pause /, '');
    let wanted = !reduce.matches;
    let visible = !('IntersectionObserver' in window);
    video.controls = false;
    button.hidden = false;
    const draw = () => {
      frame.toggleAttribute('data-paused', !wanted);
      button.setAttribute('aria-label', (wanted ? 'Pause ' : 'Play ') + name);
    };
    const sync = () => {
      if (wanted && visible) video.play().catch(() => { wanted = false; draw(); });
      else video.pause();
      draw();
    };
    button.addEventListener('click', () => { wanted = !wanted; if (wanted) visible = true; sync(); });
    reduce.addEventListener?.('change', () => { wanted = !reduce.matches; sync(); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }, { threshold: 0.25 }).observe(frame);
    }
    sync();
  }
})();
