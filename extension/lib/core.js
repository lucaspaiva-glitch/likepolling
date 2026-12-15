// Creators + shared helpers: language, number formatting, YouTube page detection.
// Loaded by the content script, popup, welcome page and node tests.
(function (root) {
  'use strict';
  const LANGS = ['en', 'pt', 'pt-PT', 'es', 'de', 'ru', 'uk', 'ko', 'ja'];
  const LOCALE = { en: 'en-US', pt: 'pt-BR', 'pt-PT': 'pt-PT', es: 'es', de: 'de-DE', ru: 'ru-RU', uk: 'uk-UA', ko: 'ko-KR', ja: 'ja-JP' };

  // English -> [pt, es, de, ru, uk, ko, ja]. pt-PT uses pt plus PT_PT.
  const S = {
    creators: ['Creators', 'Creators', 'Creators', 'Авторы', 'Автори', '크리에이터', 'クリエイター'],
    views30: ['Visualizações nos últimos 30 dias', 'Vistas en los últimos 30 días', 'Aufrufe der letzten 30 Tage', 'Просмотры за 30 дней', 'Перегляди за 30 днів', '최근 30일 조회수', '直近30日の再生回数'],
    subs: ['Inscritos', 'Suscriptores', 'Abonnenten', 'Подписчики', 'Підписники', '구독자', '登録者'],
    subs_sub: ['pessoas inscritas', 'personas suscritas', 'Personen haben abonniert', 'человек подписаны', 'людей підписані', '명이 구독 중', '人が登録'],
    earn: ['Ganhos estimados', 'Ganancias estimadas', 'Geschätzte Einnahmen', 'Оценка дохода', 'Оцінка доходу', '예상 수익', '推定収益'],
    earn_sub: ['por mês, com anúncios', 'al mes, por anuncios', 'pro Monat, durch Werbung', 'в месяц, с рекламы', 'на місяць, з реклами', '월간, 광고 수익', '月あたり・広告収入'],
    avg: ['Média de visualizações', 'Vistas promedio', 'Ø Aufrufe', 'Средние просмотры', 'Середні перегляди', '평균 조회수', '平均再生回数'],
    avg_sub: ['por vídeo', 'por video', 'pro Video', 'на видео', 'на відео', '영상당', '動画あたり'],
    comments: ['Comentários', 'Comentarios', 'Kommentare', 'Комментарии', 'Коментарі', '댓글', 'コメント'],
    last30: ['últimos 30 dias', 'últimos 30 días', 'letzte 30 Tage', 'за 30 дней', 'за 30 днів', '최근 30일', '直近30日'],
    graph: ['Visualizações por vídeo', 'Vistas por video', 'Aufrufe pro Video', 'Просмотры по видео', 'Перегляди за відео', '영상별 조회수', '動画ごとの再生回数'],
    long: ['Vídeos longos', 'Videos largos', 'Lange Videos', 'Длинные видео', 'Довгі відео', '긴 영상', '長尺動画'],
    shorts: ['Formato Shorts (≤3 min)', 'Formato Shorts (≤3 min)', 'Shorts-Länge (≤3 Min.)', 'Формат Shorts (≤3 мин)', 'Формат Shorts (≤3 хв)', 'Shorts 길이 (3분 이하)', 'ショート尺（3分以内）'],
    tap_dot: ['Toque num ponto para ver o vídeo', 'Toca un punto para ver el video', 'Tippe auf einen Punkt, um das Video zu sehen', 'Нажмите на точку, чтобы увидеть видео', 'Натисніть на точку, щоб побачити відео', '점을 눌러 영상을 확인하세요', '点をタップすると動画を表示'],
    top: ['Vídeos mais vistos', 'Videos más vistos', 'Meistgesehene Videos', 'Самые просматриваемые', 'Найпопулярніші відео', '인기 영상', '人気の動画'],
    report: ['Relatório completo', 'Informe completo', 'Vollständiger Bericht', 'Полный отчёт', 'Повний звіт', '전체 리포트', '詳細レポート'],
    updated: ['Atualizado {t}', 'Actualizado {t}', 'Aktualisiert {t}', 'Обновлено {t}', 'Оновлено {t}', '{t} 업데이트', '{t}に更新'],
    nodata: ['Ainda não temos dados deste canal', 'Aún no tenemos datos de este canal', 'Für diesen Kanal gibt es noch keine Daten', 'По этому каналу пока нет данных', 'Для цього каналу ще немає даних', '아직 이 채널의 데이터가 없습니다', 'このチャンネルのデータはまだありません'],
    load_now: ['Carregar agora', 'Cargar ahora', 'Jetzt laden', 'Загрузить', 'Завантажити', '지금 불러오기', '今すぐ読み込む'],
    refreshing: ['Buscando os números mais recentes…', 'Buscando los números más recientes…', 'Neueste Zahlen werden geladen…', 'Получаем свежие данные…', 'Отримуємо свіжі дані…', '최신 수치를 가져오는 중…', '最新の数値を取得中…'],
    offline: ['Não foi possível conectar ao Like Polling.', 'No se pudo conectar con Like Polling.', 'Like Polling ist nicht erreichbar.', 'Не удалось подключиться к Like Polling.', 'Не вдалося підключитися до Like Polling.', 'Like Polling에 연결할 수 없습니다.', 'Like Pollingに接続できません。'],
    retry: ['Tentar de novo', 'Reintentar', 'Erneut versuchen', 'Повторить', 'Повторити', '다시 시도', '再試行'],
    saved: ['Dados salvos', 'Datos guardados', 'Gespeicherte Daten', 'Сохранённые данные', 'Збережені дані', '저장된 데이터', '保存データ'],
    in_countries: ['em {n} de {t} países', 'en {n} de {t} países', 'in {n} von {t} Ländern', 'в {n} из {t} стран', 'у {n} з {t} країн', '{t}개국 중 {n}개국', '{t}か国中{n}か国'],
    views: ['visualizações', 'vistas', 'Aufrufe', 'просмотров', 'переглядів', '조회수', '回'],
    open_channel: ['Abra um canal ou vídeo do YouTube para ver as estatísticas aqui.', 'Abre un canal o video de YouTube para ver sus estadísticas aquí.', 'Öffne einen YouTube-Kanal oder ein Video, um hier die Statistiken zu sehen.', 'Откройте канал или видео на YouTube, чтобы увидеть статистику.', 'Відкрийте канал або відео на YouTube, щоб побачити статистику.', 'YouTube 채널이나 영상을 열면 여기에 통계가 표시됩니다.', 'YouTubeのチャンネルか動画を開くと、ここに統計が表示されます。'],
    collapse_panel: ['Recolher Creators +', 'Contraer Creators +', 'Creators + einklappen', 'Свернуть Creators +', 'Згорнути Creators +', 'Creators + 접기', 'Creators + を折りたたむ'],
    open_panel: ['Abrir Creators +', 'Abrir Creators +', 'Creators + öffnen', 'Открыть Creators +', 'Відкрити Creators +', 'Creators + 열기', 'Creators + を開く'],
    full: ['Tela cheia', 'Pantalla completa', 'Vollbild', 'Во весь экран', 'На весь екран', '전체 화면', '全画面'],
    exit_full: ['Sair da tela cheia', 'Salir de pantalla completa', 'Vollbild beenden', 'Выйти из полноэкранного режима', 'Вийти з повноекранного режиму', '전체 화면 종료', '全画面を終了'],
    show_on_page: ['Mostrar nesta página', 'Mostrar en esta página', 'Auf dieser Seite zeigen', 'Показать на странице', 'Показати на сторінці', '이 페이지에 표시', 'このページに表示'],
    show_pill: ['Mostrar o botão flutuante no YouTube', 'Mostrar el botón flotante en YouTube', 'Schwebende Schaltfläche auf YouTube zeigen', 'Показывать плавающую кнопку на YouTube', 'Показувати плаваючу кнопку на YouTube', 'YouTube에 플로팅 버튼 표시', 'YouTubeにフローティングボタンを表示'],
    w_try: ['Experimente no canal do MrBeast', 'Pruébalo en el canal de MrBeast', 'Probiere es auf dem Kanal von MrBeast aus', 'Попробуйте на канале MrBeast', 'Спробуйте на каналі MrBeast', 'MrBeast 채널에서 사용해 보기', 'MrBeast のチャンネルで試す'],
    language: ['Idioma', 'Idioma', 'Sprache', 'Язык', 'Мова', '언어', '言語'],
    w_change: ['Você pode mudar o idioma nas configurações do Creators +.', 'Puedes cambiar el idioma en los ajustes de Creators +.', 'Du kannst die Sprache in den Einstellungen von Creators + ändern.', 'Язык можно изменить в настройках Creators +.', 'Мову можна змінити в налаштуваннях Creators +.', 'Creators + 설정에서 언어를 바꿀 수 있습니다.', 'Creators + の設定から言語を変更できます。'],
    settings: ['Configurações', 'Ajustes', 'Einstellungen', 'Настройки', 'Налаштування', '설정', '設定'],
    w_title: ['Bem-vindo ao Creators +', 'Bienvenido a Creators +', 'Willkommen bei Creators +', 'Добро пожаловать в Creators +', 'Вітаємо в Creators +', 'Creators +에 오신 것을 환영합니다', 'Creators +へようこそ'],
    w_where: ['Funciona no youtube.com, no Chrome, Edge, Brave, Arc e Opera em computadores. Não funciona no celular nem no app do YouTube.', 'Funciona en youtube.com, en Chrome, Edge, Brave, Arc y Opera en computadoras. No funciona en celulares ni en la app de YouTube.', 'Funktioniert auf youtube.com in Chrome, Edge, Brave, Arc und Opera am Computer. Nicht auf dem Handy oder in der YouTube-App.', 'Работает на youtube.com в Chrome, Edge, Brave, Arc и Opera на компьютере. Не работает на телефоне и в приложении YouTube.', 'Працює на youtube.com у Chrome, Edge, Brave, Arc та Opera на комп’ютері. Не працює на телефоні та в застосунку YouTube.', '컴퓨터의 Chrome, Edge, Brave, Arc, Opera에서 youtube.com에 접속하면 작동합니다. 휴대폰이나 YouTube 앱에서는 작동하지 않습니다.', 'パソコンの Chrome、Edge、Brave、Arc、Opera で youtube.com を開くと使えます。スマホや YouTube アプリでは使えません。'],
    open_yt: ['Abrir o YouTube', 'Abrir YouTube', 'YouTube öffnen', 'Открыть YouTube', 'Відкрити YouTube', 'YouTube 열기', 'YouTube を開く'],
    earn_note: ['Por país, tema e Shorts (estimativa)', 'Por país, tema y Shorts (estimación)', 'Nach Land, Thema und Shorts (Schätzung)', 'По стране, теме и Shorts (оценка)', 'За країною, темою та Shorts (оцінка)', '국가·주제·Shorts 기준 (추정)', '国・トピック・ショートで算出（推定）'],
    speed_h: ['visualizações por hora desde a publicação', 'vistas por hora desde la publicación', 'Aufrufe pro Stunde seit Veröffentlichung', 'просмотров в час с момента публикации', 'переглядів на годину від публікації', '게시 후 시간당 조회수', '公開からの1時間あたり再生回数'],
    education: ["Educação", "Educación", "Bildung", "Образование", "Освіта", "교육", "教育"],
    edu_index: ["Índice de Educação", "Índice de Educación", "Bildungs-Index", "Индекс образования", "Індекс освіти", "교육 지수", "教育指数"],
    edu_subjects: ["Assuntos mais comentados", "Temas más comentados", "Meistdiskutierte Themen", "Самые обсуждаемые темы", "Найобговорюваніші теми", "가장 많이 이야기되는 주제", "最も話題の分野"],
    n_videos: ["{n} vídeos", "{n} videos", "{n} Videos", "{n} видео", "{n} відео", "영상 {n}개", "動画{n}本"],
    n_video: ["{n} vídeo", "{n} video", "{n} Video", "{n} видео", "{n} відео", "영상 {n}개", "動画{n}本"],
    n_news: ["{n} notícias", "{n} noticias", "{n} Meldungen", "{n} новостей", "{n} новин", "뉴스 {n}건", "ニュース{n}件"],
    no_edu: ["Ainda não há dados de educação para este país.", "Aún no hay datos de educación para este país.", "Für dieses Land gibt es noch keine Bildungsdaten.", "Для этой страны пока нет данных об образовании.", "Для цієї країни ще немає даних про освіту.", "이 국가의 교육 데이터가 아직 없습니다.", "この国の教育データはまだありません。"],
    edu_note: ["YouTube + Google News, classificados por assunto por IA. Mostra o que está sendo comentado, não matrículas.", "YouTube + Google News, clasificados por tema con IA. Muestra de qué se habla, no matrículas.", "YouTube + Google News, von KI nach Themen sortiert. Zeigt, worüber gesprochen wird, keine Einschreibungen.", "YouTube + Google News, распределены по темам с помощью ИИ. Показывает, что обсуждают, а не запись на курсы.", "YouTube + Google News, розподілені за темами за допомогою ШІ. Показує, що обговорюють, а не запис на курси.", "YouTube + Google 뉴스를 AI가 주제별로 분류. 등록 현황이 아니라 이야기되는 주제입니다.", "YouTube＋Googleニュースを AI が分野別に分類。履修状況ではなく話題の分野です。"],
    s_ai_tech: ["IA e Tecnologia", "IA y Tecnología", "KI & Technik", "ИИ и технологии", "ШІ та технології", "AI·기술", "AI・テクノロジー"],
    s_space_physics: ["Espaço e Física", "Espacio y Física", "Weltall & Physik", "Космос и физика", "Космос і фізика", "우주·물리", "宇宙・物理"],
    s_math: ["Matemática", "Matemáticas", "Mathematik", "Математика", "Математика", "수학", "数学"],
    s_health_biology: ["Saúde e Biologia", "Salud y Biología", "Gesundheit & Biologie", "Здоровье и биология", "Здоров’я та біологія", "건강·생물", "健康・生物"],
    s_chemistry: ["Química", "Química", "Chemie", "Химия", "Хімія", "화학", "化学"],
    s_climate_environment: ["Clima e Meio Ambiente", "Clima y Medio Ambiente", "Klima & Umwelt", "Климат и экология", "Клімат і довкілля", "기후·환경", "気候・環境"],
    s_history_geography: ["História e Geografia", "Historia y Geografía", "Geschichte & Geografie", "История и география", "Історія та географія", "역사·지리", "歴史・地理"],
    s_engineering: ["Engenharia e Como as coisas funcionam", "Ingeniería y Cómo funcionan las cosas", "Technik & Wie Dinge funktionieren", "Инженерия и как всё устроено", "Інженерія і як усе влаштовано", "공학·작동 원리", "工学・しくみ"],
    s_exams_admissions: ["Vestibulares e Provas", "Exámenes y Admisiones", "Prüfungen & Zulassung", "Экзамены и поступление", "Іспити та вступ", "시험·입시", "試験・入試"],
    s_schools_policy: ["Escolas e Políticas", "Escuelas y Políticas", "Schulen & Bildungspolitik", "Школы и политика", "Школи та політика", "학교·교육 정책", "学校・教育政策"],
    s_money_careers: ["Dinheiro e Carreiras", "Dinero y Carreras", "Geld & Karriere", "Деньги и карьера", "Гроші та кар’єра", "돈·커리어", "お金・キャリア"],
    s_languages_culture: ["Idiomas e Artes", "Idiomas y Artes", "Sprachen & Kunst", "Языки и искусство", "Мови та мистецтво", "언어·예술", "語学・芸術"],
  };
  const PT_PT = {
    edu_note: "YouTube + Google News, classificados por assunto por IA. Mostra o que está a ser comentado, não inscrições.", s_climate_environment: "Clima e Ambiente", s_exams_admissions: "Exames e Candidaturas",
    w_title: 'Bem-vindo ao Creators +', creators: 'Criadores', subs: 'Subscritores', subs_sub: 'pessoas subscritas',
    w_try: 'Experimente no canal do MrBeast', w_change: 'Pode mudar o idioma nas definições do Creators +.',
    w_where: 'Funciona no youtube.com, no Chrome, Edge, Brave, Arc e Opera em computadores. Não funciona no telemóvel nem na app do YouTube.',
    earn_note: 'Por país, tema e Shorts (estimativa)',
  };
  const EN = {
    creators: 'Creators', views30: 'Views in the last 30 days', subs: 'Subscribers', subs_sub: 'people subscribed',
    earn: 'Est. earnings', earn_sub: 'per month, from ads', avg: 'Avg. views', avg_sub: 'per video', comments: 'Comments', last30: 'last 30 days',
    graph: 'Views per video', long: 'Long-form', shorts: 'Shorts-length (≤3 min)', tap_dot: 'Tap a dot to see the video', top: 'Top videos',
    report: 'Full report', updated: 'Updated {t}', nodata: 'No data yet for this channel', load_now: 'Load it now',
    refreshing: 'Getting the latest numbers…', offline: 'Can’t reach Like Polling.', retry: 'Try again', saved: 'Saved data',
    in_countries: 'in {n} of {t} countries', views: 'views',
    open_channel: 'Open a YouTube channel or video to see its stats here.', collapse_panel: 'Collapse Creators +', open_panel: 'Open Creators +',
    full: 'Full screen', exit_full: 'Exit full screen', show_on_page: 'Show on this page', show_pill: 'Show the floating button on YouTube', settings: 'Settings', w_try: 'Try it on the MrBeast channel', language: 'Language',
    w_change: 'You can change the language in Creators + settings.',
    w_title: 'Welcome to Creators +', open_yt: 'Open YouTube',
    w_where: 'Works on youtube.com in Chrome, Edge, Brave, Arc and Opera on computers. Not on phones or the YouTube app.',
    earn_note: 'By country, topic and Shorts (estimate)', speed_h: 'views per hour since posting',
    education: "Education",
    edu_index: "Education Index",
    edu_subjects: "Most talked-about subjects",
    n_video: "{n} video",
    n_videos: "{n} videos",
    n_news: "{n} news",
    no_edu: "No education data for this country yet.",
    edu_note: "YouTube + Google News, sorted into subjects by AI. Shows what is talked about, not enrollment.",
    s_ai_tech: "AI & Technology",
    s_space_physics: "Space & Physics",
    s_math: "Math",
    s_health_biology: "Health & Biology",
    s_chemistry: "Chemistry",
    s_climate_environment: "Climate & Environment",
    s_history_geography: "History & Geography",
    s_engineering: "Engineering & How things work",
    s_exams_admissions: "Exams & Admissions",
    s_schools_policy: "Schools & Policy",
    s_money_careers: "Money & Careers",
    s_languages_culture: "Languages & Arts",
  };

  function detectLang(nav) {
    const list = [].concat(nav || []).map((l) => String(l));
    for (const l of list) {
      if (/^pt-PT/i.test(l)) return 'pt-PT';
      const base = l.slice(0, 2).toLowerCase();
      if (LANGS.includes(base)) return base;
    }
    return 'en';
  }

  function translator(lang) {
    const col = ['pt', 'es', 'de', 'ru', 'uk', 'ko', 'ja'].indexOf(lang === 'pt-PT' ? 'pt' : lang);
    return (key, vars = {}) => {
      let s = (lang === 'pt-PT' && PT_PT[key]) || (col >= 0 && S[key] ? S[key][col] : null) || EN[key] || key;
      for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
      return s;
    };
  }

  function formatter(lang) {
    const loc = LOCALE[lang] || 'en-US';
    const compact = new Intl.NumberFormat(loc, { notation: 'compact', maximumFractionDigits: 1 });
    const money = new Intl.NumberFormat(loc, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
    const rel = new Intl.RelativeTimeFormat(loc, { numeric: 'auto' });
    let names = null;
    try { names = new Intl.DisplayNames([loc], { type: 'region' }); } catch (e) { /* old browser */ }
    return {
      num: (n) => (n == null || isNaN(n) ? '—' : compact.format(Number(n))),
      usd: (n) => (n == null || isNaN(n) ? '—' : money.format(Number(n))),
      date: (iso) => new Date(iso).toLocaleDateString(loc, { day: 'numeric', month: 'short' }),
      ago: (iso, now = Date.now()) => {
        const s = (Date.parse(iso) - now) / 1000;
        const [v, u] = Math.abs(s) < 3600 ? [s / 60, 'minute'] : Math.abs(s) < 86400 ? [s / 3600, 'hour'] : [s / 86400, 'day'];
        return rel.format(Math.round(v), u);
      },
      country: (code) => (names && names.of(code)) || code,
    };
  }

  // What kind of YouTube page this is, from the URL alone.
  function pageKind(href) {
    let u;
    try { u = new URL(href); } catch (e) { return { type: 'other' }; }
    if (!/(^|\.)youtube\.com$/.test(u.hostname)) return { type: 'other' };
    const p = u.pathname;
    let m = p.match(/^\/@([^/?#]+)/);
    if (m) {
      const handle = safeDecode(m[1]);
      return handle ? { type: 'channel', ref: { handle } } : { type: 'other' };
    }
    m = p.match(/^\/channel\/(UC[\w-]{22})/);
    if (m) return { type: 'channel', ref: { id: m[1] } };
    if (/^\/(c|user)\/[^/]+/.test(p)) return { type: 'legacy-channel' };
    if (p === '/watch' && u.searchParams.get('v')) return { type: 'watch', videoId: u.searchParams.get('v') };
    m = p.match(/^\/shorts\/([\w-]{6,})/);
    if (m) return { type: 'shorts', videoId: m[1] };
    return { type: 'other' };
  }

  function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return null; } }

  // A channel link (owner link on a watch page, canonical URL) -> { handle } | { id } | null.
  function channelRefFromHref(href) {
    if (!href) return null;
    const k = pageKind(new URL(href, 'https://www.youtube.com').href);
    return k.type === 'channel' ? k.ref : null;
  }

  const refKey = (ref) => (ref ? (ref.id ? `id:${ref.id}` : `handle:${String(ref.handle).toLowerCase()}`) : '');
  const refQuery = (ref) => (ref.id ? `id=${encodeURIComponent(ref.id)}` : `handle=${encodeURIComponent('@' + ref.handle)}`);

  const api = { LANGS, LOCALE, detectLang, translator, formatter, pageKind, channelRefFromHref, refKey, refQuery };
  root.CP = Object.assign(root.CP || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
