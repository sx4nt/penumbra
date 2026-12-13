# Publishing Penumbra

A guide for someone who has never published anything. A Portuguese version is in [PUBLICACAO.md](PUBLICACAO.md).

## How it works

1. You prepare a version on your computer and push a **tag**, a label such as `v1.3.0`.
2. GitHub Actions, a computer run by GitHub, tests everything, builds the installer and creates a **draft** release.
3. You open the draft, check it and press **Publish release**. Players receive the version only after that click.

Always share the installer from the Releases page. The one built at home with `npm run dist` is for testing and does not update itself.

## First time

Do this once.

### 1. Protect your account

Whoever controls your GitHub account can send an update to every player. Create the account at [github.com](https://github.com) and turn on two-factor authentication under **Settings → Password and authentication**.

Under **Settings → Emails**, turn on **Keep my email addresses private** and **Block command line pushes that expose my email**. The page shows an address ending in `@users.noreply.github.com`. Keep it for step 3.

### 2. Create the repository

Choose **+ → New repository**.

- **Repository name:** `penumbra`, or another name.
- **Public.** The game can only find updates in a public repository.
- Leave README, .gitignore and license unticked: they are already in the folder.

Press **Create repository**.

### 3. Send the project

Open PowerShell in the game's folder and replace the parts in capitals. The name and email are public in every commit, so use the `noreply` address from step 1.

```
git init -b main
git config user.name "YOUR-USERNAME"
git config user.email "YOUR-ADDRESS@users.noreply.github.com"
git add .
git commit -m "Penumbra 1.3.0"
git remote add origin https://github.com/YOUR-USERNAME/penumbra.git
git push -u origin main
```

The first push opens the browser so you can sign in to GitHub. Never write a password or token inside the project's files.

### 4. Check

In the **Actions** tab, **Checks** should turn green within minutes. There is nothing else to configure: GitHub itself provides the permission to create the release.

## Publishing a version

### 1. Write the news

Open `CHANGELOG.md` (English) and `CHANGELOG.pt-BR.md` (Portuguese) and add at the top of each:

```
## [1.4.0] - 2027-01-20

- What changed, in words a player understands
```

This text appears in the game's update window.

| Kind of change | Example |
| --- | --- |
| Fixes only | 1.3.0 → 1.3.1 |
| Something new | 1.3.0 → 1.4.0 |
| A very large change | 1.3.0 → 2.0.0 |

### 2. Test

```
npm run build
npm run e2e
npm run e2e:update
```

The last command rehearses a whole update on this computer. It uses a separate app called "Penumbra Test" and never touches the installed Penumbra or its ELO. It takes a few minutes and removes everything at the end.

### 3. Prepare

```
git add .
git commit -m "Describe the change"
npm run release -- 1.4.0
```

The command checks the notes, runs the tests, sets the version number and creates the tag. It sends nothing. If something is wrong, it stops and says why.

For the first publication, use `npm run release -- 1.3.0`.

### 4. Send

Copy the line the command printed at the end:

```
git push origin main v1.4.0
```

Follow it in **Actions → Release**. When it finishes there is a draft under **Releases**. Players see nothing yet.

### 5. Check and publish

1. Under **Releases**, open the draft.
2. Make sure it has three files: the `.exe`, the `.exe.blockmap` and `latest.yml`. Do not rename or delete any of them; updates depend on all three.
3. Download the `.exe`, install it and play a little.
4. Press **Publish release**.

From then on, each player is told the next time they open the game.

### 6. Test the update

With the previous version installed, open **Settings → Check for updates**. The new version should appear, download and install.

For the first publication there is no earlier version with an updater. Install 1.3.0 and check for updates: the game should answer that you already have the latest version. That proves it finds the repository.

## When something goes wrong

| Situation | What to do |
| --- | --- |
| **Release** turned red | Open it in **Actions** and read the failed step. Nothing was published |
| The draft has a problem | Delete the draft, fix it and use the next number, for example 1.4.1 |
| A published version has a bug | Fix it and publish a higher number. The game never goes back to an earlier version by itself |
| The bug is serious | Also delete the bad release, so nobody else downloads it while you fix it |

Never use the same number twice once it is published. Do not rename the repository or change `appId` in `electron-builder.config.mjs`: games already installed depend on them.

## Digital signature

Without a signature, Windows shows a warning during installation ("Windows protected your PC") and the publisher appears as unknown. The game still works.

Updates are already protected in another way: they come over HTTPS, only from this repository, and a file is refused when it does not match the published SHA-512 fingerprint. A signature adds proof of who made the file, even if the GitHub account is broken into.

If you buy a certificate as a `.pfx` file, register it under **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
| --- | --- |
| `CSC_LINK` | The `.pfx` file converted to base64 text |
| `CSC_KEY_PASSWORD` | The file's password |

Many certificates today live in a device or in the seller's cloud and never become a file. In that case the signing step in `.github/workflows/release.yml` has to be adapted to the service.
