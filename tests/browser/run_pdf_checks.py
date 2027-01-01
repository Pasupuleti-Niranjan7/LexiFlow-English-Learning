#!/usr/bin/env python3
"""Browser checks for the PDF reader: selectable text, lookup, saving, position, and
non-selectable pages.

Covers, for desktop (1366x860), tablet (820x1180), and mobile (390x844), in slide and scroll modes:
  * the text layer exists and a word can be selected;
  * the lookup chip opens the dictionary popup;
  * saving stores the PDF title and page number, and does not change the page;
  * saving again is refused (one record only);
  * a failed dictionary lookup does not stop a word being saved;
  * a page with no text layer shows an explanation, and the reader keeps working.

Dictionary responses are MOCKED with Playwright route mocks ("mocked" in the output). The real
dictionary services are never contacted. Sandbox network failures are reported separately.

Setup (no npm dependency):
    pip install playwright && python -m playwright install chromium
    npm run dev -- --port 5173 &          # or set APP_URL to a running server
    python tests/browser/run_pdf_checks.py [desktop tablet mobile]

Fixtures: PDF_TEXT (a PDF with selectable text, two pages) and PDF_SCANNED (a PDF whose only
page content is an image). Set them with env vars; defaults are under /tmp/fx.
Exit code is non-zero if any check fails.
"""
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

APP_URL = os.environ.get('APP_URL', 'http://localhost:5173/')
CHROMIUM_PATH = os.environ.get('CHROMIUM_PATH') or None
PDF_TEXT = os.environ.get('PDF_TEXT', '/tmp/fx/test.pdf')
PDF_SCANNED = os.environ.get('PDF_SCANNED', '/tmp/fx/scanned.pdf')
VIEWPORTS = {
    'desktop': {'width': 1366, 'height': 860, 'touch': False},
    'tablet': {'width': 820, 'height': 1180, 'touch': True},
    'mobile': {'width': 390, 'height': 844, 'touch': True},
}
STATE_KEY = 'lexiflow-state-v1'
results = []


def record(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)


class Session:
    def __init__(self, p, viewport):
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
        self.failed = []
        self.page.on('pageerror', lambda e: self.errors.append(f'pageerror: {e}'))
        self.page.on('console', lambda m: self.errors.append(f'console.error: {m.text}') if m.type == 'error' else None)
        self.page.on('requestfailed', lambda r: self.failed.append(r.url[:100]))
        self.mode = 'none'
        self.held = []

    def dictionary_routes(self, mode):
        """'mock' = a valid MOCKED entry; 'fail' = the request is aborted (sandbox-style failure)."""
        self.mode = mode

        def fulfil(route):
            word = route.request.url.rstrip('/').split('/')[-1].split('?')[0]
            body = [{
                'word': word, 'phonetic': '/x/', 'phonetics': [{'text': '/x/'}],
                'meanings': [{'partOfSpeech': 'adjective', 'definitions': [{'definition': 'MOCKED meaning for ' + word, 'example': 'MOCKED example'}], 'synonyms': ['fast'], 'antonyms': ['slow']}],
                'license': {'name': 'CC BY-SA 4.0', 'url': 'https://creativecommons.org/licenses/by-sa/4.0/'},
                'sourceUrls': [f'https://en.wiktionary.org/wiki/{word}'],
            }]
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(body))

        def handler(route):
            if self.mode == 'fail':
                return route.abort()
            if self.mode == 'mock':
                return fulfil(route)
            return route.continue_()
        self.ctx.route(re.compile(r'https://(api\.dictionaryapi\.dev|en\.wiktionary\.org/api/rest_v1)/.*'), handler)

    def stored_words(self):
        raw = self.page.evaluate(f"() => localStorage.getItem('{STATE_KEY}')")
        return json.loads(raw).get('customWords', []) if raw else []

    def page_indicator(self):
        text = self.page.locator('text=/(Page|Chapter) \\d+ of \\d+/').first.inner_text()
        return text.strip()

    def close(self):
        self.browser.close()


def open_pdf(s, path):
    s.page.goto(APP_URL)
    s.page.wait_for_timeout(800)
    menu = s.page.get_by_role('button', name='Open navigation', exact=True)
    if menu.count() and menu.first.is_visible():
        menu.first.click()
        s.page.wait_for_timeout(300)
    link = s.page.locator('button.nav-link', has_text='Bookshelf')
    if link.count():
        link.first.click()
    else:
        s.page.get_by_role('button', name='Bookshelf', exact=True).first.click()
    s.page.wait_for_timeout(500)
    s.page.locator('input[type=file]').first.set_input_files(path)
    s.page.wait_for_timeout(2500)
    s.page.locator('button.bs-card').first.click()
    s.page.wait_for_timeout(400)
    s.page.get_by_role('button', name=re.compile(r'^(Read|Continue reading)$')).first.click()
    s.page.wait_for_timeout(2000)


def set_scroll_mode(s):
    s.page.get_by_role('button', name='Contents and settings').click()
    s.page.wait_for_timeout(300)
    s.page.get_by_role('button', name='Scroll', exact=True).click()
    s.page.wait_for_timeout(300)
    s.page.get_by_role('button', name='Close', exact=True).first.click()
    s.page.wait_for_timeout(600)


def select_word(s, word):
    """Selects one occurrence of `word` inside a PDF text layer. Returns True if found."""
    return s.page.evaluate("""(word) => {
      const spans = [...document.querySelectorAll('[data-pdf-page] .rdr-pdf-textlayer span, .rdr-pdf-textlayer span')];
      for (const span of spans) {
        const node = span.firstChild;
        if (!node || node.nodeType !== 3) continue;
        const at = node.textContent.indexOf(word);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at); range.setEnd(node, at + word.length);
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
        return true;
      }
      return false;
    }""", word)


def text_layer_text(s):
    return s.page.evaluate("() => [...document.querySelectorAll('.rdr-pdf-textlayer')].map(e => e.textContent).join(' ')")


def lookup_and_save(s, word):
    """Selects a word, opens the chip, then saves from the popup. Returns the popup status text."""
    # Close any open popup and clear the previous selection, as a learner would before selecting again.
    s.page.keyboard.press('Escape')
    s.page.wait_for_timeout(300)
    s.page.evaluate("() => getSelection().removeAllRanges()")
    s.page.wait_for_timeout(200)
    if not select_word(s, word):
        return 'word-not-found'
    s.page.wait_for_timeout(500)
    chip = s.page.locator('button.bs-lookup-chip')
    chip.first.wait_for(timeout=8000)
    chip.first.click()
    s.page.wait_for_timeout(1200)
    save = s.page.get_by_role('button', name='Save to My Words…').first
    if save.count():
        save.click()
        s.page.wait_for_timeout(300)
        s.page.get_by_role('button', name='Save to My Words', exact=True).first.click()
        s.page.wait_for_timeout(800)
    return 'saved-click'


def run_text_checks(viewport, mode):
    tag = f'{viewport}/{mode}'
    with sync_playwright() as p:
        s = Session(p, viewport)
        try:
            s.dictionary_routes('mock')
            open_pdf(s, PDF_TEXT)
            if mode == 'scroll':
                set_scroll_mode(s)
            s.page.wait_for_timeout(1200)
            text = text_layer_text(s)
            record(f'{tag} text layer contains page text', 'Hello PDF reader' in text, text[:60])
            before = s.page_indicator()

            status = lookup_and_save(s, 'Hello')
            s.page.wait_for_timeout(400)
            popup_ok = s.page.locator('.bs-word-popup').count() > 0
            record(f'{tag} lookup popup opens from selected text', status != 'word-not-found' and popup_ok, status)
            words = [w for w in s.stored_words() if w['word'].lower() == 'hello']
            record(f'{tag} saved once with PDF title and page number',
                   len(words) == 1 and words[0]['context'].get('page') == 1 and words[0]['context'].get('location') == 'Page 1'
                   and words[0]['context'].get('title') == 'test',
                   json.dumps(words[0]['context']) if words else 'no record')
            record(f'{tag} saved word keeps the dictionary meaning from the mock', bool(words) and 'MOCKED' in words[0].get('meaning', '') or (bool(words) and any('MOCKED' in (x.get('definition') or '') for x in words[0].get('senses', []))), (words[0].get('meaning', '')[:60] if words else ''))

            # Duplicate: select and save the same word again. The word count must stay at one.
            lookup_and_save(s, 'Hello')
            s.page.wait_for_timeout(500)
            again = [w for w in s.stored_words() if w['word'].lower() == 'hello']
            record(f'{tag} saving the same word again does not duplicate it', len(again) == 1, f'{len(again)} record(s)')

            after = s.page_indicator()
            record(f'{tag} saving does not change the page', before == after, f'{before} -> {after}')

            # Failed dictionary lookup: saving must still work, with no invented details.
            s.dictionary_routes('fail')
            s.page.wait_for_timeout(200)
            s.page.keyboard.press('Escape')
            s.page.wait_for_timeout(300)
            if mode == 'slide':
                s.page.get_by_role('button', name='Next page').first.click()
            else:
                # Scroll mode has no page-turn control: bring page 2 into view instead.
                s.page.evaluate("() => document.querySelector('[data-page=\"1\"]').scrollIntoView({block: 'start'})")
            s.page.wait_for_timeout(1200)
            if mode == 'slide':
                record(f'{tag} next page turns to page 2 before the failing save', s.page_indicator() == 'Page 2 of 2', s.page_indicator())
            else:
                record(f'{tag} page 2 is brought into view before the failing save', 'Second page' in text_layer_text(s), '')
            lookup_and_save(s, 'Second')
            s.page.wait_for_timeout(600)
            second = [w for w in s.stored_words() if w['word'].lower() == 'second']
            record(f'{tag} save works when dictionary lookup fails', len(second) == 1 and second[0]['context'].get('page') == 2,
                   json.dumps(second[0]['context']) if second else 'no record')
            record(f'{tag} no invented meaning when lookup fails', bool(second) and 'MOCKED' not in second[0].get('meaning', ''), (second[0].get('meaning', '') if second else ''))

            record(f'{tag} no uncaught page errors', not [e for e in s.errors if e.startswith('pageerror')], '; '.join(e for e in s.errors if e.startswith('pageerror'))[:200])
        finally:
            s.close()


def run_scanned_check(viewport):
    tag = f'{viewport}/scanned'
    with sync_playwright() as p:
        s = Session(p, viewport)
        try:
            open_pdf(s, PDF_SCANNED)
            s.page.wait_for_timeout(1500)
            notice = s.page.locator('.rdr-pdf-notice')
            shown = notice.count() > 0 and notice.first.is_visible()
            msg = notice.first.inner_text() if notice.count() else ''
            record(f'{tag} textless page shows an explanation', shown, msg[:120])
            record(f'{tag} explanation does not claim OCR', shown and 'OCR' in msg and ('not' in msg.lower()), msg[:120])
            canvases = s.page.locator('canvas.rdr-pdf-canvas').count()
            record(f'{tag} page still renders as an image', canvases > 0, f'{canvases} canvas(es)')
            s.page.get_by_role('button', name='Next page').first.click() if s.page.get_by_role('button', name='Next page').first.is_enabled() else None
            record(f'{tag} reader is still usable (no crash)', not [e for e in s.errors if e.startswith('pageerror')], '')
        finally:
            s.close()


def main(argv):
    names = argv or list(VIEWPORTS)
    for viewport in names:
        for mode in ('slide', 'scroll'):
            run_text_checks(viewport, mode)
        run_scanned_check(viewport)
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)}/{len(results)} passed')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
