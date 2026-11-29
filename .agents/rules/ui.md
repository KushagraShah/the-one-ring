# UI rules

Use mobile-first forest/gold shared surfaces, neutral shared navigation, blue workouts, violet habits and terracotta recipes. Keep the mobile app-ring strip with fixed Home/Settings and the desktop list of available apps. Preserve each app's leave, sign-out and update guards when changing navigation.

Design each interaction around its purpose, user goal and context. Emphasize the main mutation; use linked names for navigation, tabs for peer views and one compact overflow menu for secondary management. Remove duplicate actions. Do not sprinkle buttons around the app or copy controls and layouts as an implementation shortcut; reuse components only where they fit the task.

Keep headers, toolbars, selectors and navigation stable as content changes. Provide a clear path and direct return; preserve filters, pagination, selection, scroll, focus and drafts on return. Show the common task first and put secondary detail in stable tabs or dedicated views. Explicitly requested disclosures must open and close from the same control without changing authored values.

Make features intuitive and self-explanatory through clear labels, hierarchy and interaction design. Do not add text blobs describing the app or paragraphs explaining how to use a feature. When supplementary explanation is necessary, put it behind an accessible “i” icon using `InfoTip`; first improve the design so help is generally unnecessary. Keep essential labels, validation and status feedback directly available.

Do not introduce expanding/collapsing sections unless explicitly requested. Do not use native select dropdowns or JavaScript alert/confirm popups. Reuse `ChoiceSelect`, `DetailView`, `AppDialog`, `ConfirmDialog`, `CloseButton` and `InfoTip` where appropriate. Date/month/file pickers and before-unload warnings remain browser-controlled.

Use short, smooth transitions when UI elements change in place so the change is easy to follow. Keep controls stable, make reveals cancellable and avoid animating whole-page height. Respect reduced motion.

Use touch-sized buttons with clear labels; close uses × with an accessible name. Preserve discard and destructive confirmations, including workout cancellation. External references can remain links. Keep accessible textual equivalents for charts and status; do not rely on color, hover or animation alone.

Preserve the current workflow of the affected app; consult only its section in `docs/app-behavior.md`.

Edit avatar source `src/assets/avatars/portraits.svg` and regenerate its standalone previews with `npm run avatars:generate`. Preserve `src/assets/README.md` provenance and source/license links when changing artwork.
