"""Save the still image that each companion figure shows in the PDF and without JavaScript.

Run from the companion folder with Anaconda Python after editing companion-figures.js:

    quarto render --to html
    python3 figures/export-static.py
    quarto render

It opens the rendered pages in Chrome with ?cf-static, which removes the controls and sets
each figure to the state described in its alt text, and writes figures/static/<name>.png.
"""
import argparse
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
WIDTH = 720  # drawing width in pixels; saved at three times this size for print


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--book', type=Path, default=HERE.parent / '_book', help='rendered HTML book')
    book = parser.parse_args().book.resolve()
    pages = [p for p in sorted(book.rglob('*.html')) if re.search(r'data-figure="', p.read_text(encoding='utf-8'))]
    if not pages:
        raise SystemExit(f'No companion figures found in {book}. Render the book first.')
    (HERE / 'static').mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        page = browser.new_page(viewport={'width': 1300, 'height': 1000}, device_scale_factor=3, color_scheme='light')
        for path in pages:
            page.goto(path.as_uri() + '?cf-static')
            page.add_style_tag(content=f'.cf-plot {{ width: {WIDTH}px; padding: 4px; background: #fff; }} .cf-body {{ width: {WIDTH + 8}px; }} #quarto-margin-sidebar {{ visibility: hidden; }}')
            # Figures inside a collapsed box have no width until the box opens
            page.evaluate("document.querySelectorAll('.callout-collapse').forEach((e) => e.classList.add('show'))")
            page.wait_for_timeout(300)
            for figure in page.query_selector_all('.companion-figure.cf-ready'):
                name = figure.get_attribute('data-figure')
                figure.query_selector('.cf-plot').screenshot(path=str(HERE / 'static' / f'{name}.png'))
                print(f'{name}.png from {path.relative_to(book)}')
        browser.close()


if __name__ == '__main__':
    main()
