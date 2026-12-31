# Deploy

You need Node 22 or newer and a free [Vercel](https://vercel.com/signup) account.

```sh
npm run deploy
```

The command builds the five sites, signs you in to Vercel in the browser the first time, publishes each site as its own project, and then checks that all five are live. It ends by printing the address to submit:

```
All five are live. Submit this one: https://bowline-desk.vercel.app/
```

There is nothing to `npm install`, and no key or environment variable to set.

## If a name is taken

Vercel names are global. The command checks them first and stops before it publishes anything. Change that site's `project` in `sites.config.json` and run it again. The addresses inside every manifest and network file follow from that file.

If Vercel gives a site some other address, or you use your own domain, add `"origin": "https://…"` to that site in `sites.config.json` and run the command again.

## If Vercel refuses the commit author

On the free plan Vercel accepts a private repository only when the last commit is yours. Connect your GitHub account under [Vercel account settings](https://vercel.com/account/settings/authentication), and commit with an address that GitHub knows as yours.

## Check it like a judge

```sh
npm run deploy -- --check
```

checks that the live sites match your last build. Then run the hackathon's own conformance check against the public address:

```sh
git clone https://github.com/cognizant-ai-labs/agentic-web
cd agentic-web
node conformance/check_site.mjs https://bowline-desk.vercel.app/
```

It needs Chrome, and makes one real model request when `CONFORMANCE_OTARI_API_KEY` is set.

## Other hosts

**Netlify or Cloudflare Pages.** Each folder in `dist/` also has a `_headers` file, which both hosts read. Set `hostSuffix` in `sites.config.json` to `.netlify.app` or `.pages.dev`, run `npm run build`, and upload each folder in `dist/` as a site with the same name as the folder.

**GitHub Pages.** It does not fit this demo. All project pages of one account share one origin (`you.github.io`), and the demo exists to show five sites that do not. The library itself runs there without trouble.
