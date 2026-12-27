const roomPackOrigin = 'https://www.likepolling.com/assets/pocket-bot/room-packs/v1/';
const roomPackProps = ['slate', 'desk', 'grid', 'meters', 'pin', 'none'];
const roomPackEditions = ['lucas', 'walt', 'arnold', 'alan', 'carlos'];
const roomPackMaxBytes = 2048;

function validRoomSound(sound, edition) {
  if (!sound || typeof sound !== 'object') return null;
  const filename = new RegExp('^' + edition + '-[a-z0-9][a-z0-9-]{0,47}\\.wav$');
  const url = value => typeof value === 'string' && filename.test(value) ? roomPackOrigin + value : null;
  const entry_chime = url(sound.entry_chime);
  const room_tone = url(sound.room_tone);
  const reply = url(sound.reply);
  const file_drop = url(sound.file_drop);
  return entry_chime || room_tone || reply || file_drop ? { entry_chime, room_tone, reply, file_drop } : null;
}

async function readRoomAsset(response, maxBytes) {
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) return null;
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const data = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data;
}

async function fetchRoomSound(url) {
  const response = await window.fetch(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(2500)
  });
  const bytes = await readRoomAsset(response, 2 * 1024 * 1024);
  if (!bytes) throw new Error('Room sound unavailable');
  return bytes.buffer;
}

function validRoomPack(text, edition) {
  if (typeof text !== 'string' || text.length > roomPackMaxBytes) return null;
  const shortText = (value, max) => typeof value === 'string' && value.length <= max &&
    !/[<>\p{Cc}\p{Cf}]/u.test(value);
  try {
    const { edition: target, revision, rail, badge, prop, room_sound } = JSON.parse(text);
    if (target === edition && Number.isSafeInteger(revision) && revision > 0 &&
        shortText(rail, 28) && rail.trim() && shortText(badge, 18) && roomPackProps.includes(prop)) {
      return { edition, revision, rail, badge, prop, room_sound };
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
  let active = { revision: 0, rail, badge, prop, room_sound: null };
  try { active = validRoomPack(storage().getItem(cacheKey), id) ?? active; } catch {}
  const applyPack = pack => apply({...pack, room_sound: validRoomSound(pack.room_sound, id)});
  applyPack(active);

  const refresh = async () => {
    if (!online()) return;
    try {
      const response = await request(roomPackOrigin + id + '.json', {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(2500)
      });
      const data = await readRoomAsset(response, roomPackMaxBytes);
      if (!data) return;
      const text = new TextDecoder('utf-8', {fatal: true}).decode(data);
      const next = validRoomPack(text, id);
      if (!next || next.revision <= active.revision) return;
      active = next;
      applyPack(next);
      try { storage().setItem(cacheKey, JSON.stringify(next)); } catch {}
    } catch {}
  };
  onOnline(refresh);
  return refresh();
}
