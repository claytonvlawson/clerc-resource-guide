# CLERC Guide

A grounded question-and-answer page over the CLERC Center document corpus, plus
a browsable copy of every document.

- **`/`** the chat page: ask a question in plain language, get an answer that
  cites the CLERC Center document and page it came from.
- **`/guide/`** the browse site: all 306 documents, by program and category,
  each one a real page with the extracted text and a link to the source PDF.

## What answers the questions

The page posts to `https://jetson.tail155e26.ts.net/clerc/public/ask`, a
retrieval service running on a Jetson Orin at home, behind a Tailscale funnel.

That service holds an index of 306 documents / 3,169 pages / 2,356 passages:

1. hybrid retrieval (BM25 + `nomic-embed-text` embeddings, RRF-fused) over
   heading-aware chunks, page boundaries preserved;
2. a deterministic rerank to five passages;
3. a calibrated abstention threshold (0.6726, margin 0.0586 on the labelled
   eval set). Below the threshold the page declines and lists the closest
   documents instead of calling a model;
4. the model sees only the retrieved passages. It returns passage numbers; the
   page rebuilds the citations from the chunk records, so no page number on
   screen is ever typed by the model.

Answers are limited to layer-1 content (the documents' own words). The
generated layer-2 commentary in the vault is never sent to the model and can
never be cited.

## Reading the numbers

- `assets/docs-map.json` maps a vault note path to its page under `guide/doc/`.
  It is generated from the index's `docs.json`.
- The page carries its own CSP in a meta tag, because GitHub Pages cannot send
  headers. `connect-src` names the funnel host; anything else is refused.

## Rebuilding

The site is generated from the vault and index in `~/clerc-advisor`:

```
make index      # rebuild the retrieval index from ~/vault-clerc (read-only)
make site       # regenerate the browse pages into ./site
rsync -a site/ ~/clerc-advisor-chat/guide/
```

The vault itself is never written to.

Built by Clayton Lawson.
