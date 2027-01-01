#!/usr/bin/env python3
"""Browser checks for Daily Reading and Daily Practice on desktop (1366x860), tablet (820x1180),
and mobile (390x844).

Daily Reading: six passages are offered today, they are distinct, the full library is still
reachable, a passage can be answered and checked, explanations appear, and progress survives a reload.

Daily Practice: 30 questions, split across six categories (5 each), no duplicate prompts,
each question can be answered and checked with an explanation, the progress count reaches 30/30,
and progress survives a reload.

No network is used by these pages. Exit code is non-zero if any check fails.

    python tests/browser/run_daily_checks.py [desktop tablet mobile]
"""
import os
import re
import sys

from playwright.sync_api import sync_playwright

APP_URL = os.environ.get('APP_URL', 'http://localhost:5173/')
CHROMIUM_PATH = os.environ.get('CHROMIUM_PATH') or None
VIEWPORTS = {
    'desktop': {'width': 1366, 'height': 860, 'touch': False},
    'tablet': {'width': 820, 'height': 1180, 'touch': True},
    'mobile': {'width': 390, 'height': 844, 'touch': True},
}
EXPECTED_SPLIT = [5, 5, 5, 5, 5, 5]
results = []


def record(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)


def go(page, label):
    menu = page.get_by_role('button', name='Open navigation', exact=True)
    if menu.count() and menu.first.is_visible():
        menu.first.click()
        page.wait_for_timeout(300)
    link = page.locator('button.nav-link', has_text=label)
    if link.count():
        link.first.click()
    else:
        page.get_by_role('button', name=label, exact=True).first.click()
    page.wait_for_timeout(700)


def run(viewport):
    cfg = VIEWPORTS[viewport]
    with sync_playwright() as p:
        launch = {'headless': True}
        if CHROMIUM_PATH:
            launch['executable_path'] = CHROMIUM_PATH
            launch['args'] = ['--no-sandbox']
        browser = p.chromium.launch(**launch)
        ctx = browser.new_context(viewport={'width': cfg['width'], 'height': cfg['height']},
                                  has_touch=cfg['touch'], is_mobile=viewport == 'mobile')
        page = ctx.new_page()
        page.set_default_timeout(15000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        try:
            page.goto(APP_URL)
            page.wait_for_timeout(900)
            check_reading(page, viewport)
            check_practice(page, viewport)
            record(f'{viewport} no uncaught page errors', not errors, '; '.join(errors)[:200])
        finally:
            browser.close()


def check_reading(page, viewport):
    tag = f'{viewport}/reading'
    go(page, 'Reading')
    cards = page.locator('.reading-library-card')
    record(f'{tag} six passages offered today', cards.count() == 6, f'{cards.count()} cards')
    titles = [cards.nth(i).locator('strong').inner_text() for i in range(cards.count())]
    record(f'{tag} the six passages are distinct', len(set(titles)) == len(titles), '')
    record(f'{tag} hero states six passages today', page.locator('text=6 passages today').count() > 0, '')

    page.locator('button.sound-link', has_text='Show all 20 passages').click()
    page.wait_for_timeout(300)
    record(f'{tag} full library (20) reachable via toggle', page.locator('.reading-library-card').count() == 20, '')
    page.locator('button.sound-link', has_text="Show today's 6 passages").click()
    page.wait_for_timeout(300)
    record(f'{tag} toggle returns to today\'s six', page.locator('.reading-library-card').count() == 6, '')

    page.locator('.reading-library-card').nth(2).click()
    page.wait_for_timeout(400)
    questions = page.locator('.comprehension-question')
    record(f'{tag} selected passage has five questions', questions.count() == 5, f'{questions.count()}')
    for i in range(5):
        questions.nth(i).locator('.comprehension-options button').nth(0).click()
        page.wait_for_timeout(120)
    page.get_by_role('button', name='Check answers').click()
    page.wait_for_timeout(400)
    explain = page.locator('.comprehension-explain')
    ok_explain = explain.count() == 5 and all(explain.nth(i).inner_text().strip() for i in range(5))
    record(f'{tag} every question shows an explanation after checking', ok_explain, f'{explain.count()} explanations')
    result = page.locator('.reading-result').inner_text() if page.locator('.reading-result').count() else ''
    record(f'{tag} score is shown', bool(re.search(r'You got \d of 5 correct', result)), result[:60])

    page.reload()
    page.wait_for_timeout(900)
    go(page, 'Reading')
    record(f'{tag} completed passage survives a reload',
           'completed' in page.locator('.reading-meta').inner_text() and not page.locator('text=0 completed').count(),
           page.locator('.reading-meta').inner_text().replace('\n', ' ')[:80])


def check_practice(page, viewport):
    tag = f'{viewport}/practice'
    go(page, 'Practice')
    record(f'{tag} header says 30 daily exercises', page.locator('text=30 DAILY EXERCISES').count() > 0, '')
    tabs = page.locator('.daily-category-tabs button')
    record(f'{tag} six category tabs', tabs.count() == 6, f'{tabs.count()}')
    counts = []
    for i in range(tabs.count()):
        counts.append(int(re.search(r'/(\d+)', tabs.nth(i).inner_text()).group(1)))
    record(f'{tag} distribution across categories is five each', counts == EXPECTED_SPLIT, str(counts))
    record(f'{tag} total is 30', sum(counts) == 30, str(sum(counts)))

    prompts = []
    stems = []
    for index in range(tabs.count()):
        tabs.nth(index).click()
        page.wait_for_timeout(250)
        cards = page.locator('.daily-activity')
        expected = counts[index]
        record(f'{tag} category {index + 1} shows {expected} questions', cards.count() == expected, f'{cards.count()}')
        for i in range(cards.count()):
            card = cards.nth(i)
            # A question is identified by its stem and its options. Some sentence-arrangement
            # questions share the generic stem, so the stem alone is not a fair identity.
            stem = card.locator('strong, p').first.inner_text().strip()
            options = card.locator('.daily-activity-options').inner_text().strip()
            prompts.append(stem + ' || ' + options)
            stems.append(stem)
            card.locator('.daily-activity-options button').nth(0).click()
            card.locator('button', has_text='Check answer').click()
            page.wait_for_timeout(120)
        footer = page.locator('.daily-category-footer span').inner_text()
        record(f'{tag} category {index + 1} footer counts {expected}', f'{expected} of {expected} completed' in footer, footer[:60])
    record(f'{tag} no duplicate questions in the session', len(set(prompts)) == len(prompts) == 30, f'{len(set(prompts))} unique of {len(prompts)}')
    repeated_stems = len(stems) - len(set(stems))
    if repeated_stems:
        print(f'NOTE {tag} {repeated_stems} question(s) share a generic stem with another (different options)', flush=True)
    record(f'{tag} checking every question reaches 30/30', page.locator('.daily-practice .soft-tag').inner_text().startswith('30/30'), page.locator('.daily-practice .soft-tag').inner_text())

    page.reload()
    page.wait_for_timeout(900)
    go(page, 'Practice')
    record(f'{tag} progress survives a reload (30/30)', page.locator('.daily-practice .soft-tag').inner_text().startswith('30/30'), page.locator('.daily-practice .soft-tag').inner_text())
    record(f'{tag} Unlimited Practice still rendered', page.locator('text=Unlimited').count() > 0, '')


def main(argv):
    for viewport in (argv or list(VIEWPORTS)):
        run(viewport)
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)}/{len(results)} passed')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
