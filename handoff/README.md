# Patches for sibling repositories

⚠ **These are changes to OTHER repositories in the family, prepared here rather
than applied there.** `NEXT_SESSION.md`'s rule: *"Do not edit another session's
tree; hand them a patch and let them apply it."* The registry lives in
`amalgative-support`, on a `claude/…` branch that belongs to whoever is working
in it.

Apply from the sibling's root, and check first:

```sh
cd "../amalgative-support" && git apply --check ../"Amalgative Sequence"/handoff/<file>
```

⚠ Delete a patch once it is applied. A patch file that has already landed is
indistinguishable from one that has not, and the next reader will try it again.

**Nothing is pending.** ⚠ Two patches have passed through here and both were
applied and deleted, per the rule above:

- `registry-manage-calendars.patch` — applied in `amalgative-support` on
  2026-08-20, adding the `sequence.calendars` entry that §4.1 never had. ⚠ The
  commit was AMENDED before pushing (now `359761a`): the entry was registered
  `planned` in the morning and the gap was closed the same afternoon, so
  publishing the original wording would have published a claim already false
  when it landed. It is `shipped`.
- `registry-outputTemplates-drag.patch` — applied in `amalgative-support` as
  `e10e4c7` on 2026-08-20, correcting a gap text that had gone false on the
  published page (*"nothing on the page can be positioned or dragged"*) and
  adding the entry's first `absent` probe. ⚠ **Committed there, NOT yet pushed.**
- `registry-manage-plot-deferred.patch` — applied in `amalgative-support` as
  `0114441` on 2026-08-19, and pushed.

⚠ The directory is kept, empty of patches, because the CONVENTION is worth
finding: a change to a sibling repo gets prepared here and shown before it is
applied. Luke asked (2026-08-19) that sibling-repo edits be approved per change
rather than by a standing rule in either direction.
