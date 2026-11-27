# MintFind

Static marketing site for MintFind, a UK iOS and Android app (launching soon) that lists deals of at least 30% off, new and used, across nine categories. Clothing includes shoes and accessories.

The site is plain HTML, CSS and JavaScript in the repository root. There is no build step and no server. The public domain is `mintfind.co.uk` (`CNAME` is already in the root). It can later be hosted on GitHub Pages from the root of `main` in `MintFindDeal/MintFindDeal.github.io`. Do not publish until the pages have been reviewed.

Do not turn on GitHub Pages until the contact address below is a real inbox and you have read the pages.

## Preview locally

From this directory:

```bash
python3 -m http.server 47321
```

Open `http://127.0.0.1:47321/`. Root-relative links such as `/css/styles.css` need a local server. Opening the HTML files directly from disk will not load the styles.

## Placeholder you must fill

`js/config.js` is the only place the contact address is set. It currently says:

```js
CONTACT_EMAIL: "CONTACT_EMAIL"
```

Replace `CONTACT_EMAIL` with a real address you control. Every contact link, the footer, and the launch-note form read that value. Until you change it, the site shows the token `CONTACT_EMAIL` and a yellow Placeholder note.

There is no other contact address on the site. No postal address or company number is invented here. If you trade as a limited company, add the registered name, number and office to the privacy policy and the terms before you rely on them.

Have the privacy policy, terms and affiliate disclosure read against how you actually operate before you send the site to an affiliate network.

## Publish to GitHub Pages later

When you are ready for the public site, and only then:

1. Use the repository `MintFindDeal/MintFindDeal.github.io`.
2. Put the real address in `js/config.js`.
3. Push these files to the `main` branch. The site is served from the repository root, not from a `docs/` folder.
4. In the repository settings, open Pages. Set the source to deploy from branch `main` and folder `/ (root)`.
5. A repository named `MintFindDeal.github.io` is the GitHub Pages host. `CNAME` contains `mintfind.co.uk`, so the public address is `https://mintfind.co.uk/` once DNS points at GitHub Pages.
6. `.nojekyll` is already in the root so GitHub Pages will not run Jekyll over the files.
7. After it is live, check Home, About, Privacy, Terms, Affiliate disclosure, and the email in the footer.

`sitemap.xml`, `robots.txt` and the canonical URLs use `https://mintfind.co.uk`.

## What is deliberately not here

- No analytics, advertising or other tracking scripts.
- No form backend and no third-party mailing list. The launch note opens a `mailto:` message.
- No official Apple or Google badge artwork. The store marks are text, and they are not links.
- Sample deals use fictional labels and are labelled Example. They are not offers and not partnership claims.

## Fonts

Cormorant Garamond (wordmark and headings) and Inter (body) are licensed under the SIL Open Font License. See `fonts/OFL-CormorantGaramond.txt` and `fonts/OFL-Inter.txt`.
