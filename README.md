# Amalgative Sequence

A desktop application for construction scheduling and project planning: a
schedule grid with a Gantt timeline, calendars, baselines, resources and
cost, dashboards, and print and export. It runs as a Tauri desktop app on
Linux, Windows and macOS, and in a browser.

## Build and test

You need Node.js and npm. The desktop build also needs Rust and the Tauri
prerequisites for your platform.

```sh
npm ci          # install exactly the locked dependencies
npm run dev     # the app in a browser, served by Vite
npm run gate    # every check the project's gate runs, on this machine
```

`npm test` runs the test suite on its own; `npm run tauri dev` starts the
desktop app.

## Source, issues and releases

The source is at <https://github.com/amalgative/Sequence>. Report a problem
or ask for a feature in its
[issues](https://github.com/amalgative/Sequence/issues), or from the app
under Help. Releases and update feeds are published to GitHub Releases on this
repository, and the web version is at <https://sequence.amalgative.com>.

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for local development, architecture
rules, and release gates, and [`SECURITY.md`](SECURITY.md) for reporting
security issues.

## License

Copyright 2026 Amalgative LLC. Licensed under the Apache License, Version 2.0
— see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). The third-party components
the application is built on, and their licenses, are listed under Help ▸
Acknowledgements.

"Amalgative", "Amalgative Sequence" and the Amalgative marks are trademarks of
Amalgative LLC. The license does not grant permission to use them (Apache
License 2.0, section 6), except as needed to describe where the software came
from.
