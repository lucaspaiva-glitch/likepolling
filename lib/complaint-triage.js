'use strict';

const ESCALATE = [
  /\b(?:refund\w*|reimburs\w*|money back|chargebacks?|reembols\w*|estorn\w*|ressarc\w*|devolu\w* do valor|devolv\w* (?:o |meu )?(?:dinheiro|valor))\b/,
  /\b(?:charged|paid|billed|payments?|charges?|transactions?)\b[^.!?]{0,48}\b(?:twice|double|two times|2 times)\b|\bwent through twice\b|\b(?:duplicate|double)\b.{0,24}\b(?:charges?|payments?|transactions?|billings?)\b|\b(?:cobr\w*|pag\w*)\b[^.!?]{0,48}\b(?:(?:duas|2) vezes|em dobro|duplicad\w*)\b|\b(?:duas|2)\s+(?:cobrancas|pagamentos)\b/,
  /\b(?:dispute\w*|unauthori[sz]ed|fraud\w*|overcharg\w*|billing error|wrong (?:charge|amount|price)|charged .{0,24}(?:by mistake|after cancel\w*)|reverse .{0,16}charge|did(?:n't| not) (?:buy|authori[sz]e|recogni[sz]e|make (?:this|the) purchase)|contest\w*|cobranca (?:indevida|errada|nao autorizada)|valor (?:errado|incorreto)|nao (?:reconhec\w*|autorizei)\b.{0,24}\b(?:cobranca|compra|pagamento))\b/,
  /\b(?:legal dispute|legal action|legal claim|cease and desist|lawsuit|sue you|lawyer|attorney|advogad\w*|acao judicial|processo judicial|notificacao extrajudicial|procon)\b/,
  /\b(?:deploy\w*|hotfix|reimplantar|implantar|implantacao|mesclar\w*|merge\w* (?:it|this|the fix|.{0,18}\b(?:branch|pull request|pr|commit|patch))|(?:branch|pr|pull request)\b.{0,24}\bmerge\w*|(?:publique|publicar|suba|subir)\b.{0,28}\b(?:codigo|fix|correcao|producao)|(?:fazer|faz|o) (?:o )?merge)\b/,
  /\broll\s?back\b[^.!?]{0,32}\b(?:code|codigo|release|commit|patch|merge|branch|pr|pull request|production|producao)\b|\b(?:code|codigo|release|commit|patch|merge|branch|pr|pull request|production|producao)\b[^.!?]{0,32}\broll\s?back\b/,
];

const SIGNALS = {
  installer: /\b(?:installer|instalador|download|baixar|baixei|baix[oae]|instalacao|install|windows pc)\b/,
  smartscreen: /\b(?:smart ?screen|windows protected your pc|o windows protegeu o computador|publisher could not be verified)\b/,
  audio: /\b(?:stems?|artist\w*|musician\w*|producer\w*|musicos?|musicas?|gravac\w*|tracks?|audio|mixagem|independent releases?)\b/,
  fileSafety: /\b(?:trash|undo|organize moves|recycle bin|lixeira|desfaz\w*|desfazer)\b/,
  brand: /\b(?:brand owner|brand team|business|company|brand|equipe de marketing|empresa|marca)\b/,
  privacy: /\b(?:pdfs?|privacy|confidential|privacidade|confidencial)\b/,
  receipt: /\b(?:vat|iva|invoice|invoices|receipt|receipts|nota fiscal|faturas?|recibos?)\b/,
  brain: /\b(?:brain|cerebro|sqlite|base de conhecimento)\b/,
  creator: /\b(?:youtubers?|youtube|iphone|android|shorts|phone|celular|telemovel|canal|channel|criador\w*)\b/,
  playback: /\b(?:videos?|playback|player|reproducao|embeds?|swip\w*|unmut\w*|arrast\w*)\b/,
};

const installHub = 'https://www.likepolling.com/pocket-bot/go';

const REPLIES = {
  escalate: [
    'Thanks for flagging this. Lucas needs to review it first. If it’s about a payment, you can share the Gumroad order number, but please don’t send card details.',
    'Valeu por avisar. O Lucas precisa revisar isso primeiro. Se for sobre um pagamento, você pode enviar o número do pedido da Gumroad, mas não envie dados do cartão.',
  ],
  installer: [
    `Open the Pocket Bot link in your Gumroad receipt email (${installHub}). Open your bot right there or follow the install guide for your device.`,
    `Abra o link do Pocket Bot no e-mail de recibo da Gumroad (${installHub}). Abra seu bot na hora ou siga o guia de instalação do seu aparelho.`,
  ],
  browser: [
    `Open Pocket Bot in your browser using the link in your Gumroad receipt email (${installHub}). No Windows installer is needed.`,
    `Abra o Pocket Bot no navegador pelo link no e-mail de recibo da Gumroad (${installHub}). Não precisa do instalador do Windows.`,
  ],
  playback: [
    'Thanks for the heads-up!\nTry reloading the page. Still stuck? Share the video link so we can check.',
    'Valeu por avisar!\nTente recarregar a página. Se continuar travado, mande o link do vídeo pra gente conferir.',
  ],
  website: [
    'Thanks for flagging this.\nTry reloading the page. If it still doesn’t work, send us the page link so we can check.',
    'Valeu por avisar!\nTente recarregar a página. Se não funcionar, mande o link da página pra gente conferir.',
  ],
  smartscreen: [
    `SmartScreen is a Windows safety warning. If you’re unsure about the download, don’t bypass it. Open your bot in the browser at ${installHub} instead.`,
    `O SmartScreen é um aviso de segurança do Windows. Se tiver dúvida sobre o download, não ignore o aviso. Abra seu bot no navegador em ${installHub}.`,
  ],
  audio: [
    'Your stems stay on your device. Pocket Bot only works with the files you choose. Use Undo last moves to reverse the last batch, or check the system Trash (Recycle Bin on Windows) for files you sent there.',
    'Suas trilhas ficam no seu dispositivo. O Pocket Bot só trabalha com os arquivos que você escolhe. Use Desfazer últimas movimentações (Undo last moves) pra reverter o último lote ou confira a Lixeira se tiver mandado arquivos pra lá.',
  ],
  privacy: [
    'Pocket Bot reads the PDFs you choose on your device, offline. Your PDFs aren’t uploaded. If you see anything unexpected, tell us what happened without sending the PDF, and we’ll look into it.',
    'O Pocket Bot lê os PDFs que você escolhe no seu dispositivo, sem internet e sem enviar os arquivos. Se notar algo inesperado, conte o que aconteceu sem mandar o PDF, e vamos verificar.',
  ],
  receipt: [
    'Gumroad automatically emails your purchase receipt, including VAT where applicable. If you can’t find it, check spam or let us know so we can help you find the right checkout record.',
    'A Gumroad envia automaticamente o recibo da compra por e-mail, com IVA quando aplicável. Se não encontrar, confira o spam ou avise a gente pra ajudar a localizar o pedido.',
  ],
  brain: [
    'Yes. Pocket Bot’s offline brain uses a built-in database on your device and can read the local PDFs you choose. You don’t need an internet connection to use it.',
    'Sim. O cérebro offline do Pocket Bot usa uma base de dados no seu dispositivo e consegue ler os PDFs locais que você escolher. Você não precisa de internet pra usar.',
  ],
  youtuber: [
    'Got it, thanks!\nIf it keeps happening, send the link and we’ll check.',
    'Entendi, valeu!\nSe continuar acontecendo, manda o link que a gente confere.',
  ],
  artist: [
    'Thanks for telling us. Your files stay on your device. Tell us what happened without sending any files, and we’ll help you find the next step.',
    'Valeu por contar. Seus arquivos ficam no seu dispositivo. Conte o que aconteceu sem enviar os arquivos, e vamos ajudar com o próximo passo.',
  ],
  brand_owner: [
    'Thank you for getting in touch. We’ll review your note and help with the next step. Please don’t share confidential files or payment details in the meantime.',
    'Obrigado pelo contato. Vamos revisar a mensagem e orientar você sobre o próximo passo. Por enquanto, não envie arquivos confidenciais nem dados de pagamento.',
  ],
};

function languageFor(locale, text) {
  if (/^pt(?:-|$)/i.test(locale)) return 'pt-BR';
  if (/^en(?:-|$)/i.test(locale)) return 'en';
  return /\b(?:ola|oi|obrigad[oa]|nao|voce|voces|pra|cade|onde|comprei|paguei|fatura|cobranca|instalador|reembolso|estorno|celular|preciso)\b/.test(text) ? 'pt-BR' : 'en';
}

function triageComplaint({ category, message = '', locale = '', page_url = '', viewport = '' } = {}) {
  const text = message.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").replace(/[-‐‑–—]/g, ' ');
  const language = languageFor(locale, text);
  const topics = Object.fromEntries(Object.entries(SIGNALS).map(([name, pattern]) => [name, pattern.test(text)]));
  const width = Number(viewport?.split('x')[0]);
  const scores = {
    youtuber: 4 * topics.creator + 2 * topics.playback + 2 * topics.installer +
      Number(category === 'Website bug') + Number(width > 0 && width <= 520) + Number(/\/s\//.test(page_url)),
    artist: 5 * topics.audio + 3 * topics.smartscreen + 3 * topics.fileSafety,
    brand_owner: 5 * topics.brand + 4 * topics.receipt + 4 * topics.privacy + 2 * topics.brain + Number(category === 'Billing'),
  };
  const icp = Object.keys(scores).reduce((best, profile) => scores[profile] > scores[best] ? profile : best);
  const escalate_to_lucas = ESCALATE.some(pattern => pattern.test(text));
  let reply = [icp];
  if (escalate_to_lucas) reply = ['escalate'];
  else if (category === 'Website bug' && !/\bpocket\s?bot\b/.test(text)) reply = [topics.playback ? 'playback' : 'website'];
  else if (topics.smartscreen) reply = topics.audio || topics.fileSafety ? ['smartscreen', 'audio'] : ['smartscreen'];
  else if (topics.privacy) reply = topics.receipt ? ['privacy', 'receipt'] : ['privacy'];
  else if (topics.receipt) reply = topics.installer ? ['installer', 'receipt'] : ['receipt'];
  else if (topics.brain) reply = ['brain'];
  else if (topics.installer) reply = ['installer'];
  else if (topics.audio || topics.fileSafety) reply = ['audio'];
  else if (topics.playback) reply = ['playback'];

  const asksAboutAnotherDevice = /\b(?:android|iphone|ipad|mac|macos|macbook|linux)\b/.test(text) && !/\bwindows\b/.test(text);
  const draft = reply.map(key => REPLIES[asksAboutAnotherDevice && key === 'installer' ? 'browser' : key][language === 'en' ? 0 : 1]).join('\n');
  return {
    icp,
    route: escalate_to_lucas ? 'escalate_lucas' : 'auto_reply',
    escalate_to_lucas,
    language,
    draft_reply: draft,
  };
}

module.exports = { triageComplaint };
