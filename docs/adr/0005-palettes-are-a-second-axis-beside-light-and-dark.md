# ADR-0005: Palettes are a second axis beside light and dark

- **Status:** Accepted
- **Date:** 2026-11-23
- **Deciders:** Pareo engineering

## Context

The app offers light and dark, keyed on `data-theme`. A person can now also
choose a colour palette: the Pareo palette, Christmas, or Banana. Each palette
needs a light and a dark half.

A palette cannot be a new `data-theme` value such as `christmas-dark`. The
`dark:` variant in `@pareo/ui`, `color-scheme` and every consumer that reads
`data-theme` know `light` and `dark` only, so each new value would need a copy
of each of them.

## Decision

A palette is a second attribute, `data-palette`, on `<html>`. Its blocks name
the mode as well: `:root[data-palette="christmas"][data-theme="dark"]`. That
selector is more specific than `:root[data-theme="dark"]`, so the palette wins,
and everything keyed on `data-theme` keeps working unchanged.

No `data-palette` attribute means the Pareo palette. A palette block names
light or dark only, so it never applies under `pro` or `pro-light`.

A palette sets the full triplet set of its mode, plus any status text or chart
colour that would lose contrast on its own ground. The tests hold each palette
to the same WCAG contract as the Pareo palette.

## Consequences

- A new palette is two blocks in `theme.css` and one entry in the test list.
- A consumer that does not stamp `data-palette` sees no change.
