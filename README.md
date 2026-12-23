# Jobwire PH

Jobwire PH builds your own OnlineJobs.ph job alerts for Telegram. It is free for Filipino job seekers.

Use it online at [johncistency.com/jobwire-ph](https://johncistency.com/jobwire-ph/), or open `Jobwire.html` in your browser. The page works offline.

## How it works

1. Choose up to five search phrases, the job types you want and your minimum pay.
2. Preview sample jobs, with pay shown in pesos.
3. Download your script.
4. Paste the script into Google Apps Script in your own Google account, and connect your own Telegram bot and private group.

The script checks OnlineJobs.ph search results every 5 minutes. When a new job matches your filters, it sends you a Telegram message with the job title, the pay and a link to the original listing.

Your filters run in your browser. Your Telegram token stays in your own Google account. This project does not run a server and does not collect your data.

## Status

- Tested only on Windows so far (Chrome). Reports from macOS, Linux and phones are welcome.
- Jobwire PH is not affiliated with OnlineJobs.ph. We don't intend to break any OnlineJobs.ph rules. If OnlineJobs.ph tells us that Jobwire PH breaks their terms, we will take it down.
- Use it for your own job search, and follow the OnlineJobs.ph terms.

## Files

| File | Purpose |
|---|---|
| `setup.html`, `app.js` | Page layout and form |
| `simulate.js` | Local delivery test with sample jobs |
| `personal.cjs` | Builds one personal Apps Script from your filters |
| `ghl.gs` | The Apps Script engine template that `personal.cjs` fills in |
| `bundle.cjs` | Builds the single offline file `Jobwire.html` |
| `e2e.cjs`, `web.test.cjs` | Tests with simulated Google and Telegram services |
| `assets/` | Logo and fonts |

## Build and test

You need Node.js 22 or newer.

```sh
npm test
```

This rebuilds `Jobwire.html` and runs every test. The tests use simulated services. They do not contact OnlineJobs.ph, Google or Telegram.

## Contributing

Pull requests are welcome. Please:

1. Keep changes small and focused.
2. Run `npm test`, and commit the rebuilt `Jobwire.html` with your change.
3. Never commit a Telegram bot token, chat ID or any other secret.
4. Keep the check interval at 5 minutes or longer. Don't add anything that logs in to OnlineJobs.ph or copies full job posts.

To report a bug or request a feature, open an issue.

## License

The code is under the [MIT License](LICENSE). The Inter and Newsreader fonts are under the SIL Open Font License (see `assets/`). The Johncistency name and logo are not covered by the license.
