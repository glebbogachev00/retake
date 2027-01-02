/* Guides: the logo locks on once as the page opens (as on the homepage); Copy answers "Copied" and says what
   comes next; "Play both" starts two takes together so the change is seen side by side. Nothing else moves. */
(() => {
  'use strict';
  for (const logo of document.querySelectorAll('.logo')) { logo.classList.remove('lock'); void logo.offsetWidth; logo.classList.add('lock'); }

  const copy = document.getElementById('copy-setup');
  const code = document.getElementById('setup-code');
  const status = document.getElementById('copy-status');
  let timer;
  if (copy && code && status) {
    copy.addEventListener('click', async () => {
      clearTimeout(timer);
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(code.textContent.trim());
        copy.querySelector('span').textContent = 'Copied';
        status.textContent = status.dataset.copied || 'Copied. Paste it into your coding agent, in your app’s project.';
        timer = setTimeout(() => { copy.querySelector('span').textContent = 'Copy'; status.textContent = ''; }, 6000);
      } catch {
        const range = document.createRange(); range.selectNodeContents(code);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
        status.textContent = 'Select and copy the highlighted prompt with your keyboard.';
      }
    });
  }

  const both = document.getElementById('play-both');
  if (both) {
    const videos = [...document.querySelectorAll('[data-pair] video')];
    const label = both.querySelector('span:last-child');
    both.addEventListener('click', async () => {
      videos.forEach((v) => { v.pause(); v.currentTime = 0; });
      await Promise.all(videos.map((v) => v.play().catch(() => {})));
      label.textContent = 'Playing both';
    });
    videos.forEach((v) => v.addEventListener('ended', () => { if (videos.every((x) => x.ended || x.paused)) label.textContent = 'Play both again'; }));
  }
})();
