#!/usr/bin/env python3
"""Browser checks for the Novel Reader and the dictionary search box.

Covers:
  * Reader position is unchanged by opening/closing the word popup, saving a word
    (success, pending after failed enrichment, duplicate), and slow enrichment.
  * Arrow/Page keys, Escape, Tab focus and pointer taps inside the popup do not turn pages.
  * Dictionary suggestions: loading row while the remote request is pending, removal on
    success, failure and empty results, and local suggestions usable while loading.

Setup (no npm dependency):
    pip install playwright && python -m playwright install chromium
    npm run dev -- --port 5173 &          # or set APP_URL to a running server
    python tests/browser/run_browser_checks.py [desktop tablet mobile]

Network: dictionary and suggestion requests are answered by Playwright route mocks, so
no real dictionary service is contacted. Exit code is non-zero if any check fails.
"""
import json
import os
import re
import sys
import tempfile
import time
import zipfile

from playwright.sync_api import sync_playwright

APP_URL = os.environ.get('APP_URL', 'http://localhost:5173/')
CHROMIUM_PATH = os.environ.get('CHROMIUM_PATH') or None
VIEWPORTS = {
    'desktop': {'width': 1366, 'height': 860, 'touch': False},
    'tablet': {'width': 820, 'height': 1180, 'touch': True},
    'mobile': {'width': 390, 'height': 844, 'touch': True},
}
STATE_KEY = 'lexiflow-state-v1'
BOOK_TITLE = 'Position Test Book'
MIN_WORDS = 1  # real pages are checked against the sampled value, not a fixed number

results = []


def record(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)


# ---------------------------------------------------------------------------
# EPUB fixture, generated at run time (no binary file in the repository)
# ---------------------------------------------------------------------------

SENTENCES = [
    'The traveller walked slowly through the ancient village, noticing every window and every old stone wall.',
    'Beyond the river the hills grew steep, and the path narrowed between tall grass and silent pines.',
    'She stopped near a well, listened to the water, and wrote a short note about the weather.',
    'Merchants opened their shutters early, calling out prices for bread, honey, salt, and dried fruit.',
    'A dog barked once from the courtyard, then settled again beside the fountain in the square.',
    'The letter had arrived three days late, but its words were as warm as the afternoon sun.',
]


def chapter_xhtml(title, paragraphs):
    body = ''.join(f'<p>{p}</p>' for p in paragraphs)
    return (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en"><head><title>' + title + '</title></head>'
        f'<body><h1>{title}</h1>{body}</body></html>'
    )


def build_epub(path):
    chapters = []
    for index in range(3):
        paragraphs = []
        for n in range(14):
            sentences = [SENTENCES[(index * 7 + n + k) % len(SENTENCES)] for k in range(3)]
            paragraphs.append(' '.join(sentences))
        chapters.append((f'Chapter {["One", "Two", "Three"][index]}', paragraphs))
    manifest = ''.join(f'<item id="c{i + 1}" href="ch{i + 1}.xhtml" media-type="application/xhtml+xml"/>' for i in range(3))
    spine = ''.join(f'<itemref idref="c{i + 1}"/>' for i in range(3))
    opf = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">'
        f'<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{BOOK_TITLE}</dc:title>'
        '<dc:creator>Test Author</dc:creator><dc:language>en</dc:language><dc:description>Fixture.</dc:description>'
        '<dc:identifier id="id">urn:uuid:position-test-book</dc:identifier></metadata>'
        f'<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>{manifest}</manifest>'
        f'<spine>{spine}</spine></package>'
    )
    nav = (
        '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Nav</title></head>'
        '<body><nav epub:type="toc" xmlns:epub="http://www.idpf.org/2007/ops"><ol>'
        + ''.join(f'<li><a href="ch{i + 1}.xhtml">{chapters[i][0]}</a></li>' for i in range(3))
        + '</ol></nav></body></html>'
    )
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
        z.writestr('META-INF/container.xml',
                   '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr('OEBPS/content.opf', opf)
        z.writestr('OEBPS/nav.xhtml', nav)
        for i, (title, paragraphs) in enumerate(chapters):
            z.writestr(f'OEBPS/ch{i + 1}.xhtml', chapter_xhtml(title, paragraphs))
    return path


# ---------------------------------------------------------------------------
# Session helpers
# ---------------------------------------------------------------------------

class Session:
    def __init__(self, p, viewport, mode):
        cfg = VIEWPORTS[viewport]
        launch = {'headless': True}
        if CHROMIUM_PATH:
            launch['executable_path'] = CHROMIUM_PATH
            launch['args'] = ['--no-sandbox']
        self.browser = p.chromium.launch(**launch)
        self.ctx = self.browser.new_context(viewport={'width': cfg['width'], 'height': cfg['height']},
                                            has_touch=cfg['touch'], is_mobile=viewport == 'mobile')
        self.page = self.ctx.new_page()
        self.page.set_default_timeout(15000)
        self.errors = []
        self.failed_requests = []
        self.page.on('pageerror', lambda e: self.errors.append(f'pageerror: {e}'))
        self.page.on('console', lambda m: self.errors.append(f'console.error: {m.text}') if m.type == 'error' else None)
        self.page.on('requestfailed', lambda r: self.failed_requests.append(r.url[:120]))
        self.viewport = viewport
        self.mode = mode

    def goto_app(self):
        self.page.goto(APP_URL)
        self.page.wait_for_load_state('networkidle')

    def nav(self, label):
        menu = self.page.get_by_role('button', name='Open navigation', exact=True)
        if menu.count() and menu.first.is_visible():
            menu.first.click()
            self.page.wait_for_timeout(250)
        link = self.page.locator('button.nav-link', has_text=label)
        if link.count():
            link.first.click()
        else:
            self.page.get_by_role('button', name=label, exact=True).first.click()
        self.page.wait_for_timeout(400)

    def close(self):
        self.browser.close()

    def stored_words(self):
        return self.page.evaluate(
            "(key) => (JSON.parse(localStorage.getItem(key) || '{}').customWords || [])", STATE_KEY)

    def ensure_dictionary_routes(self, mode='none'):
        """Dictionary lookups: 'none' = no mock (requests fail quickly in the sandbox),
        'fail' = abort, 'entry' = valid entry now, 'hold' = valid entry once release() is called.
        Held requests are answered from the test thread, so the page is really pending meanwhile."""
        self.held = []

        def fulfil(route):
            word = route.request.url.rstrip('/').split('/')[-1].split('?')[0]
            body = [{
                'word': word, 'phonetic': '/x/', 'phonetics': [{'text': '/x/'}],
                'meanings': [{'partOfSpeech': 'adjective', 'definitions': [{'definition': 'dictionary meaning for ' + word, 'example': 'an example'}], 'synonyms': ['fast'], 'antonyms': ['slow']}],
                'license': {'name': 'CC BY-SA 4.0', 'url': 'https://creativecommons.org/licenses/by-sa/4.0/'},
                'sourceUrls': [f'https://en.wiktionary.org/wiki/{word}'],
            }]
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(body))

        def handler(route):
            if mode == 'fail':
                return route.abort()
            if mode == 'entry':
                return fulfil(route)
            if mode == 'hold':
                self.held.append(route)
                return None
            return route.continue_()
        self.dictionary_fulfil = fulfil
        self.ctx.route(re.compile(r'https://(api\.dictionaryapi\.dev|en\.wiktionary\.org/api/rest_v1)/.*'), handler)

    def release_held(self):
        routes, self.held = self.held, []
        for route in routes:
            self.dictionary_fulfil(route)
        return len(routes)


def open_book(s):
    pg = s.page
    s.goto_app()
    s.nav('Bookshelf')
    pg.locator('input[type=file]').first.set_input_files(FIXTURE_PATH)
    pg.wait_for_timeout(1500)
    pg.locator('button.bs-card').filter(has_text=BOOK_TITLE).first.click()
    pg.wait_for_timeout(400)
    pg.get_by_role('button', name=re.compile(r'^(Read|Continue reading)$')).first.click()
    pg.wait_for_timeout(1500)
    set_mode(s, s.mode)


def set_mode(s, mode):
    pg = s.page
    pg.get_by_role('button', name='Contents and settings').click()
    pg.wait_for_timeout(300)
    pg.get_by_role('button', name='Slide' if mode == 'slide' else 'Scroll', exact=True).click()
    pg.wait_for_timeout(300)
    pg.get_by_role('button', name='Close', exact=True).first.click()
    pg.wait_for_timeout(500)


def position(s):
    return s.page.evaluate("""() => {
      const epub = document.querySelector('.rdr-epub');
      const scroll = document.querySelector('.rdr-scroll');
      const pages = document.querySelector('.rdr-pages');
      const vp = document.querySelector('.rdr-viewport');
      const chapter = epub ? epub.dataset.section : null;
      const translate = pages ? pages.style.transform : '';
      const top = scroll ? Math.round(scroll.scrollTop) : null;
      const visible = (() => {
        const box = (scroll || vp);
        if (!box) return null;
        const r = box.getBoundingClientRect();
        const p = [...document.querySelectorAll('.rdr-flow p, .rdr-pages p')].find(x => x.getBoundingClientRect().bottom > r.top + 4);
        return p ? p.textContent.slice(0, 40) : null;
      })();
      return { chapter, translate, top, visible };
    }""")


def pick_word(s):
    """Select a five-letter-plus word that is fully visible in the upper part of the reading area."""
    return s.page.evaluate("""() => {
      const inner = document.querySelector('.rdr-flow, .rdr-pages');
      const box = (document.querySelector('.rdr-scroll') || document.querySelector('.rdr-viewport') || inner).getBoundingClientRect();
      const limit = box.top + (box.bottom - box.top) * 0.55;
      const walker = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        const re = /[A-Za-z]{5,}/g; let m;
        while ((m = re.exec(n.textContent))) {
          const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
          const b = r.getBoundingClientRect();
          if (b.top > box.top + 20 && b.bottom < limit && b.left > box.left + 8 && b.right < box.right - 8) {
            const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
            return m[0];
          }
        }
      }
      return null;
    }""")


def open_popup_for_word(s):
    pg = s.page
    word = pick_word(s)
    if not word:
        return None
    chip = pg.locator('button.bs-lookup-chip')
    chip.first.wait_for(timeout=8000)
    chip.first.click()
    pg.locator('.bs-word-popup').first.wait_for(timeout=8000)
    pg.wait_for_timeout(300)
    return word


def sample_position(s, seconds=2.0, step=0.1):
    base = position(s)
    samples = []
    end = time.time() + seconds
    while time.time() < end:
        samples.append(position(s))
        s.page.wait_for_timeout(int(step * 1000))
    moved = [x for x in samples if x != base]
    return base, moved


def assert_still(s, name, seconds=2.0):
    base, moved = sample_position(s, seconds)
    record(name, not moved, f'base={base} moved_samples={len(moved)}' + (f' first={moved[0]}' if moved else ''))
    return base


# ---------------------------------------------------------------------------
# Reader checks
# ---------------------------------------------------------------------------

def reader_checks(viewport, mode):
    tag = f'{viewport}/{mode}'
    with sync_playwright() as p:
        s = Session(p, viewport, mode)
        s.ensure_dictionary_routes('none')
        open_book(s)
        pg = s.page
        # Move off the first page so the position is not the trivial start.
        pg.get_by_role('button', name='Next page').first.click()
        pg.wait_for_timeout(500)
        if mode == 'scroll':
            pg.evaluate("() => { const sc = document.querySelector('.rdr-scroll'); if (sc) sc.scrollTop = Math.floor((sc.scrollHeight - sc.clientHeight) * 0.4); }")
            pg.wait_for_timeout(400)
        start = position(s)
        record(f'{tag} start position is non-trivial', start['chapter'] is not None and (start['top'] or 0) > 0 or (start['translate'] not in ('', 'translateX(0px)')), json.dumps(start)[:160])

        # 1. open and close the popup without saving
        word = open_popup_for_word(s)
        record(f'{tag} popup opens on a selected word', word is not None)
        if word:
            assert_still(s, f'{tag} position unchanged while the popup is open', 1.0)
            pg.get_by_role('button', name='Close dictionary').first.click()
            pg.wait_for_timeout(500)
            assert_still(s, f'{tag} position unchanged after closing the popup', 1.0)

        # 2. successful save (dictionary unavailable, so the word is saved as pending)
        word = open_popup_for_word(s)
        if word:
            pg.get_by_role('button', name='Save to My Words…').first.click()
            pg.wait_for_timeout(300)
            pg.get_by_role('button', name='Save to My Words', exact=True).first.click()
            base = assert_still(s, f'{tag} position unchanged during and after a successful save', 2.0)
            saved = [w for w in s.stored_words() if w['word'].lower() == word.lower()]
            record(f'{tag} word saved once with reading context', len(saved) == 1 and saved[0].get('context', {}).get('sentence'),
                   json.dumps({k: saved[0].get(k) for k in ('enrichmentStatus', 'phonetic')}) if saved else 'missing')
            ctx = saved[0].get('context', {}) if saved else {}
            record(f'{tag} saved context has book, chapter and paragraph',
                   ctx.get('title') == BOOK_TITLE and bool(ctx.get('chapterTitle')) and ctx.get('paragraph') is not None,
                   f"title={ctx.get('title')} chapter={ctx.get('chapterTitle')} paragraph={ctx.get('paragraph')}")
            # 3. duplicate: the same word in the library is not offered for saving again
            pg.get_by_role('button', name='Close dictionary').first.click() if pg.get_by_role('button', name='Close dictionary').count() else None
            pg.wait_for_timeout(400)
            again = open_popup_for_word(s)
            if again:
                duplicate_offered = pg.locator('.bs-word-popup').first.get_by_role('button', name='Save to My Words…').count()
                record(f'{tag} duplicate word is not offered for saving again', duplicate_offered == 0 or again.lower() != word.lower(), f'save_buttons={duplicate_offered}')
                assert_still(s, f'{tag} position unchanged when a saved word is looked up again', 1.0)
                pg.get_by_role('button', name='Close dictionary').first.click()
                pg.wait_for_timeout(400)
        s.close()
        record(f'{tag} no uncaught page errors', not [e for e in s.errors if e.startswith('pageerror')], '; '.join(e[:100] for e in s.errors if e.startswith('pageerror'))[:200])


def reader_enrichment_checks(viewport, mode):
    tag = f'{viewport}/{mode}/enrichment'
    with sync_playwright() as p:
        # a) slow enrichment: Save is disabled while the lookup runs and the reader does not move
        s = Session(p, viewport, mode)
        s.ensure_dictionary_routes('hold')
        open_book(s)
        pg = s.page
        pg.get_by_role('button', name='Next page').first.click()
        pg.wait_for_timeout(500)
        if mode == 'scroll':
            pg.evaluate("() => { const sc = document.querySelector('.rdr-scroll'); if (sc) sc.scrollTop = Math.floor((sc.scrollHeight - sc.clientHeight) * 0.4); }")
            pg.wait_for_timeout(400)
        word = open_popup_for_word(s)
        if word:
            pg.get_by_role('button', name='Save to My Words…').first.click()
            pg.wait_for_timeout(200)
            dialog_save = pg.get_by_role('button', name='Save to My Words', exact=True).first
            disabled_during = dialog_save.is_disabled()
            record(f'{tag} save is disabled while dictionary details load', disabled_during)
            base, moved = sample_position(s, 3.0)
            record(f'{tag} position unchanged while enrichment is pending', not moved, f'moved_samples={len(moved)}')
            record(f'{tag} the lookup request is really pending during that time', len(s.held) >= 1, f'held={len(s.held)}')
            s.release_held()
            pg.wait_for_timeout(600)
            dialog_save.click()
            pg.wait_for_timeout(500)
            sample_position(s, 1.0)
            saved = [w for w in s.stored_words() if w['word'].lower() == word.lower()]
            record(f'{tag} enriched save keeps dictionary detail', bool(saved) and saved[0].get('enrichmentStatus') == 'enriched'
                   and bool(saved[0].get('senses')) and saved[0].get('context', {}).get('sentence'),
                   json.dumps({k: saved[0].get(k) for k in ('enrichmentStatus', 'phonetic', 'type', 'meaning')})[:200] if saved else 'missing')
            assert_still(s, f'{tag} position unchanged after enriched save', 1.0)
        s.close()

    with sync_playwright() as p:
        # b) failed enrichment: the word is still saved as pending with its context
        s = Session(p, viewport, mode)
        s.ensure_dictionary_routes('fail')
        open_book(s)
        pg = s.page
        pg.get_by_role('button', name='Next page').first.click()
        pg.wait_for_timeout(500)
        word = open_popup_for_word(s)
        if word:
            pg.get_by_role('button', name='Save to My Words…').first.click()
            pg.wait_for_timeout(1200)
            # Dictionary unavailable: the dialog says so, but saving is still allowed.
            save_btn = pg.get_by_role('button', name='Save to My Words', exact=True).first
            record(f'{tag} save stays enabled when the dictionary fails', save_btn.is_enabled())
            base = position(s)
            save_btn.click()
            assert_still(s, f'{tag} position unchanged after saving with a failed dictionary', 2.0)
            saved = [w for w in s.stored_words() if w['word'].lower() == word.lower()]
            record(f'{tag} failed enrichment saves as pending with context',
                   bool(saved) and saved[0].get('enrichmentStatus') == 'pending' and saved[0].get('context', {}).get('sentence'),
                   json.dumps({k: saved[0].get(k) for k in ('enrichmentStatus', 'phonetic', 'meaning')})[:200] if saved else 'missing')
        s.close()
        record(f'{tag} no uncaught page errors', not [e for e in s.errors if e.startswith('pageerror')])


def reader_input_checks(viewport, mode):
    tag = f'{viewport}/{mode}/input'
    with sync_playwright() as p:
        s = Session(p, viewport, mode)
        s.ensure_dictionary_routes('none')
        open_book(s)
        pg = s.page
        pg.get_by_role('button', name='Next page').first.click()
        pg.wait_for_timeout(500)
        if mode == 'scroll':
            pg.evaluate("() => { const sc = document.querySelector('.rdr-scroll'); if (sc) sc.scrollTop = Math.floor((sc.scrollHeight - sc.clientHeight) * 0.4); }")
            pg.wait_for_timeout(400)
        word = open_popup_for_word(s)
        if word:
            # Focus inside the popup, then arrow and page keys must not turn the page.
            pg.locator('.bs-word-popup').first.get_by_role('button').first.focus()
            before = position(s)
            for key in ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp']:
                pg.keyboard.press(key)
                pg.wait_for_timeout(150)
            after = position(s)
            record(f'{tag} arrow and page keys inside the popup do not turn pages', before == after,
                   f'before={before} after={after}' if before != after else '')
            # Tab moves focus between popup controls and does not navigate.
            pg.keyboard.press('Tab')
            pg.keyboard.press('Shift+Tab')
            pg.wait_for_timeout(200)
            record(f'{tag} focus changes inside the popup do not navigate', position(s) == before)
            # Escape closes the popup and leaves the reader where it was.
            pg.keyboard.press('Escape')
            pg.wait_for_timeout(500)
            record(f'{tag} Escape closes the popup', pg.locator('.bs-word-popup').count() == 0)
            record(f'{tag} Escape does not move the reader', position(s) == before)
            # Pointer tap on popup text near the reader's left edge does not turn the page.
            word = open_popup_for_word(s)
            if word:
                popup = pg.locator('.bs-word-popup').first
                box = popup.bounding_box()
                before = position(s)
                pg.mouse.click(box['x'] + 6, box['y'] + box['height'] / 2)
                pg.wait_for_timeout(300)
                record(f'{tag} tap on the popup edge does not turn the page', position(s) == before)
                pg.get_by_role('button', name='Close dictionary').first.click()
                pg.wait_for_timeout(300)
            # Arrow keys turn pages again once nothing is open (normal navigation preserved).
            pg.evaluate("() => document.activeElement && document.activeElement.blur()")
            before = position(s)
            pg.keyboard.press('ArrowRight')
            pg.wait_for_timeout(400)
            record(f'{tag} ArrowRight still turns the page when no dialog is open', position(s) != before)
        s.close()
        record(f'{tag} no uncaught page errors', not [e for e in s.errors if e.startswith('pageerror')])


# ---------------------------------------------------------------------------
# Dictionary suggestions loading state
# ---------------------------------------------------------------------------

def suggestion_checks(viewport):
    tag = f'{viewport}/suggestions'
    held = []

    def install(s, mode):
        """mode: 'hold' (answer when released), 'fail' (abort), 'empty' (no titles)."""
        held.clear()

        def opensearch(route):
            if mode == 'fail':
                return route.abort()
            if mode == 'empty':
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(['zqx', [], [], []]))
            held.append(route)
            return None
        s.ctx.route(re.compile(r'https://en\.wiktionary\.org/w/api\.php.*'), opensearch)

    def release(mode_titles=('abacus', 'abbey', 'abdomen')):
        routes = list(held)
        held.clear()
        for route in routes:
            route.fulfill(status=200, content_type='application/json', body=json.dumps(['ab', list(mode_titles), [], []]))
        return len(routes)

    with sync_playwright() as p:
        s = Session(p, viewport, 'slide')
        pg = s.page
        install(s, 'hold')
        s.ensure_dictionary_routes('none')
        s.goto_app()
        s.nav('Dictionary')
        pg.wait_for_timeout(500)
        box = pg.get_by_role('combobox', name='Word to look up')
        box.click()
        box.fill('ab')
        pg.wait_for_timeout(700)  # past the 300 ms debounce, so the remote request is in flight
        local = pg.locator('[role=option]').all_inner_texts()
        record(f'{tag} local suggestions show immediately', len(local) > 0, f'options={local}')
        record(f'{tag} loading row is visible while the remote request is pending', pg.locator('.suggestion-loading').count() == 1 and len(held) == 1, f'held={len(held)}')
        record(f'{tag} list is marked busy while loading', pg.locator('[role=listbox]').get_attribute('aria-busy') == 'true')
        first_local = pg.locator('[role=option]').first
        first_local_text = first_local.inner_text().split('\n')[0].strip()
        if viewport == 'mobile':
            first_local.tap()
        else:
            first_local.click()
        pg.wait_for_timeout(500)
        record(f'{tag} a local suggestion can be chosen while remote results load', box.input_value().lower() == first_local_text.lower(),
               f'value={box.input_value()} option={first_local_text}')
        box.fill('ab')
        pg.wait_for_timeout(700)
        record(f'{tag} loading row is still shown until the response arrives', pg.locator('.suggestion-loading').count() == 1)
        release()
        pg.wait_for_timeout(500)
        record(f'{tag} loading row disappears when suggestions arrive', pg.locator('.suggestion-loading').count() == 0)
        texts = pg.locator('[role=option]').all_inner_texts()
        record(f'{tag} remote suggestions are displayed after loading', any('abacus' in t for t in texts) and any('abandon' in t for t in texts), str(texts)[:160])
        s.close()
        record(f'{tag} no uncaught page errors (loading run)', not [e for e in s.errors if e.startswith('pageerror')])

    with sync_playwright() as p:
        s = Session(p, viewport, 'slide')
        pg = s.page
        install(s, 'fail')
        s.ensure_dictionary_routes('none')
        s.goto_app()
        s.nav('Dictionary')
        box = pg.get_by_role('combobox', name='Word to look up')
        box.click()
        box.fill('ab')
        pg.wait_for_timeout(1000)
        record(f'{tag} loading row clears when the remote request fails', pg.locator('.suggestion-loading').count() == 0)
        record(f'{tag} local suggestions remain after a remote failure', pg.locator('[role=option]').count() > 0)
        s.close()

    with sync_playwright() as p:
        s = Session(p, viewport, 'slide')
        pg = s.page
        install(s, 'empty')
        s.ensure_dictionary_routes('none')
        s.goto_app()
        s.nav('Dictionary')
        box = pg.get_by_role('combobox', name='Word to look up')
        box.click()
        box.fill('zqx')
        pg.wait_for_timeout(1000)
        record(f'{tag} empty remote result clears loading and shows the empty message',
               pg.locator('.suggestion-loading').count() == 0 and pg.locator('.suggestion-empty').count() == 1)
        s.close()


FIXTURE_PATH = None


def main(argv):
    global FIXTURE_PATH
    selected = argv[1:] or list(VIEWPORTS)
    tmp = tempfile.mkdtemp(prefix='lexiflow-epub-')
    FIXTURE_PATH = build_epub(os.path.join(tmp, 'position-test.epub'))
    for viewport in selected:
        for mode in ['slide', 'scroll']:
            reader_checks(viewport, mode)
            reader_enrichment_checks(viewport, mode)
            reader_input_checks(viewport, mode)
        suggestion_checks(viewport)
    passed = sum(1 for _, ok, _ in results if ok)
    failed = [(n, d) for n, ok, d in results if not ok]
    print(f'SUMMARY {passed}/{len(results)} passed')
    for name, detail in failed:
        print(f'  FAILED: {name} {detail}')
    return 0 if not failed else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv))
