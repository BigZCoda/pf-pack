# Brain Viewer 0.149.0 (2026-12-14)

Updates Today, project and call views, improves how answers appear, and adds privacy safeguards for shared installations. Queue automation is separate from this kit.

**How to apply.** This is a folder component: it is replaced whole, never merged. Stop the viewer if it is running, then run

```
python skills/update/install-component.py brain-viewer
```

and start it again with `python skills/brain-viewer/serve.py`. What you made for the viewer (settings, board layouts, looks, widgets) lives in `viewer/` and is not touched. `--check` on the same command says what is installed and what is published.
