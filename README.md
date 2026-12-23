# ACCTG 211H Companion

A modular online textbook for ACCTG 211H — *Honors Financial and Managerial Accounting for Decision Making* at the Smeal College of Business, Penn State.

## What this is

The Companion replaces a commercial textbook for ACCTG 211H. It treats accounting as the institutional response to specific information-economics problems (adverse selection, signaling, moral hazard, decentralization) and develops the relevant mechanics at the points where students encounter the questions those mechanics are designed to answer.

The book is organized into four arcs, mirroring the course structure:

- **Arc I — Information, Value, and Reporting** (Chs. 1–5)
- **Arc II — Markets and Measurement** (Chs. 6–10)
- **Arc III — Contracting and Internal Information** (Chs. 11–13)
- **Arc IV — Synthesis** (Ch. 14)

Plus four appendices: the financial statement effects template (FSET), optional Python + WRDS quickstart, debits and credits, and company connections (sources by class meeting, the Rivian cost application, and optional Tesla/Rivian practice).

## Building the book

The book is written in [Quarto](https://quarto.org). To build:

```bash
# Install Quarto (one time): https://quarto.org/docs/get-started/

# Render the full book to HTML
quarto render

# Or render to PDF
quarto render --to pdf

# Live preview while writing
quarto preview
```

## Repository structure

```
companion/
  _quarto.yml              # site configuration
  index.qmd                # course overview
  preface.qmd              # how to use this book
  references.qmd           # auto-generated bibliography page
  references.bib           # BibTeX file
  arc1-information/        # Arc I chapters
  arc2-markets/            # Arc II chapters
  arc3-internal/           # Arc III chapters
  arc4-synthesis/          # Arc IV chapters
  appendices/              # Appendices
  figures/                 # figure code, styles and still images
  _book/                   # built output (gitignored)
  _freeze/                 # cache of executed code (gitignored)
```

## Authoring conventions

The opening chapters use a required reading path, worked numerical cases, self-check drills, and clearly labeled optional extensions. Their content follows the learning question rather than a mandatory nine-section template. See `preface.qmd` for the required reading route. Instructor lesson plans and assessments are maintained separately from this public companion.

Use `[@citekey]` for parenthetical citations and `@citekey` for in-text citations. All references go in `references.bib`.

For numbered/labeled equations, use `{#eq-label}`. For figures and tables, use `{#fig-label}` and `{#tbl-label}`.

## Figures

Figures are drawn by `figures/companion-figures.js`, which uses plain JavaScript and SVG with no outside libraries. In a chapter, a figure is a still image inside a named div:

```markdown
::: {#fig-lemons}
::: {.companion-figure data-figure="lemons"}
![](../figures/static/lemons.png){fig-alt="Describe the still image."}
:::

Caption.
:::
```

On the site, the script replaces the image with the live figure. The PDF and browsers without JavaScript keep the image. `figures/figures.lua` adds the script only to pages that contain a figure.

After editing the script:

1. Raise `version` in `figures/figures.lua` so that browsers fetch the new copy.
2. Run `quarto render --to html`, then `python3 figures/export-static.py` to redraw the still images. This step needs Playwright and Google Chrome.
3. Run `quarto render` and check the page on a phone-sized screen and in the dark theme.

## License

Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0). See `LICENSE`.

## Citation

If you use this material in your own teaching, please cite:

> Bonsall, Samuel B., IV. *ACCTG 211H Companion: An Information-Economics Introduction to Financial and Managerial Accounting.* Smeal College of Business, Penn State, 2027. https://acctg211h.sambonsall.com/
