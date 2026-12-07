# web/src

One folder per kind of code. A file goes in the folder that says what it is, and imports only point "down" the list below, never back up.

```
src/
├── main.tsx          entry point: mounts <App /> inside the router and loads the styles
├── App.tsx           which screen belongs to which URL, and which guards sit in front of it
├── auth/             who is signed in: RequireAuth (the sign-in guard), RequireAdmin (the Admin guard),
│                     AppLayout (the frame around signed-in screens), SignOutButton (UC2, issue #16)
│                     and useMe()
├── pages/            one folder per screen, with its test next to it
│   ├── login/            login.tsx                      (UC1, issue #2)
│   ├── profile/          profile.tsx                    (UC3, issue #7: the Member dashboard)
│   ├── members/          members.tsx                    (UC4, UC7, UC8, UC9: the Admin dashboard, delete, restore and delete permanently)
│   │                     edit-member-modal.tsx, edit-member-form.tsx
│   │                                                    (UC5, UC6, issue #12: the edit modal, opened over the list
│   │                                                     at /members/:id/edit, so it has its own address; it has
│   │                                                     three steps: edit, review and confirm, and "Member updated")
│   └── not-found/        not-found.tsx
├── components/       shared pieces that screens are built from: app shell (sidebar and top bar), cards,
│                     stat tiles, member table, form fields, select, segmented switch, Modal (the one dialog
│                     behind the edit form and the delete confirmation), button, Icon, avatar, role badge,
│                     loading, empty, error and "Not allowed" states
├── api/              typed client for the Go API: types.ts mirrors the JSON, one file per call;
│                     every reply is checked before the app trusts it
├── lib/              small helpers that are not UI: safeNext.ts (where to go after sign-in), format.ts
├── styles/           index.css: Tailwind import, Inter and the XOO colour palette
└── test/             Vitest set-up, a fake API, fixtures and renderApp (the whole app at a URL)
```

Import direction:

- `pages` use `auth`, `components`, `api` and `lib`.
- `auth` uses `components`, `api` and `lib`.
- `components` use `lib` and each other; never `api`, `auth` or `pages`.
- `api` and `lib` use nothing else in `src`.

Icons come from React Icons (`react-icons`, the Lucide set). Screens never import it: they ask `components/Icon.tsx` for an icon by a short name (`<Icon name="edit" />`), so changing the set means changing that one file. Motion lives in `styles/index.css`: one easing, the `fluid` class for anything shaped like a button (a small rise on hover, a squeeze while pressed), and the modal's enter and exit. All of it is switched off for people who ask their system for less motion.

A `lib/` helper earns its place when more than one screen needs it. Add `hooks/` the same way. Authorization is decided by the Go API (design memo, section 6); nothing in this folder is a security check, only a convenience: the guards in `auth/` and the menu in the app shell decide what to show, and the API refuses the same request on its own.
