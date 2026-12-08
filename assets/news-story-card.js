(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const https = (url) => /^https:\/\//.test(url) ? esc(url) : '';
  const pause = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
  const play = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13l10.5-6.5z"/></svg>';
  const open = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h9v9M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function render(story, tr, { index = 0, delay = 0, note, badge, lang, flag = '', action = '' } = {}) {
    const { title, original, summary, source, age } = story;
    const link = https(story.link) || '#';
    const img = https(story.image);
    const initial = esc(([...source][0] || 'N').toUpperCase());
    const caption = summary || title;
    const pauseLabel = esc(tr('Pause motion')), openLabel = esc(tr('Open original article'));
    return `
      <article class="nw-card nw-story nw-in${index ? ' nw-row' : ' nw-short'}${img ? '' : ' nw-noimg'}"${lang ? ` lang="${esc(lang)}"` : ''} style="animation-delay:${delay}ms">
        <div class="nw-media" aria-hidden="true">
          ${img ? `<img class="nw-img nw-kb${index % 4}" src="${img}" alt="" loading="${index ? 'lazy' : 'eager'}" decoding="async" referrerpolicy="no-referrer">` : ''}
          <div class="nw-art"><span>${initial}</span></div>
        </div>
        <div class="nw-shade" aria-hidden="true"></div>
        ${link !== '#' ? `<a class="nw-photo-link" href="${link}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true"></a>` : ''}
        <div class="nw-top">
          ${badge ? `<span class="nw-badge">${esc(badge)}</span>` : ''}
          ${note ? `<span class="nw-badge nw-badge-alt">${esc(note)}</span>` : ''}
          <span class="nw-age">${esc(age)}</span>
          ${flag}
        </div>
        <div class="nw-low">
          <div class="nw-bottom">
            ${caption ? `<p class="nw-cap" aria-hidden="true" data-cap="${esc(caption)}"><span></span></p>` : ''}
            <div class="nw-pub"><span class="nw-mono" aria-hidden="true">${initial}</span><span class="nw-src">${esc(source)}</span></div>
            <a class="nw-hl" href="${link}" target="_blank" rel="noopener"${original ? ` title="${esc(original)}"` : ''}>${esc(title)}</a>${summary ? `<span class="nw-sr">${esc(summary)}</span>` : ''}
            <a class="nw-read" href="${link}" target="_blank" rel="noopener" tabindex="-1">${esc(tr('Read story'))} ↗</a>
          </div>
          <div class="nw-rail">
            <button type="button" class="nw-act nw-pp" aria-pressed="false" aria-label="${pauseLabel}" title="${pauseLabel}">${pause}</button>
            ${action}
            <a class="nw-act" href="${link}" target="_blank" rel="noopener" aria-label="${openLabel}" title="${openLabel}">${open}</a>
          </div>
        </div>
      </article>`;
  }

  function toggleMotion(card, tr) {
    const paused = card.classList.toggle('nw-paused');
    const button = card.querySelector('.nw-pp');
    const label = tr(paused ? 'Play motion' : 'Pause motion');
    button.setAttribute('aria-pressed', String(paused));
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = paused ? play : pause;
  }

  function resetCaption(cap) {
    if (cap.closest('.nw-card')?.classList.contains('nw-paused')) return;
    cap.nwAt = -1;
    cap.nwDone = false;
    cap.firstElementChild.textContent = '';
    cap.classList.remove('nw-cap-gap');
  }

  window.LP_NEWS_STORY = { render, toggleMotion, resetCaption };
})();
