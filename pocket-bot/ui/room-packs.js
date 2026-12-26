const roomPackOrigin = 'https://www.likepolling.com/assets/pocket-bot/room-packs/v1/';
const roomPackProps = ['slate', 'desk', 'grid', 'meters', 'pin', 'none'];
const roomPackEditions = ['lucas', 'walt', 'arnold', 'alan', 'carlos'];
const roomPackMaxBytes = 2048;

function validRoomPack(text, edition) {
  if (typeof text !== 'string' || text.length > roomPackMaxBytes) return null;
  const shortText = (value, max) => typeof value === 'string' && value.length <= max &&
    !/[<>\p{Cc}\p{Cf}]/u.test(value);
  try {
    const { edition: target, revision, rail, badge, prop } = JSON.parse(text);
    if (target === edition && Number.isSafeInteger(revision) && revision > 0 &&
        shortText(rail, 28) && rail.trim() && shortText(badge, 18) && roomPackProps.includes(prop)) {
      return { edition, revision, rail, badge, prop };
    }
  } catch {}
  return null;
}

function startRoomPack(card, apply, {
  storage = () => window.localStorage,
  request = (url, options) => window.fetch(url, options),
  online = () => window.navigator.onLine,
  onOnline = refresh => window.addEventListener('online', refresh)
} = {}) {
  const { id } = card;
  if (!roomPackEditions.includes(id)) return;
  const cacheKey = 'pocket-bot-room-pack-v1-' + id;
  const { room_rail: rail, room_badge: badge, room_prop: prop } = card.edition;
  let active = { revision: 0, rail, badge, prop };
  try { active = validRoomPack(storage().getItem(cacheKey), id) ?? active; } catch {}
  apply(active);

  const refresh = async () => {
    if (!online()) return;
    try {
      const response = await request(roomPackOrigin + id + '.json', {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(2500)
      });
      if (!response.ok) return;
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', {fatal: true});
      let bytes = 0, text = '';
      try {
        for (;;) {
          const {value, done} = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > roomPackMaxBytes) return;
          text += decoder.decode(value, {stream: true});
        }
        text += decoder.decode();
      } finally {
        await reader.cancel().catch(() => {});
      }
      const next = validRoomPack(text, id);
      if (!next || next.revision <= active.revision) return;
      active = next;
      apply(next);
      try { storage().setItem(cacheKey, JSON.stringify(next)); } catch {}
    } catch {}
  };
  onOnline(refresh);
  return refresh();
}
