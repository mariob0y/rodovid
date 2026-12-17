<sub>🇺🇦 [Українська версія](README.md)</sub>

# Rodovid

A private family-tree website for a family of 100–300 people. It works in the browser on both computers and phones and is designed with older relatives in mind: large text, large buttons, nothing superfluous.

The site reads a plain [GEDCOM](https://en.wikipedia.org/wiki/GEDCOM) file (`.ged`), so the data can be kept in any genealogy program. No server is needed for that.

## Features

- **A tree that keeps each generation in one row.** The father's side on the left, the mother's side on the right, and in the middle the person in focus with their parents, siblings and cousins. Clicking a person puts them in the centre. Zoom, pan and a "Whole tree" button.
- **Person card:** names (including maiden and married names), dates, places, occupation, notes, sources and closest relatives.
- **"How are they related…":** the relationship between two people, named in Ukrainian or English (great-uncle, first cousin once removed), plus the chain between them highlighted on the tree. If there are several links, each one is shown.
- **Search** by first name, patronymic and both surnames.
- **Ukrainian and English.** In English, names and places are transliterated according to Cabinet of Ministers of Ukraine Resolution No. 55.
- **Light and dark themes.**
- **Uncertain dates stay uncertain:** "c. 1890", "before 1920", "after 1945", "1885–1887".
- **Complicated families:** several marriages, only one known parent, adopted children, a person who appears on the tree twice.
- **A proof-reading book** (`npm run book`): two PDFs, one for phones and one for printing on A4, so older relatives can check the records with a pen. Ukrainian only.
- **Sign-in and roles.** The real family tree is visible only after signing in. An admin changes dates and photos right from a person's card (changes are written to the file on disk); a user can only view and export.
- **Print descendants** (in the menu): the descendants of the person in the centre of the tree, on landscape A4. Like the paper family trees relatives are used to: a numbered list by generation in two columns («1. Name Surname (married name), *date (place) – †date (place), occupation. Residence: … Education: … Marriage: …», from the standard GEDCOM tags OCCU, RESI, EDUC, RELI, TITL, NATI, PROP, FACT, EVEN; below each entry the notes on the person, their events and marriage, without links) and a chart with the same numbers (men in squares, women in circles, generations in Roman numerals). The browser prints it or saves it as PDF. Ukrainian only.
- **Import and export** in the menu: open your own `.ged` or a `.zip` with photos, save the open tree as `.ged` or as `.zip` together with all photos. Everything happens in the browser; nothing is sent anywhere.

## Quick start

You need [Node.js](https://nodejs.org) 22.18 or newer.

```bash
cd site
npm ci
npm run dev
```

Open the address the last command prints (usually `http://localhost:5173`). Without your own data the site opens a fictional demo family of 28 people (`site/public/family-demo.ged`). You can open your own `.ged` or a `.zip` with photos from the menu at the left of the header: the file is read in the browser and is not sent anywhere. The same menu exports the open family tree (`.ged` or `.zip` with photos).

### Your own data

The real family lives in a `data/` folder next to `site/`:

```
data/
├── family.ged     the family tree
├── media/         photos of people
├── users.json     site accounts (npm run user)
└── sessions.json  who is signed in
```

If `data/family.ged` exists, the dev server opens it, and edits to dates and photos are written back to it (a copy of the file from before the change goes to `data/backup/`). Set `RODOVID_DATA` to use a different folder. The person shown in the centre on load is set by `VITE_FAMILY_FOCUS` in `site/.env.local`, for example `VITE_FAMILY_FOCUS=I7`. The same applies to an opened `.ged` or `.zip` if it has a person with that ID.

`data/` is in `.gitignore` and never ends up in the build.

### Signing in

The dev server serves the real family and photos only after signing in. There are two kinds of account:

- **admin** – sees everything, edits photos and dates, opens their own file;
- **user** – can only view and export.

The admin adds accounts in a terminal from the `site/` folder; the password is typed there and not shown:

```bash
node scripts/user.ts add "Andrii" --admin
node scripts/user.ts add "Olia" --user
node scripts/user.ts list
node scripts/user.ts password "Olia"    # new password, old sign-ins are closed
node scripts/user.ts role "Olia" admin
node scripts/user.ts remove "Olia"
```

`npm run user -- …` does the same, but Windows PowerShell 5.1 drops the `--`, so call `node` directly there.

The file keeps a scrypt hash, not the password. A sign-in lasts 30 days in a cookie that page scripts cannot read. After 5 failed attempts for one name there is a pause of up to 15 minutes. The sign-in page does not reveal whether an account exists, or whether there are any accounts at all.

Only an admin can change anything on the server. One general rule sits in front of every server address (`src/server/auth.ts`, `writeAccess`): any request other than reading, signing in and signing out is refused without the admin role, including addresses added later. The test `src/server/server.test.ts` checks this against the real dev server. The built site has no sign-in server and opens the demo or your own file, as before.

## Commands

All from the `site/` folder:

| Command | What it does |
|---|---|
| `npm ci` | install dependencies |
| `npm run dev` | run the site locally |
| `npm test` | tests (Vitest) |
| `npm run build` | type check and build into `site/dist` |
| `npm run lint` | lint (oxlint) |
| `npm run book` | family book: two PDFs in `data/export`; needs Chrome or Edge |
| `npm run user` | site accounts in `data/users.json` (see "Signing in") |

## How it works

- **React + TypeScript + Vite**, with no external services at runtime: fonts, scripts and images are all served locally.
- GEDCOM is parsed by [`topola`](https://github.com/PeWu/topola). What it does not pass on (adoption, married surnames) is read by `src/gedcomExtras.ts`.
- `src/layout/familyLayout.ts` is the tree layout: a pure "data → coordinates" function built on [`d3-flextree`](https://github.com/Klortho/d3-flextree). Off-the-shelf libraries either lost the cousins or did not keep generations in one row.
- `src/kinship.ts` names relationships, including the Ukrainian distinction between a father's brother (*stryi*) and a mother's brother (*vuiko*).
- `src/dates.ts` formats every date shown on screen.
- `src/translit.ts` handles transliteration for the English version.
- `src/print/descendants.ts` builds descendants for print: numbering, entry text, chart (pure functions); `src/print/printHtml.ts` prints through the browser.
- `src/gedPackage.ts` packs the family tree and its photos into a `.zip` ([`fflate`](https://github.com/101arrowz/fflate)).
- `vite.config.ts` is the dev server: it serves `data/`, accepts date and photo edits and checks sign-in. `src/server/auth.ts` holds passwords (scrypt), sessions, attempt limits and the access rule.

## Gramps Web (in progress)

Later the data may live in [Gramps Web](https://www.grampsweb.org) on a private server: shared editing, backups. The site will talk to it only through its API and will keep being able to open a plain `.ged` without any server.

A local Gramps Web is already configured in `infra/` (pinned version, reachable only from this computer, telemetry off):

```bash
cd infra
cp .env.example .env
docker compose up -d
```

Then go to `http://localhost:5055`. The site itself is not connected to it yet.

## Privacy

This is a site for one family. Real data (`.ged`, `.gramps`, photos, book PDFs, accounts, `.env`) never goes into git, `site/public` or the build. Development and tests use only the fictional demo family. Pages carry `noindex`, but that is not protection: privacy comes from the login on the server.
