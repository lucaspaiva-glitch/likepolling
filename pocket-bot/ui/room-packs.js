const roomPackOrigin = (globalThis.window?.pocketPwa ? '' :
  'https://www.likepolling.com') + '/assets/pocket-bot/room-packs/v1/';
const roomPackProps = ['slate', 'desk', 'grid', 'meters', 'pin', 'none'];
const roomPackEditions = ['lucas', 'walt', 'arnold', 'alan', 'carlos'];
const roomPackMaxBytes = 2048;

// Instrument registration uses the original crop's pixel grid for both the plate and SVG.
const roomHardware = {
  lucas: {
    frame: [517, 158, 970, 626], wall: [303, 613, 635, 1470], seams: [505, 553],
    film: [631, 194, 497, 86], tally: [1187, 227, 38, 35],
    dial: [1344, 174, 128, 129], steam: [621, 649]
  },
  walt: {
    frame: [505, 147, 978, 628], wall: [402, 669, 537, 1375], seams: [473, 550],
    lamp: [783, 265], clock: [1361.5, 287, 87],
    focus: [812, 709, 465, 19], focusStops: [867, 948, 1037, 1146]
  },
  arnold: {
    frame: [469, 144, 1026, 605], wall: [256, 515, 486, 1478], seams: [256, 490],
    flaps: [1086, 167, 374, 65], balance: [621.5, 696, 92],
    receipt: [756, 566, 273, 182], stamp: [1314, 515, 111, 104]
  },
  alan: {
    frame: [500, 114, 1001, 642], wall: [359, 645, 624, 1413], seams: [370, 630],
    reels: [[609, 122, 177, 177, 697.5, 210.5], [793, 122, 177, 177, 881.5, 210.5]],
    meters: [[1109, 243, 70], [1320, 243, 70]],
    faders: [[652, 679, 28, 49], [733, 679, 26, 49], [814, 679, 26, 49], [894, 679, 26, 49]],
    scope: [966, 661, 459, 84]
  },
  carlos: {
    frame: [457, 165, 1038, 567], wall: [307, 557, 515, 1225], seams: [315, 422],
    flaps: [587, 232, 605, 61], leds: [695, 699, 236, 11], tally: [1068, 705, 19, 19],
    arm: [1271, 442, 181, 74, 1452, 453],
    verdicts: [[1315, 520, 146, 43], [1314, 564, 147, 44], [1313, 607, 148, 43]]
  }
};

function validRoomSound(sound, edition, origin = roomPackOrigin, bundledSound = null) {
  if (!sound || typeof sound !== 'object') return null;
  const filename = new RegExp('^' + edition + '-[a-z0-9][a-z0-9-]{0,47}\\.wav$');
  const url = (key, value) => typeof value === 'string' && filename.test(value)
    ? (bundledSound?.[key] === value ? 'room-kit/' : origin) + value : null;
  const entry_chime = url('entry_chime', sound.entry_chime);
  const room_tone = url('room_tone', sound.room_tone);
  const reply = url('reply', sound.reply);
  const file_drop = url('file_drop', sound.file_drop);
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
  const bundled = validRoomPack(window.pocketBundledRoomPack, id);
  let active = bundled ?? { revision: 0, rail, badge, prop, room_sound: null };
  try {
    const cached = validRoomPack(storage().getItem(cacheKey), id);
    if (cached && cached.revision > active.revision) active = cached;
  } catch {}
  const applyPack = pack => apply({...pack, room_sound: validRoomSound(pack.room_sound, id, pack === bundled ? 'room-kit/' : roomPackOrigin, bundled?.room_sound)});
  applyPack(active);

  const refresh = async () => {
    if (!online() && !globalThis.window?.pocketPwa) return;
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
