#!/usr/bin/env python3
"""Audit the real homepage against deterministic, cross-origin player fixtures."""

import argparse
import base64
import io
import json
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright


VIEWS = ((360, 740), (390, 844), (412, 915), (768, 1024), (1024, 768), (1366, 768), (1440, 900))
OFFSETS = (0, 50, 100, 150, 200, 250, 300, 350, 400, 350, 300, 250, 200, 150, 100, 50, 0)
FEEDS = {
    "yt-music": ".ymu-cth", "yt-trending": ".ytt-cth", "fashion": ".ytt-cth",
    "food": ".ytt-cth", "gaming": ".gaming-thumb", "news-front": ".nw-story",
}
TABLES = ("youtube_music_chart", "youtube_trending", "fashion_videos", "food_videos", "gaming")
COUNTRIES = {"US": "United States", "BR": "Brazil"}
STAMP = "2026-01-01T12:00:00Z"
MARKER = (0, 255, 73)
POSTER = """<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">
<rect width="100%" height="100%" fill="#3d3045"/>
<path d="M0 360L230 80l150 160 90-80 170 200Z" fill="#967990"/></svg>"""
PLAYER = """<!doctype html><html><style>
body{margin:0;background:#14131d;overflow:hidden}
#band{position:absolute;inset:0 auto 0 0;width:69%;background:rgb(0,255,73)}
</style><div id="band"></div><script>
const query = new URLSearchParams(location.search);
let video_id = location.pathname.split('/').pop(), muted = query.get('mute') !== '0';
let playerState = -1, currentTime = 0, ready = false;
const send = (value) => parent.postMessage(JSON.stringify(value), query.get('origin') || '*');
const info = () => send({event:'infoDelivery', info:{videoData:{video_id}, playerState, muted,
  currentTime, duration:3600, fixture:true}});
addEventListener('message', ({source,data}) => {
  if (source !== parent) return;
  const {event,func,args} = JSON.parse(data);
  if (event === 'listening' && !ready) { ready = true; send({event:'onReady',fixture:true}); }
  if (func === 'playVideo') playerState = 1;
  if (func === 'pauseVideo') playerState = 2;
  if (func === 'mute') muted = true;
  if (func === 'unMute') muted = false;
  if (func === 'loadVideoById') { video_id = args[0]; currentTime = 0; playerState = 1; }
  if (ready) info();
});
setInterval(() => {
  if (playerState === 1) {
    currentTime += .053;
    document.getElementById('band').style.left = (18 * Math.sin(currentTime * 7) + 9) + '%';
  }
  if (ready) info();
}, 53);
</script></html>"""

# A compositor-visible frame number associates each PNG with one rAF sample, not
# a separate bounding-box query that could run on either side of the screenshot.
AUDIT = r"""(() => {
  if (window !== top) return;
  const media = '.ytt-cth,.ymu-cth,.gaming-thumb,.nw-story';
  let serial = 0, step = '', selected = '', samples = [], tag, raf = 0;
  const players = new WeakMap();
  const frames = new WeakMap();
  const rect = (el) => {
    if (!el || !el.getClientRects().length) return null;
    const {left,top,right,bottom} = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return {left,top,right,bottom,radii:['TopLeft','TopRight','BottomRight','BottomLeft']
      .map(k => parseFloat(cs['border'+k+'Radius']) || 0), overflow:cs.overflowX, opacity:+cs.opacity};
  };
  const visible = (b, r) => b && b.opacity > 0 &&
    Math.min(b.right,r?.right ?? innerWidth,innerWidth) > Math.max(b.left,r?.left ?? 0,0) &&
    Math.min(b.bottom,r?.bottom ?? innerHeight,innerHeight) > Math.max(b.top,r?.top ?? 0,0);
  addEventListener('message', e => {
    if (e.origin !== 'https://www.youtube-nocookie.com') return;
    try {
      const d = JSON.parse(e.data);
      if (!d.fixture && !d.info?.fixture) return;
      const old = players.get(e.source) || {};
      players.set(e.source, {...old, ...d.info, ready: old.ready || d.event === 'onReady'});
    } catch {}
  });
  function take(source) {
    if (!step) return;
    const section = document.getElementById(selected);
    const deck = section?.querySelector('[data-lp-deck]');
    const first = deck?.querySelector(media);
    const dock = document.querySelector('.lp-np.on');
    const slot = dock?.querySelector('.lp-np-slot');
    const ownerHint = document.querySelector('.lp-home [data-lp-feed] .lp-pvc.on')?.parentElement;
    const all = [...document.querySelectorAll('iframe.lp-prev')].filter(f => f.classList.contains('on'));
    const presentations = all.map(f => {
      if (!frames.has(f)) frames.set(f, ++serial);
      const owner = f.closest(media) || ownerHint;
      const holder = f.closest('.lp-hold');
      const host = holder || f.closest(media);
      const rail = owner?.closest('[data-lp-deck]');
      const owningCard = [...(rail?.children || [])].find(c => c.contains(owner));
      const clippedBy = f.closest('.lp-np-slot') || (holder ? null : rail);
      const hostRect = rect(host), frameRect = rect(f), railRect = rect(clippedBy);
      return {identity:frames.get(f), video:f.src.split('/embed/')[1]?.split('?')[0],
        section:owner?.closest('[data-lp-feed]')?.id, card:owningCard?.textContent.trim(),
        contained:!!owningCard?.contains(host) && !!owner?.contains(f),
        owner:rect(owner), poster:rect(owner?.querySelector('img')), host:hostRect, iframe:frameRect,
        rail:railRect, visible:!f.matches('.lp-paused, .lp-inline-hidden') &&
          visible(hostRect || frameRect, railRect),
        paused:f.classList.contains('lp-paused'), docked:!!f.closest('.lp-np-slot'),
        player:players.get(f.contentWindow) || null};
    });
    const sample = {id:++serial, source, step, time:performance.now(), scrollY,
      scrollLeft:deck?.scrollLeft ?? null, width:innerWidth, height:innerHeight,
      viewport:visualViewport && {top:visualViewport.offsetTop,left:visualViewport.offsetLeft,
        width:visualViewport.width,height:visualViewport.height,scale:visualViewport.scale},
      first:rect(first), firstPoster:rect(first?.querySelector('img')), deck:rect(deck),
      newsControls:first?.matches('.nw-story') ?
        [...first.querySelectorAll('.nw-pp,.nw-read')].map(rect) : null,
      dock:rect(dock), slot:rect(slot), slotPoster:rect(slot?.querySelector('img')), presentations};
    samples.push(sample);
    if (source === 'raf') {
      for (const line of tag.children)
        for (let i=0;i<24;i++) line.children[i].style.background = sample.id & (1<<i) ? '#fff' : '#000';
    }
    return sample;
  }
  function tick() { take('raf'); if (step) raf = requestAnimationFrame(tick); }
  addEventListener('scroll', () => take('scroll'), {capture:true,passive:true});
  window.scrollAudit = {
    start(name) {
      selected = name;
      tag ||= document.createElement('div');
      if (!tag.isConnected) {
        tag.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;transform:translateZ(0)';
        tag.setAttribute('aria-hidden','true');
        for (const top of ['5px', '50%', 'calc(100% - 10px)']) {
          const line = document.createElement('span');
          line.style.cssText = 'position:absolute;display:flex;left:0;top:'+top;
          for (let i=0;i<24;i++) {
            const bit = document.createElement('span'); bit.style.cssText = 'width:3px;height:5px';
            line.append(bit);
          }
          tag.append(line);
        }
        document.body.append(tag);
      }
      step = 'baseline';
      raf = requestAnimationFrame(tick);
    },
    stop() { step = ''; cancelAnimationFrame(raf); tag?.remove(); },
    label(value) { step = value; },
    mark() { return take('command'); },
    drain() { const out = samples; samples = []; return out; },
  };
})();"""


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def videos(table, country):
    series = TABLES.index(table)
    return [{
        "country_code": country, "rank": rank, "video_id": f"{country}{series}{rank:08}",
        "title": f"{table.replace('_', ' ').title()} · {country} · {rank}",
        "channel_title": "Fixture Channel", "channel_country": country,
        "view_count": 50000 // rank, "like_count": 500 // rank, "views_per_hour": 1234 // rank,
        "published_at": "2026-01-01T00:00:00Z", "fetched_at": STAMP,
    } for rank in range(1, 11)]


def route_request(route, origin):
    url = urlsplit(route.request.url)
    base = (url.scheme, url.netloc)
    query = parse_qs(url.query)
    headers = {"access-control-allow-origin": "*", "access-control-allow-headers": "*"}
    if url.hostname == "www.youtube-nocookie.com" and url.path.startswith("/embed/"):
        return route.fulfill(content_type="text/html", body=PLAYER)
    if url.hostname in ("i.ytimg.com", "homepage-fixture.example"):
        return route.fulfill(content_type="image/svg+xml", body=POSTER)
    if base == origin and url.path == "/api/v1/gaming":
        return route.fulfill(json={"countries": {cc: videos("gaming", cc) for cc in COUNTRIES}})
    if base == origin:
        return route.fulfill(json={}) if url.path.startswith("/api/") else route.continue_()
    if url.path.startswith("/rest/v1/"):
        table = url.path.rsplit("/", 1)[-1]
        country = query.get("country_code", [""])[0].removeprefix("eq.")
        countries = (country,) if country in COUNTRIES else COUNTRIES
        if table == "youtube_active_users":
            rows = [{"country_code": cc, "country_name": name} for cc, name in COUNTRIES.items()]
        elif table in TABLES:
            rows = [r for cc in countries for r in videos(table, cc)]
            rank = query.get("rank", [""])[0]
            if rank.startswith("eq."):
                rows = [r for r in rows if r["rank"] == int(rank[3:])]
        elif table == "news_world":
            rows = [{"country_code": cc, "rank": i, "lang": "en",
                     "title": f"World News · {cc} · Story {i}", "source": "Fixture Daily",
                     "title_tr": {"en": f"World News · {cc} · Story {i}",
                                  "sum": {"en": "A deterministic story summary for the homepage audit."}},
                     "link": f"https://homepage-fixture.example/story/{cc}/{i}",
                     "image_url": f"https://homepage-fixture.example/photo/{cc}/{i}.svg",
                     "published_at": STAMP, "fetched_at": STAMP}
                    for cc in countries for i in range(1, 11)]
            if query.get("rank") == ["eq.1"]:
                rows = [r for r in rows if r["rank"] == 1]
        else:
            rows = []
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=headers)
        return route.fulfill(json=rows, headers=headers)
    return route.abort()


def same_edges(a, b):
    return a and b and all(abs(a[edge] - b[edge]) <= 1 for edge in ("left", "top", "right", "bottom"))


def geometry(sample):
    players = sample["presentations"]
    require(len(players) <= 1, "duplicate active preview iframes")
    dock = sample["dock"]
    if dock:
        slot = sample["slot"]
        require(slot and slot["overflow"] == "hidden" and
                slot["left"] >= dock["left"] - 1 and slot["right"] <= dock["right"] + 1 and
                slot["top"] >= dock["top"] - 1 and slot["bottom"] <= dock["bottom"] + 1 and
                dock["bottom"] <= sample["height"] + 1, "dock slot escapes its dock/viewport")
        docked = [p for p in players if p["docked"]]
        require(same_edges(docked[0]["host"], slot) if docked else
                same_edges(sample["slotPoster"], slot), "dock presentation does not match slot")
    for player in players:
        if player["visible"] and not player["docked"]:
            require(player["contained"], "inline clip host is not a descendant of its owning card")
            require(same_edges(player["host"], player["owner"]), "inline clip host edges differ by >1px")
            require(player["host"]["overflow"] in ("hidden", "clip"), "unclipped inline host")
            if dock:
                host = player["host"]
                require(any((host[a] >= dock[b] - 1 or dock[a] >= host[b] - 1)
                            for a, b in (("left", "right"), ("top", "bottom"))),
                        "dock overlaps the visible inline player")


def paint(png, sample):
    pixels = np.asarray(png)
    r, g, b = MARKER
    marker = (pixels[:,:,0] <= r+16) & (pixels[:,:,1] >= g-16) & (pixels[:,:,2] >= b-16) & (pixels[:,:,2] <= b+16)
    ys, xs = np.nonzero(marker)
    if not len(xs):
        return 0, None
    xs, ys = xs + .5, ys + .5
    allowed = np.zeros(len(xs), dtype=bool)
    for p in sample["presentations"]:
        if not p["visible"]:
            continue
        box = p["host"]
        x0, y0, x1, y1 = (box[k] for k in ("left", "top", "right", "bottom"))
        inside = (xs >= x0 - 1) & (xs <= x1 + 1) & (ys >= y0 - 1) & (ys <= y1 + 1)
        for r, sx, sy in zip(box["radii"], (1, -1, -1, 1), (1, 1, -1, -1)):
            r = min(r, (x1 - x0) / 2, (y1 - y0) / 2)
            cx, cy = (x0 if sx == 1 else x1) + sx*r, (y0 if sy == 1 else y1) + sy*r
            corner = (sx*(xs-cx) < 0) & (sy*(ys-cy) < 0)
            inside &= ~corner | ((xs-cx)**2 + (ys-cy)**2 <= (r+1)**2)
        rail = p["rail"]
        if rail:
            inside &= ((xs >= rail["left"] - 1) & (xs <= rail["right"] + 1) &
                       (ys >= rail["top"] - 1) & (ys <= rail["bottom"] + 1))
        allowed |= inside
    escaped = np.flatnonzero(~allowed)
    require(not escaped.size, f"{escaped.size} painted marker pixels escaped; first at " +
            (f"{xs[escaped[0]]},{ys[escaped[0]]}" if escaped.size else "none"))
    return len(xs), float(xs.mean())


class Audit:
    def __init__(self, page, engine, viewport, profile, out):
        self.page, self.engine, self.viewport, self.profile, self.out = page, engine, viewport, profile, out
        self.cdp = page.context.new_cdp_session(page) if engine == "chromium" else None
        self.pending = {}
        self.shots = 0
        self.feed = ""
        self.rows = (out / "samples.jsonl").open("w", encoding="utf-8")

    def drain(self):
        samples = self.page.evaluate("scrollAudit.drain()")
        for sample in samples:
            sample.update(engine=self.engine, viewportSize=self.viewport, profile=self.profile, feed=self.feed)
            self.pending[sample["id"]] = sample
            self.rows.write(json.dumps(sample, separators=(",", ":")) + "\n")
        self.rows.flush()
        for sample in samples:
            geometry(sample)

    def shot(self):
        if self.engine == "webkit":
            # The fixed tag can paint before WebKit commits the new scroll
            # position to the page layer. Cross a paint boundary before snapshotting.
            self.settled()
        data = (base64.b64decode(self.cdp.send("Page.captureScreenshot", {"format": "png",
                 "fromSurface": True})["data"]) if self.cdp else self.page.screenshot(scale="css", timeout=5000))
        self.shots += 1
        image = Image.open(io.BytesIO(data)).convert("RGB")
        try:
            self.drain()
            tags = set()
            for y in (7, image.height // 2 + 2, image.height - 8):
                bits = [image.getpixel((3*i+1, y)) for i in range(24)]
                if all(b in ((0, 0, 0), (255, 255, 255)) for b in bits):
                    tags.add(sum((b[0] == 255) << i for i, b in enumerate(bits)))
            require(len(tags) == 1, f"unreadable or ambiguous compositor frame tag: {tags}")
            number = tags.pop()
            sample = self.pending.get(number)
            require(sample and sample["source"] == "raf", f"unmatched compositor frame {number}")
            require(image.size == (sample["width"], sample["height"]), "screenshot size disagrees with sample")
            marker, center = paint(image, sample)
            path = f"{self.shots:04}-{self.feed}-{sample['id']}.png"
            (self.out / path).write_bytes(data)
            self.rows.write(json.dumps({"sample": number, "capture": path, "markerPixels": marker,
                                        "markerCenterX": center}) + "\n")
            self.pending = {k: v for k, v in self.pending.items() if k >= number - 10}
            return sample, marker, center
        except Exception:
            (self.out / "failing-frame.png").write_bytes(data)
            raise

    def label(self, label):
        self.page.evaluate("label => scrollAudit.label(label)", label)

    def scroll(self, y, label):
        self.page.evaluate("""([y,label]) => {
          scrollAudit.label(label);
          window.scrollTo(0, y);
          scrollAudit.mark();
        }
        """, [y, label])

    def settled(self):
        self.page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

    def offsets(self, state, active):
        base, maximum = self.page.evaluate("[scrollY, document.documentElement.scrollHeight - innerHeight]")
        frames = []
        last = base
        sign = -1 if maximum - base < 1 else 1
        for offset in OFFSETS:
            y = max(0, min(base + sign * offset, maximum))
            if y == last and frames:
                continue
            direction = "down" if y > last else "up" if y < last else "start"
            self.scroll(y, f"{state}:offset:{direction}:{offset}")
            capture = self.shot()
            require(abs(capture[0]["scrollY"] - y) <= 1,
                    f"{state}: captured scrollY {capture[0]['scrollY']} instead of {y}")
            frames.append((direction, capture))
            returning = direction == ("up" if sign > 0 else "down")
            if (state == "muted-auto" and self.viewport[0] >= 1300 and returning
                    and offset == 150 and not any(c[1] for d, c in frames if d == direction)):
                # Desktop hover stops when the card goes out from under the mouse.
                # Re-enter the media before continuing the reverse scroll.
                media = self.page.locator(f"#{self.feed} [data-lp-deck] {FEEDS[self.feed]}").first
                edge = media.bounding_box()["height"] - 8 if sign > 0 else 8
                media.hover(position={"x": 8, "y": edge})
                self.playing(self.feed, True)
            last = y
        self.settled()
        self.drain()
        for direction in ("down", "up"):
            captures = [f for d, f in frames if d == direction]
            require(captures, f"{state}: no {direction} captures")
            if active:
                require(any(count > 0 for _, count, _ in captures), f"{state}: no painted playback on {direction}")

    def touch(self, kind, x=None, y=None):
        self.cdp.send("Input.dispatchTouchEvent", {"type": kind,
                      "touchPoints": [] if x is None else [{"x": x, "y": y}]})

    def gestures(self, state, baseline, first):
        page = self.page
        width, height = self.viewport
        maximum = page.evaluate("document.documentElement.scrollHeight - innerHeight")
        for direction in (1, -1):
            self.scroll(baseline, f"{state}:gesture:recenter")
            self.settled()
            for gesture in range(2):
                start = page.evaluate("scrollY")
                runway = maximum - start if direction > 0 else start
                if runway < 300:
                    start = max(0, maximum - 300) if direction > 0 else min(300, maximum)
                    self.scroll(start, f"{state}:gesture:runway")
                    self.settled()
                    start = page.evaluate("scrollY")
                self.label(f"{state}:gesture:{'down' if direction > 0 else 'up'}:{gesture+1}")
                if self.cdp and width < 1300:
                    x, y = width / 2, height / 2 + direction * 150
                    self.touch("touchStart", x, y)
                elif width >= 1300:
                    box = first.bounding_box()
                    x = box["x"] + box["width"] / 2 if gesture == 0 else 4
                    y = max(15, min(height - 15, box["y"] + box["height"] / 2))
                    page.mouse.move(x, y)
                for delta in (100, 200, 300):
                    if self.cdp and width < 1300:
                        self.touch("touchMove", x, y - direction * delta)
                    elif width >= 1300:
                        page.mouse.wheel(0, direction * 100)
                    else:
                        self.scroll(start + direction * delta,
                                    f"{state}:scripted-gesture:{direction}:{gesture+1}:{delta}")
                    page.evaluate("scrollAudit.mark()")
                    self.shot()
                if self.cdp and width < 1300:
                    self.touch("touchEnd")
                self.settled()
                require(direction * (page.evaluate("scrollY") - start) > 1,
                        f"{state}: vertical gesture did not scroll in direction {direction}")

    def measure_swipe(self, deck):
        deck.evaluate("""el => {
          const cards = [...el.children];
          const pager = el.nextElementSibling.querySelector('[role=status]');
          const failures = [];
          el.swipeAudit = {failures, crossings: 0};
          let previous = 0, frame = 0;
          const measure = () => {
            frame = 0;
            const {left, right} = el.getBoundingClientRect();
            const positions = cards.map(card => card.getBoundingClientRect());
            const nearest = positions.reduce((i, r, j) =>
              Math.abs(r.left - left) < Math.abs(positions[i].left - left) ? j : i, 0);
            if (nearest !== previous) el.swipeAudit.crossings++;
            previous = nearest;
            if (pager.textContent !== `${nearest + 1} / ${cards.length}`)
              failures.push(`rank ${nearest + 1}: pager still reads ${pager.textContent} after one frame`);
            for (const [i, card] of cards.entries()) {
              if (Math.min(positions[i].right, right) - Math.max(positions[i].left, left) < 2) continue;
              for (const img of card.querySelectorAll('img')) {
                if (img.getBoundingClientRect().width && (!img.complete || !img.naturalWidth))
                  failures.push(`visible adjacent rank ${i + 1}: empty image tile`);
              }
            }
          };
          const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
          el.addEventListener('scroll', onScroll, {passive:true});
          el.swipeAudit.stop = () => {
            el.removeEventListener('scroll', onScroll);
            if (frame) cancelAnimationFrame(frame);
          };
        }""")

    def assert_swipe(self, deck):
        result = deck.evaluate("""el => {
          const {failures, crossings, stop} = el.swipeAudit;
          stop();
          delete el.swipeAudit;
          return {failures, crossings};
        }""")
        require(result["crossings"] and not result["failures"], f"fast swipe: {result}")

    def lateral(self, section):
        page = self.page
        deck = section.locator("[data-lp-deck]")
        pager = section.locator(".lp-feed-pager")
        status = pager.locator("[role=status]").element_handle()
        country = section.locator(".lp-feed-country select").input_value()
        deck.evaluate("el => el.scrollIntoView({block:'center'})")
        box = deck.bounding_box()
        x, y = box["x"] + box["width"] * .8, box["y"] + box["height"] / 2
        self.label("lateral")
        self.measure_swipe(deck)
        if self.cdp and self.viewport[0] < 1300:
            self.touch("touchStart", x, y)
            for fraction in (.15, .35, .6):
                self.touch("touchMove", x - box["width"] * fraction, y)
                self.shot()
            self.touch("touchEnd")
        elif self.viewport[0] >= 1300:
            page.mouse.move(x, y)
            page.mouse.wheel(box["width"] * .5, 0)
        else:
            deck.evaluate("el => el.scrollBy({left:el.firstElementChild.offsetWidth + 12,behavior:'instant'})")
        page.wait_for_function("el => el.scrollLeft > 1", arg=deck.element_handle())
        deck.evaluate("""el => new Promise(resolve => {
          let timer;
          const done = () => { el.removeEventListener('scroll', moved); resolve(); };
          const moved = () => { clearTimeout(timer); timer = setTimeout(done, 180); };
          el.addEventListener('scroll', moved, {passive:true});
          moved();
        })""")
        page.wait_for_function("el => el.innerText !== '1 / 10'", arg=status)
        self.assert_swipe(deck)
        pager.locator("button").first.focus()
        page.keyboard.press("Home")
        page.wait_for_function("el => el.scrollLeft === 0", arg=deck.element_handle())
        page.wait_for_function("el => el.innerText === '1 / 10'", arg=status)
        for index, text in ((1, "2 / 10"), (0, "1 / 10")):
            pager.locator("button").nth(index).click()
            page.wait_for_function("""([deck, status, rank, text]) => {
              const delta = deck.children[rank].getBoundingClientRect().left - deck.getBoundingClientRect().left;
              return Math.abs(delta) <= 1 && status.innerText === text;
            }""", arg=[deck.element_handle(), status, index, text])
            self.shot()
        require(section.locator(".lp-feed-country select").input_value() == country, "lateral input changed Country")

    def gaming_regressions(self):
        page = self.page
        deck = page.locator("#gaming [data-lp-deck]")
        pager = page.locator("#gaming .lp-feed-pager")
        status = pager.locator("[role=status]").element_handle()
        if self.viewport[0] == 1366:
            title = deck.locator(".gaming-title").first
            require(title.evaluate("""el => {
              const style = getComputedStyle(el);
              return style.userSelect ? style.userSelect === 'auto' : style.webkitUserSelect === 'text';
            }"""),
                    "desktop Gaming title is not selectable")
            page.wait_for_function("el => el.querySelector('img')?.naturalWidth > 0", arg=deck.element_handle())
            self.measure_swipe(deck)
            destination = deck.evaluate("""el => new Promise(resolve => {
              el.addEventListener('lp:deck-settled', () => resolve(el.scrollLeft), {once:true});
              el.scrollTo({left:1200, behavior:'smooth'});
            })""")
            require(destination >= 1000, f"Gaming multi-card scroll stopped at {destination}px")
            self.assert_swipe(deck)
            deck.evaluate("el => el.scrollTo({left:0,behavior:'instant'})")
            page.wait_for_function("el => el.textContent === '1 / 10'", arg=status)
        if self.viewport[0] in (390, 1366):
            pager.locator("button").last.focus()
            for _ in range(4):
                page.keyboard.press("ArrowRight")
                page.wait_for_timeout(80)
            page.wait_for_function("""([deck, status]) => deck.dataset.lpDeckState === 'IDLE' &&
              status.textContent === '5 / 10' &&
              Math.abs(deck.children[4].getBoundingClientRect().left - deck.getBoundingClientRect().left) <= 1
            """, arg=[deck.element_handle(), status])

    def case(self, name):
        self.feed = name
        page = self.page
        section = page.locator("#" + name)
        if name in ("yt-trending", "yt-music") and page.locator("#tm-tabs").is_visible():
            page.locator("#tm-tabs [data-tm=" + name.removeprefix("yt-") + "]").click()
        deck = section.locator("[data-lp-deck]")
        first = deck.locator(FEEDS[name]).first
        first.wait_for(state="visible")
        require(deck.locator(":scope > *").count() == 10, f"{name}: fixture rank count is not 10")
        page.evaluate("id => scrollAudit.start(id)", name)
        active = first.locator("iframe.lp-prev.on")
        center = first.evaluate("""el => {
          const {top, height} = el.getBoundingClientRect();
          return Math.round(scrollY + top + (height - innerHeight) / 2);
        }""")
        self.scroll(center, "baseline")
        self.settled()
        self.shot()
        if name == "news-front":
            sample, _, _ = self.shot()
            require(sample["first"]["overflow"] == "hidden" and
                    len(sample["newsControls"]) == 2 and all(sample["newsControls"]), "World News frame/controls missing")
            self.offsets("news", False)
            # Once past the wire, reverse through it and the sections around it.
            base = page.evaluate("scrollY")
            for offset in (450, 600, 750, 900, 750, 600, 450, 300, 150, 0):
                self.scroll(base + offset, f"news:surroundings:{offset}")
                self.shot()
        else:
            if self.viewport[0] >= 1300:
                first.hover()
            automatic = deck.locator("iframe.lp-prev.on")
            automatic.wait_for(state="attached")
            self.label("muted-auto")
            self.playing(name, True)
            self.offsets("muted-auto", True)
            baseline = page.evaluate("scrollY")
            # Desktop hover and touch viewport previews may stop when leaving the media.
            # Explicitly activate the first rank before the input and dock lanes.
            self.scroll(baseline, "activation:recenter")
            if self.viewport[0] >= 1300:
                first.hover()
            if self.viewport[0] < 1300 and not active.count():
                first.tap()
                active.wait_for(state="attached")
            else:
                active.wait_for(state="attached")
                first.locator(".lp-snd").click()
            tag = active.element_handle()
            self.label("explicit-unmute")
            self.playing(name, False)
            self.offsets("explicit-unmute", True)
            self.gestures("explicit-unmute", baseline, first)
            target, side = first.evaluate("""el => {
              const {top, bottom} = el.getBoundingClientRect();
              const below = Math.ceil(bottom + scrollY) + 24;
              return below <= document.documentElement.scrollHeight - innerHeight
                ? [below, 'below'] : [Math.max(0, Math.floor(top + scrollY - innerHeight) - 24), 'above'];
            }""")
            boundary = target - 24 if side == "below" else target + 24
            dock = page.locator(".lp-np.on")
            self.scroll(boundary + (5 if side == "below" else -5), "dock:jitter-enter")
            dock.wait_for(state="visible")
            for dy in (-5, 5, -5, 5):
                self.scroll(boundary + dy, "dock:jitter")
                self.settled()
                require(dock.is_visible(), "dock flickered across 10px visibility jitter")
            self.scroll(target, f"dock:out-{side}")
            page.locator(".lp-np.on").wait_for(state="visible")
            sample, count, _ = self.shot()
            require(sample["dock"] and not count and len(sample["presentations"]) == 1,
                    "dock did not present a single, parked-out-of-view player")
            self.scroll(baseline, f"dock:return-from-{side}")
            page.locator(".lp-np.on").wait_for(state="hidden")
            require(tag.evaluate("el => el.isConnected"), "dock transition replaced the iframe")
            self.playing(name, False)
            self.label("paused-poster")
            first.locator(".lp-play").click()
            active.and_(first.locator(".lp-paused")).wait_for(state="attached")
            for _ in range(2):
                sample, count, _ = self.shot()
            require(not count and sample["firstPoster"] and sample["presentations"][0]["paused"],
                    "paused player did not reveal its poster")
        self.lateral(section)
        page.evaluate("""() => {
          document.querySelectorAll('.lp-home > [data-lp-feed]').forEach(el => window.lpStopPreviewIn?.(el));
          scrollAudit.stop();
        }""")
        self.drain()

    def playing(self, name, muted):
        proof = []
        for _ in range(14):
            sample, count, center = self.shot()
            players = sample["presentations"]
            if (count > 20 and players and players[0]["section"] == name and
                    (state := players[0]["player"]) and state["ready"] and state["playerState"] == 1 and
                    state["muted"] is muted):
                proof.append(center)
                if max(proof) - min(proof) > 2:
                    return
        raise AssertionError(f"{name}: did not see ready, moving fixture pixels (muted={muted})")


def run_view(browser, playwright, engine, url, out, viewport):
    width, height = viewport
    profile = ("iPad (scripted)" if width >= 768 else "iPhone (scripted)") if engine == "webkit" else (
        "Android tablet (CDP touch)" if width >= 768 else "Android phone (CDP touch)")
    mobile = width < 1300
    descriptor = ("iPad Pro 11" if width >= 768 else "iPhone 13") if engine == "webkit" else "Pixel 7"
    options = {**playwright.devices[descriptor]} if mobile else {}
    options.pop("default_browser_type", None)
    if not mobile:
        profile = "desktop (native wheel)"
    size = {"width": width, "height": height}
    options.update(viewport=size, screen=size, device_scale_factor=1, locale="en-US", service_workers="block")
    out.mkdir(parents=True, exist_ok=True)
    context = browser.new_context(**options)
    parsed = urlsplit(url)
    context.route("**/*", lambda route: route_request(route, (parsed.scheme, parsed.netloc)))
    page = context.new_page()
    page.set_default_timeout(7500)
    crashes = []
    page.on("crash", lambda _: crashes.append(True))
    page.add_init_script(AUDIT)
    audit = Audit(page, engine, viewport, profile, out)
    try:
        response = page.goto(url, wait_until="domcontentloaded")
        require(response and response.ok, "homepage did not load")
        actual = page.evaluate("""() => [matchMedia('(hover:hover) and (pointer:fine)').matches,
                                    matchMedia('(hover:none) and (pointer:coarse)').matches,
                                    navigator.maxTouchPoints > 0]""")
        require(actual[:2] == [not mobile, mobile] and (engine == "webkit" or actual[2] == mobile),
                f"wrong pointer branch: {actual}")
        # Load both chart scripts and the lazy Gaming adapter through their real anchors.
        for name in ("yt-music", "fashion", "food", "gaming", "news-front"):
            page.evaluate("id => { location.hash = id; }", name)
            page.locator("#" + name + " [data-lp-deck]").wait_for(state="attached")
        page.evaluate("history.replaceState(null, '', location.pathname + location.search)")
        for name in FEEDS:
            audit.case(name)
        require(not crashes and audit.shots > 0, "page crashed or no samples")
        if width in (390, 1366):
            page.mouse.move(0, 0)
            page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
            page.screenshot(path=out / "homepage.png", full_page=True, scale="css", timeout=10000)
        query = parse_qs(parsed.query)
        query["lang"] = ["pt"]
        localized = urlunsplit(parsed._replace(query=urlencode(query, doseq=True), fragment="gaming"))
        page.goto(localized, wait_until="domcontentloaded")
        page.locator("#gaming .gaming-meta").first.wait_for(state="attached")
        require(page.locator("html").get_attribute("lang") == "pt-BR", "Gaming locale not applied")
        require(page.locator("#gaming-title").inner_text() == "Índice de Games", "Gaming heading untranslated")
        require(all("no ranking do YouTube" in rank for rank in page.locator(".gaming-rank").all_text_contents()),
                "Gaming chart rank untranslated")
        require(all("visualizações" in meta and not meta.endswith(" views")
                    for meta in page.locator(".gaming-meta").all_text_contents()), "Gaming views untranslated")
        audit.gaming_regressions()
        print(f"PASS {engine} {width}x{height} · {profile} · 6 feeds · {audit.shots} matched PNGs", flush=True)
    except Exception:
        print(f"FAIL {engine} {width}x{height} {audit.feed or 'setup'}", file=sys.stderr, flush=True)
        try:
            audit.drain()
        except Exception:
            pass
        if not (out / "failing-frame.png").exists() and not crashes:
            try:
                page.screenshot(path=out / "failing-frame.png", timeout=2500)
            except Exception:
                pass
        raise
    finally:
        audit.rows.close()
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True)
    parser.add_argument("--engine", required=True, choices=("chromium", "webkit"))
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--width", type=int, action="append", choices=[width for width, _ in VIEWS])
    args = parser.parse_args()
    views = [view for view in VIEWS if not args.width or view[0] in args.width]
    with sync_playwright() as playwright:
        browser = getattr(playwright, args.engine).launch()
        for width, height in views:
            run_view(browser, playwright, args.engine, args.url, args.out / f"{width}x{height}", (width, height))
        browser.close()
    print(f"PASS {args.engine}: all {len(views)} selected viewports; artifacts: {args.out.resolve()}")


if __name__ == "__main__":
    main()
