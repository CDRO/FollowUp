# FollowUp – eingebettet

Von `tools/embed.cjs` erzeugt (FollowUp v0.13.2). Einbinden, Optionen und Backend: `docs/EMBED.md` im Repository.

```html
<link rel="stylesheet" href="followup-embed.css">
<script src="followup-embed.js"></script>
<script>
  const view = FollowUpEmbed.mount(document.getElementById('board'), { backend: meinBackend });
</script>
```
