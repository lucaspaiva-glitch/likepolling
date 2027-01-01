const licenseLabels = ['label', 'activate', 'invalid', 'device_limit', 'refunded', 'offline', 'storage', 'not_configured', 'busy', 'unlocking'];
const licenseLocales = {
  en: [
    'Your unlock code', 'Unlock', 'That code didn’t work. Copy it from your receipt email.',
    'Already active on another device. Each key covers 1 Windows, 1 Mac, 1 Android, and 1 iPhone.', 'This purchase was refunded or its payment was disputed.',
    'Could not reach Gumroad. Check your connection and try again.', 'Secure storage is unavailable on this device.',
    'Activation is not set up in this version of Pocket Bot.', 'Activation is already in progress.', 'Unlocking…'
  ],
  'en-GB': [
    'Your unlock code', 'Unlock', 'That code didn’t work. Copy it from your receipt email.',
    'Already active on another device. Each key covers 1 Windows, 1 Mac, 1 Android, and 1 iPhone.', 'This purchase was refunded or its payment was disputed.',
    'Could not reach Gumroad. Check your connection and try again.', 'Secure storage is unavailable on this device.',
    'Activation is not set up in this version of Pocket Bot.', 'Activation is already in progress.', 'Unlocking…'
  ],
  pt: [
    'Seu código de acesso', 'Desbloquear', 'Esse código não funcionou. Copie o código do e-mail do recibo.',
    'Esta chave já foi ativada em outro dispositivo do mesmo tipo. Cada chave vale para um PC com Windows, um Mac, um Android e um iPhone.', 'Esta compra foi reembolsada ou o pagamento foi contestado.',
    'Não foi possível acessar o Gumroad. Verifique sua conexão e tente de novo.', 'O armazenamento seguro não está disponível neste dispositivo.',
    'A ativação não está configurada nesta versão do Pocket Bot.', 'A ativação já está em andamento.', 'Desbloqueando…'
  ],
  'pt-PT': [
    'O teu código de acesso', 'Desbloquear', 'O código não funcionou. Copia o código do e-mail do recibo.',
    'Esta chave já foi ativada noutro dispositivo do mesmo tipo. Cada chave permite um PC com Windows, um Mac, um dispositivo Android e um iPhone.', 'Esta compra foi reembolsada ou o pagamento foi contestado.',
    'Não foi possível aceder ao Gumroad. Verifique a ligação e tente novamente.', 'O armazenamento seguro não está disponível neste dispositivo.',
    'A ativação não está configurada nesta versão do Pocket Bot.', 'A ativação já está em curso.', 'A desbloquear…'
  ],
  es: [
    'Tu código de acceso', 'Desbloquear', 'El código no funciona. Cópialo del correo del recibo.',
    'Esta clave ya está activada en otro dispositivo del mismo tipo. Cada clave cubre un PC con Windows, un Mac, un dispositivo Android y un iPhone.', 'Se reembolsó la compra o se impugnó el pago.',
    'No se pudo conectar con Gumroad. Comprueba tu conexión y vuelve a intentarlo.', 'El almacenamiento seguro no está disponible en este dispositivo.',
    'La activación no está configurada en esta versión de Pocket Bot.', 'Ya hay una activación en curso.', 'Desbloqueando…'
  ],
  fr: [
    'Ton code d’accès', 'Débloquer', 'Ce code ne fonctionne pas. Copie celui de ton e-mail de reçu.',
    'Cette clé est déjà activée sur un autre appareil du même type. Chaque clé couvre un PC Windows, un Mac, un appareil Android et un iPhone.', 'Cet achat a été remboursé ou le paiement a été contesté.',
    'Impossible de joindre Gumroad. Vérifiez votre connexion et réessayez.', 'Le stockage sécurisé est indisponible sur cet appareil.',
    'L’activation n’est pas configurée dans cette version de Pocket Bot.', 'Une activation est déjà en cours.', 'Déverrouillage…'
  ],
  de: [
    'Dein Freischaltcode', 'Freischalten', 'Der Code funktioniert nicht. Kopiere ihn aus deiner Kaufbestätigung.',
    'Dieser Schlüssel ist bereits auf einem anderen Gerät dieses Typs aktiviert. Jeder Schlüssel gilt für je einen Windows-PC, Mac, ein Android-Gerät und ein iPhone.', 'Der Kauf wurde erstattet oder die Zahlung wurde angefochten.',
    'Gumroad ist nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.', 'Auf diesem Gerät steht kein sicherer Speicher zur Verfügung.',
    'Die Aktivierung ist in dieser Version von Pocket Bot nicht eingerichtet.', 'Die Aktivierung läuft bereits.', 'Wird freigeschaltet…'
  ],
  it: [
    'Il tuo codice di accesso', 'Sblocca', 'Il codice non funziona. Copialo dall’e-mail della ricevuta.',
    'La chiave è già attiva su un altro dispositivo dello stesso tipo. Puoi attivarla su un PC Windows, un Mac, un dispositivo Android e un iPhone.', 'Questo acquisto è stato rimborsato o contestato.',
    'Impossibile contattare Gumroad. Controlla la connessione e riprova.', 'L’archivio sicuro non è disponibile su questo dispositivo.',
    'Questa versione di Pocket Bot non è configurata per l’attivazione.', 'Attivazione già in corso.', 'Sblocco in corso…'
  ],
  ru: [
    'Твой код доступа', 'Открыть', 'Код не подошёл. Скопируй его из письма с чеком.',
    'Этот ключ уже активирован на другом устройстве того же типа. Каждый ключ подходит для одного ПК с Windows, одного Mac, одного устройства Android и одного iPhone.', 'За покупку вернули деньги или платёж был оспорен.',
    'Не удалось связаться с Gumroad. Проверьте подключение и попробуйте снова.', 'Защищённое хранилище недоступно на этом устройстве.',
    'В этой версии Pocket Bot активация не настроена.', 'Активация уже выполняется.', 'Разблокировка…'
  ],
  uk: [
    'Твій код доступу', 'Розблокувати', 'Код не підійшов. Скопіюй його з листа з квитанцією.',
    'Цей ключ уже активовано на іншому пристрої такого самого типу. Кожен ключ діє для одного ПК з Windows, одного Mac, одного пристрою Android та одного iPhone.', 'Кошти за покупку повернено або платіж оскаржено.',
    'Не вдалося з’єднатися з Gumroad. Перевірте з’єднання й спробуйте ще раз.', 'Захищене сховище недоступне на цьому пристрої.',
    'У цій версії Pocket Bot активацію не налаштовано.', 'Активація вже триває.', 'Розблокування…'
  ],
  zh: [
    '你的解锁码', '解锁', '此解锁码无效。请从收据邮件中复制。',
    '此密钥已在另一台同类型的设备上激活。每个密钥可激活一台 Windows 电脑、一台 Mac、一台 Android 设备和一台 iPhone。', '此订单已退款，或付款存在争议。',
    '无法连接 Gumroad。请检查网络后重试。', '此设备无法使用安全存储。',
    '此版本的 Pocket Bot 尚未配置激活功能。', '正在激活。', '正在解锁…'
  ],
  hi: [
    'आपका अनलॉक कोड', 'खोलें', 'यह कोड काम नहीं कर रहा। रसीद वाले ईमेल से कोड कॉपी करें।',
    'यह कुंजी इसी तरह के किसी दूसरे डिवाइस पर पहले से सक्रिय है। हर कुंजी एक Windows पीसी, एक Mac, एक Android डिवाइस और एक iPhone के लिए है।', 'इस खरीद की रकम लौटा दी गई है या भुगतान पर विवाद है।',
    'Gumroad से कनेक्ट नहीं हो सका। इंटरनेट कनेक्शन जाँचें और फिर कोशिश करें।', 'इस डिवाइस पर सुरक्षित स्टोरेज उपलब्ध नहीं है।',
    'Pocket Bot के इस वर्शन में सक्रिय करने की सुविधा सेट नहीं है।', 'सक्रिय करने की प्रक्रिया पहले से चल रही है।', 'अनलॉक हो रहा है…'
  ],
  ko: [
    '내 잠금 해제 코드', '잠금 해제', '코드가 맞지 않아요. 영수증 이메일에서 복사해 주세요.',
    '이 키는 이미 같은 유형의 다른 기기에서 활성화되었습니다. 키 하나로 Windows PC, Mac, Android 기기, iPhone을 각각 한 대씩 활성화할 수 있습니다.', '이 구매는 환불되었거나 결제에 이의가 제기되었습니다.',
    'Gumroad에 연결할 수 없습니다. 인터넷 연결을 확인한 후 다시 시도하세요.', '이 기기에서 보안 저장소를 사용할 수 없습니다.',
    '이 Pocket Bot 버전에는 활성화 기능이 설정되어 있지 않습니다.', '이미 활성화를 진행 중입니다.', '잠금 해제 중…'
  ],
  ja: [
    'あなたのロック解除コード', 'ロックを解除', 'コードが違うようです。領収書メールからコピーしてください。',
    'このキーはすでに同じ種類の別の端末で有効化されています。キー 1 つで Windows PC、Mac、Android 端末、iPhone をそれぞれ 1 台ずつ有効化できます。', 'この購入は返金されたか、支払いに異議申し立てがありました。',
    'Gumroad に接続できません。インターネット接続を確認してから再試行してください。', 'この端末では安全なストレージを利用できません。',
    'このバージョンの Pocket Bot では有効化が設定されていません。', '有効化を処理中です。', 'ロック解除中…'
  ]
};

const editionLabels = {
  "en": "Bot edition",
  "en-GB": "Bot edition",
  "pt": "Edição do robô",
  "pt-PT": "Edição do robô",
  "es": "Edición del robot",
  "fr": "Édition du robot",
  "de": "Bot-Edition",
  "it": "Edizione del bot",
  "ru": "Версия бота",
  "uk": "Версія бота",
  "zh": "机器人版本",
  "hi": "बॉट संस्करण",
  "ko": "봇 에디션",
  "ja": "ボットの種類",
};

let licenseError = '';
let licenseErrorMessage = '';

function unlockingLabel() {
  const strings = licenseLocales[curLang] ?? licenseLocales.en;
  return strings[licenseLabels.indexOf('unlocking')] ?? 'Unlocking…';
}

function localizeLicenseGate() {
  const strings = licenseLocales[curLang] ?? licenseLocales.en;
  document.getElementById('licenseLabel').textContent = strings[0];
  const submitButton = document.getElementById('licenseSubmit');
  if (!submitButton.hasAttribute?.('data-unlocking')) submitButton.textContent = strings[1];
  const note = document.getElementById('pwaLicenseNote');
  if (note && typeof pocketLanguage !== 'undefined') note.textContent = pocketLanguage.translate(curLang, 'From your receipt email');
  const errorMessages = {
    wrong_edition: 'This key belongs to a different Pocket Bot edition.',
    edition_unverified: 'We couldn’t identify this key’s edition. Check the edition on your Gumroad receipt.',
  };
  document.getElementById('licenseError').textContent =
    (typeof ui === 'function' && errorMessages[licenseError] ? ui(errorMessages[licenseError]) : '') ||
    licenseErrorMessage || (strings[licenseLabels.indexOf(licenseError)] ?? errorMessages[licenseError] ?? '');
  if (globalThis.window?.pocketPwa) {
    document.getElementById('pwaEditionLabel').textContent = editionLabels[curLang] ?? editionLabels.en;
    const gate = document.getElementById('licenseGate');
    const platform = gate?.dataset?.purchase;
    if (platform) {
      const set = (id, label, values = {}) => {
        document.getElementById(id).textContent = pocketLanguage.format(curLang, label, values);
      };
      const {bot} = gate.dataset;
      if (!submitButton.hasAttribute?.('data-unlocking')) set('licenseSubmit', 'Open {bot}', {bot});
      set('purchaseGreeting', 'You got {bot}! Let’s get you settled in.', {bot});
      set('purchasePaste', 'Paste code');
      set('purchaseInstall', {ios_pwa: 'Add to Home Screen', android: 'Install app', macos: 'Add to Dock', windows: 'How to install'}[platform]);
      const done = document.getElementById('purchaseInstallDone');
      if (done && !done.hidden) set('purchaseInstallDone', 'Installed! Open {bot} from your home screen, or continue below.', {bot});
    }
  }
}

async function startLicenseGate(onUnlocked) {
  const gate = document.getElementById('licenseGate');
  const input = document.getElementById('licenseKey');
  const button = document.getElementById('licenseSubmit');
  const showError = error => {
    licenseError = typeof error === 'string' && licenseLabels.slice(2).includes(error) ? error : 'storage';
    localizeLicenseGate();
  };
  const unlock = receipt => {
    gate.hidden = true;
    document.documentElement.classList.remove('pocket-locked');
    onUnlocked(receipt?.copy_number);
  };
  let unlocked;
  try {
    if (typeof pocketBridge?.license_status !== 'function') throw 'storage';
    unlocked = await pocketBridge.license_status();
  } catch {
    showError('storage');
    input.disabled = false;
    input.readOnly = false;
    gate.hidden = false;
    return;
  }
  if (unlocked === true || unlocked?.unlocked === true) {
    unlock(unlocked);
    return;
  }
  document.getElementById('licenseForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    input.readOnly = true;
    if (typeof prepareUnlockSound === 'function') prepareUnlockSound();
    licenseError = '';
    localizeLicenseGate();
    let receipt;
    try {
      receipt = await pocketBridge.license_activate({key: input.value});
      if (receipt !== undefined && receipt !== null && receipt !== true && receipt?.unlocked !== true) throw 'storage';
    } catch (error) {
      showError(error);
      input.readOnly = false;
      button.disabled = licenseError === 'storage' || licenseError === 'not_configured';
      return;
    }
    input.value = '';
    unlock(receipt);
    if (typeof celebrateUnlock === 'function') celebrateUnlock();
  });
  button.disabled = false;
  gate.hidden = false;
  input.focus();
}
