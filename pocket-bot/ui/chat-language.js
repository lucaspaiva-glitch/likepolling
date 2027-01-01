const pocketLanguage = (() => {
  const names = {
    en: 'English', 'en-GB': 'English (UK)', pt: 'Português (Brasil)', 'pt-PT': 'Português (Portugal)', es: 'Español',
    fr: 'Français', de: 'Deutsch', it: 'Italiano', ru: 'Русский', uk: 'Українська', zh: '中文', hi: 'हिन्दी', ko: '한국어', ja: '日本語',
  };
  const key = 'pocket-bot-language';
  const en = 'Choose your language|Ask {bot}…|Hey, I’m {bot}. {tip}|Paste a YouTube link or show me what you’re making.|Tell me what you sell or what you spend, and I\'ll help you see what you\'re actually making.|Drop a track or tell me what sounds off.|Online|Try this right now|Switch to {language}?|Not now|Price my first idea|Where is my money going?|Can I quit my job?|Write a viral hook|Fix my bio|Plan 3 posts|Clean up my song|Check my beat|Give me mix advice|Unlock another bot|Install|Privacy|Install on any device|One code works on all 4 devices. No app store needed.|Install app|This device|Continue in browser|How to install|In Safari, tap Share, then Add to Home Screen.|In Chrome, tap Install app. If you don’t see it, check the ⋮ menu.|In Chrome or Edge, open the browser menu and choose Install Pocket Bot.|In Safari, click File, then Add to Dock.|Works on iPhone, Android, Mac & Windows|Bot switcher|Toggle Pocket Bot chat|Add file|Add folder|Your unlock code|From your receipt email';
  const rows = {
    en,
    'en-GB': en,
    pt: 'Escolha seu idioma|Pergunte ao {bot}…|Oi, eu sou o {bot}. {tip}|Cole um link do YouTube ou me mostre o que você está criando.|Me conte o que você vende ou gasta, e eu te ajudo a ver quanto sobra de verdade.|Solte uma faixa ou me diga o que não está soando bem.|Online|Experimente agora|Mudar para {language}?|Agora não|Dê um preço à minha primeira ideia|Para onde vai meu dinheiro?|Posso sair do meu emprego?|Escreva um gancho viral|Melhore minha bio|Planeje 3 posts|Melhore a mixagem da minha música|Confira minha batida|Faça meus vocais se destacarem|Desbloquear outro bot|Instalar|Privacidade|Instale em qualquer dispositivo|Uma chave funciona nos 4 dispositivos. Sem loja de apps.|Instalar app|Este dispositivo|Continuar no navegador|Como instalar|No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.|No Chrome, toque em Instalar app. Se não aparecer, procure no menu ⋮.|No Chrome ou Edge, abra o menu do navegador e escolha Instalar Pocket Bot.|No Safari, clique em Arquivo e depois em Adicionar ao Dock.|Funciona no iPhone, Android, Mac e Windows|Trocar de bot|Abrir ou fechar o chat do Pocket Bot|Adicionar arquivo|Adicionar pasta|Seu código de acesso|Está no e-mail do recibo',
    'pt-PT': 'Escolhe o teu idioma|Pergunta ao {bot}…|Olá, sou o {bot}. {tip}|Cola um link do YouTube ou mostra-me o que estás a criar.|Diz-me o que vendes ou gastas e ajudo-te a ver quanto ganhas de verdade.|Larga uma faixa ou diz-me o que não está a soar bem.|Online|Experimenta agora|Mudar para {language}?|Agora não|Dá um preço à minha primeira ideia|Para onde vai o meu dinheiro?|Posso deixar o meu emprego?|Escreve uma abertura viral|Melhora a minha bio|Planeia 3 publicações|Melhora a mistura da minha música|Ouve a minha batida|Faz a minha voz sobressair|Desbloquear outro bot|Instalar|Privacidade|Instala em qualquer dispositivo|Uma chave funciona nos 4 dispositivos. Sem loja de aplicações.|Instalar aplicação|Este dispositivo|Continuar no navegador|Como instalar|No Safari, toca em Partilhar e depois em Adicionar ao ecrã principal.|No Chrome, toca em Instalar aplicação. Se não aparecer, procura no menu ⋮.|No Chrome ou Edge, abre o menu do navegador e escolhe Instalar Pocket Bot.|No Safari, clica em Ficheiro e depois em Adicionar à Dock.|Funciona no iPhone, Android, Mac e Windows|Trocar de bot|Abrir ou fechar a conversa do Pocket Bot|Adicionar ficheiro|Adicionar pasta|O teu código de acesso|Está no e-mail do recibo',
    es: 'Elige tu idioma|Pregúntale a {bot}…|Hola, soy {bot}. {tip}|Pega un enlace de YouTube o enséñame lo que estás creando.|Cuéntame qué vendes o qué gastas y te ayudo a ver cuánto te queda de verdad.|Suelta una pista o dime qué no suena bien.|En línea|Pruébalo ahora|¿Cambiar a {language}?|Ahora no|Ponle precio a mi primera idea|¿A dónde va mi dinero?|¿Puedo dejar mi trabajo?|Escribe un gancho viral|Mejora mi bio|Planea 3 publicaciones|Mejora la mezcla de mi canción|Revisa mi ritmo|Haz que destaque mi voz|Desbloquear otro bot|Instalar|Privacidad|Instala en cualquier dispositivo|Una clave para los 4 dispositivos. Sin tienda de apps.|Instalar aplicación|Este dispositivo|Continuar en el navegador|Cómo instalar|En Safari, toca Compartir y luego Añadir a pantalla de inicio.|En Chrome, toca Instalar aplicación. Si no aparece, mira en el menú ⋮.|En Chrome o Edge, abre el menú del navegador y elige Instalar Pocket Bot.|En Safari, haz clic en Archivo y luego en Añadir al Dock.|Funciona en iPhone, Android, Mac y Windows|Cambiar de bot|Abrir o cerrar el chat de Pocket Bot|Añadir archivo|Añadir carpeta|Tu código de acceso|Está en el correo del recibo',
    fr: 'Choisis ta langue|Demande à {bot}…|Salut, moi c’est {bot}. {tip}|Colle un lien YouTube ou montre-moi ce que tu crées.|Dis-moi ce que tu vends ou dépenses, et je t’aide à voir ce qu’il te reste vraiment.|Dépose un morceau ou dis-moi ce qui sonne mal.|En ligne|Essaie maintenant|Passer en {language} ?|Pas maintenant|Fixe le prix de ma première idée|Où va mon argent ?|Puis-je quitter mon travail ?|Écris une accroche virale|Améliore ma bio|Prépare 3 publications|Améliore le mix de mon morceau|Écoute mon beat|Fais ressortir ma voix|Débloquer un autre bot|Installer|Confidentialité|Installe sur tout appareil|Une clé pour les 4 appareils. Pas besoin de boutique.|Installer l’appli|Cet appareil|Continuer dans le navigateur|Comment installer|Dans Safari, touche Partager puis Sur l’écran d’accueil.|Dans Chrome, touche Installer l’appli. Sinon, regarde dans le menu ⋮.|Dans Chrome ou Edge, ouvre le menu du navigateur et choisis Installer Pocket Bot.|Dans Safari, clique sur Fichier puis Ajouter au Dock.|Compatible avec iPhone, Android, Mac et Windows|Changer de bot|Ouvrir ou fermer le chat Pocket Bot|Ajouter un fichier|Ajouter un dossier|Ton code d’accès|Il est dans l’e-mail du reçu',
    de: 'Wähle deine Sprache|Frag {bot}…|Hey, ich bin {bot}. {tip}|Füge einen YouTube-Link ein oder zeig mir, woran du arbeitest.|Sag mir, was du verkaufst oder ausgibst. Ich zeige dir, was wirklich übrig bleibt.|Lade einen Track hoch oder sag mir, was nicht gut klingt.|Online|Probier’s gleich aus|Zu {language} wechseln?|Jetzt nicht|Finde einen Preis für meine erste Idee|Wohin geht mein Geld?|Kann ich meinen Job kündigen?|Schreib einen viralen Einstieg|Verbessere meine Bio|Plane 3 Posts|Verbessere den Mix meines Songs|Hör dir meinen Beat an|Lass meine Stimme herausstechen|Einen anderen Bot freischalten|Installieren|Datenschutz|Auf jedem Gerät installieren|Ein Schlüssel für alle 4 Geräte. Kein App-Store nötig.|App installieren|Dieses Gerät|Im Browser fortfahren|So geht die Installation|Tippe in Safari auf Teilen und dann auf Zum Home-Bildschirm.|Tippe in Chrome auf App installieren. Schau sonst im Menü ⋮ nach.|Öffne in Chrome oder Edge das Browsermenü und wähle Pocket Bot installieren.|Klicke in Safari auf Ablage und dann auf Zum Dock hinzufügen.|Für iPhone, Android, Mac und Windows|Bot wechseln|Pocket-Bot-Chat öffnen oder schließen|Datei hinzufügen|Ordner hinzufügen|Dein Freischaltcode|Aus deiner Kaufbestätigung per E-Mail',
    it: 'Scegli la lingua|Chiedi a {bot}…|Ciao, sono {bot}. {tip}|Incolla un link di YouTube o fammi vedere cosa stai creando.|Dimmi cosa vendi o quanto spendi e ti aiuto a capire quanto ti resta davvero.|Trascina un brano o dimmi cosa suona male.|Online|Provalo subito|Passare a {language}?|Non ora|Dai un prezzo alla mia prima idea|Dove finiscono i miei soldi?|Posso lasciare il lavoro?|Scrivi un’apertura virale|Migliora la mia bio|Pianifica 3 post|Migliora il mix del mio brano|Ascolta il mio beat|Fai risaltare la mia voce|Sblocca un altro bot|Installa|Privacy|Installa su qualsiasi dispositivo|Una chiave per tutti e 4 i dispositivi. Non serve uno store.|Installa l’app|Questo dispositivo|Continua nel browser|Come installare|In Safari, tocca Condividi, poi Aggiungi alla schermata Home.|In Chrome, tocca Installa l’app. Se non c’è, cerca nel menu ⋮.|In Chrome o Edge, apri il menu del browser e scegli Installa Pocket Bot.|In Safari, fai clic su File, poi su Aggiungi al Dock.|Funziona su iPhone, Android, Mac e Windows|Cambia bot|Apri o chiudi la chat di Pocket Bot|Aggiungi file|Aggiungi cartella|Il tuo codice di accesso|Nell’e-mail della ricevuta',
    ru: 'Выбери язык|Спроси {bot}…|Привет, я {bot}. {tip}|Вставь ссылку YouTube или покажи, что создаёшь.|Расскажи, что продаёшь или на что тратишь, и я помогу понять, сколько денег остаётся.|Добавь трек или скажи, что звучит не так.|В сети|Попробуй прямо сейчас|Переключиться на {language}?|Не сейчас|Оцени мою первую идею|Куда уходят мои деньги?|Могу ли я уйти с работы?|Напиши цепляющее начало|Улучши моё био|Запланируй 3 поста|Улучши микс моей песни|Послушай мой бит|Выдели мой вокал|Открыть другого бота|Установить|Конфиденциальность|Установи на любое устройство|Один ключ для 4 устройств. Магазин приложений не нужен.|Установить приложение|Это устройство|Продолжить в браузере|Как установить|В Safari нажми «Поделиться», затем «На экран Домой».|В Chrome нажми «Установить приложение». Если кнопки нет, посмотри в меню ⋮.|В Chrome или Edge открой меню браузера и выбери «Установить Pocket Bot».|В Safari выбери «Файл», затем «Добавить в Dock».|Работает на iPhone, Android, Mac и Windows|Сменить бота|Открыть или закрыть чат Pocket Bot|Добавить файл|Добавить папку|Твой код доступа|Найди его в письме с чеком',
    uk: 'Обери мову|Запитай у {bot}…|Привіт, я {bot}. {tip}|Встав посилання YouTube або покажи, що створюєш.|Розкажи, що продаєш або на що витрачаєш, і я допоможу зрозуміти, скільки грошей лишається.|Додай трек або скажи, що звучить не так.|У мережі|Спробуй зараз|Перейти на {language}?|Не зараз|Оціни мою першу ідею|Куди йдуть мої гроші?|Чи можу я звільнитися?|Напиши вірусний гачок|Покращ моє біо|Заплануй 3 дописи|Покращ мікс моєї пісні|Послухай мій біт|Виділи мій вокал|Розблокувати іншого бота|Установити|Конфіденційність|Установи на будь-який пристрій|Один ключ для 4 пристроїв. Магазин застосунків не потрібен.|Установити застосунок|Цей пристрій|Продовжити в браузері|Як установити|У Safari натисни «Поділитися», потім «На початковий екран».|У Chrome натисни «Установити застосунок». Якщо кнопки немає, шукай у меню ⋮.|У Chrome або Edge відкрий меню браузера й обери «Установити Pocket Bot».|У Safari обери «Файл», потім «Додати в Dock».|Працює на iPhone, Android, Mac і Windows|Змінити бота|Відкрити чи закрити чат Pocket Bot|Додати файл|Додати папку|Твій код доступу|Він у листі з квитанцією',
    zh: '选择你的语言|问问 {bot}…|嗨，我是 {bot}。{tip}|粘贴 YouTube 链接，或给我看看你的作品。|告诉我你卖什么或花了多少，我帮你看看实际赚了多少。|拖入一首歌，或告诉我哪里听起来不对。|在线|现在就试试|切换到{language}？|暂不切换|给我的第一个点子定价|我的钱花到哪儿了？|我能辞职吗？|写一个吸引人的开头|改改我的简介|规划 3 条帖子|改进我的歌曲混音|听听我的节拍|让我的人声更突出|解锁另一个机器人|安装|隐私|在任意设备上安装|一把密钥可用于 4 台设备，无需应用商店。|安装应用|此设备|在浏览器中继续|安装方法|在 Safari 中点按“分享”，然后点按“添加到主屏幕”。|在 Chrome 中点按“安装应用”。如果没看到，请打开 ⋮ 菜单。|在 Chrome 或 Edge 中打开菜单，选择“安装 Pocket Bot”。|在 Safari 中点击“文件”，然后点击“添加到程序坞”。|支持 iPhone、Android、Mac 和 Windows|切换机器人|打开或关闭 Pocket Bot 聊天|添加文件|添加文件夹|你的解锁码|在收据邮件里',
    hi: 'अपनी भाषा चुनें|{bot} से पूछें…|नमस्ते, मैं {bot} हूँ। {tip}|YouTube का लिंक पेस्ट करें या बताएं कि क्या बना रहे हैं।|बताओ तुम क्या बेचते हो या कितना खर्च करते हो। मैं समझने में मदद करूँगा कि असल में कितना बचता है।|कोई ट्रैक डालें या बताएं कि आवाज़ में क्या ठीक नहीं लग रहा।|ऑनलाइन|अभी आज़माएँ|{language} में बदलें?|अभी नहीं|मेरे पहले आइडिया की कीमत तय करें|मेरे पैसे कहाँ जा रहे हैं?|क्या मैं नौकरी छोड़ सकता हूँ?|एक वायरल शुरुआत लिखें|मेरी बायो सुधारें|3 पोस्ट की योजना बनाएं|मेरे गाने का मिक्स सुधारें|मेरी बीट सुनें|मेरी आवाज़ को उभारें|दूसरा बॉट खोलें|इंस्टॉल करें|गोपनीयता|किसी भी डिवाइस पर इंस्टॉल करें|एक कुंजी 4 डिवाइस पर चलती है। ऐप स्टोर की ज़रूरत नहीं।|ऐप इंस्टॉल करें|यह डिवाइस|ब्राउज़र में जारी रखें|इंस्टॉल कैसे करें|Safari में शेयर पर टैप करें, फिर होम स्क्रीन पर जोड़ें।|Chrome में ऐप इंस्टॉल करें पर टैप करें। न दिखे तो ⋮ मेनू देखें।|Chrome या Edge में मेनू खोलें और Pocket Bot इंस्टॉल करें चुनें।|Safari में फ़ाइल पर क्लिक करें, फिर Dock में जोड़ें चुनें।|iPhone, Android, Mac और Windows पर चलता है|बॉट बदलें|Pocket Bot चैट खोलें या बंद करें|फ़ाइल जोड़ें|फ़ोल्डर जोड़ें|आपका अनलॉक कोड|रसीद वाले ईमेल में मिलेगा',
    ko: '언어를 선택하세요|{bot}에게 물어보세요…|안녕하세요, {bot}이에요. {tip}|YouTube 링크를 붙여 넣거나 만들고 있는 것을 보여 주세요.|무엇을 팔거나 얼마나 쓰는지 알려 주세요. 실제로 얼마가 남는지 같이 알아봐요.|트랙을 올리거나 어떤 소리가 어색한지 알려 주세요.|온라인|지금 바로 해 보기|{language}(으)로 바꿀까요?|지금은 안 함|첫 아이디어에 가격 매기기|내 돈은 어디로 가고 있을까?|직장을 그만둬도 될까?|시선을 끄는 첫 문장 써 줘|내 소개 글을 고쳐 줘|게시물 3개를 계획해 줘|내 노래 믹스를 고쳐 줘|내 비트를 들어 봐 줘|내 보컬을 돋보이게 해 줘|다른 봇 잠금 해제|설치|개인정보 보호|모든 기기에 설치|키 하나로 기기 4대에서 사용해요. 앱 스토어는 필요 없어요.|앱 설치|이 기기|브라우저에서 계속|설치 방법|Safari에서 공유를 누른 다음 홈 화면에 추가를 선택하세요.|Chrome에서 앱 설치를 누르세요. 보이지 않으면 ⋮ 메뉴를 확인하세요.|Chrome 또는 Edge 메뉴에서 Pocket Bot 설치를 선택하세요.|Safari에서 파일을 클릭한 다음 Dock에 추가를 선택하세요.|iPhone, Android, Mac, Windows에서 사용 가능|봇 전환|Pocket Bot 채팅 열기 또는 닫기|파일 추가|폴더 추가|내 잠금 해제 코드|영수증 이메일에서 확인하세요',
    ja: '言語を選んでください|{bot}に聞く…|こんにちは、{bot}です。{tip}|YouTube のリンクを貼るか、作っているものを見せてね。|何を売っているか、いくら使っているか教えてね。実際にいくら残るか一緒に見てみよう。|曲を追加するか、どんな音が気になるか教えてね。|オンライン|今すぐ試す|{language}に切り替えますか？|今はしない|初めてのアイデアに値段をつけて|お金は何に消えてる？|仕事を辞めても大丈夫？|バズる書き出しを作って|プロフィール文を直して|投稿を3つ考えて|曲のミックスを直して|ビートをチェックして|ボーカルを目立たせて|別のボットを使う|インストール|プライバシー|どの端末にもインストール|1つのキーで4台使えます。アプリストアは不要です。|アプリをインストール|この端末|ブラウザーで続ける|インストール方法|Safariで「共有」をタップし、「ホーム画面に追加」を選びます。|Chromeで「アプリをインストール」をタップします。見つからない場合は⋮メニューを確認してください。|ChromeかEdgeのメニューから「Pocket Botをインストール」を選びます。|Safariで「ファイル」をクリックし、「Dockに追加」を選びます。|iPhone、Android、Mac、Windowsに対応|ボットの切り替え|Pocket Botのチャットを開く・閉じる|ファイルを追加|フォルダーを追加|あなたのロック解除コード|領収書メールにあります',
  };
  const keys = en.split('|');
  const copy = Object.fromEntries(Object.entries(rows).map(([locale, row]) => [
    locale, Object.fromEntries(row.split('|').map((value, index) => [keys[index], value])),
  ]));
  const extraKeys = ['Marketing & content', 'Pocket CFO & business ops', 'Music & audio', 'Cancel',
    'This key belongs to a different Pocket Bot edition.',
    'We couldn’t identify this key’s edition. Check the edition on your Gumroad receipt.'];
  const extra = {
    pt: 'Marketing e conteúdo|Finanças e negócios|Música e áudio|Cancelar|Esta chave é de outra edição do Pocket Bot.|Não encontramos a edição desta chave. Confira o recibo do Gumroad.',
    'pt-PT': 'Marketing e conteúdos|Finanças e negócios|Música e áudio|Cancelar|Esta chave é de outra edição do Pocket Bot.|Não encontrámos a edição desta chave. Confirma no recibo do Gumroad.',
    es: 'Marketing y contenido|Finanzas y negocios|Música y audio|Cancelar|Esta clave pertenece a otra edición de Pocket Bot.|No encontramos la edición de esta clave. Revisa el recibo de Gumroad.',
    fr: 'Marketing et contenu|Finance et gestion|Musique et audio|Annuler|Cette clé correspond à une autre édition de Pocket Bot.|Édition de la clé inconnue. Vérifie ton reçu Gumroad.',
    de: 'Marketing und Inhalte|Finanzen und Geschäft|Musik und Audio|Abbrechen|Dieser Schlüssel gehört zu einer anderen Pocket-Bot-Edition.|Wir konnten die Edition des Schlüssels nicht ermitteln. Sieh auf deinem Gumroad-Beleg nach.',
    it: 'Marketing e contenuti|Finanza e gestione|Musica e audio|Annulla|Questa chiave appartiene a un’altra edizione di Pocket Bot.|Non abbiamo trovato l’edizione della chiave. Controlla la ricevuta Gumroad.',
    ru: 'Маркетинг и контент|Финансы и бизнес|Музыка и звук|Отмена|Этот ключ для другой версии Pocket Bot.|Не удалось определить версию ключа. Проверь чек Gumroad.',
    uk: 'Маркетинг і контент|Фінанси й бізнес|Музика та звук|Скасувати|Цей ключ від іншої версії Pocket Bot.|Не вдалося визначити версію ключа. Перевір квитанцію Gumroad.',
    zh: '营销与内容|财务与运营|音乐与音频|取消|这个密钥属于另一个 Pocket Bot 版本。|无法识别密钥对应的版本，请查看 Gumroad 收据。',
    hi: 'मार्केटिंग और कंटेंट|पैसे और बिज़नेस|संगीत और ऑडियो|रद्द करें|यह कुंजी Pocket Bot के किसी और संस्करण की है।|कुंजी का संस्करण पता नहीं चला। अपनी Gumroad रसीद देखें।',
    ko: '마케팅과 콘텐츠|재무와 사업 운영|음악과 오디오|취소|이 키는 다른 Pocket Bot 에디션용이에요.|키의 에디션을 확인하지 못했어요. Gumroad 영수증을 확인해 주세요.',
    ja: 'マーケティングとコンテンツ|財務と事業運営|音楽と音声|キャンセル|このキーは別の Pocket Bot エディションのものです。|キーのエディションを確認できませんでした。Gumroadの領収書を確認してください。',
  };
  for (const [locale, row] of Object.entries(extra)) {
    row.split('|').forEach((value, index) => { copy[locale][extraKeys[index]] = value; });
  }
  const everydayCopy = {
    en: "Sound effects|Share a song and I’ll take a look.|Share a spreadsheet with your sales or costs and I’ll take a look.|I couldn’t read the numbers in {name}. Try a sales list or spending spreadsheet.",
    pt: "Efeitos sonoros|Envie uma música e eu dou uma olhada.|Envie uma planilha de vendas ou gastos e eu dou uma olhada.|Não consegui ler os números de {name}. Tente enviar uma lista de vendas ou uma planilha de gastos.",
    'pt-PT': "Efeitos sonoros|Envia uma música e eu dou uma vista de olhos.|Envia uma folha de cálculo com as vendas ou despesas e eu dou uma vista de olhos.|Não consegui ler os números de {name}. Experimenta uma lista de vendas ou uma folha de despesas.",
    es: "Efectos de sonido|Comparte una canción y le echo un vistazo.|Comparte una hoja con tus ventas o gastos y le echo un vistazo.|No pude leer los números de {name}. Prueba con una lista de ventas o una hoja de gastos.",
    fr: "Effets sonores|Partage un morceau et j’y jette un œil.|Partage un tableau de tes ventes ou dépenses et j’y jette un œil.|Je n’ai pas pu lire les chiffres dans {name}. Essaie une liste de ventes ou un tableau de dépenses.",
    de: "Soundeffekte|Teile einen Song, dann höre ich rein.|Teile eine Tabelle mit deinen Verkäufen oder Ausgaben, dann schaue ich sie mir an.|Ich konnte die Zahlen in {name} nicht lesen. Versuch es mit einer Verkaufs- oder Ausgabenliste.",
    it: "Effetti sonori|Mandami un brano e gli do un ascolto.|Mandami un foglio con le vendite o le spese e gli do un’occhiata.|Non ho letto i numeri in {name}. Prova con una lista di vendite o un foglio delle spese.",
    ru: "Звуковые эффекты|Пришли песню, и я её послушаю.|Пришли таблицу с продажами или расходами, и я посмотрю.|Не удалось прочитать числа в {name}. Попробуй отправить список продаж или таблицу расходов.",
    uk: "Звукові ефекти|Поділися піснею, і я її послухаю.|Надішли таблицю з продажами або витратами, і я подивлюся.|Не вдалося прочитати числа в {name}. Спробуй надіслати список продажів або таблицю витрат.",
    zh: "音效|发一首歌给我，我来听听。|发一份销售或开支表给我，我来看看。|我没能读出 {name} 里的数字。试试发一份销售清单或开支表。",
    hi: "ध्वनि प्रभाव|गाना भेजो, मैं सुनकर देखता हूँ।|बिक्री या खर्च की तालिका भेजो, मैं देखता हूँ।|मैं {name} के आँकड़े नहीं पढ़ पाया। बिक्री की सूची या खर्च की तालिका भेजकर देखो।",
    ko: "효과음|노래를 보내 주시면 들어볼게요.|판매나 지출을 정리한 표를 보내 주세요.|{name}의 숫자를 읽지 못했어요. 판매 목록이나 지출표를 보내 주세요.",
    ja: "効果音|曲を送ってくれたら聴いてみるね。|売上や出費の表を送ってくれたら見てみるね。|{name} の数字を読み取れなかったよ。売上リストや出費の表を送ってみてね。",
  };
  const greetingCopy = {
    en: 'Hey, I’m {bot}. How are you doing?',
    'en-GB': 'Hey, I’m {bot}. How are you doing?',
    pt: 'Oi, eu sou o {bot}. Como você está?',
    'pt-PT': 'Olá, sou o {bot}. Como estás?',
    es: 'Hola, soy {bot}. ¿Cómo estás?',
    fr: 'Salut, moi c’est {bot}. Comment tu vas ?',
    de: 'Hey, ich bin {bot}. Wie geht es dir?',
    it: 'Ciao, sono {bot}. Come stai?',
    ru: 'Привет, я {bot}. Как ты?',
    uk: 'Привіт, я {bot}. Як ти?',
    zh: '嗨，我是 {bot}。你好吗？',
    hi: 'हैलो, मैं {bot} हूँ। तुम कैसे हो?',
    ko: '안녕, 나는 {bot}야. 어떻게 지내?',
    ja: 'こんにちは、{bot}です。元気にしてる？',
  };
  for (const [locale, text] of Object.entries(greetingCopy)) {
    copy[locale]['Hey, I’m {bot}. How are you doing?'] = text;
  }
  const installDoneCopy = {
    en: 'Installed! Open {bot} from your home screen, or continue below.',
    'en-GB': 'Installed! Open {bot} from your home screen, or continue below.',
    pt: 'Instalado! Abra o {bot} na sua tela inicial, ou continue abaixo.',
    'pt-PT': 'Instalado! Abre o {bot} no teu ecrã principal, ou continua abaixo.',
    es: '¡Instalado! Abre {bot} desde tu pantalla de inicio, o continúa abajo.',
    fr: 'Installé ! Ouvre {bot} depuis ton écran d’accueil, ou continue ci-dessous.',
    de: 'Installiert! Öffne {bot} auf deinem Startbildschirm oder mach hier unten weiter.',
    it: 'Installato! Apri {bot} dalla tua schermata home, oppure continua qui sotto.',
    ru: 'Установлено! Открой {bot} с домашнего экрана или продолжи ниже.',
    uk: 'Встановлено! Відкрий {bot} з головного екрана або продовжи нижче.',
    zh: '安装好了！从主屏幕打开 {bot}，或在下面继续。',
    hi: 'इंस्टॉल हो गया! होम स्क्रीन से {bot} खोलो, या नीचे जारी रखो।',
    ko: '설치 완료! 홈 화면에서 {bot}을 열거나 아래에서 계속하세요.',
    ja: 'インストール完了！ホーム画面から {bot} を開くか、このまま下で続けてね。',
  };
  for (const [locale, text] of Object.entries(installDoneCopy)) {
    copy[locale]['Installed! Open {bot} from your home screen, or continue below.'] = text;
  }
  const nudgeCopy = {
    en: 'Put {bot} on your home screen so you don’t lose me|Add icon|Added! Open {bot} from your home screen|Download Windows app',
    'en-GB': 'Put {bot} on your home screen so you don’t lose me|Add icon|Added! Open {bot} from your home screen|Download Windows app',
    pt: 'Coloque o {bot} na sua tela inicial para não me perder|Adicionar ícone|Adicionado! Abra o {bot} na sua tela inicial|Baixar app para Windows',
    'pt-PT': 'Põe o {bot} no teu ecrã principal para não me perderes|Adicionar ícone|Adicionado! Abre o {bot} no teu ecrã principal|Descarregar app para Windows',
    es: 'Pon a {bot} en tu pantalla de inicio para no perderme|Añadir icono|¡Añadido! Abre {bot} desde tu pantalla de inicio|Descargar app para Windows',
    fr: 'Mets {bot} sur ton écran d’accueil pour ne pas me perdre|Ajouter l’icône|Ajouté ! Ouvre {bot} depuis ton écran d’accueil|Télécharger l’app Windows',
    de: 'Hol {bot} auf deinen Startbildschirm, damit du mich nicht verlierst|Symbol hinzufügen|Hinzugefügt! Öffne {bot} auf deinem Startbildschirm|Windows-App herunterladen',
    it: 'Metti {bot} sulla tua schermata home così non mi perdi|Aggiungi icona|Aggiunto! Apri {bot} dalla schermata home|Scarica l’app per Windows',
    ru: 'Добавь {bot} на домашний экран, чтобы не потерять меня|Добавить значок|Добавлено! Открой {bot} с домашнего экрана|Скачать приложение для Windows',
    uk: 'Додай {bot} на головний екран, щоб не втратити мене|Додати іконку|Додано! Відкрий {bot} з головного екрана|Завантажити застосунок для Windows',
    zh: '把 {bot} 放到主屏幕，就不会找不到我|添加图标|已添加！从主屏幕打开 {bot}|下载 Windows 应用',
    hi: '{bot} को होम स्क्रीन पर रखो ताकि मैं खो न जाऊँ|आइकन जोड़ो|जुड़ गया! होम स्क्रीन से {bot} खोलो|Windows ऐप डाउनलोड करें',
    ko: '홈 화면에 {bot}을 두면 나를 잃어버리지 않아요|아이콘 추가|추가됐어요! 홈 화면에서 {bot}을 여세요|Windows 앱 다운로드',
    ja: '{bot} をホーム画面に置いて、迷子にしないでね|アイコンを追加|追加できたよ！ホーム画面から {bot} を開いてね|Windows アプリをダウンロード',
  };
  const nudgeKeys = nudgeCopy.en.split('|');
  for (const [locale, row] of Object.entries(nudgeCopy)) {
    row.split('|').forEach((value, index) => { copy[locale][nudgeKeys[index]] = value; });
  }
  const everydayKeys = everydayCopy.en.split('|');
  for (const [locale, row] of Object.entries(everydayCopy)) {
    row.split('|').forEach((value, index) => { copy[locale][everydayKeys[index]] = value; });
  }
  const businessCopy = {
    "en": "About my business|Saved on this device|Save|Saved|Close|Could not save on this device|Tell Arnold what you sell, your currency, or how you like answers|Tell Carlos about your brand, audience, or vibe|Tell Alan what you make, which music app you use, or how you want to sound",
    "pt": "Sobre meu negócio|Salvo neste dispositivo|Salvar|Salvo|Fechar|Não foi possível salvar neste dispositivo|Conte ao Arnold o que vende, sua moeda ou como prefere as respostas|Conte ao Carlos sobre sua marca, público ou estilo|Conte ao Alan o que cria, qual app de música usa ou como quer soar",
    "pt-PT": "Sobre o meu negócio|Guardado neste dispositivo|Guardar|Guardado|Fechar|Não foi possível guardar neste dispositivo|Conta ao Arnold o que vendes, a tua moeda ou como preferes as respostas|Conta ao Carlos sobre a tua marca, público ou estilo|Conta ao Alan o que crias, que aplicação de música usas ou como queres soar",
    "es": "Sobre mi negocio|Guardado en este dispositivo|Guardar|Guardado|Cerrar|No se pudo guardar en este dispositivo|Cuéntale a Arnold qué vendes, tu moneda o cómo prefieres las respuestas|Cuéntale a Carlos sobre tu marca, tu público o tu estilo|Cuéntale a Alan qué haces, qué app de música usas o cómo quieres sonar",
    "fr": "À propos de mon activité|Enregistré sur cet appareil|Enregistrer|Enregistré|Fermer|Impossible d’enregistrer sur cet appareil|Dis à Arnold ce que tu vends, ta devise ou comment tu veux qu’il réponde|Parle à Carlos de ta marque, ton public ou ton style|Dis à Alan ce que tu crées, quelle appli musicale tu utilises ou le son que tu veux",
    "de": "Über mein Geschäft|Auf diesem Gerät gespeichert|Speichern|Gespeichert|Schließen|Speichern auf diesem Gerät nicht möglich|Sag Arnold, was du verkaufst, welche Währung du nutzt oder wie du Antworten magst|Erzähl Carlos von deiner Marke, deinem Publikum oder deinem Stil|Sag Alan, was du machst, welche Musik-App du nutzt oder wie es klingen soll",
    "it": "La mia attività|Salvato su questo dispositivo|Salva|Salvato|Chiudi|Impossibile salvare su questo dispositivo|Di’ ad Arnold cosa vendi, che valuta usi o come preferisci le risposte|Parla a Carlos del tuo marchio, del tuo pubblico o del tuo stile|Di’ ad Alan cosa crei, quale app musicale usi o che suono cerchi",
    "ru": "О моём бизнесе|Сохранено на этом устройстве|Сохранить|Сохранено|Закрыть|Не удалось сохранить на этом устройстве|Расскажи Арнольду, что продаёшь, какую валюту используешь или как лучше отвечать|Расскажи Карлосу о бренде, аудитории или стиле|Расскажи Алану, что создаёшь, где пишешь музыку или как хочешь звучать",
    "uk": "Про мій бізнес|Збережено на цьому пристрої|Зберегти|Збережено|Закрити|Не вдалося зберегти на цьому пристрої|Розкажи Арнольду, що продаєш, яку валюту використовуєш або як краще відповідати|Розкажи Карлосу про свій бренд, аудиторію або стиль|Розкажи Алану, що створюєш, де пишеш музику або як хочеш звучати",
    "zh": "关于我的生意|已保存在此设备|保存|已保存|关闭|无法保存在此设备|告诉 Arnold 你卖什么、用哪种货币，或喜欢怎样的回答|告诉 Carlos 你的品牌、受众或风格|告诉 Alan 你做什么音乐、用哪个音乐软件，或想要什么声音",
    "hi": "मेरे कारोबार के बारे में|इस डिवाइस पर सेव है|सेव करें|सेव हो गया|बंद करें|इस डिवाइस पर सेव नहीं हो पाया|Arnold को बताओ तुम क्या बेचते हो, कौन-सी मुद्रा इस्तेमाल करते हो या जवाब कैसे पसंद हैं|Carlos को अपने ब्रैंड, दर्शकों या अंदाज़ के बारे में बताओ|Alan को बताओ तुम क्या बनाते हो, कौन-सा म्यूज़िक ऐप इस्तेमाल करते हो या कैसी आवाज़ चाहते हो",
    "ko": "내 사업 소개|이 기기에 저장됨|저장|저장했어요|닫기|이 기기에 저장하지 못했어요|Arnold에게 판매하는 것, 쓰는 통화 또는 좋아하는 답변 방식을 알려 주세요|Carlos에게 브랜드, 고객 또는 원하는 분위기를 알려 주세요|Alan에게 만드는 음악, 쓰는 앱 또는 원하는 소리를 알려 주세요",
    "ja": "自分のビジネスについて|この端末に保存|保存|保存したよ|閉じる|この端末に保存できませんでした|Arnold に売っているもの、使う通貨、好みの答え方を教えてね|Carlos にブランド、届けたい相手、好みの雰囲気を教えてね|Alan に作っている音楽、使うアプリ、目指す音を教えてね",
  };
  const businessKeys = businessCopy.en.split('|');
  for (const [locale, labels] of Object.entries(businessCopy)) {
    labels.split('|').forEach((label, index) => { copy[locale][businessKeys[index]] = label; });
  }
  for (const label of businessKeys) copy['en-GB'][label] = label;
  const purchaseCopy = {
    en: 'Open {bot}|You got {bot}! Let’s get you settled in.|Paste code|Already bought? Find your bot|Open your receipt email, then copy the code for your bot. Check spam if you don’t see it.|Add to Home Screen|Add to Dock|The Windows installer isn’t available here yet. Your bot opens right in this browser.|The Windows installer isn’t available here yet. Open Pocket Bot right in this browser.|In Safari, tap Share.|Tap Add to Home Screen.|In Safari, click File.|Click Add to Dock.',
    pt: 'Abrir {bot}|Você tem o {bot}! Bora começar.|Colar código|Já comprou? Encontre seu bot|Abra o e-mail do recibo e copie o código do bot. Se não achar, veja o spam.|Adicionar à Tela de Início|Adicionar ao Dock|O instalador para Windows ainda não está disponível. Seu bot abre direto neste navegador.|O instalador para Windows ainda não está disponível. Abra seu bot direto neste navegador.|No Safari, toque em Compartilhar.|Toque em Adicionar à Tela de Início.|No Safari, clique em Arquivo.|Clique em Adicionar ao Dock.',
    'pt-PT': 'Abrir {bot}|Já tens o {bot}! Vamos começar.|Colar código|Já compraste? Encontra o teu bot|Abre o e-mail do recibo e copia o código do bot. Se não o encontrares, vê o spam.|Adicionar ao Ecrã principal|Adicionar à Dock|O instalador para Windows ainda não está disponível. O teu bot abre neste navegador.|O instalador para Windows ainda não está disponível. Abre o teu bot neste navegador.|No Safari, toca em Partilhar.|Toca em Adicionar ao Ecrã principal.|No Safari, clica em Ficheiro.|Clica em Adicionar à Dock.',
    es: 'Abrir {bot}|¡Ya tienes a {bot}! Empecemos.|Pegar código|¿Ya compraste? Encuentra tu bot|Abre el correo del recibo y copia el código de tu bot. Si no lo ves, revisa el correo no deseado.|Añadir a pantalla de inicio|Añadir al Dock|El instalador para Windows aún no está disponible. Tu bot se abre en este navegador.|El instalador para Windows aún no está disponible. Abre tu bot en este navegador.|En Safari, toca Compartir.|Toca Añadir a pantalla de inicio.|En Safari, haz clic en Archivo.|Haz clic en Añadir al Dock.',
    fr: 'Ouvrir {bot}|Tu as {bot} ! C’est parti.|Coller le code|Déjà acheté ? Retrouve ton bot|Ouvre le reçu par e-mail et copie le code de ton bot. Vérifie les indésirables si besoin.|Sur l’écran d’accueil|Ajouter au Dock',
    de: '{bot} öffnen|Du hast {bot}! Los geht’s.|Code einfügen|Schon gekauft? Finde deinen Bot|Öffne die E-Mail mit deinem Beleg und kopiere den Code. Schau bei Bedarf im Spam nach.|Zum Home-Bildschirm|Zum Dock hinzufügen',
    it: 'Apri {bot}|Hai {bot}! Cominciamo.|Incolla il codice|Già acquistato? Trova il tuo bot|Apri l’email della ricevuta e copia il codice del bot. Se non la trovi, controlla lo spam.|Aggiungi alla schermata Home|Aggiungi al Dock',
    ru: 'Открыть {bot}|У тебя есть {bot}! Начнём.|Вставить код|Уже купили? Найдите своего бота|Открой письмо с чеком и скопируй код. Если письма нет, проверь спам.|На экран «Домой»|Добавить в Dock',
    uk: 'Відкрити {bot}|У тебе є {bot}! Почнімо.|Вставити код|Уже придбали? Знайдіть свого бота|Відкрий лист із квитанцією та скопіюй код. Якщо листа немає, перевір спам.|На початковий екран|Додати до Dock',
    zh: '打开 {bot}|你已拥有 {bot}！开始吧。|粘贴解锁码|买过了？找找你的机器人|打开收据邮件，复制解锁码。如果没看到，查一下垃圾邮件。|添加到主屏幕|添加到程序坞',
    hi: '{bot} खोलें|आपको {bot} मिल गया! चलिए शुरू करें।|कोड पेस्ट करें|पहले खरीद लिया? अपना बॉट खोजें|रसीद वाला ईमेल खोलकर कोड कॉपी करें। ईमेल न मिले तो स्पैम देखें।|होम स्क्रीन में जोड़ें|Dock में जोड़ें',
    ko: '{bot} 열기|{bot}을 만났어요! 시작해 볼까요?|코드 붙여넣기|이미 구매했나요? 내 봇 찾기|영수증 메일을 열어 코드를 복사하세요. 보이지 않으면 스팸함을 확인하세요.|홈 화면에 추가|Dock에 추가',
    ja: '{bot} を開く|{bot} がやってきました！さあ始めましょう。|コードを貼り付け|購入済み？ボットを見つける|領収書メールを開いてコードをコピー。見つからなければ迷惑メールも確認してください。|ホーム画面に追加|Dockに追加',
  };
  const purchaseKeys = purchaseCopy.en.split('|');
  const windowsWarning = 'Only for an official Pocket Bot installer you already have: if Windows asks, click More info → Run anyway.';
  const windowsWarnings = {
    pt: 'Só para um instalador oficial do Pocket Bot que você já baixou: se o Windows perguntar, clique em Mais informações → Executar assim mesmo.',
    'pt-PT': 'Só para um instalador oficial do Pocket Bot que já tenhas descarregado: se o Windows perguntar, clica em Mais informações → Executar mesmo assim.',
    es: 'Solo para un instalador oficial de Pocket Bot que ya tengas: si Windows te pregunta, pulsa Más información → Ejecutar de todas formas.',
    fr: 'Seulement si tu as déjà le programme d’installation officiel de Pocket Bot : si Windows te le demande, clique sur Informations complémentaires → Exécuter quand même.',
    de: 'Nur für das offizielle Pocket Bot-Installationsprogramm, das du schon hast: Wenn Windows nachfragt, klicke auf Weitere Informationen → Trotzdem ausführen.',
    it: 'Solo se hai già il programma di installazione ufficiale di Pocket Bot: se Windows lo chiede, fai clic su Ulteriori informazioni → Esegui comunque.',
    ru: 'Только для официального установщика Pocket Bot, который у тебя уже есть: если Windows спросит, нажми Подробнее → Выполнить в любом случае.',
    uk: 'Лише для офіційного інсталятора Pocket Bot, який у тебе вже є: якщо Windows запитає, натисни Докладніше → Виконати в будь-якому разі.',
    zh: '仅适用于你已有的 Pocket Bot 官方安装包：如果 Windows 提示，请点击“更多信息”→“仍要运行”。',
    hi: 'सिर्फ़ उस आधिकारिक Pocket Bot इंस्टॉलर के लिए जो आपके पास पहले से है: अगर Windows पूछे, तो अधिक जानकारी → फिर भी चलाएँ पर क्लिक करें।',
    ko: '이미 받은 공식 Pocket Bot 설치 파일에만 해당해요. Windows가 확인을 요청하면 추가 정보 → 실행을 누르세요.',
    ja: 'すでに持っている公式 Pocket Bot インストーラーに限り、Windows に確認されたら「詳細情報」→「実行」をクリックしてください。',
  };
  for (const locale of Object.keys(names)) copy[locale][windowsWarning] = windowsWarnings[locale] || windowsWarning;
  for (const [locale, labels] of Object.entries({...purchaseCopy, 'en-GB': purchaseCopy.en})) {
    labels.split('|').forEach((label, index) => { copy[locale][purchaseKeys[index]] = label; });
  }
  Object.assign(copy.it, {
    Offline: 'Non in linea',
  });

  function normalize(value) {
    if (typeof value !== 'string') return;
    try {
      const [locale] = Intl.getCanonicalLocales(value);
      if (Object.hasOwn(names, locale)) return locale;
      const base = locale.split('-')[0];
      if (Object.hasOwn(names, base)) return base;
    } catch {}
  }

  function saved(storage) {
    try { return normalize(storage.getItem(key)); } catch {}
  }

  function remember(storage, locale) {
    if (!Object.hasOwn(names, locale)) return;
    try { storage.setItem(key, locale); } catch {}
  }

  function translate(locale, label) {
    return Object.hasOwn(copy[locale] || {}, label) ? copy[locale][label] : undefined;
  }

  function format(locale, label, values) {
    return (translate(locale, label) || label).replace(/\{(\w+)\}/g, (token, name) => values[name] ?? token);
  }

  function detect(message) {
    const text = message.toLowerCase().replace(/https?:\/\/\S+/g, '');
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
    if (/\p{Script=Hangul}/u.test(text)) return 'ko';
    if (/\p{Script=Han}/u.test(text)) return 'zh';
    if (/\p{Script=Devanagari}/u.test(text)) return 'hi';
    if (/\p{Script=Cyrillic}/u.test(text)) {
      if (/[іїєґ]/u.test(text)) return 'uk';
      if (/[ыэъё]/u.test(text) || /(?:^|\s)(?:привет|спасибо|помоги|можешь)(?=\s|[!,.?]|$)/u.test(text)) return 'ru';
      return;
    }
    const words = text.match(/\p{L}+/gu) || [];
    const signals = {
      en: 'the you your could would should what with where please how can want help is money thanks',
      pt: 'você vocês não obrigado obrigada meu minha posso preciso faça faça quero onde dinheiro ajuda ajude deixe está quero por favor',
      es: 'puedes puedo quieres quiero gracias dónde está dinero una para ayúdame cómo necesito haz escribe tengo qué los mi',
      fr: 'bonjour merci vous voudrais pourriez peux peux-tu comment avec dans une les des aide mon où est',
      de: 'hallo danke kannst können möchte bitte wie mein meine und nicht der und das mir ich hilfe',
      it: 'ciao grazie posso puoi vorrei voglio come cosa dove sono soldi mia mio aiuto scrivi nella della gli che',
    };
    const ranked = Object.entries(signals).map(([locale, terms]) => {
      const tokens = new Set(terms.split(' '));
      return [locale, [...new Set(words)].filter(word => tokens.has(word)).length + (locale === 'es' && /[¿¡]/.test(text) ? 2 : 0)];
    }).sort((a, b) => b[1] - a[1]);
    if (ranked[0][1] >= 2 && ranked[0][1] > ranked[1][1]) return ranked[0][0];
  }

  const prompts = {
    arnold: keys.slice(10, 13),
    carlos: keys.slice(13, 16),
    alan: keys.slice(16, 19),
  };

  return {names, key, normalize, saved, remember, translate, format, detect, prompts};
})();

if (typeof module !== 'undefined') module.exports = pocketLanguage;
