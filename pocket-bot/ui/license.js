const licenseLabels = ['label', 'activate', 'invalid', 'device_limit', 'refunded', 'offline', 'storage', 'not_configured', 'busy'];
const licenseLocales = {
  en: [
    'Gumroad license key', 'Activate', 'This key is invalid. Paste it from your Gumroad receipt.',
    'This key has already been used on two devices.', 'This purchase was refunded or its payment was disputed.',
    'Could not reach Gumroad. Check your connection and try again.', 'Secure storage is unavailable on this device.',
    'Activation is not set up in this version of Pocket Bot.', 'Activation is already in progress.'
  ],
  'en-GB': [
    'Gumroad licence key', 'Activate', 'This key is invalid. Paste it from your Gumroad receipt.',
    'This key has already been used on two devices.', 'This purchase was refunded or its payment was disputed.',
    'Could not reach Gumroad. Check your connection and try again.', 'Secure storage is unavailable on this device.',
    'Activation is not set up in this version of Pocket Bot.', 'Activation is already in progress.'
  ],
  pt: [
    'Chave de licença do Gumroad', 'Ativar', 'Chave inválida. Cole a chave do seu recibo do Gumroad.',
    'Esta chave já foi usada em dois dispositivos.', 'Esta compra foi reembolsada ou o pagamento foi contestado.',
    'Não foi possível acessar o Gumroad. Verifique sua conexão e tente de novo.', 'O armazenamento seguro não está disponível neste dispositivo.',
    'A ativação não está configurada nesta versão do Pocket Bot.', 'A ativação já está em andamento.'
  ],
  'pt-PT': [
    'Chave de licença do Gumroad', 'Ativar', 'Chave inválida. Cole a chave do recibo do Gumroad.',
    'Esta chave já foi utilizada em dois dispositivos.', 'Esta compra foi reembolsada ou o pagamento foi contestado.',
    'Não foi possível aceder ao Gumroad. Verifique a ligação e tente novamente.', 'O armazenamento seguro não está disponível neste dispositivo.',
    'A ativação não está configurada nesta versão do Pocket Bot.', 'A ativação já está em curso.'
  ],
  es: [
    'Clave de licencia de Gumroad', 'Activar', 'La clave no es válida. Pégala desde tu recibo de Gumroad.',
    'Esta clave ya se ha usado en dos dispositivos.', 'Se reembolsó la compra o se impugnó el pago.',
    'No se pudo conectar con Gumroad. Comprueba tu conexión y vuelve a intentarlo.', 'El almacenamiento seguro no está disponible en este dispositivo.',
    'La activación no está configurada en esta versión de Pocket Bot.', 'Ya hay una activación en curso.'
  ],
  fr: [
    'Clé de licence Gumroad', 'Activer', 'Clé non valide. Collez celle de votre reçu Gumroad.',
    'Cette clé a déjà été utilisée sur deux appareils.', 'Cet achat a été remboursé ou le paiement a été contesté.',
    'Impossible de joindre Gumroad. Vérifiez votre connexion et réessayez.', 'Le stockage sécurisé est indisponible sur cet appareil.',
    'L’activation n’est pas configurée dans cette version de Pocket Bot.', 'Une activation est déjà en cours.'
  ],
  de: [
    'Gumroad-Lizenzschlüssel', 'Aktivieren', 'Dieser Schlüssel ist ungültig. Füge ihn aus deinem Gumroad-Beleg ein.',
    'Dieser Schlüssel wurde bereits auf zwei Geräten verwendet.', 'Der Kauf wurde erstattet oder die Zahlung wurde angefochten.',
    'Gumroad ist nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.', 'Auf diesem Gerät steht kein sicherer Speicher zur Verfügung.',
    'Die Aktivierung ist in dieser Version von Pocket Bot nicht eingerichtet.', 'Die Aktivierung läuft bereits.'
  ],
  ru: [
    'Лицензионный ключ Gumroad', 'Активировать', 'Неверный ключ. Вставьте ключ из чека Gumroad.',
    'Этот ключ уже использован на двух устройствах.', 'За покупку вернули деньги или платёж был оспорен.',
    'Не удалось связаться с Gumroad. Проверьте подключение и попробуйте снова.', 'Защищённое хранилище недоступно на этом устройстве.',
    'В этой версии Pocket Bot активация не настроена.', 'Активация уже выполняется.'
  ],
  uk: [
    'Ліцензійний ключ Gumroad', 'Активувати', 'Недійсний ключ. Вставте ключ із квитанції Gumroad.',
    'Цей ключ уже використано на двох пристроях.', 'Кошти за покупку повернено або платіж оскаржено.',
    'Не вдалося з’єднатися з Gumroad. Перевірте з’єднання й спробуйте ще раз.', 'Захищене сховище недоступне на цьому пристрої.',
    'У цій версії Pocket Bot активацію не налаштовано.', 'Активація вже триває.'
  ],
  zh: [
    'Gumroad 许可证密钥', '激活', '此密钥无效。请粘贴 Gumroad 购买收据中的密钥。',
    '此密钥已在两台设备上使用。', '此订单已退款，或付款存在争议。',
    '无法连接 Gumroad。请检查网络后重试。', '此设备无法使用安全存储。',
    '此版本的 Pocket Bot 尚未配置激活功能。', '正在激活。'
  ],
  hi: [
    'Gumroad लाइसेंस कुंजी', 'सक्रिय करें', 'यह कुंजी मान्य नहीं है। अपनी Gumroad रसीद से कुंजी पेस्ट करें।',
    'यह कुंजी पहले ही दो डिवाइस पर इस्तेमाल हो चुकी है।', 'इस खरीद की रकम लौटा दी गई है या भुगतान पर विवाद है।',
    'Gumroad से कनेक्ट नहीं हो सका। इंटरनेट कनेक्शन जाँचें और फिर कोशिश करें।', 'इस डिवाइस पर सुरक्षित स्टोरेज उपलब्ध नहीं है।',
    'Pocket Bot के इस वर्शन में सक्रिय करने की सुविधा सेट नहीं है।', 'सक्रिय करने की प्रक्रिया पहले से चल रही है।'
  ],
  ko: [
    'Gumroad 라이선스 키', '활성화', '유효하지 않은 키입니다. Gumroad 영수증에서 키를 복사해 붙여 넣으세요.',
    '이 키는 이미 기기 두 대에서 사용되었습니다.', '이 구매는 환불되었거나 결제에 이의가 제기되었습니다.',
    'Gumroad에 연결할 수 없습니다. 인터넷 연결을 확인한 후 다시 시도하세요.', '이 기기에서 보안 저장소를 사용할 수 없습니다.',
    '이 Pocket Bot 버전에는 활성화 기능이 설정되어 있지 않습니다.', '이미 활성화를 진행 중입니다.'
  ],
  ja: [
    'Gumroad ライセンスキー', '有効化', '無効なキーです。Gumroad の領収書にあるキーを貼り付けてください。',
    'このキーはすでに 2 台の端末で使用されています。', 'この購入は返金されたか、支払いに異議申し立てがありました。',
    'Gumroad に接続できません。インターネット接続を確認してから再試行してください。', 'この端末では安全なストレージを利用できません。',
    'このバージョンの Pocket Bot では有効化が設定されていません。', '有効化を処理中です。'
  ]
};

let licenseError = '';

function localizeLicenseGate() {
  const strings = licenseLocales[curLang] ?? licenseLocales.en;
  document.getElementById('licenseLabel').textContent = strings[0];
  document.getElementById('licenseSubmit').textContent = strings[1];
  document.getElementById('licenseError').textContent = strings[licenseLabels.indexOf(licenseError)] ?? '';
}

async function startLicenseGate(onUnlocked) {
  const gate = document.getElementById('licenseGate');
  const input = document.getElementById('licenseKey');
  const button = document.getElementById('licenseSubmit');
  const showError = error => {
    licenseError = typeof error === 'string' && licenseLabels.slice(2).includes(error) ? error : 'storage';
    localizeLicenseGate();
  };
  const unlock = () => {
    gate.hidden = true;
    document.documentElement.classList.remove('pocket-locked');
    onUnlocked();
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
  if (unlocked === true) {
    unlock();
    return;
  }
  document.getElementById('licenseForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    input.readOnly = true;
    licenseError = '';
    localizeLicenseGate();
    try {
      await pocketBridge.license_activate({key: input.value});
    } catch (error) {
      showError(error);
      input.readOnly = false;
      button.disabled = licenseError === 'storage' || licenseError === 'not_configured';
      return;
    }
    input.value = '';
    unlock();
  });
  button.disabled = false;
  gate.hidden = false;
  input.focus();
}
