# Personal website of Dr. Manoj Kumar M. V.

Live at <https://manoj-nitk.github.io>

Edit the text files in `content/`, then double-click `publish.cmd`. GitHub builds the site and puts it online in a minute or two.

## Everyday use

1. Change a file in `content/` with any text editor (Notepad or VS Code).
2. Double-click `preview.cmd` to see the result on your computer.
3. Double-click `publish.cmd` to put it online.

The date at the bottom of every page shows when the site was last published. `git push` does the same as step 3. Progress and errors show under the **Actions** tab on GitHub. If the build finds a mistake, it names the file and line, and the live site stays as it was.

| To change | Edit |
| --- | --- |
| Name, role, email, profile links, opening text | `content/profile.md` |
| Citation counts | the `metric:` lines and the `metric_note:` date in `content/profile.md` |
| Home page sections | `content/home.md` |
| Publications | `content/publications/journals.md`, `conferences.md`, `chapters.md` |
| Edited books | `content/publications.md` |
| Projects, Ph.D. guidance, utility models, copyrights, consultancy | `content/research.md` |
| Posts, education, awards, memberships, teaching | `content/experience.md` |
| Editorial roles, talks, programmes, visits | `content/activities.md` |
| Photo | replace `assets/photo.png` |
| Colours and layout | `assets/style.css` |

## Adding a publication

Add one line under the right `## year` heading, newest first. The title goes in straight double quotes. The link and the indexing note in square brackets are optional.

```
- A. Author and M. V. Manoj Kumar, "Title of the paper," Journal Name, vol. 1, no. 2, pp. 3–4, 2027. https://doi.org/10.1000/example [SCIE; Scopus Q1]
```

To mark an award, put `[Best paper award]` at the end of the line. With an indexing note, write `[Scopus; Best paper award]`.

The home page picks up the newest journal articles, and the counts and the yearly chart on the Publications page update by themselves.

## Writing a page

```
## Section heading
### Entry title | date or note
Details on the next line.

- a bullet
[link text](https://example.com)   **bold**
```

- A blank line ends an entry.
- `## Heading {closed}` folds a long section until someone clicks it.
- `## Heading {demo}` shows the live concept drift demo beside the text. It is used once, on the home page.
- `intro:` in the header between the `---` lines is the sentence under the page title. On the Publications page, `{journal}`, `{conference}` and `{chapter}` become the current counts.
- A new file in `content/` becomes a new page and menu item. Copy the header between the `---` lines from an existing page.

## How it works

`build.ps1` turns `content/` and `assets/` into plain web pages in `_site/`. It needs only PowerShell, so nothing has to be installed. `.github/workflows/deploy.yml` runs the same script on GitHub after every push to `main` and publishes the result to GitHub Pages.

This repository is public, so keep home addresses, personal phone numbers and referees' contact details out of it.
