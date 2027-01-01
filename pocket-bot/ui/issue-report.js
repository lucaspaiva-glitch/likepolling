(() => {
  const keys = 'title category confusing broken_button wrong_language too_slow other note privacy send cancel sent offline sending error limited'.split(' ');
  const strings = {
    "en": 'Report an issue|Pick one category|Confusing|Broken button|Wrong language|Too slow|Other|What bugged you? (optional)|Sends only app version, device, language, and your note. No files or chats.|Send|Cancel|Thanks. Report sent.|Connect once to send|Sending…|Couldn’t send. Try again.|Too many reports. Try again later.',
    "pt": 'Relatar um problema|Escolha uma categoria|Confuso|Botão com defeito|Idioma errado|Muito lento|Outro|O que te incomodou? (opcional)|Envia só a versão do app, o dispositivo, o idioma e seu comentário. Sem arquivos nem conversas.|Enviar|Cancelar|Obrigado. Relato enviado.|Conecte-se à internet para enviar|Enviando…|Não foi possível enviar. Tente de novo.|Muitos relatos. Tente mais tarde.',
    "pt-PT": 'Comunicar um problema|Escolhe uma categoria|Confuso|Botão avariado|Idioma errado|Muito lento|Outro|O que te incomodou? (opcional)|Envia só a versão da aplicação, o dispositivo, o idioma e a tua nota. Sem ficheiros nem conversas.|Enviar|Cancelar|Obrigado. Problema comunicado.|Liga-te à internet para enviar|A enviar…|Não foi possível enviar. Tenta novamente.|Demasiados envios. Tenta mais tarde.',
    "es": 'Informar de un problema|Elige una categoría|Confuso|Botón que no funciona|Idioma incorrecto|Muy lento|Otro|¿Qué te ha molestado? (opcional)|Solo envía la versión de la aplicación, el dispositivo, el idioma y tu nota. Sin archivos ni chats.|Enviar|Cancelar|Gracias. Aviso enviado.|Conéctate a internet para enviar|Enviando…|No se ha podido enviar. Inténtalo de nuevo.|Demasiados avisos. Inténtalo más tarde.',
    "fr": 'Signaler un problème|Choisir une catégorie|Pas clair|Bouton défectueux|Mauvaise langue|Trop lent|Autre|Qu’est-ce qui vous a gêné ? (facultatif)|Envoie seulement la version de l’appli, l’appareil, la langue et votre note. Aucun fichier ni échange.|Envoyer|Annuler|Merci. Signalement envoyé.|Connectez-vous à Internet pour envoyer|Envoi en cours…|Envoi impossible. Réessayez.|Trop de signalements. Réessayez plus tard.',
    "de": 'Problem melden|Eine Kategorie wählen|Unklar|Taste defekt|Falsche Sprache|Zu langsam|Sonstiges|Was hat gestört? (optional)|Sendet nur App-Version, Gerät, Sprache und deine Notiz. Keine Dateien oder Chats.|Senden|Abbrechen|Danke. Meldung gesendet.|Zum Senden mit dem Internet verbinden|Wird gesendet…|Senden fehlgeschlagen. Versuche es erneut.|Zu viele Meldungen. Versuche es später.',
    "it": 'Segnala un problema|Scegli una categoria|Poco chiaro|Pulsante non funzionante|Lingua sbagliata|Troppo lento|Altro|Cosa ti ha dato fastidio? (facoltativo)|Invia solo la versione dell’app, il dispositivo, la lingua e la tua nota. Nessun file o chat.|Invia|Annulla|Grazie. Segnalazione inviata.|Connettiti a Internet per inviare|Invio in corso…|Impossibile inviare. Riprova.|Troppe segnalazioni. Riprova più tardi.',
    "ru": 'Сообщить о проблеме|Выберите одну категорию|Непонятно|Кнопка не работает|Не тот язык|Слишком медленно|Другое|Что вам помешало? (необязательно)|Отправляются только версия приложения, тип устройства, язык и ваша заметка. Без файлов и чатов.|Отправить|Отмена|Спасибо. Отчёт отправлен.|Подключитесь к интернету для отправки|Отправляем…|Не удалось отправить. Попробуйте ещё раз.|Слишком много отчётов. Попробуйте позже.',
    "uk": 'Повідомити про проблему|Виберіть одну категорію|Незрозуміло|Кнопка не працює|Не та мова|Надто повільно|Інше|Що вам завадило? (необов’язково)|Надсилаються лише версія застосунку, пристрій, мова й ваша примітка. Без файлів і чатів.|Надіслати|Скасувати|Дякуємо. Звіт надіслано.|Під’єднайтеся до інтернету, щоб надіслати|Надсилаємо…|Не вдалося надіслати. Спробуйте ще раз.|Забагато звітів. Спробуйте пізніше.',
    "zh": '报告问题|请选择一个类别|不易理解|按钮失灵|语言错误|速度太慢|其他|哪里不顺手？（选填）|只发送应用版本、设备类型、语言和你的备注。不发送文件或聊天记录。|发送|取消|谢谢，报告已发送。|联网后即可发送|正在发送…|发送失败，请重试。|报告太多，请稍后再试。',
    "hi": 'समस्या बताएँ|एक श्रेणी चुनें|समझ नहीं आया|बटन काम नहीं करता|गलत भाषा|बहुत धीमा|अन्य|क्या दिक्कत हुई? (वैकल्पिक)|सिर्फ़ ऐप का वर्शन, डिवाइस, भाषा और आपका नोट भेजा जाएगा। कोई फ़ाइल या चैट नहीं।|भेजें|रद्द करें|धन्यवाद। रिपोर्ट भेज दी गई।|भेजने के लिए इंटरनेट से जुड़ें|भेजा जा रहा है…|भेज नहीं पाए। फिर कोशिश करें।|बहुत ज़्यादा रिपोर्ट हैं। बाद में कोशिश करें।',
    "ko": '문제 신고|분류 하나를 선택하세요|이해하기 어려움|버튼이 작동하지 않음|잘못된 언어|너무 느림|기타|어떤 점이 불편했나요? (선택 사항)|앱 버전, 기기, 언어 및 메모만 전송합니다. 파일이나 대화는 보내지 않습니다.|보내기|취소|감사합니다. 신고를 보냈습니다.|인터넷에 연결한 뒤 보내세요|보내는 중…|보내지 못했습니다. 다시 시도하세요.|신고가 너무 많습니다. 나중에 다시 시도하세요.',
    "ja": '問題を報告|項目を1つ選択|分かりにくい|ボタンが動かない|言語が違う|動作が遅い|その他|何が気になりましたか？（任意）|アプリのバージョン、端末、言語、メモのみを送信します。ファイルやチャットは送信しません。|送信|キャンセル|ありがとうございます。報告を送信しました。|インターネットに接続して送信してください|送信中…|送信できませんでした。もう一度お試しください。|報告が多すぎます。しばらくしてからお試しください。',
  };
  strings['en-GB'] = strings.en;
  const locales = {en: 'en-US', pt: 'pt-BR', es: 'es-ES'};
  const catalog = code => Object.fromEntries((strings[code] ?? strings.en).split('|').map((text, i) => [keys[i], text]));
  const platform = (path, agent) => {
    if (path === '/pocket-bot/ios' || /iPhone|iPad|iPod/i.test(agent)) return 'ios_pwa';
    if (/Android/i.test(agent)) return 'android';
    if (/Windows/i.test(agent)) return 'windows';
    if (/Macintosh/i.test(agent)) return 'macos';
    if (/Linux/i.test(agent)) return 'linux';
    return 'web';
  };

  async function sendReport(win, {category, note, locale}) {
    if (win.navigator.onLine === false) return 'offline';
    try {
      if (win.pocketBridge?.available) {
        const outcome = await win.pocketBridge.submit_issue_report({category, note, locale});
        return ['sent', 'offline', 'limited'].includes(outcome) ? outcome : 'error';
      }
      const response = await win.fetch('/api/v1/pocket-bot/issue-report', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: win.AbortSignal.timeout(8000),
        body: JSON.stringify({
          bot_edition: win.document.documentElement.dataset.edition,
          app_version: '0.1.0-web.18',
          platform: platform(win.location.pathname, win.navigator.userAgent),
          locale, category, note,
        }),
      });
      if (response.status === 429) return 'limited';
      return response.status === 201 ? 'sent' : 'error';
    } catch {
      return 'offline';
    }
  }

  function mount(win, settings) {
    const find = id => settings.querySelector('#' + id);
    const options = find('settingsOptions');
    const open = find('issueReportOpen');
    const form = find('issueReportForm');
    const title = find('issueReportTitle');
    const categories = find('issueReportCategories');
    const note = find('issueReportNote');
    const cancel = find('issueReportCancel');
    const status = find('issueReportStatus');
    const send = form.querySelector('button[type=submit]');
    let code = 'en', copy = catalog(code), message = '', pending = false;
    const category = () => form.querySelector('input[name=category]:checked')?.value;
    const showStatus = key => {
      message = key;
      status.textContent = copy[key] ?? '';
    };
    const sync = () => {
      send.disabled = pending || !category();
      categories.disabled = note.readOnly = cancel.disabled = pending;
    };
    const close = key => {
      form.reset();
      options.hidden = false;
      if (settings.open) open.focus();
      form.hidden = true;
      sync();
      showStatus(key);
    };
    const back = () => {
      if (form.hidden || pending) return false;
      close('');
      return true;
    };
    cancel.addEventListener('click', back);
    open.addEventListener('click', () => {
      form.hidden = false;
      showStatus('');
      title.focus();
      options.hidden = true;
    });
    form.addEventListener('change', sync);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const selected = category();
      if (!selected || pending) return;
      pending = true;
      sync();
      showStatus('sending');
      const result = await sendReport(win, {locale: locales[code] ?? code, category: selected, note: note.value.trim()});
      pending = false;
      if (result === 'sent') close(result);
      else {
        sync();
        showStatus(result);
      }
    });
    open.hidden = false;
    return {back, localize(locale) {
      code = locale;
      copy = catalog(locale);
      open.textContent = title.textContent = copy.title;
      note.placeholder = copy.note;
      for (const element of form.querySelectorAll('[data-issue-copy]')) {
        element.textContent = copy[element.dataset.issueCopy];
      }
      showStatus(message);
    }};
  }

  const api = {mount, sendReport, catalog, strings};
  if (typeof module !== 'undefined') module.exports = api;
  else window.PocketIssueReport = api;
})();
