'use strict';

(() => {
  const form = document.getElementById('support-form');
  const button = form.querySelector('button[type="submit"]');
  const result = document.getElementById('support-result');
  const { category, message, reply_email: email, website } = form.elements;

  function show(text, error = false) {
    result.toggleAttribute('data-error', error);
    result.textContent = text;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    const invalid = [category, message, email].find((field) =>
      !field.validity.valid || (field === message && !field.value.trim()));
    if (invalid) {
      show('Choose a category, enter a message, and check any email address you added.', true);
      invalid.focus();
      return;
    }
    button.disabled = true;
    show('Sending…');
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: category.value,
          message: message.value,
          reply_email: email.value,
          website: website.value,
          page_url: location.origin + location.pathname,
          locale: document.documentElement.lang,
          viewport: `${window.innerWidth}x${window.innerHeight}`,
        }),
      });
      if (response.status === 429) {
        show('Too many messages. Please try again later.', true);
      } else if (response.ok && (await response.json()).ok === true) {
        form.reset();
        show('Thanks. Your message was sent.');
      } else {
        throw new Error('Message not saved');
      }
    } catch {
      show('Your message could not be sent. Please try again.', true);
    } finally {
      button.disabled = false;
    }
  });
  button.disabled = false;
})();
