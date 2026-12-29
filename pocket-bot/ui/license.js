const licenseLabels = ['label', 'activate', 'invalid', 'device_limit', 'refunded', 'offline', 'storage', 'not_configured', 'busy'];
const licenseLocales = {
  en: [
    'Gumroad license key', 'Activate', 'This key is invalid. Paste it from your Gumroad receipt.',
    'This key is already activated on another device of this type. Each key covers one Windows PC, one Mac, one Android device and one iPhone.', 'This purchase was refunded or its payment was disputed.',
    'Could not reach Gumroad. Check your connection and try again.', 'Secure storage is unavailable on this device.',
    'Activation is not set up in this version of Pocket Bot.', 'Activation is already in progress.'
  ],
  'en-GB': [
    'Gumroad licence key', 'Activate', 'This key is invalid. Paste it from your Gumroad receipt.',
    'This key is already activated on another device of this type. Each key covers one Windows PC, one Mac, one Android device and one iPhone.', 'This purchase was refunded or its payment was disputed.',
    'Could not reach Gumroad. Check your connection and try again.', 'Secure storage is unavailable on this device.',
    'Activation is not set up in this version of Pocket Bot.', 'Activation is already in progress.'
  ],
  pt: [
    'Chave de licença do Gumroad', 'Ativar', 'Chave inválida. Cole a chave do seu recibo do Gumroad.',
    'Esta chave já foi ativada em outro dispositivo do mesmo tipo. Cada chave vale para um PC com Windows, um Mac, um Android e um iPhone.', 'Esta compra foi reembolsada ou o pagamento foi contestado.',
    'Não foi possível acessar o Gumroad. Verifique sua conexão e tente de novo.', 'O armazenamento seguro não está disponível neste dispositivo.',
    'A ativação não está configurada nesta versão do Pocket Bot.', 'A ativação já está em andamento.'
  ],
  'pt-PT': [
    'Chave de licença do Gumroad', 'Ativar', 'Chave inválida. Cole a chave do recibo do Gumroad.',
    'Esta chave já foi ativada noutro dispositivo do mesmo tipo. Cada chave permite um PC com Windows, um Mac, um dispositivo Android e um iPhone.', 'Esta compra foi reembolsada ou o pagamento foi contestado.',
    'Não foi possível aceder ao Gumroad. Verifique a ligação e tente novamente.', 'O armazenamento seguro não está disponível neste dispositivo.',
    'A ativação não está configurada nesta versão do Pocket Bot.', 'A ativação já está em curso.'
  ],
  es: [
    'Clave de licencia de Gumroad', 'Activar', 'La clave no es válida. Pégala desde tu recibo de Gumroad.',
    'Esta clave ya está activada en otro dispositivo del mismo tipo. Cada clave cubre un PC con Windows, un Mac, un dispositivo Android y un iPhone.', 'Se reembolsó la compra o se impugnó el pago.',
    'No se pudo conectar con Gumroad. Comprueba tu conexión y vuelve a intentarlo.', 'El almacenamiento seguro no está disponible en este dispositivo.',
    'La activación no está configurada en esta versión de Pocket Bot.', 'Ya hay una activación en curso.'
  ],
  fr: [
    'Clé de licence Gumroad', 'Activer', 'Clé non valide. Collez celle de votre reçu Gumroad.',
    'Cette clé est déjà activée sur un autre appareil du même type. Chaque clé couvre un PC Windows, un Mac, un appareil Android et un iPhone.', 'Cet achat a été remboursé ou le paiement a été contesté.',
    'Impossible de joindre Gumroad. Vérifiez votre connexion et réessayez.', 'Le stockage sécurisé est indisponible sur cet appareil.',
    'L’activation n’est pas configurée dans cette version de Pocket Bot.', 'Une activation est déjà en cours.'
  ],
  de: [
    'Gumroad-Lizenzschlüssel', 'Aktivieren', 'Dieser Schlüssel ist ungültig. Füge ihn aus deinem Gumroad-Beleg ein.',
    'Dieser Schlüssel ist bereits auf einem anderen Gerät dieses Typs aktiviert. Jeder Schlüssel gilt für je einen Windows-PC, Mac, ein Android-Gerät und ein iPhone.', 'Der Kauf wurde erstattet oder die Zahlung wurde angefochten.',
    'Gumroad ist nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.', 'Auf diesem Gerät steht kein sicherer Speicher zur Verfügung.',
    'Die Aktivierung ist in dieser Version von Pocket Bot nicht eingerichtet.', 'Die Aktivierung läuft bereits.'
  ],
  ru: [
    'Лицензионный ключ Gumroad', 'Активировать', 'Неверный ключ. Вставьте ключ из чека Gumroad.',
    'Этот ключ уже активирован на другом устройстве того же типа. Каждый ключ подходит для одного ПК с Windows, одного Mac, одного устройства Android и одного iPhone.', 'За покупку вернули деньги или платёж был оспорен.',
    'Не удалось связаться с Gumroad. Проверьте подключение и попробуйте снова.', 'Защищённое хранилище недоступно на этом устройстве.',
    'В этой версии Pocket Bot активация не настроена.', 'Активация уже выполняется.'
  ],
  uk: [
    'Ліцензійний ключ Gumroad', 'Активувати', 'Недійсний ключ. Вставте ключ із квитанції Gumroad.',
    'Цей ключ уже активовано на іншому пристрої такого самого типу. Кожен ключ діє для одного ПК з Windows, одного Mac, одного пристрою Android та одного iPhone.', 'Кошти за покупку повернено або платіж оскаржено.',
    'Не вдалося з’єднатися з Gumroad. Перевірте з’єднання й спробуйте ще раз.', 'Захищене сховище недоступне на цьому пристрої.',
    'У цій версії Pocket Bot активацію не налаштовано.', 'Активація вже триває.'
  ],
  zh: [
    'Gumroad 许可证密钥', '激活', '此密钥无效。请粘贴 Gumroad 购买收据中的密钥。',
    '此密钥已在另一台同类型的设备上激活。每个密钥可激活一台 Windows 电脑、一台 Mac、一台 Android 设备和一台 iPhone。', '此订单已退款，或付款存在争议。',
    '无法连接 Gumroad。请检查网络后重试。', '此设备无法使用安全存储。',
    '此版本的 Pocket Bot 尚未配置激活功能。', '正在激活。'
  ],
  hi: [
    'Gumroad लाइसेंस कुंजी', 'सक्रिय करें', 'यह कुंजी मान्य नहीं है। अपनी Gumroad रसीद से कुंजी पेस्ट करें।',
    'यह कुंजी इसी तरह के किसी दूसरे डिवाइस पर पहले से सक्रिय है। हर कुंजी एक Windows पीसी, एक Mac, एक Android डिवाइस और एक iPhone के लिए है।', 'इस खरीद की रकम लौटा दी गई है या भुगतान पर विवाद है।',
    'Gumroad से कनेक्ट नहीं हो सका। इंटरनेट कनेक्शन जाँचें और फिर कोशिश करें।', 'इस डिवाइस पर सुरक्षित स्टोरेज उपलब्ध नहीं है।',
    'Pocket Bot के इस वर्शन में सक्रिय करने की सुविधा सेट नहीं है।', 'सक्रिय करने की प्रक्रिया पहले से चल रही है।'
  ],
  ko: [
    'Gumroad 라이선스 키', '활성화', '유효하지 않은 키입니다. Gumroad 영수증에서 키를 복사해 붙여 넣으세요.',
    '이 키는 이미 같은 유형의 다른 기기에서 활성화되었습니다. 키 하나로 Windows PC, Mac, Android 기기, iPhone을 각각 한 대씩 활성화할 수 있습니다.', '이 구매는 환불되었거나 결제에 이의가 제기되었습니다.',
    'Gumroad에 연결할 수 없습니다. 인터넷 연결을 확인한 후 다시 시도하세요.', '이 기기에서 보안 저장소를 사용할 수 없습니다.',
    '이 Pocket Bot 버전에는 활성화 기능이 설정되어 있지 않습니다.', '이미 활성화를 진행 중입니다.'
  ],
  ja: [
    'Gumroad ライセンスキー', '有効化', '無効なキーです。Gumroad の領収書にあるキーを貼り付けてください。',
    'このキーはすでに同じ種類の別の端末で有効化されています。キー 1 つで Windows PC、Mac、Android 端末、iPhone をそれぞれ 1 台ずつ有効化できます。', 'この購入は返金されたか、支払いに異議申し立てがありました。',
    'Gumroad に接続できません。インターネット接続を確認してから再試行してください。', 'この端末では安全なストレージを利用できません。',
    'このバージョンの Pocket Bot では有効化が設定されていません。', '有効化を処理中です。'
  ]
};

const pwaLicenseLocales = {
  "en": ["Bot edition","Activate online with the key from your Gumroad receipt, then work offline. Your files stay on this device.","In Safari, tap Share → Add to Home Screen first. Open Pocket Bot from your Home Screen to activate with your Gumroad key."],
  "en-GB": ["Bot edition","Activate online with the key from your Gumroad receipt, then work offline. Your files stay on this device.","In Safari, tap Share → Add to Home Screen first. Open Pocket Bot from your Home Screen to activate with your Gumroad key."],
  "pt": ["Edição do robô","Ative com a chave do seu recibo do Gumroad e depois trabalhe offline. Seus arquivos ficam neste dispositivo.","No Safari, toque em Compartilhar → Adicionar à Tela de Início. Abra o Pocket Bot na Tela de Início para ativar com sua chave do Gumroad."],
  "pt-PT": ["Edição do robô","Ative com a chave do recibo do Gumroad e depois trabalhe offline. Os seus ficheiros ficam neste dispositivo.","No Safari, toque em Partilhar → Adicionar ao ecrã principal. Abra o Pocket Bot a partir do ecrã principal para o ativar com a sua chave Gumroad."],
  "es": ["Edición del robot","Activa con la clave de tu recibo de Gumroad y después trabaja sin conexión. Tus archivos se quedan en este dispositivo.","En Safari, toca Compartir → Añadir a pantalla de inicio. Abre Pocket Bot desde la pantalla de inicio para activarlo con tu clave de Gumroad."],
  "fr": ["Édition du robot","Activez en ligne avec la clé de votre reçu Gumroad, puis travaillez hors ligne. Vos fichiers restent sur cet appareil.","Dans Safari, touchez Partager → Sur l’écran d’accueil. Ouvrez Pocket Bot depuis cet écran pour l’activer avec votre clé Gumroad."],
  "de": ["Bot-Edition","Aktiviere online mit dem Schlüssel auf deinem Gumroad-Beleg und arbeite dann offline. Deine Dateien bleiben auf diesem Gerät.","Tippe in Safari auf Teilen → Zum Home-Bildschirm. Öffne Pocket Bot vom Home-Bildschirm und aktiviere ihn mit deinem Gumroad-Schlüssel."],
  "ru": ["Версия бота","Активируйте онлайн ключом из чека Gumroad, затем работайте без интернета. Файлы остаются на этом устройстве.","В Safari нажмите «Поделиться» → «На экран Домой». Откройте Pocket Bot с экрана «Домой» и активируйте ключом Gumroad."],
  "uk": ["Версія бота","Активуйте онлайн ключем із квитанції Gumroad, а потім працюйте без інтернету. Файли залишаються на цьому пристрої.","У Safari натисніть «Поділитися» → «На початковий екран». Відкрийте Pocket Bot із початкового екрана й активуйте ключем Gumroad."],
  "zh": ["机器人版本","使用 Gumroad 收据上的密钥联网激活，即可离线工作。文件会保留在此设备上。","在 Safari 中轻点“分享”→“添加到主屏幕”。从主屏幕打开 Pocket Bot，使用 Gumroad 密钥激活。"],
  "hi": ["बॉट संस्करण","Gumroad रसीद की कुंजी से ऑनलाइन सक्रिय करें, फिर ऑफ़लाइन काम करें। आपकी फ़ाइलें इसी डिवाइस पर रहती हैं।","Safari में शेयर करें → होम स्क्रीन पर जोड़ें पर टैप करें। होम स्क्रीन से Pocket Bot खोलकर Gumroad कुंजी से सक्रिय करें।"],
  "ko": ["봇 에디션","Gumroad 영수증의 키로 온라인에서 활성화한 다음 오프라인으로 작업하세요. 파일은 이 기기에 남습니다.","Safari에서 공유 → 홈 화면에 추가를 누르세요. 홈 화면에서 Pocket Bot을 열고 Gumroad 키로 활성화하세요."],
  "ja": ["ボットの種類","Gumroadの領収書にあるキーをオンラインで有効化すれば、その後はオフラインで作業できます。ファイルはこの端末に残ります。","Safariで「共有」→「ホーム画面に追加」をタップします。ホーム画面からPocket Botを開き、Gumroadキーで有効化してください。"],
};

const pwaOpenOnIphoneLocales = {
  "en": "Open Pocket Bot on your iPhone to activate.",
  "en-GB": "Open Pocket Bot on your iPhone to activate.",
  "pt": "Abra o Pocket Bot no seu iPhone para ativar.",
  "pt-PT": "Abra o Pocket Bot no seu iPhone para o ativar.",
  "es": "Abre Pocket Bot en tu iPhone para activarlo.",
  "fr": "Ouvrez Pocket Bot sur votre iPhone pour l’activer.",
  "de": "Öffne Pocket Bot auf deinem iPhone, um ihn zu aktivieren.",
  "ru": "Откройте Pocket Bot на своём iPhone, чтобы активировать его.",
  "uk": "Відкрийте Pocket Bot на своєму iPhone, щоб активувати його.",
  "zh": "请在 iPhone 上打开 Pocket Bot 进行激活。",
  "hi": "सक्रिय करने के लिए अपने iPhone पर Pocket Bot खोलें।",
  "ko": "활성화하려면 iPhone에서 Pocket Bot을 여세요.",
  "ja": "有効化するには、iPhoneでPocket Botを開いてください。",
};

let licenseError = '';

function localizeLicenseGate() {
  const strings = licenseLocales[curLang] ?? licenseLocales.en;
  document.getElementById('licenseLabel').textContent = strings[0];
  document.getElementById('licenseSubmit').textContent = strings[1];
  document.getElementById('licenseError').textContent = strings[licenseLabels.indexOf(licenseError)] ?? '';
  if (globalThis.window?.pocketPwa) {
    const [edition, activate, install] = pwaLicenseLocales[curLang] ?? pwaLicenseLocales.en;
    const note = document.getElementById('pwaLicenseNote');
    if (note.hasAttribute('data-open-on-iphone')) {
      note.textContent = pwaOpenOnIphoneLocales[curLang] ?? pwaOpenOnIphoneLocales.en;
    } else {
      note.textContent = note.hasAttribute('data-install-first') ? install : activate;
    }
    document.getElementById('pwaEditionLabel').textContent = edition;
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
    unlocked = await pocketBridge.license_status();
  } catch {
    showError('storage');
    input.disabled = true;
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
  });
  button.disabled = false;
  gate.hidden = false;
  input.focus();
}
